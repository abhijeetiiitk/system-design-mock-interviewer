# System Design Mock Interviewer

A local-first, AI-assisted mock system design interview. You talk, write and draw; a strict "bar-raiser" judge scores each phase 1–4 and tells you **why** each critique matters and **exactly** what to say or draw instead.

- Voice → per-phase editable transcripts (Web Speech API, or OpenAI Whisper)
- Scratchpad (Markdown) for phases 1–2, [Excalidraw](https://github.com/excalidraw/excalidraw) whiteboard for phases 3–5
- Whiteboard auto-snapshotted (PNG + components/connections summary + scene JSON) at the end of phases 3, 4, 5
- Optional active interviewer: a mid-phase probing question that never gives the answer
- Multimodal judge (Anthropic Claude, forced tool call → validated JSON) with Senior (L5) / Staff (L6) calibration
- Scorecard dashboard, per-phase tabs, model answers, Markdown + PDF export
- Everything persists in the browser (IndexedDB / localStorage); refresh and resume

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
```

Open **Settings** and paste your Anthropic key (and an OpenAI key if you pick Whisper). Keys live only in your browser's `localStorage` and are sent per request through the dev-server proxy (`/api/anthropic`, `/api/openai` in `vite.config.ts`), which also removes the browser `Origin` header so Anthropic accepts the call. Nothing is written to disk or this repo. Use Chrome or Edge for the best Web Speech support.

Other scripts: `npm test` (Vitest), `npm run typecheck`, `npm run build`, `npm run preview` (the proxy works in preview too).

## The 45 minutes

| # | Phase | Min | Surface |
|---|---|---|---|
| 1 | Requirements & Estimation | 5 | Scratchpad |
| 2 | Core Entities & Interface | 5 | Scratchpad |
| 3 | High-Level Design | 15 | Whiteboard |
| 4 | Data Flow | 8 | Whiteboard |
| 5 | Deep Dive & Bottlenecks | 12 | Whiteboard |

At 0:00 you get a 15 s grace warning (`+2 min` or `Advance now`), then the next phase starts automatically. **Guided mode** shows the functional requirements and scale up front (like a guided practice); leave it off to derive them yourself. The judge is told which you used.

## Voice controls

Record / Stop, Mute, optional push-to-talk (hold the `` ` `` key or the button), live level meter, every transcript segment editable or deletable, and a typed-note box. Reloading never silently runs the clock; a resumed session starts paused.

## How it maps to the PRD milestones

1. **Core UI + state machine**: `src/state/session.ts` (reducer, timer, grace), `Setup`, `Briefing`, `Interview`, `Scratchpad`, `Whiteboard`, persistence in `src/lib/storage.ts`.
2. **Voice + multimodal capture**: `src/hooks/useTranscriber.ts` (Web Speech + chunked Whisper), `MicPanel`, `TranscriptPanel`, `src/lib/snapshot.ts` + `src/lib/scene.ts`.
3. **Judge + scorecard**: `src/lib/prompts.ts` (judge/interviewer prompts + tool schemas), `src/lib/ai.ts`, `src/lib/evaluation.ts` (zod validation/normalisation), `Results`, `src/lib/report.ts`.

## Design notes

- **Structured output**: the judge is forced to call `submit_evaluation` (tool use); the result is validated with zod, scores are clamped to 1–4, and missing phases are filled with an explicit placeholder, so a slightly-off response degrades gracefully instead of crashing the dashboard.
- **Honest scoring**: phases with no transcript/scratchpad evidence score 1 by instruction; positives must cite evidence.
- **Diagram ground truth**: arrows bound to shapes are resolved to labelled `A -> B` connections and sent alongside the PNG, so the judge can spot orphans and one-way arrows.
- **Clock**: ticks are wall-clock based, so a throttled background tab cannot make the timer lie.
- **Models**: defaults are `claude-sonnet-4-6` / `claude-opus-4-6`; any vision + tool-use model id works (Settings).
- Problem statements are original text written for this tool, not copied from any course.
