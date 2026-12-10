export type Level = 'L5' | 'L6'
export type PhaseId = 1 | 2 | 3 | 4 | 5
export type Stage = 'setup' | 'briefing' | 'interview' | 'evaluating' | 'results'

export interface Problem {
  id: string
  title: string
  prompt: string
  /** Shown only in guided mode (HelloInterview-style), otherwise the candidate must derive them. */
  functionalRequirements: string[]
  scale: string[]
  /** Private hints for the interviewer/judge: what a strong answer should touch. */
  focusAreas: string[]
  difficulty: 'medium' | 'hard'
}

export interface PhaseConfig {
  id: PhaseId
  name: string
  short: string
  minutes: number
  canvas: boolean
  goal: string
  /** What the judge/interviewer looks for in this phase. */
  rubric: string[]
  scratchpadTemplates?: { label: string; text: string }[]
}

export interface TranscriptSegment {
  id: string
  phase: PhaseId
  text: string
  ts: number
  source: 'speech' | 'whisper' | 'manual'
}

export interface Snapshot {
  phase: PhaseId
  takenAt: number
  /** data:image/png;base64,... */
  png: string
  /** Structured summary of the diagram (components + connections). */
  sceneSummary: SceneSummary
  /** Raw Excalidraw elements JSON (stringified) so the diagram can be restored/exported. */
  sceneJson: string
}

export interface SceneSummary {
  components: { id: string; type: string; label: string }[]
  connections: { from: string; to: string; label?: string; bidirectional?: boolean }[]
  freeText: string[]
  counts: { elements: number; components: number; connections: number }
}

export interface CheckIn {
  id: string
  phase: PhaseId
  askedAt: number
  questions: string[]
  observations: string[]
}

export type TimerStatus = 'idle' | 'running' | 'paused'

export interface TimerState {
  status: TimerStatus
  /** Seconds left in the current phase (can go below 0 only transiently; grace tracked separately). */
  remaining: number
  /** Seconds left of the post-expiry grace period, or null when not in grace. */
  grace: number | null
}

export interface Session {
  id: string
  startedAt: number
  finishedAt?: number
  problemId: string
  problem: Problem
  level: Level
  guided: boolean
  phaseIndex: number
  timer: TimerState
  /** per-phase time spent in seconds */
  spent: Record<PhaseId, number>
  scratchpads: Record<'1' | '2', string>
  transcript: TranscriptSegment[]
  /** Latest excalidraw scene (elements JSON) so refresh keeps the board. */
  sceneJson: string | null
  snapshots: Snapshot[]
  checkIns: CheckIn[]
  evaluation: Evaluation | null
  evaluationError: string | null
}

// ---- Judge output ----

export interface RedFlag {
  issue: string
  why_it_matters: string
  correction: string
}

export interface PhaseEvaluation {
  phase: PhaseId
  score: 1 | 2 | 3 | 4
  summary: string
  what_went_well: { point: string; evidence: string }[]
  red_flags: RedFlag[]
  model_answer: string
  diagram_observations: string[]
  follow_up_questions: string[]
}

export interface Evaluation {
  overall: {
    score: 1 | 2 | 3 | 4
    summary: string
    hire_rationale: string
    level_calibration: string
    top_strengths: string[]
    top_risks: string[]
  }
  phases: PhaseEvaluation[]
}

export type Provider = 'manual' | 'openai-compat' | 'cursor-cli' | 'cursor' | 'anthropic'

export interface Settings {
  /** How the interviewer check-ins and the final judge are produced. */
  provider: Provider
  /** OpenAI-compatible endpoint (e.g. a local relay): base URL ending in /v1, optional key, model id. */
  compatBaseUrl: string
  compatKey: string
  compatModel: string
  /** Model for the logged-in Cursor CLI provider (`agent --list-models`). */
  cliModel: string
  cursorKey: string
  cursorModel: string
  anthropicKey: string
  openaiKey: string
  model: string
  sttEngine: 'webspeech' | 'whisper'
  pushToTalk: boolean
  activeInterviewer: boolean
  lang: string
}
