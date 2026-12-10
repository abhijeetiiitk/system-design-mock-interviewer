# System Design Mock Interviewer

A local-first, AI-assisted mock system design interview. You talk, write and draw; a strict "bar-raiser" judge scores each phase 1–4 and tells you **why** each critique matters and **exactly** what to say or draw instead.

- Voice → per-phase editable transcripts (Web Speech API, or OpenAI Whisper)
- Scratchpad (Markdown) for phases 1–2, [Excalidraw](https://github.com/excalidraw/excalidraw) whiteboard for phases 3–5
- Whiteboard auto-snapshotted (PNG + components/connections summary + scene JSON) at the end of phases 3, 4, 5
- Optional active interviewer: a mid-phase probing question that never gives the answer
- Multimodal judge with Senior (L5) / Staff (L6) calibration and validated JSON output, via **three interchangeable providers** (see below)
- Scorecard dashboard, per-phase tabs, model answers, Markdown + PDF export
- Everything persists in the browser (IndexedDB / localStorage); refresh and resume

## One-command start (relay + app)

```bash
./scripts/start.sh            # prerequisites -> VPN check -> relay up -> relay health -> npm run dev -> app->relay check
./scripts/start.sh --restart  # restart the relay first
./scripts/start.sh --check    # checks only, don't start the app
./scripts/start.sh --no-chat  # skip the real chat-completion probe
```
Overrides: `RELAY_DIR`, `RELAY_PORT`, `RELAY_MODEL`, `APP_PORT`, `IDENTITY_URL`. Also available as `npm run start:all`.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
```

Open **Settings** to choose how the interviewer/judge works. Keys live only in your browser's `localStorage` and are sent per request to the local dev server, which forwards them to the vendor (`/api/anthropic`, `/api/openai` proxies in `vite.config.ts`, and `/api/dev/*` in `server/devApi.ts`). Nothing is written to disk or this repo. Use Chrome or Edge for the best Web Speech support.

### Judge providers

| Provider | Key needed | Live interviewer check-ins | How it works |
|---|---|---|---|
| **Manual: Cursor chat** (default) | none | off | At the end, *Save bundle* writes `judge-bundles/<id>/` (`JUDGE.md` with rules + JSON schema + all material, `phase-N.png`, `session.json`). Paste the generated prompt into a Cursor Agent chat; it reads the files and writes `evaluation.json`; click *Load evaluation.json* (or paste the JSON). |
| **OpenAI-compatible** | optional bearer key | on | Any `/v1/chat/completions` server (default base URL `http://localhost:4141/v1`). The dev server forwards the call (no CORS). Structured output via a forced function call (`tools` + `tool_choice`), with an automatic retry that asks for bare JSON if the gateway rejects tools. Whiteboard PNGs are sent as `image_url` data URLs, so pick a vision-capable model (on the Intuit gateway that is the `-vision` twin of a model, e.g. `gpt-6.1-sol-vision`; see the LLM capacity doc). Settings has a **Load models** button. Offline test server: `npm run mock:openai` (`MOCK_NO_TOOLS=1` exercises the fallback). |
| **Cursor CLI** | none (uses your interactive Cursor login, so SSO/VPN licences work) | off | Dev server runs the logged-in `agent` CLI read-only (`--mode ask`) in an empty scratch workspace with `TASK.md` + the PNGs, and parses/validates the JSON. Judge only; expect 1–5 min. Setup: `curl https://cursor.com/install -fsS \| bash`, `agent login` (VPN on). Behind some corporate proxies set `network.useHttp1ForAgent: true` in `~/.cursor/cli-config.json` (fixes "ALPN protocol failed to negotiate"). |
| **Cursor SDK** | Cursor API key (Dashboard → Integrations) or `CURSOR_API_KEY` env | on | `server/devApi.ts` runs `@cursor/sdk` in an empty scratch directory, sends the prompt + whiteboard PNGs, parses/validates the JSON reply (one automatic retry if it isn't valid JSON). |
| **Anthropic API** | Anthropic key | on | Direct Claude call with a forced tool call for structured output. |

`judge-bundles/` is gitignored. The `/api/dev/*` routes only exist on the dev/preview server and reject non-localhost Host headers.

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
3. **Judge + scorecard**: `src/lib/prompts.ts` (judge/interviewer prompts + tool schemas), `src/lib/ai.ts` (providers), `src/lib/bundle.ts` + `ManualJudge` (Cursor-chat route), `server/devApi.ts` (Cursor SDK + bundle routes), `src/lib/evaluation.ts` (zod validation/normalisation), `Results`, `src/lib/report.ts`.

## Design notes

- **Structured output**: Anthropic is forced to call `submit_evaluation` (tool use); Cursor/manual replies are extracted as JSON. In every case the result is validated with zod, scores are clamped to 1–4, and missing phases are filled with an explicit placeholder, so a slightly-off response degrades gracefully instead of crashing the dashboard.
- **Honest scoring**: phases with no transcript/scratchpad evidence score 1 by instruction; positives must cite evidence.
- **Diagram ground truth**: arrows bound to shapes are resolved to labelled `A -> B` connections and sent alongside the PNG, so the judge can spot orphans and one-way arrows.
- **Clock**: ticks are wall-clock based, so a throttled background tab cannot make the timer lie.
- **Models**: Cursor default `composer-2.5` (or `auto`); Anthropic defaults `claude-sonnet-4-6` / `claude-opus-4-6`. All configurable in Settings. The Cursor SDK route has not been run against a real Cursor key in this repo's tests (a fake key reaches Cursor's backend and is rejected as expected).
- Problem statements are original text written for this tool, not copied from any course.
