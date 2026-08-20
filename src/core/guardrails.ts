import type { ActionType, RiskLevel } from "./types.js";

const RISKY_HINTS = ["submit", "confirm", "delete", "transfer", "close account", "wire"];

export interface GuardrailConfig {
  allowedDomains: string[];
  allowedActions: ActionType[];
  riskyActionPolicy: "block" | "human_approval";
}

export function enforceDomainAllowlist(url: string, allowedDomains: string[]): void {
  const host = new URL(url).hostname;
  const ok = allowedDomains.some((domain) => host === domain || host.endsWith(`.${domain}`));
  if (!ok) {
    throw new Error(`Domain not allowlisted: ${host}`);
  }
}

export function riskLevelOf(action: ActionType, label?: string): RiskLevel {
  if (action !== "click" && action !== "press") {
    return "safe";
  }
  const lower = (label ?? "").toLowerCase();
  if (RISKY_HINTS.some((hint) => lower.includes(hint))) {
    return "risky";
  }
  return "safe";
}

export function enforceActionAllowed(action: ActionType, config: GuardrailConfig): void {
  if (!config.allowedActions.includes(action)) {
    throw new Error(`Action not allowed by policy: ${action}`);
  }
}
