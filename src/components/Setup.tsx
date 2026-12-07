import { useState } from 'react'
import { PHASES, TOTAL_MINUTES } from '../data/phases'
import { PROBLEMS, customProblem } from '../data/problems'
import { LEVEL_BAR, LEVEL_LABEL } from '../lib/prompts'
import type { Level, Problem, Session } from '../types'
import { Badge, Button, Card } from './ui'

export function Setup({
  saved,
  onResume,
  onDiscard,
  onContinue,
  onSettings,
  hasKey,
}: {
  saved: Session | null
  onResume: () => void
  onDiscard: () => void
  onContinue: (p: Problem, level: Level, guided: boolean) => void
  onSettings: () => void
  hasKey: boolean
}) {
  const [problemId, setProblemId] = useState<string>(PROBLEMS[0].id)
  const [custom, setCustom] = useState('')
  const [level, setLevel] = useState<Level>('L6')
  const [guided, setGuided] = useState(false)
  const isCustom = problemId === 'custom'
  const problem = isCustom ? customProblem(custom) : PROBLEMS.find((p) => p.id === problemId)!
  const canContinue = !isCustom || custom.trim().length > 15

  return (
    <div className="mx-auto max-w-5xl px-5 py-8">
      <header className="mb-8 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">System Design Mock Interviewer</h1>
          <p className="mt-1 text-slate-400">Talk through it, draw it, get graded by a strict bar-raiser. {TOTAL_MINUTES} minutes, five timed phases.</p>
        </div>
        <Button onClick={onSettings}>
          ⚙ Settings {!hasKey && <span className="h-2 w-2 rounded-full bg-amber-400" title="API key missing" />}
        </Button>
      </header>

      {saved && !saved.finishedAt && (
        <Card className="mb-6 flex items-center justify-between gap-4 border-accent/40 p-4">
          <div>
            <div className="font-medium">Unfinished interview: {saved.problem.title}</div>
            <div className="text-sm text-slate-400">
              {LEVEL_LABEL[saved.level]} · phase {saved.phaseIndex + 1} of 5 · {saved.transcript.length} transcript segments
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="primary" onClick={onResume}>
              Resume
            </Button>
            <Button onClick={onDiscard}>Discard</Button>
          </div>
        </Card>
      )}
      {saved?.finishedAt && (
        <Card className="mb-6 flex items-center justify-between gap-4 p-4">
          <div>
            <div className="font-medium">Last result: {saved.problem.title}</div>
            <div className="text-sm text-slate-400">{saved.evaluation ? 'Evaluation ready' : 'No evaluation yet'}</div>
          </div>
          <div className="flex gap-2">
            <Button variant="primary" onClick={onResume}>
              View
            </Button>
            <Button onClick={onDiscard}>Discard</Button>
          </div>
        </Card>
      )}

      <ol className="mb-8 grid gap-3 sm:grid-cols-3">
        {[
          ['1', 'Clarify the problem', 'Pick a problem and a level. Optionally turn on guided mode to see requirements and scale up front.'],
          ['2', 'Build the design', 'Speak your reasoning, write requirements and APIs, draw the architecture on the whiteboard.'],
          ['3', 'Use the feedback', 'A strict judge scores each phase 1–4 with the why and the exact correction.'],
        ].map(([n, t, d]) => (
          <li key={n} className="rounded-xl border border-line bg-panel p-4">
            <div className="mb-1 text-xs font-semibold text-accent">STEP {n}</div>
            <div className="font-medium">{t}</div>
            <div className="mt-1 text-sm text-slate-400">{d}</div>
          </li>
        ))}
      </ol>

      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-400">Choose a problem</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {PROBLEMS.map((p) => (
          <button
            key={p.id}
            onClick={() => setProblemId(p.id)}
            className={`rounded-xl border p-4 text-left transition ${problemId === p.id ? 'border-accent bg-accent/10' : 'border-line bg-panel hover:bg-panel2'}`}
          >
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="font-medium">{p.title}</span>
              <Badge tone={p.difficulty === 'hard' ? 'red' : 'amber'}>{p.difficulty}</Badge>
            </div>
            <p className="line-clamp-3 text-sm text-slate-400">{p.prompt}</p>
          </button>
        ))}
        <button
          onClick={() => setProblemId('custom')}
          className={`rounded-xl border border-dashed p-4 text-left transition ${isCustom ? 'border-accent bg-accent/10' : 'border-line bg-panel hover:bg-panel2'}`}
        >
          <div className="mb-1 font-medium">＋ Custom problem</div>
          <p className="text-sm text-slate-400">Paste your own prompt, such as a question from your target company.</p>
        </button>
      </div>
      {isCustom && (
        <textarea
          autoFocus
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="Design a …"
          className="mt-3 h-28 w-full rounded-xl border border-line bg-panel p-3 text-sm focus:border-accent"
        />
      )}

      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <div>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-400">Target level</h2>
          <div className="grid gap-3">
            {(['L5', 'L6'] as Level[]).map((l) => (
              <button
                key={l}
                onClick={() => setLevel(l)}
                className={`rounded-xl border p-4 text-left ${level === l ? 'border-accent bg-accent/10' : 'border-line bg-panel hover:bg-panel2'}`}
              >
                <div className="font-medium">{LEVEL_LABEL[l]}</div>
                <div className="mt-1 text-sm text-slate-400">{LEVEL_BAR[l].replace(/^.*? bar: /, '')}</div>
              </button>
            ))}
          </div>
        </div>
        <div>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-400">Mode</h2>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-panel p-4">
            <input type="checkbox" className="mt-1" checked={guided} onChange={(e) => setGuided(e.target.checked)} />
            <span>
              <span className="font-medium">Guided mode</span>
              <span className="mt-1 block text-sm text-slate-400">
                Show the functional requirements and scale up front (like a guided practice). Leave off for a realistic interview where you derive them. The judge knows which mode you used.
              </span>
            </span>
          </label>
          <div className="mt-4 rounded-xl border border-line bg-panel p-4 text-sm text-slate-400">
            <div className="mb-2 font-medium text-slate-200">Delivery framework</div>
            {PHASES.map((p) => (
              <div key={p.id} className="flex justify-between py-0.5">
                <span>
                  {p.id}. {p.name}
                </span>
                <span>{p.minutes} min</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-8 flex justify-end">
        <Button variant="primary" className="px-6 py-2.5 text-base" disabled={!canContinue} onClick={() => onContinue(problem, level, guided)}>
          Continue →
        </Button>
      </div>
    </div>
  )
}
