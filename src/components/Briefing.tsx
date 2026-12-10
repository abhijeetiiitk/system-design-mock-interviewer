import { PHASES } from '../data/phases'
import { LEVEL_LABEL } from '../lib/prompts'
import type { Provider, Session } from '../types'
import { Badge, Button, Card } from './ui'

export function Briefing({ session, provider, hasKey, onStart, onBack, onSettings }: { session: Session; provider: Provider; hasKey: boolean; onStart: () => void; onBack: () => void; onSettings: () => void }) {
  const p = session.problem
  return (
    <div className="mx-auto max-w-3xl px-5 py-8">
      <button className="mb-4 text-sm text-slate-400 hover:text-white" onClick={onBack}>
        ← Back
      </button>
      <div className="mb-2 flex items-center gap-2">
        <Badge tone="blue">{LEVEL_LABEL[session.level]}</Badge>
        {session.guided && <Badge tone="green">Guided</Badge>}
      </div>
      <h1 className="text-2xl font-semibold">{p.title}</h1>
      <p className="mt-3 text-lg text-slate-300">{p.prompt}</p>

      {session.guided && p.functionalRequirements.length > 0 && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <Card className="p-4">
            <div className="mb-2 text-sm font-semibold text-slate-400">FUNCTIONAL REQUIREMENTS</div>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {p.functionalRequirements.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </Card>
          <Card className="p-4">
            <div className="mb-2 text-sm font-semibold text-slate-400">SCALE</div>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {p.scale.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </Card>
        </div>
      )}
      {!session.guided && (
        <p className="mt-4 rounded-lg bg-panel p-3 text-sm text-slate-400">Realistic mode: nothing is given beyond the prompt. Ask yourself the clarifying questions out loud and state your assumptions.</p>
      )}

      <Card className="mt-6 p-4">
        <div className="mb-3 text-sm font-semibold text-slate-400">HOW THE 45 MINUTES WORK</div>
        <ol className="space-y-3">
          {PHASES.map((ph) => (
            <li key={ph.id} className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/20 text-xs font-semibold text-accent">{ph.id}</span>
              <div className="text-sm">
                <div className="font-medium">
                  {ph.name} <span className="font-normal text-slate-500">· {ph.minutes} min · {ph.canvas ? 'whiteboard' : 'scratchpad'}</span>
                </div>
                <div className="text-slate-400">{ph.goal}</div>
              </div>
            </li>
          ))}
        </ol>
      </Card>

      <ul className="mt-4 space-y-1 text-sm text-slate-400">
        <li>• Talk out loud; your speech is transcribed per phase. You can edit or mute any time.</li>
        <li>• The whiteboard is snapshotted automatically at the end of phases 3, 4 and 5.</li>
        <li>• When time runs out you get a 15 s warning, then the next phase starts automatically.</li>
      </ul>

      {provider === 'manual' && (
        <div className="mt-4 flex items-center justify-between rounded-lg border border-line bg-panel p-3 text-sm text-slate-400">
          Judging: manual. At the end you will save a bundle and have a Cursor chat agent evaluate it (live interviewer check-ins are off).
          <Button onClick={onSettings}>Change</Button>
        </div>
      )}
      {provider === 'cursor-cli' && (
        <div className="mt-4 flex items-center justify-between rounded-lg border border-line bg-panel p-3 text-sm text-slate-400">
          Judging: Cursor CLI (your Cursor login). Expect 1–5 minutes at the end; live check-ins are off.
          <Button onClick={onSettings}>Change</Button>
        </div>
      )}
      {provider === 'openai-compat' && (
        <div className="mt-4 flex items-center justify-between rounded-lg border border-line bg-panel p-3 text-sm text-slate-400">
          Interviewer and judge: OpenAI-compatible endpoint. Live check-ins and the final evaluation run automatically.
          <Button onClick={onSettings}>Change</Button>
        </div>
      )}
      {!hasKey && (
        <div className="mt-4 flex items-center justify-between rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
          No API key set for the selected judge: you can still run the interview, but you will need one (or the manual route) afterwards.
          <Button onClick={onSettings}>Open settings</Button>
        </div>
      )}

      <div className="mt-8 flex justify-end">
        <Button variant="primary" className="px-6 py-2.5 text-base" onClick={onStart}>
          Start interview ▶
        </Button>
      </div>
    </div>
  )
}
