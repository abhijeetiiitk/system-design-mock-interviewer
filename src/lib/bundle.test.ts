import { describe, expect, it } from 'vitest'
import { PROBLEMS } from '../data/problems'
import { createSession } from '../state/session'
import { aiConfigured, buildEvaluationParts, buildOpenAIMessages, extractJson, judgeReady, parseOpenAIReply } from './ai'
import { buildJudgeMarkdown, bundleId, chatPrompt, parsePastedEvaluation } from './bundle'
import { DEFAULT_SETTINGS } from './storage'

const phase = (n: number) => ({ phase: n, score: 3, summary: 's', what_went_well: [], red_flags: [], model_answer: '', diagram_observations: [], follow_up_questions: [] })
const evalJson = { overall: { score: 3, summary: 's', hire_rationale: 'r', level_calibration: 'l', top_strengths: [], top_risks: [] }, phases: [1, 2, 3, 4, 5].map(phase) }

const session = () => {
  const s = createSession(PROBLEMS[0], 'L6', false)
  s.transcript.push({ id: '1', phase: 1, text: 'clarify scale', ts: 1, source: 'speech' })
  s.snapshots.push({ phase: 3, takenAt: 1, png: 'data:image/png;base64,AAAA', sceneJson: '[]', sceneSummary: { components: [], connections: [], freeText: [], counts: { elements: 0, components: 0, connections: 0 } } })
  return s
}

describe('extractJson', () => {
  it('parses raw JSON, fenced JSON and JSON surrounded by prose', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 })
    expect(extractJson('```json\n{"a":2}\n```')).toEqual({ a: 2 })
    expect(extractJson('Sure! Here you go:\n{"a":3}\nHope that helps')).toEqual({ a: 3 })
  })
  it('throws when there is no JSON object', () => {
    expect(() => extractJson('no json here')).toThrow(/valid JSON/)
  })
})

describe('provider gating', () => {
  it('manual needs no key and never makes live calls', () => {
    expect(judgeReady(DEFAULT_SETTINGS)).toBe(true)
    expect(aiConfigured(DEFAULT_SETTINGS)).toBe(false)
  })
  it('cursor-cli needs no key for the judge but never enables live check-ins', () => {
    const cli = { ...DEFAULT_SETTINGS, provider: 'cursor-cli' as const }
    expect(judgeReady(cli)).toBe(true)
    expect(aiConfigured(cli)).toBe(false)
  })
  it('cursor / anthropic need their own key', () => {
    expect(aiConfigured({ ...DEFAULT_SETTINGS, provider: 'cursor' })).toBe(false)
    expect(aiConfigured({ ...DEFAULT_SETTINGS, provider: 'cursor', cursorKey: 'k' })).toBe(true)
    expect(aiConfigured({ ...DEFAULT_SETTINGS, provider: 'anthropic', cursorKey: 'k' })).toBe(false)
    expect(aiConfigured({ ...DEFAULT_SETTINGS, provider: 'anthropic', anthropicKey: 'k' })).toBe(true)
  })
})

describe('judge bundle', () => {
  it('JUDGE.md contains the rules, schema, transcript and image file references', () => {
    const md = buildJudgeMarkdown(session())
    expect(md).toContain('Bar Raiser')
    expect(md).toContain('writing evaluation.json')
    expect(md).not.toContain('calling the submit_evaluation tool')
    expect(md).toContain('"required"')
    expect(md).toContain('clarify scale')
    expect(md).toContain('![phase-3.png](./phase-3.png)')
  })
  it('uses stable, path-safe bundle ids and an absolute-path chat prompt', () => {
    const s = session()
    expect(bundleId(s)).toMatch(/^[a-z0-9][a-z0-9-]{2,80}$/)
    expect(chatPrompt('/x/judge-bundles/y')).toContain('/x/judge-bundles/y/evaluation.json')
  })
  it('names whiteboard images identically in the parts used by every provider', () => {
    const imgs = buildEvaluationParts(session()).filter((p) => p.kind === 'image')
    expect(imgs.map((i) => (i as { name: string }).name)).toEqual(['phase-3.png'])
  })
})

describe('parsePastedEvaluation', () => {
  it('accepts plain and fenced JSON and rejects garbage', () => {
    expect(parsePastedEvaluation(JSON.stringify(evalJson)).phases).toHaveLength(5)
    expect(parsePastedEvaluation('```json\n' + JSON.stringify(evalJson) + '\n```').overall.score).toBe(3)
    expect(() => parsePastedEvaluation('hello')).toThrow()
  })
})

describe('OpenAI-compatible provider', () => {
  it('is configured with just a base URL and model (key optional)', () => {
    expect(aiConfigured({ ...DEFAULT_SETTINGS, provider: 'openai-compat' })).toBe(true)
    expect(aiConfigured({ ...DEFAULT_SETTINGS, provider: 'openai-compat', compatBaseUrl: '' })).toBe(false)
  })

  it('maps parts to chat messages with image_url data URLs', () => {
    const msgs = buildOpenAIMessages('sys', [
      { kind: 'text', text: 'hello' },
      { kind: 'image', name: 'phase-3.png', dataUrl: 'data:image/png;base64,AAAA' },
    ])
    expect(msgs[0]).toEqual({ role: 'system', content: 'sys' })
    expect(msgs[1].content).toEqual([
      { type: 'text', text: 'hello' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
    ])
  })

  it('reads a forced tool call, or falls back to JSON in the message text', () => {
    const tool = { choices: [{ message: { tool_calls: [{ function: { name: 'ask_followups', arguments: '{"questions":["q"]}' } }] } }] }
    expect(parseOpenAIReply(tool, 'ask_followups')).toEqual({ questions: ['q'] })
    const text = { choices: [{ finish_reason: 'stop', message: { content: 'Here:\n```json\n{"a":1}\n```' } }] }
    expect(parseOpenAIReply(text, 'x')).toEqual({ a: 1 })
    expect(() => parseOpenAIReply({ choices: [] }, 'x')).toThrow(/no choices/)
    expect(() => parseOpenAIReply({ choices: [{ finish_reason: 'length', message: { content: '{"a":' } }] }, 'x')).toThrow(/cut off/)
  })
})
