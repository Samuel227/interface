const SENSITIVE_KEYS = [/password/i, /token/i, /secret/i, /ssn/i, /email/i, /member/i];

function maybeMaskValue(value: unknown): unknown {
  if (typeof value === "string") {
    if (value.length > 5) {
      return `${value.slice(0, 2)}***${value.slice(-2)}`;
    }
    return "***";
  }
  return value;
}

export function redactRecord(input: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    const sensitive = SENSITIVE_KEYS.some((pattern) => pattern.test(key));
    copy[key] = sensitive ? maybeMaskValue(value) : value;
  }
  return copy;
}
