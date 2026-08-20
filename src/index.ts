import "dotenv/config";
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { Command } from "commander";
import { runDiscovery } from "./agent/discovery.js";
import { runReplay } from "./replay/runner.js";
import { OpenAIPlanner, HeuristicPlanner } from "./llm/planner.js";
import { InterventionBroker } from "./escalation/handoff.js";
import type { GoalSpec } from "./core/types.js";

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function pickPlanner() {
  const apiKey = process.env.OPENAI_API_KEY;
  const model = process.env.OPENAI_MODEL ?? "gpt-4.1-mini";
  const baseUrl = process.env.OPENAI_BASE_URL;
  if (apiKey) {
    return new OpenAIPlanner({ apiKey, modelName: model, baseUrl });
  }
  return new HeuristicPlanner();
}

function latestRunDir(base: string): string | null {
  if (!existsSync(base)) return null;
  const children = readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith("discovery-") || d.name.startsWith("replay-"))
    .map((d) => d.name)
    .sort();
  if (children.length === 0) return null;
  return join(base, children[children.length - 1]);
}

async function main() {
  const program = new Command();

  program
    .name("interface-ai")
    .description("Computer-use automation take-home project")
    .version("0.1.0");

  program
    .command("discover")
    .requiredOption("--goal-file <path>")
    .requiredOption("--save-artifact <path>")
    .option("--evidence-dir <path>", "evidence base directory", "evidence")
    .option("--headful", "run browser in headed mode", false)
    .action(async (opts) => {
      mkdirSync(opts.evidenceDir, { recursive: true });
      const goal = loadJson<GoalSpec>(opts.goalFile);
      const planner = pickPlanner();
      const result = await runDiscovery({
        goalSpec: goal,
        planner,
        evidenceDir: opts.evidenceDir,
        saveArtifactPath: opts.saveArtifact,
        headless: !opts.headful
      });

      process.stdout.write(`${JSON.stringify(result.result, null, 2)}\n`);
      process.stdout.write(`artifact: ${opts.saveArtifact}\n`);
    });

  program
    .command("replay")
    .requiredOption("--artifact <path>")
    .requiredOption("--inputs <json>")
    .option("--evidence-dir <path>", "evidence base directory", "evidence")
    .option("--headful", "run browser in headed mode", false)
    .option("--auto-human", "simulate operator approval on escalation", false)
    .action(async (opts) => {
      mkdirSync(opts.evidenceDir, { recursive: true });
      const inputs = JSON.parse(opts.inputs) as Record<string, string | number | boolean>;
      const result = await runReplay({
        artifactPath: opts.artifact,
        inputs,
        evidenceDir: opts.evidenceDir,
        headless: !opts.headful,
        autoHuman: opts.autoHuman
      });
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    });

  program
    .command("operator")
    .requiredOption("--run-id <id>")
    .requiredOption("--operator <name>")
    .requiredOption("--notes <text>")
    .option("--actions <csv>", "comma separated actions", "Reviewed state,Performed manual correction,Resumed")
    .option("--evidence-dir <path>", "evidence base directory", "evidence")
    .action((opts) => {
      const broker = new InterventionBroker(join(opts.evidenceDir, "interventions"));
      const path = broker.writeResume(opts.runId, {
        resumed: true,
        operator: opts.operator,
        notes: opts.notes,
        actions: String(opts.actions)
          .split(",")
          .map((x) => x.trim())
      });
      process.stdout.write(`resume written: ${path}\n`);
    });

  program
    .command("prep-evidence")
    .description("Copy latest generated runs into stable evidence folders")
    .option("--source <path>", "source evidence base", "evidence")
    .action((opts) => {
      mkdirSync("evidence/demo", { recursive: true });
      const latest = latestRunDir(opts.source);
      if (!latest) {
        process.stdout.write("No run directories found. Execute discover/replay first.\n");
        return;
      }
      const summary = loadJson<Record<string, unknown>>(join(latest, "summary.json"));
      writeFileSync(join("evidence/demo", `${basename(latest)}.summary.json`), JSON.stringify(summary, null, 2));
      process.stdout.write(`Saved ${basename(latest)} summary into evidence/demo\n`);
    });

  await program.parseAsync(process.argv);
}

main().catch((error) => {
  process.stderr.write(`${String(error)}\n`);
  process.exit(1);
});
