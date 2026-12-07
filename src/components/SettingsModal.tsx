import { useState } from 'react'
import type { Settings } from '../types'
import { Button, Modal } from './ui'

const MODELS = ['claude-sonnet-4-6', 'claude-opus-4-6']

export function SettingsModal({ settings, onSave, onClose }: { settings: Settings; onSave: (s: Settings) => void; onClose: () => void }) {
  const [s, setS] = useState(settings)
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((p) => ({ ...p, [k]: v }))
  const field = 'w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-accent'

  return (
    <Modal title="Settings" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <label className="block">
          <span className="mb-1 block text-slate-400">Anthropic API key (interviewer + judge)</span>
          <input className={field} type="password" autoComplete="off" placeholder="sk-ant-…" value={s.anthropicKey} onChange={(e) => set('anthropicKey', e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block text-slate-400">Claude model</span>
          <input className={field} list="models" value={s.model} onChange={(e) => set('model', e.target.value)} />
          <datalist id="models">
            {MODELS.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          <span className="mt-1 block text-xs text-slate-500">Any model id your key can access; it must support vision and tool use.</span>
        </label>

        <div className="rounded-lg border border-line p-3">
          <div className="mb-2 font-medium">Speech-to-text</div>
          <div className="flex gap-4">
            {(['webspeech', 'whisper'] as const).map((e) => (
              <label key={e} className="flex items-center gap-2">
                <input type="radio" checked={s.sttEngine === e} onChange={() => set('sttEngine', e)} />
                {e === 'webspeech' ? 'Browser (Web Speech API)' : 'OpenAI Whisper'}
              </label>
            ))}
          </div>
          {s.sttEngine === 'whisper' && (
            <label className="mt-3 block">
              <span className="mb-1 block text-slate-400">OpenAI API key</span>
              <input className={field} type="password" autoComplete="off" placeholder="sk-…" value={s.openaiKey} onChange={(e) => set('openaiKey', e.target.value)} />
            </label>
          )}
          <label className="mt-3 block">
            <span className="mb-1 block text-slate-400">Language</span>
            <input className={field} value={s.lang} onChange={(e) => set('lang', e.target.value)} />
          </label>
        </div>

        <label className="flex items-center gap-2">
          <input type="checkbox" checked={s.pushToTalk} onChange={(e) => set('pushToTalk', e.target.checked)} />
          Push-to-talk (hold <kbd className="rounded bg-panel2 px-1">`</kbd> or the mic button)
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={s.activeInterviewer} onChange={(e) => set('activeInterviewer', e.target.checked)} />
          Active interviewer: automatic mid-phase check-in question
        </label>

        <p className="rounded-lg bg-panel2 p-3 text-xs text-slate-400">
          Keys are stored only in this browser&apos;s localStorage and sent per request through the local dev-server proxy (<code>/api/anthropic</code>,{' '}
          <code>/api/openai</code>) to the vendor. They are never written to disk or the repo.
        </p>

        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => {
              onSave(s)
              onClose()
            }}
          >
            Save
          </Button>
        </div>
      </div>
    </Modal>
  )
}
