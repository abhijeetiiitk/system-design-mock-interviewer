import { useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { PHASES } from '../data/phases'
import { SCORE_LABEL, weightedAverage } from '../lib/evaluation'
import { LEVEL_LABEL } from '../lib/prompts'
import { buildMarkdownReport, download, downloadDataUrl, slug } from '../lib/report'
import { sceneSummaryToText } from '../lib/scene'
import { formatClock, transcriptFor } from '../state/session'
import type { Evaluation, PhaseEvaluation, Provider, Session } from '../types'
import { ManualJudge } from './ManualJudge'
import { Badge, Button, Card, Spinner } from './ui'

const TONE: Record<number, string> = { 1: 'bg-red-500', 2: 'bg-orange-500', 3: 'bg-lime-500', 4: 'bg-emerald-500' }
const TEXT_TONE: Record<number, string> = { 1: 'text-red-400', 2: 'text-orange-400', 3: 'text-lime-400', 4: 'text-emerald-400' }

type Tab = 'overview' | 'diagrams' | 'transcript' | `p${1 | 2 | 3 | 4 | 5}`

function ScoreBar({ score }: { score: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-panel2">
        <div className={`h-full rounded-full ${TONE[score]}`} style={{ width: `${(score / 4) * 100}%` }} />
      </div>
      <span className={`w-6 text-right text-sm font-semibold ${TEXT_TONE[score]}`}>{score}</span>
    </div>
  )
}

function PhaseDetail({ p, session }: { p: PhaseEvaluation; session: Session }) {
  const cfg = PHASES[p.phase - 1]
  const snap = session.snapshots.find((s) => s.phase === p.phase)
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">
          Phase {p.phase}: {cfg.name}
        </h2>
        <Badge tone={p.score >= 3 ? 'green' : p.score === 2 ? 'amber' : 'red'}>
          {p.score}/4 · {SCORE_LABEL[p.score]}
        </Badge>
      </div>
      <p className="text-slate-300">{p.summary}</p>

      {cfg.canvas && (
        <Card className="p-3">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Your diagram at the end of this phase</div>
          {snap?.png ? <img src={snap.png} alt={`Phase ${p.phase} diagram`} className="max-h-96 w-full rounded-lg bg-white object-contain" /> : <p className="text-sm text-slate-500">No diagram was captured.</p>}
          {p.diagram_observations.length > 0 && (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-300">
              {p.diagram_observations.map((o, i) => (
                <li key={i}>{o}</li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <section>
        <h3 className="mb-2 font-semibold text-emerald-300">What went well</h3>
        {p.what_went_well.length === 0 && <p className="text-sm text-slate-500">Nothing the judge could credit.</p>}
        <ul className="space-y-2">
          {p.what_went_well.map((w, i) => (
            <li key={i} className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 text-sm">
              <div className="font-medium">{w.point}</div>
              <div className="mt-0.5 text-slate-400">Evidence: {w.evidence}</div>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3 className="mb-2 font-semibold text-red-300">Red flags & corrections</h3>
        {p.red_flags.length === 0 && <p className="text-sm text-slate-500">None flagged.</p>}
        <ul className="space-y-2">
          {p.red_flags.map((r, i) => (
            <li key={i} className="rounded-lg border border-red-500/20 bg-red-500/5 p-3 text-sm">
              <div className="font-medium">{r.issue}</div>
              <div className="mt-1 text-slate-400">
                <b className="text-slate-300">Why it matters:</b> {r.why_it_matters}
              </div>
              <div className="mt-1 text-slate-400">
                <b className="text-emerald-300">Do this instead:</b> {r.correction}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3 className="mb-2 font-semibold">Model answer</h3>
        <div className="md rounded-lg bg-panel2 p-4 text-sm">{p.model_answer ? <ReactMarkdown>{p.model_answer}</ReactMarkdown> : <span className="text-slate-500">Not provided.</span>}</div>
      </section>

      {p.follow_up_questions.length > 0 && (
        <section>
          <h3 className="mb-2 font-semibold">Expect these follow-ups</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-300">
            {p.follow_up_questions.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

export function Results({
  session,
  evaluating,
  provider,
  onRetry,
  onNew,
  onSettings,
  onEvaluation,
}: {
  session: Session
  evaluating: boolean
  provider: Provider
  onRetry: () => void
  onNew: () => void
  onSettings: () => void
  onEvaluation: (e: Evaluation) => void
}) {
  const [tab, setTab] = useState<Tab>('overview')
  const [printAll, setPrintAll] = useState(false)
  const e = session.evaluation
  const base = `sdmi-${slug(session.problem.title)}-${session.level}`

  const exportPdf = () => {
    setPrintAll(true)
    setTimeout(() => {
      window.print()
      setPrintAll(false)
    }, 300)
  }

  const header = (
    <header className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-line bg-panel px-5 py-3">
      <div>
        <div className="font-semibold">{session.problem.title}</div>
        <div className="text-xs text-slate-400">
          {LEVEL_LABEL[session.level]} · {formatClock(Object.values(session.spent).reduce((a, b) => a + b, 0))} spent
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {e && (
          <>
            <Button onClick={() => download(`${base}.md`, buildMarkdownReport(session, { embedImages: true }))}>⬇ Markdown</Button>
            <Button onClick={exportPdf}>⬇ PDF</Button>
          </>
        )}
        {provider !== 'manual' && (
          <Button onClick={onRetry} disabled={evaluating}>
            ↻ Re-run judge
          </Button>
        )}
        <Button variant="primary" onClick={onNew}>
          New interview
        </Button>
      </div>
    </header>
  )

  if (evaluating || !e) {
    return (
      <div className="flex h-full flex-col">
        {header}
        <div className="flex flex-1 flex-col items-center gap-4 overflow-auto p-8 text-center [&>*:first-child]:mt-auto [&>*:last-child]:mb-auto">
          {evaluating ? (
            <>
              <Spinner className="!h-8 !w-8" />
              <div className="text-lg font-medium">The bar-raiser is reviewing your interview…</div>
              <div className="max-w-md text-sm text-slate-400">Reading 5 transcripts, your scratchpads and 3 whiteboard snapshots. This takes 30–90 seconds with an API, and a few minutes through the Cursor CLI.</div>
            </>
          ) : provider === 'manual' ? (
            <ManualJudge session={session} onEvaluation={onEvaluation} />
          ) : (
            <>
              <div className="text-lg font-medium">Evaluation not available</div>
              {session.evaluationError && <div className="max-w-xl rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{session.evaluationError}</div>}
              <div className="flex gap-2">
                <Button onClick={onSettings}>⚙ Settings</Button>
                <Button variant="primary" onClick={onRetry}>
                  Try again
                </Button>
              </div>
              <div className="text-xs text-slate-500">Your transcripts and diagrams are saved; nothing is lost. Or judge it in a Cursor chat instead:</div>
              <ManualJudge session={session} onEvaluation={onEvaluation} />
            </>
          )}
        </div>
      </div>
    )
  }

  const avg = weightedAverage(e)
  const tabs: [Tab, string][] = [
    ['overview', 'Overview'],
    ...PHASES.map((p) => [`p${p.id}` as Tab, `${p.id}. ${p.short}`] as [Tab, string]),
    ['diagrams', 'Diagrams'],
    ['transcript', 'Transcripts'],
  ]

  const overview = (
    <div className="space-y-6">
      <Card className="flex flex-wrap items-center gap-6 p-5">
        <div className="text-center">
          <div className={`text-6xl font-bold ${TEXT_TONE[e.overall.score]}`}>{e.overall.score}<span className="text-2xl text-slate-500">/4</span></div>
          <div className={`mt-1 font-semibold ${TEXT_TONE[e.overall.score]}`}>{SCORE_LABEL[e.overall.score]}</div>
          <div className="mt-1 text-xs text-slate-500">weighted phase avg {avg.toFixed(2)}</div>
        </div>
        <div className="min-w-64 flex-1">
          <p className="text-slate-200">{e.overall.summary}</p>
          <p className="mt-2 text-sm text-slate-400">
            <b className="text-slate-300">Why:</b> {e.overall.hire_rationale}
          </p>
          <p className="mt-2 text-sm text-slate-400">
            <b className="text-slate-300">Level calibration ({LEVEL_LABEL[session.level]}):</b> {e.overall.level_calibration}
          </p>
        </div>
      </Card>

      <Card className="p-5">
        <h3 className="mb-3 font-semibold">Scorecard</h3>
        <div className="space-y-3">
          {e.phases.map((p) => (
            <button key={p.phase} className="block w-full text-left" onClick={() => setTab(`p${p.phase}` as Tab)}>
              <div className="mb-1 flex justify-between text-sm">
                <span>
                  {p.phase}. {PHASES[p.phase - 1].name}
                </span>
                <span className="text-slate-500">{SCORE_LABEL[p.score]}</span>
              </div>
              <ScoreBar score={p.score} />
            </button>
          ))}
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-5">
          <h3 className="mb-2 font-semibold text-emerald-300">Top strengths</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">{e.overall.top_strengths.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </Card>
        <Card className="p-5">
          <h3 className="mb-2 font-semibold text-red-300">Top risks</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">{e.overall.top_risks.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </Card>
      </div>
    </div>
  )

  const diagrams = (
    <div className="space-y-5">
      {PHASES.filter((p) => p.canvas).map((p) => {
        const snap = session.snapshots.find((s) => s.phase === p.id)
        return (
          <Card key={p.id} className="p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-semibold">
                Phase {p.id}: {p.name}
              </h3>
              {snap && (
                <div className="no-print flex gap-2">
                  {snap.png && (
                    <Button className="!py-1 text-xs" onClick={() => downloadDataUrl(`${base}-phase${p.id}.png`, snap.png)}>
                      PNG
                    </Button>
                  )}
                  <Button className="!py-1 text-xs" onClick={() => download(`${base}-phase${p.id}.excalidraw.json`, snap.sceneJson, 'application/json')}>
                    Scene JSON
                  </Button>
                </div>
              )}
            </div>
            {snap?.png ? <img src={snap.png} alt="" className="max-h-[28rem] w-full rounded-lg bg-white object-contain" /> : <p className="text-sm text-slate-500">No diagram captured.</p>}
            {snap && <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-bg p-3 text-xs text-slate-400">{sceneSummaryToText(snap.sceneSummary)}</pre>}
          </Card>
        )
      })}
    </div>
  )

  const transcripts = (
    <div className="space-y-5">
      {PHASES.map((p) => (
        <Card key={p.id} className="p-4">
          <h3 className="mb-2 font-semibold">
            Phase {p.id}: {p.name}
          </h3>
          <p className="whitespace-pre-wrap text-sm text-slate-300">{transcriptFor(session, p.id) || <span className="text-slate-500">(empty)</span>}</p>
          {p.id <= 2 && session.scratchpads[String(p.id) as '1' | '2'].trim() && (
            <div className="md mt-3 rounded-lg bg-bg p-3 text-sm">
              <ReactMarkdown>{session.scratchpads[String(p.id) as '1' | '2']}</ReactMarkdown>
            </div>
          )}
        </Card>
      ))}
    </div>
  )

  return (
    <div className="print-area flex h-full flex-col">
      {header}
      <nav className="no-print flex gap-1 overflow-x-auto border-b border-line px-4 pt-2">
        {tabs.map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`whitespace-nowrap rounded-t-lg px-3 py-2 text-sm ${tab === id ? 'bg-panel text-white' : 'text-slate-400 hover:text-white'}`}>
            {label}
          </button>
        ))}
      </nav>
      <main className="min-h-0 flex-1 overflow-auto p-5">
        <div className="mx-auto max-w-4xl">
          {printAll ? (
            <div className="space-y-8">
              {overview}
              {e.phases.map((p) => (
                <div key={p.phase} className="print-break">
                  <PhaseDetail p={p} session={session} />
                </div>
              ))}
              <div className="print-break">{diagrams}</div>
            </div>
          ) : tab === 'overview' ? (
            overview
          ) : tab === 'diagrams' ? (
            diagrams
          ) : tab === 'transcript' ? (
            transcripts
          ) : (
            <PhaseDetail p={e.phases[Number(tab.slice(1)) - 1]} session={session} />
          )}
        </div>
      </main>
    </div>
  )
}
