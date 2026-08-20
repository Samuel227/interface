import { z } from "zod";

const typedFieldSchema = z.object({
  name: z.string(),
  type: z.enum(["string", "number", "boolean"]),
  required: z.boolean(),
  description: z.string(),
  sensitive: z.boolean().optional()
});

const locatorSchema = z.object({
  kind: z.enum(["role_name", "label", "css", "text", "xpath"]),
  value: z.string(),
  confidence: z.number().min(0).max(1)
});

const stepSchema = z.object({
  id: z.string(),
  description: z.string(),
  action: z.enum(["goto", "click", "type", "press", "extract", "wait"]),
  target: z
    .object({
      semanticName: z.string(),
      selectors: z.array(locatorSchema).min(1)
    })
    .optional(),
  valueTemplate: z.string().optional(),
  outputKey: z.string().optional(),
  timeoutMs: z.number().optional(),
  onError: z
    .object({
      knownOutcomes: z
        .array(z.object({ conditionText: z.string(), outcomeCode: z.string(), message: z.string() }))
        .optional(),
      recoverable: z
        .array(
          z.object({
            conditionText: z.string(),
            action: z.enum(["dismiss_dialog", "retry_wait"]),
            maxAttempts: z.number().int().positive()
          })
        )
        .optional()
    })
    .optional()
});

export const capabilityArtifactSchema = z.object({
  id: z.string(),
  version: z.string(),
  name: z.string(),
  createdAt: z.string(),
  surface: z.enum(["web", "desktop", "accessibility"]),
  target: z.object({
    appKey: z.string(),
    baseUrlPattern: z.string(),
    entryPath: z.string(),
    allowedDomains: z.array(z.string()).min(1)
  }),
  contract: z.object({
    inputs: z.array(typedFieldSchema),
    outputs: z.array(typedFieldSchema),
    successCheckpoint: z.object({
      type: z.enum(["url_contains", "text_visible"]),
      value: z.string()
    })
  }),
  safety: z.object({
    allowedActions: z.array(z.enum(["goto", "click", "type", "press", "extract", "wait"])).min(1),
    riskyActionPolicy: z.enum(["block", "human_approval"])
  }),
  steps: z.array(stepSchema).min(1),
  metadata: z.object({
    goal: z.string(),
    discoveredBy: z.literal("llm"),
    model: z.string(),
    appVariant: z.string()
  })
});

export const goalSpecSchema = z.object({
  name: z.string(),
  goal: z.string(),
  targetUrl: z.string().url(),
  appKey: z.string(),
  appVariant: z.string(),
  inputSchema: z.array(typedFieldSchema),
  outputSchema: z.array(typedFieldSchema),
  successCheckpoint: z.object({ type: z.enum(["url_contains", "text_visible"]), value: z.string() }),
  riskyActionPolicy: z.enum(["block", "human_approval"]),
  seededInputs: z.record(z.union([z.string(), z.number(), z.boolean()])).optional()
});
