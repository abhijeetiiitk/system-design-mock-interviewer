import { PHASES, PHASE_BY_ID } from '../data/phases'
import { transcriptFor } from '../state/session'
import type { Evaluation, PhaseId, Session, Settings } from '../types'
import { parseEvaluation } from './evaluation'
import {
  EVALUATION_TOOL,
  FOLLOWUP_TOOL,
  INTERVIEWER_SYSTEM_PROMPT,
  JUDGE_SYSTEM_PROMPT,
  LEVEL_BAR,
  LEVEL_LABEL,
} from './prompts'
import { sceneSummaryToText } from './scene'

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: 'image/png'; data: string } }

const stripDataUrl = (d: string) => d.replace(/^data:image\/png;base64,/, '')

function problemBlock(s: Session): string {
  const p = s.problem
  return [
    `# Problem: ${p.title}`,
    p.prompt,
    p.focusAreas.length ? `Focus areas a strong answer may touch (private to the judge): ${p.focusAreas.join('; ')}` : '',
    `Target level: ${LEVEL_LABEL[s.level]}. ${LEVEL_BAR[s.level]}`,
    s.guided && p.functionalRequirements.length
      ? `Guided mode was ON: the candidate was GIVEN these requirements: ${p.functionalRequirements.join('; ')}. Scale given: ${p.scale.join('; ')}. Do not credit them for merely restating these.`
      : 'Guided mode was OFF: the candidate had to derive requirements and scale themselves.',
  ]
    .filter(Boolean)
    .join('\n')
}

function phaseBlocks(s: Session, phase: PhaseId, opts: { includeImage: boolean }): ContentBlock[] {
  const cfg = PHASE_BY_ID[phase]
  const out: ContentBlock[] = []
  const transcript = transcriptFor(s, phase)
  const pad = phase === 1 ? s.scratchpads['1'] : phase === 2 ? s.scratchpads['2'] : ''
  const checkIns = s.checkIns.filter((c) => c.phase === phase)
  const spent = s.spent[phase]
  const lines = [
    `## Phase ${phase}: ${cfg.name} (allotted ${cfg.minutes} min, used ${Math.round(spent / 60 * 10) / 10} min)`,
    `Rubric: ${cfg.rubric.join(' | ')}`,
    `### Spoken transcript\n${transcript || '(no transcript)'}`,
  ]
  if (!cfg.canvas) lines.push(`### Scratchpad\n${pad.trim() || '(empty)'}`)
  if (checkIns.length) {
    lines.push(
      '### Interviewer check-ins during this phase\n' +
        checkIns.map((c) => `Q: ${c.questions.join(' / ')}\n(notes: ${c.observations.join('; ') || 'none'})`).join('\n'),
    )
  }
  const snap = s.snapshots.find((x) => x.phase === phase)
  if (cfg.canvas) {
    lines.push(`### Whiteboard (end of phase)\n${snap ? sceneSummaryToText(snap.sceneSummary) : '(no snapshot captured)'}`)
  }
  out.push({ type: 'text', text: lines.join('\n') })
  if (cfg.canvas && snap?.png && opts.includeImage) {
    out.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: stripDataUrl(snap.png) } })
  }
  return out
}

export function buildEvaluationContent(s: Session): ContentBlock[] {
  const blocks: ContentBlock[] = [{ type: 'text', text: problemBlock(s) }]
  for (const p of PHASES) blocks.push(...phaseBlocks(s, p.id, { includeImage: true }))
  blocks.push({
    type: 'text',
    text: 'Evaluate the full interview now. Call submit_evaluation with exactly 5 phase entries (phase 1..5).',
  })
  return blocks
}

export function buildCheckInContent(s: Session): ContentBlock[] {
  const phase = PHASES[s.phaseIndex]
  const blocks: ContentBlock[] = [
    { type: 'text', text: problemBlock(s) },
    { type: 'text', text: `The candidate is currently in phase ${phase.id} (${phase.name}). Goal: ${phase.goal}` },
  ]
  blocks.push(...phaseBlocks(s, phase.id, { includeImage: false }))
  return blocks
}

interface ToolDef {
  name: string
  description: string
  input_schema: unknown
}

async function callTool(opts: {
  settings: Settings
  system: string
  content: ContentBlock[]
  tool: ToolDef
  maxTokens: number
  signal?: AbortSignal
}): Promise<unknown> {
  const { settings } = opts
  if (!settings.anthropicKey) throw new Error('Add your Anthropic API key in Settings first.')
  const res = await fetch('/api/anthropic/v1/messages', {
    method: 'POST',
    signal: opts.signal,
    headers: {
      'content-type': 'application/json',
      'x-api-key': settings.anthropicKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: settings.model,
      max_tokens: opts.maxTokens,
      temperature: 0.2,
      system: opts.system,
      tools: [opts.tool],
      tool_choice: { type: 'tool', name: opts.tool.name },
      messages: [{ role: 'user', content: opts.content }],
    }),
  })
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    const msg = body?.error?.message ?? `HTTP ${res.status}`
    throw new Error(res.status === 401 ? `Anthropic rejected the API key (${msg})` : `Anthropic API error: ${msg}`)
  }
  const block = (body?.content ?? []).find((b: { type: string; name?: string }) => b.type === 'tool_use' && b.name === opts.tool.name)
  if (!block) throw new Error('The model did not return the expected structured tool result.')
  if (body?.stop_reason === 'max_tokens') throw new Error('The evaluation was cut off (max_tokens). Try again or use a larger model.')
  return block.input
}

export async function evaluateInterview(s: Session, settings: Settings, signal?: AbortSignal): Promise<Evaluation> {
  const input = await callTool({
    settings,
    system: JUDGE_SYSTEM_PROMPT,
    content: buildEvaluationContent(s),
    tool: EVALUATION_TOOL,
    maxTokens: 12000,
    signal,
  })
  return parseEvaluation(input)
}

export async function requestCheckIn(
  s: Session,
  settings: Settings,
  signal?: AbortSignal,
): Promise<{ questions: string[]; observations: string[] }> {
  const input = (await callTool({
    settings,
    system: INTERVIEWER_SYSTEM_PROMPT,
    content: buildCheckInContent(s),
    tool: FOLLOWUP_TOOL,
    maxTokens: 600,
    signal,
  })) as { questions?: unknown; observations?: unknown }
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  const questions = arr(input.questions).slice(0, 2)
  if (!questions.length) throw new Error('Interviewer returned no question.')
  return { questions, observations: arr(input.observations).slice(0, 3) }
}
