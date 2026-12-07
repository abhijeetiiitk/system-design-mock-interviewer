import type { Level } from '../types'

export const LEVEL_LABEL: Record<Level, string> = { L5: 'Senior (L5)', L6: 'Staff (L6)' }

export const LEVEL_BAR: Record<Level, string> = {
  L5: `Senior (L5) bar: builds a coherent, working design for a well-scoped problem; justifies major technology choices with stated reasons; handles the main failure modes; goes deep in at least one area when probed; communicates clearly. May need prompting to quantify or to find the non-obvious bottleneck.`,
  L6: `Staff (L6) bar: drives ambiguity without being led; quantifies up front and lets numbers decide the architecture; identifies the NON-obvious bottleneck or risk unprompted; reasons about trade-offs, cost, operability, migration/rollout and blast radius; goes deep in two or more areas; shows ownership of correctness and the operational lifecycle. Generic "shard it / add a cache / use Kafka" without numbers or failure analysis is below this bar.`,
}

export const JUDGE_SYSTEM_PROMPT = `You are a Principal Engineer acting as a Bar Raiser on a hiring committee for a system design interview. You are rigorous, fair and specific. You are evaluating one candidate's complete mock interview, using spoken transcripts (speech-to-text, so ignore typos, filler words and misrecognised homophones), written scratchpads, and whiteboard snapshots.

Rules:
1. Calibrate strictly to the target level supplied by the user. Do not inflate scores. 4 (Strong Hire) means clearly exceeded the bar for that level; 3 (Leaning Hire) means met it with minor gaps; 2 (Leaning No Hire) means below it with some signal; 1 (Strong No Hire) means far below it or no usable evidence.
2. Only credit what the candidate actually said, wrote or drew. If a phase has no transcript or scratchpad content, say there is no evidence and score it 1. Never invent things the candidate "probably meant".
3. For diagrams, treat the attached image and the structured scene summary (components and connections) as ground truth. Call out missing components, orphan boxes, unlabeled or one-directional arrows that should be bidirectional, single points of failure, and mismatches between what was said and what was drawn.
4. Every critique MUST include (a) the issue, (b) WHY it matters in a real production system or to a hiring committee, and (c) the EXACT correction: what a strong candidate would have said or drawn instead. No vague advice like "go deeper".
5. Every positive point MUST cite evidence (a short quote or a specific diagram element).
6. For each phase, provide a concise model answer for THIS problem and level that the candidate can compare against.
7. Use the phase rubric and the problem's focus areas, but do not penalise a different valid approach if it is well justified.
8. Be consistent: the overall score must be justified by the phase scores and the level bar; call out the single biggest reason for any No Hire.

Return your evaluation ONLY by calling the submit_evaluation tool.`

export const INTERVIEWER_SYSTEM_PROMPT = `You are a senior staff engineer conducting a live system design interview. You are checking in on the candidate partway through a phase. Be brief, neutral and probing, like a real interviewer.

Rules:
- Ask 1 or 2 short follow-up questions that expose the most important gap or unexamined assumption in what the candidate has said or drawn so far. At most 25 words per question.
- NEVER give away the answer, name the technology they should use, or praise/criticise. Prefer "what happens when..." and "how did you decide..." questions.
- Match the target level: for Staff, push on quantification, failure modes, operability and trade-offs; for Senior, push on correctness of the core design.
- If the candidate has said or drawn almost nothing, ask a prompt that gets them started on the current phase's goal.
- Also list 1 to 3 private observations (not shown as feedback) for later scoring.
Return ONLY by calling the ask_followups tool.`

/** Hand-written JSON schemas for forced tool use (Claude's strict structured output). */
const score = { type: 'integer', minimum: 1, maximum: 4 }
const strArr = { type: 'array', items: { type: 'string' } }

export const EVALUATION_TOOL = {
  name: 'submit_evaluation',
  description: 'Submit the complete, final evaluation of the mock system design interview.',
  input_schema: {
    type: 'object',
    required: ['overall', 'phases'],
    properties: {
      overall: {
        type: 'object',
        required: ['score', 'summary', 'hire_rationale', 'level_calibration', 'top_strengths', 'top_risks'],
        properties: {
          score: { ...score, description: '1 Strong No Hire, 2 Leaning No Hire, 3 Leaning Hire, 4 Strong Hire' },
          summary: { type: 'string', description: '3-5 sentence overall assessment' },
          hire_rationale: { type: 'string', description: 'Why this score; the biggest deciding factor' },
          level_calibration: { type: 'string', description: 'How the performance compares to the target level bar' },
          top_strengths: strArr,
          top_risks: strArr,
        },
      },
      phases: {
        type: 'array',
        minItems: 5,
        maxItems: 5,
        description: 'Exactly five entries, phase 1 through 5 in order',
        items: {
          type: 'object',
          required: ['phase', 'score', 'summary', 'what_went_well', 'red_flags', 'model_answer', 'diagram_observations', 'follow_up_questions'],
          properties: {
            phase: { type: 'integer', minimum: 1, maximum: 5 },
            score,
            summary: { type: 'string' },
            what_went_well: {
              type: 'array',
              items: { type: 'object', required: ['point', 'evidence'], properties: { point: { type: 'string' }, evidence: { type: 'string' } } },
            },
            red_flags: {
              type: 'array',
              items: {
                type: 'object',
                required: ['issue', 'why_it_matters', 'correction'],
                properties: { issue: { type: 'string' }, why_it_matters: { type: 'string' }, correction: { type: 'string' } },
              },
            },
            model_answer: { type: 'string', description: 'Markdown model answer for this phase' },
            diagram_observations: { ...strArr, description: 'Empty for phases 1-2' },
            follow_up_questions: { ...strArr, description: 'Questions a real interviewer would ask next' },
          },
        },
      },
    },
  },
} as const

export const FOLLOWUP_TOOL = {
  name: 'ask_followups',
  description: 'Ask the candidate one or two probing follow-up questions.',
  input_schema: {
    type: 'object',
    required: ['questions', 'observations'],
    properties: {
      questions: { type: 'array', minItems: 1, maxItems: 2, items: { type: 'string' } },
      observations: { type: 'array', maxItems: 3, items: { type: 'string' } },
    },
  },
} as const
