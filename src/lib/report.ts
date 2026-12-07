import { PHASES } from '../data/phases'
import { transcriptFor } from '../state/session'
import type { Session } from '../types'
import { SCORE_LABEL, weightedAverage } from './evaluation'
import { LEVEL_LABEL } from './prompts'
import { sceneSummaryToText } from './scene'

const bullets = (xs: string[]) => (xs.length ? xs.map((x) => `- ${x}`).join('\n') : '_None_')

export function buildMarkdownReport(s: Session, opts: { embedImages?: boolean } = {}): string {
  const e = s.evaluation
  const date = new Date(s.finishedAt ?? s.startedAt).toLocaleString()
  const out: string[] = [
    `# System Design Mock Interview: ${s.problem.title}`,
    `*${LEVEL_LABEL[s.level]} · ${date}${s.guided ? ' · guided mode' : ''}*`,
    '',
    `> ${s.problem.prompt}`,
    '',
  ]

  if (e) {
    out.push(
      `## Overall: ${e.overall.score}/4 — ${SCORE_LABEL[e.overall.score]}`,
      `*Weighted phase average: ${weightedAverage(e).toFixed(2)}*`,
      '',
      e.overall.summary,
      '',
      `**Why:** ${e.overall.hire_rationale}`,
      '',
      `**Level calibration:** ${e.overall.level_calibration}`,
      '',
      '### Top strengths',
      bullets(e.overall.top_strengths),
      '',
      '### Top risks',
      bullets(e.overall.top_risks),
      '',
      '## Score breakdown',
      '| Phase | Score | Verdict |',
      '|---|---|---|',
      ...e.phases.map((p) => `| ${p.phase}. ${PHASES[p.phase - 1].name} | ${p.score}/4 | ${SCORE_LABEL[p.score]} |`),
      '',
    )
    for (const p of e.phases) {
      const cfg = PHASES[p.phase - 1]
      out.push(`## Phase ${p.phase}: ${cfg.name} (${p.score}/4)`, '', p.summary, '')
      out.push('### What went well')
      out.push(p.what_went_well.length ? p.what_went_well.map((w) => `- **${w.point}** — _${w.evidence}_`).join('\n') : '_None_', '')
      out.push('### Red flags & corrections')
      out.push(
        p.red_flags.length
          ? p.red_flags.map((r) => `- **${r.issue}**\n  - *Why it matters:* ${r.why_it_matters}\n  - *Correction:* ${r.correction}`).join('\n')
          : '_None_',
        '',
      )
      if (p.diagram_observations.length) out.push('### Diagram observations', bullets(p.diagram_observations), '')
      out.push('### Model answer', p.model_answer || '_Not provided_', '')
      out.push('### Follow-up questions an interviewer would ask', bullets(p.follow_up_questions), '')
    }
  } else {
    out.push('_No evaluation was generated for this session._', '')
  }

  out.push('---', '# Appendix: your raw material', '')
  for (const p of PHASES) {
    out.push(`## Phase ${p.id}: ${p.name} — transcript`, transcriptFor(s, p.id) || '_empty_', '')
    if (p.id <= 2) out.push(`### Scratchpad`, s.scratchpads[String(p.id) as '1' | '2'].trim() || '_empty_', '')
    const snap = s.snapshots.find((x) => x.phase === p.id)
    if (snap) {
      out.push('### Diagram', '```text', sceneSummaryToText(snap.sceneSummary), '```', '')
      if (opts.embedImages) out.push(`![Phase ${p.id} diagram](${snap.png})`, '')
    }
  }
  return out.join('\n')
}

export function download(filename: string, data: string | Blob, mime = 'text/markdown') {
  const blob = typeof data === 'string' ? new Blob([data], { type: mime }) : data
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadDataUrl(filename: string, dataUrl: string) {
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = filename
  a.click()
}

export const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
