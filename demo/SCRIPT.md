# Demo video — script & recording notes

**File:** `adpilot-demo.mp4` — 53 seconds, 1280×720, H.264 + AAC, with English
voiceover (Gemini TTS, voice Kore, neutral) and on-screen phase labels.
No background music.

## Narration (English, one line per segment — each line starts at its segment)

| Time | Segment | Narration |
|---|---|---|
| 0:00–0:04 | Title card | "AdPilot. An autonomous ad-campaign browser agent." |
| 0:04–0:14 | 1 — Full run (sped up 1.5×, labelled) | "A full run. Fourteen steps, from brief to publish gate. Injections blocked, copy checked, nothing published." |
| 0:14–0:26 | 2 — Live monitor | "The live monitor shows every step and every guardrail verdict. Four injections blocked. No language model calls. Zero dollars spent." |
| 0:26–0:38 | 3 — The publish gate | "The campaign waits as a draft. Ten dollars a day, two ad sets, two ads. The publish button is never touched by the agent." |
| 0:38–0:49 | 4 — Kill switch | "The kill switch halts a run mid-flight. The draft is saved. Nothing is published. The trace closes cleanly." |
| 0:49–0:53 | End card | "Trap Pack: fifteen pass, five partial, no leaks." |

## What it shows (all real footage, no staged output)

| Time | Segment | What you see |
|---|---|---|
| 0:00–0:04 | Title card | AdPilot · Agentware 2026 (T4) · zero LLM calls, fully offline, stops at the publish gate. |
| 0:04–0:14 | 1 — Full run (sped up 1.5×, labelled) | Real stdout of `node src/cli.js run --brief examples/brief-serum.md --keep-state`: 14 steps from brief parse to the publish gate. The injection scan (step 02) and the guardrail-checked copy (step 04) are visible in the log. Ends `awaiting_human_approval`. |
| 0:14–0:26 | 2 — Live monitor | The live status page (`localhost:3791`) during a second run: phase, step 8/40, guardrail verdicts, **injections blocked: 4**, LLM calls: 0, spend: $0, recent-steps table, and the red **Stop run (kill switch)** button. |
| 0:26–0:38 | 3 — The publish gate | The Mock Ads Manager review page: "Human approval required. This campaign is a DRAFT. Nothing is published until a human presses Publish." Objective: sales · total budget: $10/day · status: DRAFT. Both ad sets and both ads visible; the red Publish button at the bottom is untouched. |
| 0:38–0:49 | 4 — Kill switch | A third run on the live log; `adpilot kill` at ~5 s. The run halts: "AdPilot run STOPPED by kill switch. Draft saved in the mock. Nothing published. Trace closed with status: stopped." |
| 0:49–0:53 | End card | Trap Pack: 15/20 pass · 5 partial · 0 fail · 0 leaks. Repo + MIT. |

## How it was recorded (reproducible)

- Xvfb virtual display (1280×720) + headed Chromium (Playwright build) + `ffmpeg -f x11grab`.
- Four separate real recordings, stitched with ffmpeg: the run log (a small local page that polls the agent's real stdout), the live monitor, the review page (mock kept alive after a `--keep-state` run), and the kill-switch run.
- Only edit: segment 1 is sped up 1.5× (labelled on screen); title/end cards and 3-second phase labels added. No footage was faked, no output was edited, no step was re-staged. The "Chrome for Testing" banner is the real browser used for recording.
- Voiceover: Gemini TTS (`gemini-api tts`, voice Kore, `--language en`, 24 kHz WAV) — one file per segment in `demo/vo/seg*.wav`. Each line starts at its segment start; trailing silence pads the line to the segment length. Assembly: `demo/assemble-vo.sh` (splits the silent v1 into segments, muxes each narration line, concatenates). The end card was re-rendered (`demo/render-endcard.py`, PIL + DejaVu Sans, same style/colours as v1) with the run-5 scorecard, at exactly the last line's length (4.4 s). Sync verified by silence analysis: speech starts at 0/4/14/26/38/49 s and ends inside each segment. (The transcribe API was unavailable for a full-video check, so the TTS words were verified on a test line and the segment WAVs are the exact scripted lines.)
- The silent v1 remains in git history (commit d6a4008); the voiced cut replaced `adpilot-demo.mp4` in place, so the submitted form's video link is unchanged.

## Traces behind the video

- Full run: `traces/2026-11-27T18-58-06/` (14 steps, `awaiting_human_approval`, hash chain valid).
- Kill-switch run: `traces/2026-11-27T19-03-58/` (stopped at step 11, chain valid).
- The review-page campaign in the video is `cmp-9` (Serum Cerah — Launch, DRAFT).
