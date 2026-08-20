import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { CapabilityArtifact, RecordedStep, RunResult } from "../core/types.js";
import { capabilityArtifactSchema } from "../core/schema.js";
import { enforceActionAllowed, enforceDomainAllowlist, riskLevelOf } from "../core/guardrails.js";
import { EvidenceLogger } from "../utils/logger.js";
import { InterventionBroker } from "../escalation/handoff.js";
import { WebSurfaceSession } from "../surface/webSurface.js";

function interpolate(template: string | undefined, inputs: Record<string, string | number | boolean>): string {
  const raw = template ?? "";
  return raw.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key: string) => `${inputs[key] ?? ""}`);
}

function parseArtifact(path: string): CapabilityArtifact {
  const raw = JSON.parse(readFileSync(path, "utf8"));
  return capabilityArtifactSchema.parse(raw);
}

async function detectKnownOutcome(step: RecordedStep, bodyText: string): Promise<{ code: string; message: string } | null> {
  for (const entry of step.onError?.knownOutcomes ?? []) {
    if (bodyText.toLowerCase().includes(entry.conditionText.toLowerCase())) {
      return { code: entry.outcomeCode, message: entry.message };
    }
  }
  return null;
}

export async function runReplay(params: {
  artifactPath: string;
  inputs: Record<string, string | number | boolean>;
  evidenceDir: string;
  headless?: boolean;
  autoHuman?: boolean;
}): Promise<RunResult> {
  const artifact = parseArtifact(params.artifactPath);
  const runId = `replay-${randomUUID()}`;
  const logger = new EvidenceLogger(params.evidenceDir, runId);
  const intervention = new InterventionBroker(join(params.evidenceDir, "interventions"));
  const outputs: Record<string, string | number | boolean | null> = {};
  const session = new WebSurfaceSession();

  try {
    await session.start(params.headless ?? true);

    const entryUrl = `${artifact.target.baseUrlPattern}${artifact.target.entryPath}`;
    enforceDomainAllowlist(entryUrl, artifact.target.allowedDomains);
    await session.goto(entryUrl);

    logger.log({
      ts: new Date().toISOString(),
      level: "info",
      event: "replay_start",
      runId,
      detail: { artifactId: artifact.id }
    });

    for (const step of artifact.steps) {
      logger.log({
        ts: new Date().toISOString(),
        level: "info",
        event: "step_start",
        runId,
        stepId: step.id,
        detail: { action: step.action, description: step.description }
      });

      enforceActionAllowed(step.action, {
        allowedDomains: artifact.target.allowedDomains,
        allowedActions: artifact.safety.allowedActions,
        riskyActionPolicy: artifact.safety.riskyActionPolicy
      });

      if (riskLevelOf(step.action, step.description) === "risky" && artifact.safety.riskyActionPolicy === "human_approval") {
        const screenshotPath = join(logger.runDir, `${step.id}.png`);
        await session.screenshot(screenshotPath);
        const requestPath = intervention.createRequest({
          runId,
          capabilityId: artifact.id,
          reason: `Risky action requires human approval: ${step.description}`,
          stepId: step.id,
          screenshotPath,
          stateSummary: (await session.readState()).bodyText.slice(0, 500)
        });

        if (params.autoHuman) {
          intervention.writeResume(runId, {
            resumed: true,
            operator: "demo-operator",
            notes: "Approved risky step",
            actions: ["Reviewed screenshot", "Approved continuation"]
          });
        }

        const outcome = intervention.checkForResume(runId);
        if (!outcome?.resumed) {
          logger.writeSummary({ disposition: "needs_human", requestPath, stepId: step.id });
          return {
            runId,
            disposition: "needs_human",
            outputs,
            escalated: true,
            error: { code: "NEEDS_HUMAN", stepId: step.id, message: `Awaiting operator at ${requestPath}` }
          };
        }

        logger.log({
          ts: new Date().toISOString(),
          level: "info",
          event: "human_resumed",
          runId,
          stepId: step.id,
          detail: { operator: outcome.operator, notes: outcome.notes, actions: outcome.actions }
        });
      }

      if (step.action === "goto") {
        await session.goto(interpolate(step.valueTemplate, params.inputs));
      }
      if (step.action === "wait") {
        await session.wait(Number(interpolate(step.valueTemplate, params.inputs) || "300"));
      }
      if (step.action === "click" && step.target) {
        await session.click(step.target.selectors);
      }
      if (step.action === "type" && step.target) {
        await session.type(step.target.selectors, interpolate(step.valueTemplate, params.inputs));
      }
      if (step.action === "press" && step.target) {
        await session.press(step.target.selectors, interpolate(step.valueTemplate, params.inputs) || "Enter");
      }
      if (step.action === "extract" && step.target) {
        const extracted = await session.extractText(step.target.selectors);
        outputs[step.outputKey ?? "output"] = extracted;
      }

      const state = await session.readState();
      const knownOutcome = await detectKnownOutcome(step, state.bodyText);
      if (knownOutcome) {
        logger.writeSummary({ disposition: "business_outcome", knownOutcome, stepId: step.id, outputs });
        return {
          runId,
          disposition: "business_outcome",
          outputs,
          businessOutcomeCode: knownOutcome.code,
          error: { code: knownOutcome.code, stepId: step.id, message: knownOutcome.message }
        };
      }

      const recoverableRule = step.onError?.recoverable?.find((r) => state.bodyText.includes(r.conditionText));
      if (recoverableRule?.action === "retry_wait") {
        let recovered = false;
        for (let i = 0; i < recoverableRule.maxAttempts; i += 1) {
          await session.wait(500);
          const next = await session.readState();
          if (!next.bodyText.includes(recoverableRule.conditionText)) {
            recovered = true;
            break;
          }
        }
        if (!recovered) {
          logger.writeSummary({ disposition: "failure", error: "recoverable_exhausted", stepId: step.id });
          return {
            runId,
            disposition: "failure",
            outputs,
            error: {
              code: "RECOVERY_EXHAUSTED",
              stepId: step.id,
              message: `Condition persisted: ${recoverableRule.conditionText}`,
              observed: state.bodyText.slice(0, 300)
            }
          };
        }
      }
    }

    const final = await session.readState();
    const ok =
      artifact.contract.successCheckpoint.type === "url_contains"
        ? final.url.includes(artifact.contract.successCheckpoint.value)
        : final.bodyText.includes(artifact.contract.successCheckpoint.value);

    if (!ok) {
      const screenshotPath = join(logger.runDir, "checkpoint-failure.png");
      await session.screenshot(screenshotPath);
      logger.writeSummary({ disposition: "failure", error: "checkpoint_failed", url: final.url });
      return {
        runId,
        disposition: "failure",
        outputs,
        error: {
          code: "CHECKPOINT_FAILED",
          message: "Success checkpoint not satisfied",
          observed: final.url
        }
      };
    }

    logger.writeSummary({ disposition: "success", outputs });
    return { runId, disposition: "success", outputs };
  } catch (error) {
    const screenshotPath = join(logger.runDir, "replay-failure.png");
    try {
      await session.screenshot(screenshotPath);
    } catch {
      // ignore screenshot errors
    }
    logger.writeSummary({ disposition: "failure", error: String(error) });
    return {
      runId,
      disposition: "failure",
      outputs,
      error: { code: "UNHANDLED", message: String(error) }
    };
  } finally {
    await session.close();
  }
}
