import { describe, expect, it } from 'vitest'
import { PROBLEMS } from '../data/problems'
import { createSession } from '../state/session'
import { buildCheckInContent, buildEvaluationContent } from './ai'
import { EVALUATION_TOOL } from './prompts'
import { parseEvaluation, weightedAverage } from './evaluation'
import { buildMarkdownReport } from './report'

const phase = (n: number, score: unknown = 3) => ({
  phase: n,
  score,
  summary: `s${n}`,
  what_went_well: [{ point: 'p', evidence: 'e' }],
  red_flags: [{ issue: 'i', why_it_matters: 'w', correction: 'c' }],
  model_answer: '## m',
  diagram_observations: [],
  follow_up_questions: ['q?'],
})
const overall = { score: 3, summary: 's', hire_rationale: 'r', level_calibration: 'l', top_strengths: ['a'], top_risks: ['b'] }

describe('parseEvaluation', () => {
  it('accepts a valid payload', () => {
    const e = parseEvaluation({ overall, phases: [1, 2, 3, 4, 5].map((n) => phase(n)) })
    expect(e.phases).toHaveLength(5)
    expect(e.overall.score).toBe(3)
  })

  it('clamps out-of-range / string scores and tolerates missing optional fields', () => {
    const e = parseEvaluation({
      overall: { ...overall, score: '9' },
      phases: [{ phase: 1, score: 0, summary: 'x' }, phase(2, 2.6)],
    })
    expect(e.overall.score).toBe(4)
    expect(e.phases[0].score).toBe(1)
    expect(e.phases[0].red_flags).toEqual([])
    expect(e.phases[1].score).toBe(3)
  })

  it('always returns five ordered phases, filling gaps with an explicit placeholder', () => {
    const e = parseEvaluation({ overall, phases: [phase(5), phase(1)] })
    expect(e.phases.map((p) => p.phase)).toEqual([1, 2, 3, 4, 5])
    expect(e.phases[2].summary).toMatch(/did not return/)
  })

  it('rejects structurally invalid output', () => {
    expect(() => parseEvaluation({ nope: true })).toThrow(/malformed/)
    expect(() => parseEvaluation({ overall, phases: [] })).toThrow(/malformed/)
  })

  it('computes a weighted average that favours HLD and deep dive', () => {
    const e = parseEvaluation({ overall, phases: [phase(1, 1), phase(2, 1), phase(3, 4), phase(4, 1), phase(5, 4)] })
    expect(weightedAverage(e)).toBeCloseTo((1 + 1 + 8 + 1.5 + 8) / 7.5, 5)
  })
})

describe('judge tool schema', () => {
  it('requires the fields the UI renders', () => {
    const s = EVALUATION_TOOL.input_schema
    expect(s.required).toEqual(['overall', 'phases'])
    expect(s.properties.phases.items.required).toContain('red_flags')
    expect(s.properties.phases.minItems).toBe(5)
  })
})

describe('request building', () => {
  const s = createSession(PROBLEMS[0], 'L5', true)
  s.transcript.push({ id: '1', phase: 1, text: 'I would clarify scale first', ts: 1, source: 'speech' })
  s.scratchpads['2'] = 'POST /events'
  s.snapshots.push({
    phase: 3,
    takenAt: 1,
    png: 'data:image/png;base64,AAAA',
    sceneJson: '[]',
    sceneSummary: { components: [{ id: 'a', type: 'rectangle', label: 'LB' }], connections: [], freeText: [], counts: { elements: 1, components: 1, connections: 0 } },
  })
  s.snapshots.push({ phase: 4, takenAt: 1, png: '', sceneJson: '[]', sceneSummary: { components: [], connections: [], freeText: [], counts: { elements: 0, components: 0, connections: 0 } } })

  it('sends transcripts, scratchpads, level bar and strips the data-URL prefix from images', () => {
    const blocks = buildEvaluationContent(s)
    const text = blocks.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('\n')
    expect(text).toContain('Senior (L5)')
    expect(text).toContain('I would clarify scale first')
    expect(text).toContain('POST /events')
    expect(text).toContain('Guided mode was ON')
    const imgs = blocks.filter((b) => b.type === 'image')
    expect(imgs).toHaveLength(1) // empty-canvas phase 4 sends no image
    expect((imgs[0] as { source: { data: string } }).source.data).toBe('AAAA')
  })

  it('check-in content covers only the current phase and never includes images', () => {
    const blocks = buildCheckInContent(s)
    expect(blocks.some((b) => b.type === 'image')).toBe(false)
    expect(blocks.map((b) => (b as { text?: string }).text ?? '').join('\n')).toContain('Requirements & Estimation')
  })
})

describe('markdown report', () => {
  it('renders overall, phases and appendix; embeds images only on request', () => {
    const s = createSession(PROBLEMS[1], 'L6', false)
    s.evaluation = parseEvaluation({ overall, phases: [1, 2, 3, 4, 5].map((n) => phase(n)) })
    s.snapshots.push({ phase: 3, takenAt: 1, png: 'data:image/png;base64,ZZ', sceneJson: '[]', sceneSummary: { components: [], connections: [], freeText: [], counts: { elements: 0, components: 0, connections: 0 } } })
    const plain = buildMarkdownReport(s)
    expect(plain).toContain('## Overall: 3/4 — Leaning Hire')
    expect(plain).toContain('| 3. High-Level Design | 3/4 |')
    expect(plain).toContain('*Why it matters:* w')
    expect(plain).not.toContain('data:image/png')
    expect(buildMarkdownReport(s, { embedImages: true })).toContain('data:image/png;base64,ZZ')
  })
})
