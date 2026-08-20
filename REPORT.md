# 1. Architecture

I implemented a single-process TypeScript service with explicit seams between:

- Surface adapter (`WebSurfaceSession`) for observation and actions.
- Discovery planner loop (`runDiscovery`) for LLM-in-the-loop control.
- Capability artifact contract (`CapabilityArtifact`) as the durable, typed interface.
- Deterministic replay engine (`runReplay`) for production invocation.
- Guardrails (`allowlist`, `allowedActions`, risky-action policy).
- Human intervention broker (`InterventionBroker`) for pause/cede/resume.
- Evidence logger for structured JSONL telemetry and run summaries.

Trade-off: one process keeps implementation small and debuggable for the take-home, while module boundaries are chosen so each seam can be extracted into independent services later.

# 2. Artifact schema

The schema centers on an agent-invocable capability, not a transcript. Each artifact includes:

- Identity/version: `id`, `version`, `createdAt`.
- Target envelope: `appKey`, `baseUrlPattern`, `entryPath`, `allowedDomains`.
- Contract: typed `inputs`, typed `outputs`, and `successCheckpoint`.
- Safety policy: allowed action types and risky-action policy.
- Ordered steps: action, robust locator strategies, value template, optional output key.
- Runtime handling metadata: per-step known business outcomes and recoverable rules.
- Metadata: original goal, model, and app variant.

Why: this shape lets a calling agent discover capabilities by contract, invoke with typed args, and reason about outcomes. It also keeps replay deterministic and reviewable by a human operator.

# 3. Determinism & error handling

Replay never invokes the LLM. It executes recorded steps in order, with selector fallback ordered by confidence.

Determinism controls:

- Frozen step list with explicit action type.
- Selector strategy list persisted per target control.
- Template interpolation only for declared input values.
- Success checkpoint assertion at end (`url_contains` or `text_visible`).

Error taxonomy:

- `business_outcome`: expected domain condition (e.g., `MEMBER_NOT_FOUND`).
- `recoverable`: known transient condition with bounded retry/wait.
- `failure`: unrecoverable errors (locator miss, checkpoint failure, policy block).
- `needs_human`: deliberate escalation and pause.

Each result includes run ID and structured error context for debugging.

# 4. Heterogeneity & multi-tenant

Surface abstraction: the artifact stores semantic step intent + target strategies; it does not depend on a specific Playwright API call shape. `LocatorStrategy.kind` is extensible (`role_name`, `label`, `css`, `text`, `xpath` today). For desktop/accessibility surfaces, the same `RecordedStep` contract can map to accessibility-node locators and OS actions behind another surface adapter.

Multi-tenant reuse model:

- `appKey` identifies vendor product family.
- `appVariant` tracks config/version flavor.
- `baseUrlPattern` and templates keep environment-specific values outside step logic.
- Artifact inheritance (next step): define base artifact by `appKey`, then overlay per-tenant selector overrides and route patterns.
- Drift detection (next step): replay telemetry can score selector fallback frequency and checkpoint misses by variant, triggering review.

# 5. Escalation & handoff

Stuck/risk detection comes from three conditions:

- Planner explicit `escalate` during discovery.
- Risky step requiring approval (`human_approval` policy).
- Replay unrecoverable state where automation cannot continue safely.

Handoff seam:

- Engine writes `<runId>.request.json` with reason, step, state summary, and screenshot.
- Automation pauses and cedes control.
- Operator writes `<runId>.resume.json` (via CLI in this project).
- Engine resumes same run/session context and records `human_resumed` evidence.

This is a minimal but real control-transfer model. A full operator console can bind to the same request/resume protocol.

# 6. Safety

Guardrails implemented:

- Domain allowlist enforcement before navigation.
- Action allowlist enforcement per step/action type.
- Risk classification for potentially irreversible actions (`submit`, `confirm`, etc.).
- Policy decision for risky actions (`block` or `human_approval`).
- Redaction on persisted logs and summaries for sensitive key patterns.

Limits:

- Redaction is heuristic key-based and can be strengthened with schema-driven field-level and content-classifier redaction.
- Current risky-action classifier is lexical and should evolve to capability-level policy tags.

# 7. Cuts

Deliberate cuts for time:

- No production queueing or distributed orchestration.
- No real-time co-browsing UI (request/resume seam implemented instead).
- No desktop adapter implementation (schema and surface seam designed for it).
- No artifact approval workflow or confidence scoring.
- Limited extraction sophistication (single-field extraction in demo path).

Next steps with more time:

1. Artifact inheritance + tenant override layers.
2. Stability metrics across repeated replays.
3. Richer extraction and typed validation for outputs.
4. Operator console + live session streaming.
5. Optional bounded one-step LLM recovery under strict policy.
