import type { CheckIn, PhaseId } from '../types'
import { Button, Spinner } from './ui'

export function InterviewerPanel({
  checkIns,
  phase,
  loading,
  error,
  auto,
  available,
  onAsk,
}: {
  checkIns: CheckIn[]
  phase: PhaseId
  loading: boolean
  error: string | null
  auto: boolean
  available: boolean
  onAsk: () => void
}) {
  const mine = checkIns.filter((c) => c.phase === phase)
  const latest = mine[mine.length - 1]
  return (
    <div className="border-b border-line p-3">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Interviewer {auto && <span className="font-normal normal-case text-slate-500">· auto check-in at half time</span>}</div>
        <Button className="!px-2 !py-1 text-xs" onClick={onAsk} disabled={loading || !available} title={available ? undefined : 'Needs the OpenAI-compatible, Cursor SDK or Anthropic provider (Settings)'}>
          {loading ? <Spinner /> : '💬'} Ask me something
        </Button>
      </div>
      {latest ? (
        <div className="rounded-lg border border-accent/30 bg-accent/10 p-3 text-sm">
          {latest.questions.map((q) => (
            <p key={q} className="leading-snug">
              “{q}”
            </p>
          ))}
          <p className="mt-2 text-xs text-slate-500">Answer out loud; it is part of this phase&apos;s transcript.</p>
        </div>
      ) : (
        <p className="text-sm text-slate-500">{available ? 'No questions yet for this phase.' : 'Live check-ins are off with this judge provider (manual / Cursor CLI). Use the OpenAI-compatible, Cursor SDK or Anthropic provider to enable them.'}</p>
      )}
      {error && <div className="mt-2 rounded-md bg-red-500/10 p-2 text-xs text-red-300">{error}</div>}
    </div>
  )
}
