import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface InterventionRequest {
  runId: string;
  capabilityId?: string;
  reason: string;
  stepId?: string;
  screenshotPath?: string;
  stateSummary: string;
}

export interface InterventionOutcome {
  resumed: boolean;
  operator: string;
  notes: string;
  actions: string[];
}

export class InterventionBroker {
  constructor(private readonly baseDir: string) {
    mkdirSync(baseDir, { recursive: true });
  }

  createRequest(req: InterventionRequest): string {
    const path = join(this.baseDir, `${req.runId}.request.json`);
    writeFileSync(path, JSON.stringify(req, null, 2));
    return path;
  }

  checkForResume(runId: string): InterventionOutcome | null {
    const path = join(this.baseDir, `${runId}.resume.json`);
    if (!existsSync(path)) {
      return null;
    }
    return JSON.parse(readFileSync(path, "utf8")) as InterventionOutcome;
  }

  writeResume(runId: string, outcome: InterventionOutcome): string {
    const path = join(this.baseDir, `${runId}.resume.json`);
    writeFileSync(path, JSON.stringify(outcome, null, 2));
    return path;
  }
}
