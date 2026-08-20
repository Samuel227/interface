import { mkdirSync, appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { EventRecord } from "../core/types.js";
import { redactRecord } from "./redaction.js";

export class EvidenceLogger {
  readonly runDir: string;
  readonly eventFile: string;

  constructor(baseEvidenceDir: string, runId: string) {
    this.runDir = join(baseEvidenceDir, runId);
    mkdirSync(this.runDir, { recursive: true });
    this.eventFile = join(this.runDir, "events.jsonl");
    writeFileSync(this.eventFile, "");
  }

  log(record: EventRecord): void {
    const safe = {
      ...record,
      detail: redactRecord(record.detail)
    };
    appendFileSync(this.eventFile, `${JSON.stringify(safe)}\n`);
  }

  writeSummary(summary: Record<string, unknown>): void {
    writeFileSync(join(this.runDir, "summary.json"), JSON.stringify(redactRecord(summary), null, 2));
  }
}
