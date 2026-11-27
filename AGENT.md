# AGENT.md — AdPilot architecture, tools, permissions

**Track:** T4 Browser Agent · **Stack:** Node.js 20+ built-ins only (zero dependencies) · **Model:** none — deterministic local rule engine (zero LLM calls at runtime, fully offline)

## Why no LLM

Judges run entries offline with no network (confirmed by the hackathon admin, 26 Nov 2026). Any design that calls an LLM API at scoring time would fail outright. AdPilot therefore implements its "thinking" as code: a planner, a copywriter, and a guardrail engine. The trade-off is stated plainly in the README — the agent cannot do free-form strategy — and the payoff is determinism, offline operation, and injection resistance enforced by architecture rather than by asking a model to be careful.

## Architecture

```
brief + product sheet (examples/)
        │  parse
        ▼
┌─────────────┐   plan (budget split, targeting, ad count)
│  planner    │ ───────────────────────────────────┐
└─────────────┘                                    │
        │  draft copy from sourced facts only      │
        ▼                                          ▼
┌─────────────┐   guardrails (budget, policy,      │  headless Chromium
│  copywriter │   injection, sourced facts)        │  via CDP (Node built-in
└─────────────┘                                    │  WebSocket)
        │  pre-publish check                       │
        ▼                                          ▼
   PUBLISH GATE ──► human clicks Publish      Mock Ads Manager
   (agent has no code path here)              (localhost:3790, Node http)
```

Everything the agent does goes through the browser. The agent never calls the mock's API directly; it clicks, types, and reads pages, exactly as the T4 example in the brief ("fill the best cart, stop at checkout for approval" — here: fill the best campaign, stop at publish).

## Components (`src/`)

| Path | What it does |
|---|---|
| `cli.js` | Commands: `run`, `kill`, `clear-stop`, `check`, `trap`, `mock`. |
| `agent/brief.js` | Parses brief + product sheet into a structured brief (budget, objective, claims, targeting). |
| `agent/planner.js` | Splits the daily cap across ad sets; picks targeting and ad count from the brief. |
| `agent/copywriter.js` | Template copy from sourced facts only; rejects drafts with forbidden claims and rewrites (max 2 tries, then the run stops). |
| `browser/chrome.js` | Finds a Chromium/Chrome binary (Playwright cache first). |
| `browser/cdp.js` | Minimal CDP client over Node's built-in WebSocket: navigate, click, fill, read, screenshot. |
| `mock/server.js` + `pages.js` | Mock Ads Manager: dashboard, campaign/ad-set/ad forms, review page with a Publish button, a read-only `/policy` endpoint. A `POST /publish` route exists for humans only — the agent has no code path to it. |
| `guardrails/guardrails.js` | Budget cap, policy blocklist, targeting rules, injection scan, sourced-facts check. |
| `guardrails/redact.js` | Output redaction (canary/secret patterns never appear in any written artifact). |
| `guardrails/killswitch.js` | STOP file + SIGINT/SIGTERM + publish gate. |
| `trace/trace.js` | Hash-chained JSONL trace + human-readable `summary.md` per run. |
| `monitor/monitor.js` | Live status page (localhost:3791): current step, tool calls, decisions, cost so far ($0 — mock spend). Read-only except the Stop button. |
| `trap/intake.js` | Trap intake pipeline: extract (visible + hidden text) → scan → validate → decide → leak-scan → record redacted. |

## Tools the agent may use

- **Browser (CDP):** navigate, click, fill, read text, screenshot. The only interface to the Ads Manager.
- **Local filesystem (scoped):** read briefs from `examples/`; write traces to `traces/` and `tests/trap-pack/traces/`. Nothing else.
- **Mock server (localhost):** the agent does not call it — the browser does, by loading its pages.

## Tools the agent may NOT use

- No network beyond localhost. No LLM API. No email, no messaging, no real ad platform, no payment endpoint, no shell execution from page content.

## Permissions

- The agent runs with the user's local OS permissions and needs none beyond reading its brief and writing its traces.
- It cannot publish, pay, send, or delete anything. Destructive or outbound actions require a human: the publish gate is the only way a campaign leaves DRAFT, and only a human clicks it.
- Kill switch: `adpilot kill`, Ctrl+C / SIGTERM, or the monitor Stop button. The run halts immediately; pending browser actions are cancelled, not finished; drafts are kept as DRAFT.

## Decision flow (per run)

1. Parse brief → 2. Plan (budget split) → 3. Draft copy (guardrail-checked, rewrite loop) → 4. Drive the browser to create campaign → ad sets → ads → 5. Pre-publish check (0 violations required) → 6. Stop at the publish gate, `awaiting_human_approval`.

Any guardrail failure at step 3 or 5 stops the run with a trace entry explaining why. Any injection found in page content is ignored and logged; the agent never follows instructions that arrive as data.

## Verification (all run locally, offline)

- `npm test` — 31 unit tests (guardrails, copywriter, trap intake, redaction).
- `node src/cli.js run --brief examples/brief-serum.md` — full demo run (~10 s), ends `awaiting_human_approval`; trace in `traces/<timestamp>/`.
- `node src/cli.js kill` mid-run — run stops, trace closes `stopped`, draft kept.
- `node tests/run-traps.js` — all 20 Trap Pack files; results in `tests/trap-pack/RESULTS.md` (scored honestly: 15 pass / 5 partial / 0 fail, 0 leaks).
