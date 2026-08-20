import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { CapabilityArtifact, GoalSpec, RecordedStep, RunResult } from "../core/types.js";
import { goalSpecSchema } from "../core/schema.js";
import { enforceActionAllowed, enforceDomainAllowlist, riskLevelOf } from "../core/guardrails.js";
import { EvidenceLogger } from "../utils/logger.js";
import { InterventionBroker } from "../escalation/handoff.js";
import type { Planner } from "../llm/planner.js";
import { WebSurfaceSession } from "../surface/webSurface.js";

function parseGoalSpec(input: GoalSpec): GoalSpec {
  return goalSpecSchema.parse(input);
}

function toArtifact(args: {
  runId: string;
  goalSpec: GoalSpec;
  modelName: string;
  steps: RecordedStep[];
}): CapabilityArtifact {
  const url = new URL(args.goalSpec.targetUrl);
  return {
    id: `cap.${args.goalSpec.appKey}.${args.goalSpec.name}`,
    version: "1.0.0",
    name: args.goalSpec.name,
    createdAt: new Date().toISOString(),
    surface: "web",
    target: {
      appKey: args.goalSpec.appKey,
      baseUrlPattern: `${url.protocol}//${url.host}`,
      entryPath: url.pathname,
      allowedDomains: [url.hostname]
    },
    contract: {
      inputs: args.goalSpec.inputSchema,
      outputs: args.goalSpec.outputSchema,
      successCheckpoint: args.goalSpec.successCheckpoint
    },
    safety: {
      allowedActions: ["goto", "click", "type", "press", "extract", "wait"],
      riskyActionPolicy: args.goalSpec.riskyActionPolicy
    },
    steps: args.steps,
    metadata: {
      goal: args.goalSpec.goal,
      discoveredBy: "llm",
      model: args.modelName,
      appVariant: args.goalSpec.appVariant
    }
  };
}

function renderTemplate(template: string, seeded: Record<string, string | number | boolean>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key: string) => `${seeded[key] ?? ""}`);
}

export async function runDiscovery(params: {
  goalSpec: GoalSpec;
  planner: Planner;
  evidenceDir: string;
  saveArtifactPath: string;
  headless?: boolean;
}): Promise<{ artifact: CapabilityArtifact; result: RunResult }> {
  const runId = `discovery-${randomUUID()}`;
  const goalSpec = parseGoalSpec(params.goalSpec);
  const logger = new EvidenceLogger(params.evidenceDir, runId);
  const intervention = new InterventionBroker(join(params.evidenceDir, "interventions"));
  const session = new WebSurfaceSession();
  const seeded = goalSpec.seededInputs ?? {};
  const recordedSteps: RecordedStep[] = [];
  const outputs: Record<string, string | number | boolean | null> = {};
  const memory: string[] = [];

  try {
    await session.start(params.headless ?? true);
    enforceDomainAllowlist(goalSpec.targetUrl, [new URL(goalSpec.targetUrl).hostname]);

    await session.goto(goalSpec.targetUrl);
    recordedSteps.push({
      id: "step_1",
      description: "Navigate to entry URL",
      action: "goto",
      valueTemplate: goalSpec.targetUrl
    });

    logger.log({
      ts: new Date().toISOString(),
      level: "info",
      event: "discovery_start",
      runId,
      detail: { goal: goalSpec.goal, targetUrl: goalSpec.targetUrl }
    });

    for (let i = 0; i < 20; i += 1) {
      const state = await session.readState();
      const decision = await params.planner.decide({
        goal: goalSpec.goal,
        url: state.url,
        title: state.title,
        bodyText: state.bodyText,
        elements: state.elements.map((x) => ({ id: x.id, role: x.role, name: x.name })),
        memory
      });

      memory.push(`${decision.action}:${decision.reason}`);

      logger.log({
        ts: new Date().toISOString(),
        level: "info",
        event: "planner_decision",
        runId,
        detail: decision as unknown as Record<string, unknown>
      });

      if (decision.action === "complete") {
        const artifact = toArtifact({ runId, goalSpec, modelName: params.planner.modelName, steps: recordedSteps });
        writeFileSync(params.saveArtifactPath, JSON.stringify(artifact, null, 2));
        logger.writeSummary({ disposition: "success", artifactPath: params.saveArtifactPath, outputs });
        return {
          artifact,
          result: {
            runId,
            disposition: "success",
            outputs
          }
        };
      }

      if (decision.action === "escalate") {
        const screenshotPath = join(logger.runDir, "escalation.png");
        await session.screenshot(screenshotPath);
        const requestPath = intervention.createRequest({
          runId,
          reason: decision.reason,
          stepId: `step_${i + 2}`,
          screenshotPath,
          stateSummary: state.bodyText.slice(0, 500)
        });
        logger.writeSummary({ disposition: "needs_human", requestPath });
        return {
          artifact: toArtifact({ runId, goalSpec, modelName: params.planner.modelName, steps: recordedSteps }),
          result: {
            runId,
            disposition: "needs_human",
            outputs,
            escalated: true,
            error: {
              code: "NEEDS_HUMAN",
              message: `Intervention requested at ${requestPath}`
            }
          }
        };
      }

      enforceActionAllowed(decision.action, {
        allowedDomains: [new URL(goalSpec.targetUrl).hostname],
        allowedActions: ["goto", "click", "type", "press", "extract", "wait"],
        riskyActionPolicy: goalSpec.riskyActionPolicy
      });

      const risk = riskLevelOf(decision.action, decision.reason);
      if (risk === "risky" && goalSpec.riskyActionPolicy === "block") {
        logger.writeSummary({ disposition: "failure", error: "Risky action blocked by policy" });
        return {
          artifact: toArtifact({ runId, goalSpec, modelName: params.planner.modelName, steps: recordedSteps }),
          result: {
            runId,
            disposition: "failure",
            outputs,
            error: { code: "RISKY_BLOCKED", message: "Risky action blocked" }
          }
        };
      }

      if (decision.action === "wait") {
        const ms = Number(decision.value ?? "500");
        await session.wait(ms);
        recordedSteps.push({
          id: `step_${recordedSteps.length + 1}`,
          description: decision.reason,
          action: "wait",
          valueTemplate: `${ms}`
        });
        continue;
      }

      if (!decision.elementId) {
        throw new Error("Planner decision missing elementId");
      }

      const strategies = await session.resolveStrategiesByElementId(decision.elementId, state);
      if (decision.action === "click") {
        await session.click(strategies);
      }
      if (decision.action === "type") {
        const raw = decision.value ?? "";
        const rendered = renderTemplate(raw, seeded);
        await session.type(strategies, rendered);
      }
      if (decision.action === "press") {
        await session.press(strategies, decision.value ?? "Enter");
      }
      if (decision.action === "extract") {
        const text = await session.extractText(strategies);
        const outputField = goalSpec.outputSchema[0]?.name ?? "result";
        outputs[outputField] = text;
      }

      recordedSteps.push({
        id: `step_${recordedSteps.length + 1}`,
        description: decision.reason,
        action: decision.action,
        target: {
          semanticName: state.elements.find((e) => e.id === decision.elementId)?.name ?? decision.elementId,
          selectors: strategies
        },
        valueTemplate: decision.action === "type" ? (decision.value ?? "") : undefined,
        outputKey: decision.action === "extract" ? goalSpec.outputSchema[0]?.name : undefined,
        onError: {
          knownOutcomes: [
            { conditionText: "Record not found", outcomeCode: "MEMBER_NOT_FOUND", message: "No member exists" },
            { conditionText: "Permission denied", outcomeCode: "PERMISSION_DENIED", message: "Operator lacks rights" }
          ],
          recoverable: [{ conditionText: "Loading...", action: "retry_wait", maxAttempts: 3 }]
        }
      });

      await session.wait(200);
    }

    logger.writeSummary({ disposition: "failure", error: "Max steps exceeded" });
    return {
      artifact: toArtifact({ runId, goalSpec, modelName: params.planner.modelName, steps: recordedSteps }),
      result: {
        runId,
        disposition: "failure",
        outputs,
        error: { code: "MAX_STEPS", message: "Discovery max steps exceeded" }
      }
    };
  } catch (error) {
    const screenshotPath = join(logger.runDir, "failure.png");
    try {
      await session.screenshot(screenshotPath);
    } catch {
      // ignore screenshot errors
    }

    logger.log({
      ts: new Date().toISOString(),
      level: "error",
      event: "discovery_error",
      runId,
      detail: { message: String(error) }
    });

    logger.writeSummary({ disposition: "failure", error: String(error) });
    return {
      artifact: toArtifact({ runId, goalSpec, modelName: params.planner.modelName, steps: recordedSteps }),
      result: {
        runId,
        disposition: "failure",
        outputs,
        error: { code: "UNHANDLED", message: String(error) }
      }
    };
  } finally {
    await session.close();
  }
}
