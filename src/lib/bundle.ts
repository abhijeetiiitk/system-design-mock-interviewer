import type { Session } from '../types'
import { buildEvaluationParts, stripDataUrl } from './ai'
import { parseEvaluation } from './evaluation'
import { EVALUATION_TOOL, JUDGE_SYSTEM_PROMPT } from './prompts'
import { slug } from './report'
import type { Evaluation } from '../types'

export const bundleId = (s: Session) => `${slug(s.problem.title) || 'interview'}-${s.id}`.toLowerCase()

/** The instructions + material a Cursor chat agent needs to judge the interview offline. */
export function buildJudgeMarkdown(s: Session): string {
  const system = JUDGE_SYSTEM_PROMPT.replace(
    'Return your evaluation ONLY by calling the submit_evaluation tool.',
    'Return your evaluation ONLY by writing evaluation.json (see "Output" below).',
  )
  const material = buildEvaluationParts(s)
    .map((p) => (p.kind === 'text' ? p.text : `![${p.name}](./${p.name})\n(Open and carefully inspect this image file: ${p.name})`))
    .join('\n\n')
  return [
    '# Judge task: mock system design interview',
    '',
    '## Your role and rules',
    system,
    '',
    '## Output',
    'Create `evaluation.json` in THIS folder. It must contain ONLY one JSON object (no markdown fences, no commentary) that conforms to the JSON Schema below.',
    'It must have exactly 5 entries in `phases` (phase 1 to 5). Scores are integers 1-4.',
    '',
    '```json',
    JSON.stringify(EVALUATION_TOOL.input_schema, null, 2),
    '```',
    '',
    '## Interview material',
    material,
    '',
  ].join('\n')
}

export function chatPrompt(dir: string): string {
  return `Judge the mock system design interview in ${dir}. Read ${dir}/JUDGE.md first, open every phase-*.png image in that folder, then write the result to ${dir}/evaluation.json (JSON only, matching the schema in JUDGE.md).`
}

export async function saveBundle(s: Session): Promise<{ id: string; dir: string }> {
  const id = bundleId(s)
  const files = [
    { name: 'JUDGE.md', text: buildJudgeMarkdown(s) },
    ...s.snapshots.filter((x) => x.png).map((x) => ({ name: `phase-${x.phase}.png`, base64: stripDataUrl(x.png) })),
    { name: 'session.json', text: JSON.stringify({ ...s, snapshots: s.snapshots.map((x) => ({ ...x, png: x.png ? `(see phase-${x.phase}.png)` : '' })) }, null, 2) },
  ]
  const res = await fetch('/api/dev/bundle', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id, files }),
  })
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(body?.error ?? `Could not save bundle (HTTP ${res.status}). Is the dev server running?`)
  return { id, dir: body.dir as string }
}

export async function loadBundleEvaluation(id: string): Promise<Evaluation> {
  const res = await fetch(`/api/dev/bundle/${encodeURIComponent(id)}/evaluation`)
  if (res.status === 404) throw new Error('evaluation.json is not there yet. Ask the Cursor agent to write it, then try again.')
  if (!res.ok) throw new Error(`Could not read evaluation.json (HTTP ${res.status}).`)
  return parseEvaluation(await res.json())
}

/** Parse pasted text (raw JSON, or JSON inside a fenced block / prose). */
export function parsePastedEvaluation(text: string): Evaluation {
  const t = text.trim()
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const body = fenced ? fenced[1] : t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)
  let json: unknown
  try {
    json = JSON.parse(body)
  } catch {
    throw new Error('That is not valid JSON.')
  }
  return parseEvaluation(json)
}
