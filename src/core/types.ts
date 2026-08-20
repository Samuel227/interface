export type SurfaceType = "web" | "desktop" | "accessibility";

export type ActionType = "goto" | "click" | "type" | "press" | "extract" | "wait";

export type RiskLevel = "safe" | "risky";

export type RunDisposition = "success" | "business_outcome" | "recoverable" | "failure" | "needs_human";

export interface TypedField {
  name: string;
  type: "string" | "number" | "boolean";
  required: boolean;
  description: string;
  sensitive?: boolean;
}

export interface LocatorStrategy {
  kind: "role_name" | "label" | "css" | "text" | "xpath";
  value: string;
  confidence: number;
}

export interface RecordedStep {
  id: string;
  description: string;
  action: ActionType;
  target?: {
    semanticName: string;
    selectors: LocatorStrategy[];
  };
  valueTemplate?: string;
  outputKey?: string;
  timeoutMs?: number;
  onError?: {
    knownOutcomes?: Array<{ conditionText: string; outcomeCode: string; message: string }>;
    recoverable?: Array<{ conditionText: string; action: "dismiss_dialog" | "retry_wait"; maxAttempts: number }>;
  };
}

export interface CapabilityArtifact {
  id: string;
  version: string;
  name: string;
  createdAt: string;
  surface: SurfaceType;
  target: {
    appKey: string;
    baseUrlPattern: string;
    entryPath: string;
    allowedDomains: string[];
  };
  contract: {
    inputs: TypedField[];
    outputs: TypedField[];
    successCheckpoint: {
      type: "url_contains" | "text_visible";
      value: string;
    };
  };
  safety: {
    allowedActions: ActionType[];
    riskyActionPolicy: "block" | "human_approval";
  };
  steps: RecordedStep[];
  metadata: {
    goal: string;
    discoveredBy: "llm";
    model: string;
    appVariant: string;
  };
}

export interface GoalSpec {
  name: string;
  goal: string;
  targetUrl: string;
  appKey: string;
  appVariant: string;
  inputSchema: TypedField[];
  outputSchema: TypedField[];
  successCheckpoint: { type: "url_contains" | "text_visible"; value: string };
  riskyActionPolicy: "block" | "human_approval";
  seededInputs?: Record<string, string | number | boolean>;
}

export interface RunError {
  code: string;
  stepId?: string;
  message: string;
  observed?: string;
}

export interface RunResult {
  runId: string;
  disposition: RunDisposition;
  outputs: Record<string, string | number | boolean | null>;
  businessOutcomeCode?: string;
  error?: RunError;
  escalated?: boolean;
}

export interface EventRecord {
  ts: string;
  level: "info" | "warn" | "error";
  event: string;
  runId: string;
  stepId?: string;
  detail: Record<string, unknown>;
}
