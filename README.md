# interface.ai Take-Home: Computer-Use Automation

This repository implements a focused end-to-end vertical slice of a computer-use backend:

1. LLM-driven discovery run against a live UI surface.
2. Typed, versioned capability artifact output.
3. Deterministic replay with structured outcomes and runtime error handling.
4. Human-in-the-loop escalation and resume seam.
5. Safety guardrails and redacted evidence logging.

## Stack

- Node.js + TypeScript
- Playwright for UI control
- Express local legacy-style sample target app
- OpenAI-compatible planner (or deterministic heuristic fallback)

## Setup

1. Install dependencies:

```bash
npm install
```

2. Install browser runtime:

```bash
npx playwright install chromium
```

3. Configure environment:

```bash
cp .env.example .env
```

- If `OPENAI_API_KEY` is set, discovery uses a live LLM planner.
- If omitted, discovery uses a deterministic heuristic planner so the project still runs offline.

## Run the sample target app

```bash
npm run app
```

This starts a local proxy app at `http://localhost:4010` with runtime outcomes:
- `memberId=12345`: success path
- `memberId=00000`: business outcome (`Record not found`)
- `memberId=99999`: business outcome (`Permission denied`)
- `memberId=timeout`: transient slow page

## Demo path (exact commands)

In a second terminal, run a discovery goal:

```bash
npm run discover -- --goal-file goals/member-balance.json --save-artifact artifacts/member-balance.capability.json --evidence-dir evidence/discovery-live
```

Replay successful path:

```bash
npm run replay -- --artifact artifacts/member-balance.capability.json --inputs '{"memberId":"12345"}' --evidence-dir evidence/replay-success
```

Replay expected business-outcome path:

```bash
npm run replay -- --artifact artifacts/member-balance.capability.json --inputs '{"memberId":"00000"}' --evidence-dir evidence/replay-notfound
```

## Human escalation flow

If replay returns `needs_human`, approve/resume on the same run ID:

```bash
npm run operator -- --run-id <RUN_ID> --operator "ops-analyst-1" --notes "dismissed unexpected modal and resumed" --evidence-dir evidence/replay-success
```

The replay engine reads `evidence/.../interventions/<RUN_ID>.resume.json` and resumes.

## Project layout

- `src/agent/discovery.ts`: observe-decide-act loop and artifact emission
- `src/replay/runner.ts`: deterministic replay and result taxonomy
- `src/core/types.ts`: typed capability and result contracts
- `src/core/guardrails.ts`: allowlist + risky action policy
- `src/escalation/handoff.ts`: pause/cede/resume model
- `samples/legacy-app.ts`: local legacy-style target app
- `goals/member-balance.json`: discovery goal spec
- `artifacts/`: generated capabilities
- `evidence/`: run logs, summaries, screenshots, intervention files

## Run without live services

No external services are required for local execution if `OPENAI_API_KEY` is unset.

## Notes

- Artifacts and logs redact sensitive fields by key heuristics.
- Replay distinguishes `success`, `business_outcome`, `failure`, and `needs_human`.
