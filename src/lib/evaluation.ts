import { z } from 'zod'
import type { Evaluation } from '../types'

export const SCORE_LABEL: Record<number, string> = {
  1: 'Strong No Hire',
  2: 'Leaning No Hire',
  3: 'Leaning Hire',
  4: 'Strong Hire',
}

const clamp = (n: unknown) => Math.min(4, Math.max(1, Math.round(Number(n) || 1))) as 1 | 2 | 3 | 4
const score = z.unknown().transform(clamp)
const strings = z.array(z.string()).catch([])
const text = z.string().catch('')

const phaseSchema = z.object({
  phase: z.coerce.number().int().min(1).max(5),
  score,
  summary: text,
  what_went_well: z.array(z.object({ point: text, evidence: text })).catch([]),
  red_flags: z.array(z.object({ issue: text, why_it_matters: text, correction: text })).catch([]),
  model_answer: text,
  diagram_observations: strings,
  follow_up_questions: strings,
})

const evaluationSchema = z.object({
  overall: z.object({
    score,
    summary: text,
    hire_rationale: text,
    level_calibration: text,
    top_strengths: strings,
    top_risks: strings,
  }),
  phases: z.array(phaseSchema).min(1),
})

/**
 * Validate + normalise the judge's tool output. Scores are clamped to 1..4 and missing optional
 * text becomes empty instead of failing the whole evaluation; structural problems throw.
 */
export function parseEvaluation(input: unknown): Evaluation {
  const parsed = evaluationSchema.safeParse(input)
  if (!parsed.success) {
    throw new Error('Judge returned malformed JSON: ' + parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; '))
  }
  const byPhase = new Map(parsed.data.phases.map((p) => [p.phase, p]))
  const phases = ([1, 2, 3, 4, 5] as const).map(
    (id) =>
      byPhase.get(id) ?? {
        phase: id,
        score: 1 as const,
        summary: 'The judge did not return an evaluation for this phase.',
        what_went_well: [],
        red_flags: [],
        model_answer: '',
        diagram_observations: [],
        follow_up_questions: [],
      },
  )
  return { overall: parsed.data.overall, phases } as Evaluation
}

/** Weighted mean of phase scores, used as a sanity cross-check beside the judge's overall score. */
export const PHASE_WEIGHTS: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 1.5, 5: 2 }

export function weightedAverage(e: Evaluation): number {
  let sum = 0
  let w = 0
  for (const p of e.phases) {
    sum += p.score * PHASE_WEIGHTS[p.phase]
    w += PHASE_WEIGHTS[p.phase]
  }
  return w ? sum / w : 0
}
