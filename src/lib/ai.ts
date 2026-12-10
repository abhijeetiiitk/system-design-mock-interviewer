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

/** Provider-neutral content: text, or a named PNG (data URL). */
export type Part = { kind: 'text'; text: string } | { kind: 'image'; name: string; dataUrl: string }

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: 'image/png'; data: string } }

export const stripDataUrl = (d: string) => d.replace(/^data:image\/png;base64,/, '')

/**
 * True when LIVE interviewer check-ins are possible. The Cursor CLI provider is judge-only: each CLI
 * call has a long fixed latency on corporate networks, which is too slow for mid-phase questions.
 */
export function aiConfigured(s: Settings): boolean {
  return (
    (s.provider === 'anthropic' && !!s.anthropicKey) ||
    (s.provider === 'cursor' && !!s.cursorKey) ||
    (s.provider === 'openai-compat' && !!s.compatBaseUrl.trim() && !!s.compatModel.trim())
  )
}

/** True when the user has everything they need for the chosen judging route. */
export function judgeReady(s: Settings): boolean {
  return s.provider === 'manual' || s.provider === 'cursor-cli' || aiConfigured(s)
}

function problemText(s: Session): string {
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

function phaseParts(s: Session, phase: PhaseId, opts: { includeImage: boolean }): Part[] {
  const cfg = PHASE_BY_ID[phase]
  const out: Part[] = []
  const transcript = transcriptFor(s, phase)
  const pad = phase === 1 ? s.scratchpads['1'] : phase === 2 ? s.scratchpads['2'] : ''
  const checkIns = s.checkIns.filter((c) => c.phase === phase)
  const spent = s.spent[phase]
  const snap = s.snapshots.find((x) => x.phase === phase)
  const imageName = `phase-${phase}.png`
  const hasImage = Boolean(cfg.canvas && snap?.png && opts.includeImage)
  const lines = [
    `## Phase ${phase}: ${cfg.name} (allotted ${cfg.minutes} min, used ${Math.round((spent / 60) * 10) / 10} min)`,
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
  if (cfg.canvas) {
    lines.push(
      `### Whiteboard (end of phase)${hasImage ? ` — image: ${imageName}` : ''}\n${snap ? sceneSummaryToText(snap.sceneSummary) : '(no snapshot captured)'}`,
    )
  }
  out.push({ kind: 'text', text: lines.join('\n') })
  if (hasImage && snap) out.push({ kind: 'image', name: imageName, dataUrl: snap.png })
  return out
}

export function buildEvaluationParts(s: Session): Part[] {
  const parts: Part[] = [{ kind: 'text', text: problemText(s) }]
  for (const p of PHASES) parts.push(...phaseParts(s, p.id, { includeImage: true }))
  parts.push({ kind: 'text', text: 'Evaluate the full interview now, with exactly 5 phase entries (phase 1..5).' })
  return parts
}

export function buildCheckInParts(s: Session): Part[] {
  const phase = PHASES[s.phaseIndex]
  return [
    { kind: 'text', text: problemText(s) },
    { kind: 'text', text: `The candidate is currently in phase ${phase.id} (${phase.name}). Goal: ${phase.goal}` },
    ...phaseParts(s, phase.id, { includeImage: false }),
  ]
}

export const toBlocks = (parts: Part[]): ContentBlock[] =>
  parts.map((p) =>
    p.kind === 'text'
      ? { type: 'text', text: p.text }
      : { type: 'image', source: { type: 'base64', media_type: 'image/png', data: stripDataUrl(p.dataUrl) } },
  )

export const buildEvaluationContent = (s: Session) => toBlocks(buildEvaluationParts(s))
export const buildCheckInContent = (s: Session) => toBlocks(buildCheckInParts(s))

interface ToolDef {
  name: string
  description: string
  input_schema: unknown
}

// ---------------- Anthropic provider ----------------

async function callAnthropic(opts: { settings: Settings; system: string; parts: Part[]; tool: ToolDef; maxTokens: number; signal?: AbortSignal }): Promise<unknown> {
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
      messages: [{ role: 'user', content: toBlocks(opts.parts) }],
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

// ---------------- Cursor SDK provider (via the local dev-server route) ----------------

/** Pull a JSON object out of a model reply even if it is wrapped in prose or ``` fences. */
export function extractJson(text: string): unknown {
  const t = text.trim()
  const candidates = [t]
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) candidates.push(fenced[1].trim())
  const first = t.indexOf('{')
  const last = t.lastIndexOf('}')
  if (first >= 0 && last > first) candidates.push(t.slice(first, last + 1))
  for (const c of candidates) {
    try {
      const v = JSON.parse(c)
      if (v && typeof v === 'object') return v
    } catch {
      /* try next */
    }
  }
  throw new Error('The Cursor agent did not return valid JSON.')
}

async function callCursor(opts: { settings: Settings; system: string; parts: Part[]; tool: ToolDef; signal?: AbortSignal }, via: 'sdk' | 'cli'): Promise<unknown> {
  const { settings } = opts
  const attempt = async (extra?: string) => {
    const res = await fetch(via === 'cli' ? '/api/dev/cursor-cli' : '/api/dev/cursor', {
      method: 'POST',
      signal: opts.signal,
      headers: { 'content-type': 'application/json', 'x-cursor-api-key': settings.cursorKey },
      body: JSON.stringify({
        model: via === 'cli' ? settings.cliModel : settings.cursorModel,
        system: opts.system,
        schema: opts.tool.input_schema,
        extra,
        parts: opts.parts.map((p) => (p.kind === 'text' ? p : { kind: 'image', name: p.name, data: stripDataUrl(p.dataUrl) })),
      }),
    })
    const body = await res.json().catch(() => null)
    if (!res.ok) throw new Error(body?.error ?? `Cursor route failed (HTTP ${res.status})`)
    return String(body?.text ?? '')
  }
  const first = await attempt()
  try {
    return extractJson(first)
  } catch {
    const second = await attempt('Your previous reply was not valid JSON. Reply again with ONLY the JSON object, no prose and no code fences.')
    return extractJson(second)
  }
}

// ---------------- OpenAI-compatible provider (chat/completions via the local dev route) ----------------

type OAContent = string | ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[]
export interface OAMessage {
  role: 'system' | 'user'
  content: OAContent
}

export function buildOpenAIMessages(system: string, parts: Part[]): OAMessage[] {
  return [
    { role: 'system', content: system },
    {
      role: 'user',
      content: parts.map((p) => (p.kind === 'text' ? { type: 'text' as const, text: p.text } : { type: 'image_url' as const, image_url: { url: p.dataUrl } })),
    },
  ]
}

/** Read a structured result from a chat.completions reply: forced tool call first, else JSON in the text. */
export function parseOpenAIReply(body: unknown, toolName: string): unknown {
  const choice = (body as { choices?: { message?: { content?: unknown; tool_calls?: { function?: { name?: string; arguments?: string } }[] }; finish_reason?: string }[] })?.choices?.[0]
  if (!choice?.message) throw new Error('The endpoint returned no choices.')
  const call = choice.message.tool_calls?.find((c) => c.function?.name === toolName) ?? choice.message.tool_calls?.[0]
  if (call?.function?.arguments) return extractJson(call.function.arguments)
  const c = choice.message.content
  const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((x: { text?: string }) => x?.text ?? '').join('') : ''
  if (choice.finish_reason === 'length') throw new Error('The reply was cut off (max_tokens). Try again or use a larger model.')
  return extractJson(text)
}

async function callOpenAICompat(opts: { settings: Settings; system: string; parts: Part[]; tool: ToolDef; maxTokens: number; signal?: AbortSignal }): Promise<unknown> {
  const { settings, tool } = opts
  if (!settings.compatBaseUrl.trim()) throw new Error('Set the OpenAI-compatible base URL in Settings.')
  const post = async (body: unknown) => {
    const res = await fetch('/api/dev/openai-compat', {
      method: 'POST',
      signal: opts.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ baseUrl: settings.compatBaseUrl, apiKey: settings.compatKey, path: 'chat/completions', body }),
    })
    const text = await res.text()
    let json: unknown = null
    try {
      json = JSON.parse(text)
    } catch {
      /* non-JSON error body */
    }
    if (!res.ok) {
      const msg = (json as { error?: { message?: string } | string })?.error
      throw new Error(`OpenAI-compatible endpoint error ${res.status}: ${typeof msg === 'string' ? msg : (msg?.message ?? text.slice(0, 200))}`)
    }
    return json
  }
  const base = { model: settings.compatModel, temperature: 0.2, max_tokens: opts.maxTokens }
  try {
    // Preferred: forced function call, which gives schema-shaped arguments.
    const withTools = await post({
      ...base,
      messages: buildOpenAIMessages(opts.system, opts.parts),
      tools: [{ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.input_schema } }],
      tool_choice: { type: 'function', function: { name: tool.name } },
    })
    return parseOpenAIReply(withTools, tool.name)
  } catch (first) {
    if (opts.signal?.aborted) throw first
    // Fallback for gateways without tool support: ask for bare JSON in the prompt.
    const sys = `${opts.system}\n\nReply with ONLY one JSON object (no prose, no code fences) conforming to this JSON Schema:\n${JSON.stringify(tool.input_schema)}`
    try {
      return parseOpenAIReply(await post({ ...base, messages: buildOpenAIMessages(sys, opts.parts) }), tool.name)
    } catch (second) {
      throw new Error(`${(first as Error).message}${(second as Error).message === (first as Error).message ? '' : ` (JSON fallback also failed: ${(second as Error).message})`}`)
    }
  }
}

async function callStructured(opts: { settings: Settings; system: string; parts: Part[]; tool: ToolDef; maxTokens: number; signal?: AbortSignal }) {
  switch (opts.settings.provider) {
    case 'anthropic':
      return callAnthropic(opts)
    case 'cursor':
      if (!opts.settings.cursorKey) throw new Error('Add your Cursor API key in Settings first (Dashboard → Integrations).')
      return callCursor(opts, 'sdk')
    case 'cursor-cli':
      return callCursor(opts, 'cli')
    case 'openai-compat':
      return callOpenAICompat(opts)
    default:
      throw new Error('Manual judging is selected: export the judge bundle and evaluate it in a Cursor chat.')
  }
}

export async function evaluateInterview(s: Session, settings: Settings, signal?: AbortSignal): Promise<Evaluation> {
  const input = await callStructured({
    settings,
    system: JUDGE_SYSTEM_PROMPT,
    parts: buildEvaluationParts(s),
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
  const input = (await callStructured({
    settings,
    system: INTERVIEWER_SYSTEM_PROMPT,
    parts: buildCheckInParts(s),
    tool: FOLLOWUP_TOOL,
    maxTokens: 600,
    signal,
  })) as { questions?: unknown; observations?: unknown }
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  const questions = arr(input.questions).slice(0, 2)
  if (!questions.length) throw new Error('Interviewer returned no question.')
  return { questions, observations: arr(input.observations).slice(0, 3) }
}
