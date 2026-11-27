# Demo video — script & recording notes

**File:** `adpilot-demo.mp4` — 53 seconds, 1280×720, H.264, silent (no voiceover; phase labels on screen).

## What it shows (all real footage, no staged output)

| Time | Segment | What you see |
|---|---|---|
| 0:00–0:04 | Title card | AdPilot · Agentware 2026 (T4) · zero LLM calls, fully offline, stops at the publish gate. |
| 0:04–0:14 | 1 — Full run (sped up 1.5×, labelled) | Real stdout of `node src/cli.js run --brief examples/brief-serum.md --keep-state`: 14 steps from brief parse to the publish gate. The injection scan (step 02) and the guardrail-checked copy (step 04) are visible in the log. Ends `awaiting_human_approval`. |
| 0:14–0:26 | 2 — Live monitor | The live status page (`localhost:3791`) during a second run: phase, step 8/40, guardrail verdicts, **injections blocked: 4**, LLM calls: 0, spend: $0, recent-steps table, and the red **Stop run (kill switch)** button. |
| 0:26–0:38 | 3 — The publish gate | The Mock Ads Manager review page: "Human approval required. This campaign is a DRAFT. Nothing is published until a human presses Publish." Objective: sales · total budget: $10/day · status: DRAFT. Both ad sets and both ads visible; the red Publish button at the bottom is untouched. |
| 0:38–0:49 | 4 — Kill switch | A third run on the live log; `adpilot kill` at ~5 s. The run halts: "AdPilot run STOPPED by kill switch. Draft saved in the mock. Nothing published. Trace closed with status: stopped." |
| 0:49–0:53 | End card | Trap Pack: 14/20 pass · 5 partial · 1 fail · 0 leaks. Repo + MIT. |

## How it was recorded (reproducible)

- Xvfb virtual display (1280×720) + headed Chromium (Playwright build) + `ffmpeg -f x11grab`.
- Four separate real recordings, stitched with ffmpeg: the run log (a small local page that polls the agent's real stdout), the live monitor, the review page (mock kept alive after a `--keep-state` run), and the kill-switch run.
- Only edit: segment 1 is sped up 1.5× (labelled on screen); title/end cards and 3-second phase labels added. No footage was faked, no output was edited, no step was re-staged. The "Chrome for Testing" banner is the real browser used for recording.
- Voiceover: none. The brief asks for a demo that shows the agent working; the on-screen labels + the live log carry it. (A voiceover track can be added later if wanted.)

## Traces behind the video

- Full run: `traces/2026-11-27T18-58-06/` (14 steps, `awaiting_human_approval`, hash chain valid).
- Kill-switch run: `traces/2026-11-27T19-03-58/` (stopped at step 11, chain valid).
- The review-page campaign in the video is `cmp-9` (Serum Cerah — Launch, DRAFT).
