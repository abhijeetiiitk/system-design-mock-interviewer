import { GRACE_SECONDS, PHASES } from '../data/phases'
import type {
  CheckIn,
  Evaluation,
  Level,
  PhaseId,
  Problem,
  Session,
  Snapshot,
  TranscriptSegment,
} from '../types'

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

export function createSession(problem: Problem, level: Level, guided: boolean, now = Date.now()): Session {
  return {
    id: uid(),
    startedAt: now,
    problemId: problem.id,
    problem,
    level,
    guided,
    phaseIndex: 0,
    timer: { status: 'idle', remaining: PHASES[0].minutes * 60, grace: null },
    spent: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    scratchpads: { '1': '', '2': '' },
    transcript: [],
    sceneJson: null,
    snapshots: [],
    checkIns: [],
    evaluation: null,
    evaluationError: null,
  }
}

export type Action =
  | { type: 'load'; session: Session | null }
  | { type: 'start' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'tick' }
  | { type: 'extend'; seconds: number }
  | { type: 'advance' }
  | { type: 'finish'; now?: number }
  | { type: 'addSegment'; segment: TranscriptSegment }
  | { type: 'editSegment'; id: string; text: string }
  | { type: 'deleteSegment'; id: string }
  | { type: 'setScratchpad'; phase: '1' | '2'; text: string }
  | { type: 'setScene'; sceneJson: string }
  | { type: 'addSnapshot'; snapshot: Snapshot }
  | { type: 'addCheckIn'; checkIn: CheckIn }
  | { type: 'setEvaluation'; evaluation: Evaluation }
  | { type: 'setEvaluationError'; error: string | null }

export const currentPhase = (s: Session) => PHASES[Math.min(s.phaseIndex, PHASES.length - 1)]
export const isLastPhase = (s: Session) => s.phaseIndex >= PHASES.length - 1

export function reducer(state: Session | null, action: Action): Session | null {
  if (action.type === 'load') return action.session
  if (!state) return state
  switch (action.type) {
    case 'start':
      return state.timer.status === 'idle' ? { ...state, timer: { ...state.timer, status: 'running' } } : state
    case 'pause':
      return state.timer.status === 'running' ? { ...state, timer: { ...state.timer, status: 'paused' } } : state
    case 'resume':
      return state.timer.status === 'paused' ? { ...state, timer: { ...state.timer, status: 'running' } } : state
    case 'tick': {
      if (state.timer.status !== 'running') return state
      const phase = currentPhase(state)
      if (state.timer.grace !== null) {
        return { ...state, timer: { ...state.timer, grace: Math.max(0, state.timer.grace - 1) } }
      }
      const remaining = state.timer.remaining - 1
      const spent = { ...state.spent, [phase.id]: state.spent[phase.id] + 1 }
      if (remaining <= 0) {
        return { ...state, spent, timer: { ...state.timer, remaining: 0, grace: GRACE_SECONDS } }
      }
      return { ...state, spent, timer: { ...state.timer, remaining } }
    }
    case 'extend':
      return { ...state, timer: { ...state.timer, remaining: state.timer.remaining + action.seconds, grace: null } }
    case 'advance': {
      if (isLastPhase(state)) return state
      const next = state.phaseIndex + 1
      return {
        ...state,
        phaseIndex: next,
        timer: { status: state.timer.status === 'idle' ? 'idle' : 'running', remaining: PHASES[next].minutes * 60, grace: null },
      }
    }
    case 'finish':
      return { ...state, finishedAt: action.now ?? Date.now(), timer: { status: 'idle', remaining: 0, grace: null } }
    case 'addSegment':
      return { ...state, transcript: [...state.transcript, action.segment] }
    case 'editSegment':
      return { ...state, transcript: state.transcript.map((s) => (s.id === action.id ? { ...s, text: action.text, source: s.source === 'manual' ? 'manual' : s.source } : s)) }
    case 'deleteSegment':
      return { ...state, transcript: state.transcript.filter((s) => s.id !== action.id) }
    case 'setScratchpad':
      return { ...state, scratchpads: { ...state.scratchpads, [action.phase]: action.text } }
    case 'setScene':
      return { ...state, sceneJson: action.sceneJson }
    case 'addSnapshot':
      return { ...state, snapshots: [...state.snapshots.filter((s) => s.phase !== action.snapshot.phase), action.snapshot] }
    case 'addCheckIn':
      return { ...state, checkIns: [...state.checkIns, action.checkIn] }
    case 'setEvaluation':
      return { ...state, evaluation: action.evaluation, evaluationError: null }
    case 'setEvaluationError':
      return { ...state, evaluationError: action.error }
    default:
      return state
  }
}

export function transcriptFor(s: Session, phase: PhaseId): string {
  return s.transcript
    .filter((t) => t.phase === phase)
    .map((t) => t.text.trim())
    .filter(Boolean)
    .join('\n')
}

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}
