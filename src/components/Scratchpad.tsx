import { useState } from 'react'
import ReactMarkdown from 'react-markdown'
import type { PhaseConfig } from '../types'
import { Button } from './ui'

export function Scratchpad({ phase, value, onChange }: { phase: PhaseConfig; value: string; onChange: (v: string) => void }) {
  const [preview, setPreview] = useState(false)
  const insert = (text: string) => onChange(value ? `${value.replace(/\s*$/, '')}\n\n${text}` : text)

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-2">
        <span className="mr-1 text-xs uppercase tracking-wide text-slate-500">Quick insert</span>
        {phase.scratchpadTemplates?.map((t) => (
          <Button key={t.label} variant="subtle" className="!px-2 !py-1 text-xs" onClick={() => insert(t.text)}>
            + {t.label}
          </Button>
        ))}
        <div className="ml-auto flex overflow-hidden rounded-lg border border-line text-xs">
          <button className={`px-3 py-1 ${!preview ? 'bg-panel2' : ''}`} onClick={() => setPreview(false)}>
            Edit
          </button>
          <button className={`px-3 py-1 ${preview ? 'bg-panel2' : ''}`} onClick={() => setPreview(true)}>
            Preview
          </button>
        </div>
      </div>
      {preview ? (
        <div className="md min-h-0 flex-1 overflow-auto p-4 text-sm">{value.trim() ? <ReactMarkdown>{value}</ReactMarkdown> : <span className="text-slate-500">Nothing yet.</span>}</div>
      ) : (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          placeholder={`Write your ${phase.name.toLowerCase()} here (Markdown). Use the quick-insert buttons for structure.`}
          className="min-h-0 flex-1 resize-none bg-transparent p-4 font-mono text-sm leading-relaxed placeholder:text-slate-600"
        />
      )}
    </div>
  )
}
