import { describe, expect, it } from 'vitest'
import { GRACE_SECONDS, PHASES } from '../data/phases'
import { PROBLEMS } from '../data/problems'
import { createSession, reducer, transcriptFor, formatClock } from './session'
import type { Action } from './session'
import type { Session } from '../types'

const run = (s: Session | null, ...actions: Action[]) => actions.reduce((acc, a) => reducer(acc, a), s)
const fresh = () => createSession(PROBLEMS[0], 'L6', false, 1000)
const ticks = (n: number): Action[] => Array.from({ length: n }, () => ({ type: 'tick' }))

describe('timer state machine', () => {
  it('does not tick until started and not while paused', () => {
    const s = run(fresh(), ...ticks(5))!
    expect(s.timer.remaining).toBe(5 * 60)
    const p = run(fresh(), { type: 'start' }, ...ticks(3), { type: 'pause' }, ...ticks(10))!
    expect(p.timer.remaining).toBe(5 * 60 - 3)
    expect(p.spent[1]).toBe(3)
  })

  it('enters a 15 s grace period at zero, then stays at zero', () => {
    let s = run(fresh(), { type: 'start' }, ...ticks(5 * 60))!
    expect(s.timer.remaining).toBe(0)
    expect(s.timer.grace).toBe(GRACE_SECONDS)
    s = run(s, ...ticks(GRACE_SECONDS + 5))!
    expect(s.timer.grace).toBe(0)
    expect(s.spent[1]).toBe(5 * 60) // grace time is not billed to the phase
  })

  it('+2 min extends and cancels grace', () => {
    const s = run(fresh(), { type: 'start' }, ...ticks(5 * 60), { type: 'extend', seconds: 120 })!
    expect(s.timer.grace).toBeNull()
    expect(s.timer.remaining).toBe(120)
  })

  it('advance moves to the next phase with that phase budget and keeps running', () => {
    const s = run(fresh(), { type: 'start' }, { type: 'advance' })!
    expect(s.phaseIndex).toBe(1)
    expect(s.timer.remaining).toBe(PHASES[1].minutes * 60)
    expect(s.timer.status).toBe('running')
  })

  it('advance does nothing on the last phase; finish stops the clock', () => {
    let s = run(fresh(), { type: 'start' }, { type: 'advance' }, { type: 'advance' }, { type: 'advance' }, { type: 'advance' })!
    expect(s.phaseIndex).toBe(4)
    s = run(s, { type: 'advance' })!
    expect(s.phaseIndex).toBe(4)
    s = run(s, { type: 'finish', now: 5 })!
    expect(s.finishedAt).toBe(5)
    expect(s.timer.status).toBe('idle')
  })

  it('phases total 45 minutes and phases 3-5 have a canvas', () => {
    expect(PHASES.reduce((a, p) => a + p.minutes, 0)).toBe(45)
    expect(PHASES.map((p) => p.canvas)).toEqual([false, false, true, true, true])
  })
})

describe('transcript + snapshots', () => {
  it('adds, edits, deletes and groups transcript by phase', () => {
    const seg = (id: string, phase: 1 | 2, text: string) => ({ id, phase, text, ts: 1, source: 'speech' as const })
    let s = run(fresh(), { type: 'addSegment', segment: seg('a', 1, 'hello') }, { type: 'addSegment', segment: seg('b', 2, 'api') }, { type: 'addSegment', segment: seg('c', 1, 'world') })!
    expect(transcriptFor(s, 1)).toBe('hello\nworld')
    s = run(s, { type: 'editSegment', id: 'a', text: 'HELLO' }, { type: 'deleteSegment', id: 'c' })!
    expect(transcriptFor(s, 1)).toBe('HELLO')
    expect(transcriptFor(s, 2)).toBe('api')
  })

  it('keeps only the newest snapshot per phase', () => {
    const snap = (t: number) => ({ phase: 3 as const, takenAt: t, png: '', sceneJson: '[]', sceneSummary: { components: [], connections: [], freeText: [], counts: { elements: 0, components: 0, connections: 0 } } })
    const s = run(fresh(), { type: 'addSnapshot', snapshot: snap(1) }, { type: 'addSnapshot', snapshot: snap(2) })!
    expect(s.snapshots).toHaveLength(1)
    expect(s.snapshots[0].takenAt).toBe(2)
  })

  it('formats the clock', () => {
    expect(formatClock(0)).toBe('00:00')
    expect(formatClock(305)).toBe('05:05')
    expect(formatClock(-3)).toBe('00:00')
  })
})
