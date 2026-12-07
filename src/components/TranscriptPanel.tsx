import { useEffect, useRef, useState } from 'react'
import { PHASES } from '../data/phases'
import type { PhaseId, TranscriptSegment } from '../types'
import { AutoTextarea } from './ui'

export function TranscriptPanel({
  segments,
  currentPhase,
  interim,
  onEdit,
  onDelete,
  onAdd,
}: {
  segments: TranscriptSegment[]
  currentPhase: PhaseId
  interim: string
  onEdit: (id: string, text: string) => void
  onDelete: (id: string) => void
  onAdd: (text: string) => void
}) {
  const [view, setView] = useState<PhaseId | 'all'>(currentPhase)
  const [draft, setDraft] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const follow = useRef(true)

  useEffect(() => setView(currentPhase), [currentPhase])

  const shown = view === 'all' ? segments : segments.filter((s) => s.phase === view)
  useEffect(() => {
    if (follow.current) endRef.current?.scrollIntoView({ block: 'end' })
  }, [shown.length, interim])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap gap-1 border-b border-line p-2 text-xs">
        {(['all', ...PHASES.map((p) => p.id)] as const).map((v) => (
          <button
            key={v}
            onClick={() => setView(v)}
            className={`rounded-md px-2 py-1 ${view === v ? 'bg-accent/25 text-white' : 'bg-panel2 text-slate-400 hover:text-white'} ${v === currentPhase ? 'ring-1 ring-accent/60' : ''}`}
          >
            {v === 'all' ? 'All' : `P${v}`}
          </button>
        ))}
      </div>
      <div
        className="min-h-0 flex-1 space-y-2 overflow-auto p-3"
        onScroll={(e) => {
          const el = e.currentTarget
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
        }}
      >
        {shown.length === 0 && !interim && <p className="text-sm text-slate-500">Your speech will appear here. Every segment is editable; fix mis-heard terms before the judge reads them.</p>}
        {shown.map((s, i) => (
          <div key={s.id} className="group rounded-lg bg-panel2/60 p-2">
            {(view === 'all' && (i === 0 || shown[i - 1].phase !== s.phase)) && <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-accent">Phase {s.phase} · {PHASES[s.phase - 1].short}</div>}
            <div className="flex items-start gap-2">
              <AutoTextarea value={s.text} onChange={(v) => onEdit(s.id, v)} className="w-full bg-transparent text-sm leading-snug focus:bg-bg/60" />
              <div className="flex shrink-0 flex-col items-end gap-1">
                <span className="text-[10px] text-slate-500">{s.source === 'manual' ? 'typed' : s.source}</span>
                <button className="text-xs text-slate-500 opacity-0 hover:text-red-400 group-hover:opacity-100" onClick={() => onDelete(s.id)} title="Delete segment">
                  ✕
                </button>
              </div>
            </div>
          </div>
        ))}
        {interim && (view === 'all' || view === currentPhase) && <div className="rounded-lg border border-dashed border-line p-2 text-sm italic text-slate-400">{interim}…</div>}
        <div ref={endRef} />
      </div>
      <form
        className="flex gap-2 border-t border-line p-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (draft.trim()) {
            onAdd(draft.trim())
            setDraft('')
          }
        }}
      >
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Type to add to this phase's transcript…" className="min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 text-sm focus:border-accent" />
        <button className="rounded-lg bg-panel2 px-3 text-sm hover:brightness-125">Add</button>
      </form>
    </div>
  )
}
