import { useState } from 'react'
import type { Provider, Settings } from '../types'
import { Button, Modal } from './ui'

const MODELS = ['claude-sonnet-4-6', 'claude-opus-4-6']

const PROVIDERS: { id: Provider; title: string; desc: string }[] = [
  { id: 'manual', title: 'Manual: judge in a Cursor chat', desc: 'No API key. At the end you save a judge bundle (prompt + whiteboard PNGs) into this project and ask a Cursor chat agent to evaluate it. Live interviewer check-ins are off.' },
  { id: 'openai-compat', title: 'OpenAI-compatible endpoint (automatic)', desc: 'Any /v1/chat/completions server, e.g. a local relay at http://localhost:4141/v1. Uses a forced function call for structured output, with a plain-JSON fallback. Check-ins and the judge both run automatically.' },
  { id: 'cursor-cli', title: 'Cursor CLI (automatic, uses your Cursor login)', desc: 'Runs the logged-in `agent` CLI (read-only ask mode) on the saved bundle: no API key, works with SSO/VPN licences. Judge only; each call takes a minute or more, so live check-ins are off.' },
  { id: 'cursor', title: 'Cursor SDK (automatic)', desc: 'Uses your Cursor API key through the local dev server. Check-ins and the judge run automatically.' },
  { id: 'anthropic', title: 'Anthropic API (automatic)', desc: 'Direct Claude calls with tool-use structured output. Needs an Anthropic API key.' },
]

export function SettingsModal({ settings, onSave, onClose }: { settings: Settings; onSave: (s: Settings) => void; onClose: () => void }) {
  const [s, setS] = useState(settings)
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((p) => ({ ...p, [k]: v }))
  const [cli, setCli] = useState<string | null>(null)
  const checkCli = async () => {
    setCli('Checking…')
    try {
      const r = await (await fetch('/api/dev/cursor-cli/status')).json()
      setCli(r.installed ? (r.loggedIn ? `✓ ${r.detail}` : `Not logged in. Run \`agent login\` in a terminal (VPN on). ${r.detail}`) : 'Cursor CLI not installed (curl https://cursor.com/install -fsS | bash).')
    } catch {
      setCli('Could not reach the dev server.')
    }
  }
  const [models, setModels] = useState<string[]>([])
  const [modelsMsg, setModelsMsg] = useState<string | null>(null)
  const loadModels = async () => {
    setModelsMsg('Loading…')
    try {
      const res = await fetch('/api/dev/openai-compat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ baseUrl: s.compatBaseUrl, apiKey: s.compatKey, path: 'models' }),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j?.error?.message ?? j?.error ?? `HTTP ${res.status}`)
      const ids: string[] = (j.data ?? []).map((m: { id: string }) => m.id)
      setModels(ids)
      setModelsMsg(`${ids.length} models found`)
    } catch (e) {
      setModelsMsg(String((e as Error).message ?? e))
    }
  }
  const field = 'w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-accent'

  return (
    <Modal title="Settings" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <div className="rounded-lg border border-line p-3">
          <div className="mb-2 font-medium">Interviewer + judge</div>
          <div className="space-y-2">
            {PROVIDERS.map((p) => (
              <label key={p.id} className={`block cursor-pointer rounded-lg border p-2.5 ${s.provider === p.id ? 'border-accent bg-accent/10' : 'border-line'}`}>
                <span className="flex items-center gap-2 font-medium">
                  <input type="radio" checked={s.provider === p.id} onChange={() => set('provider', p.id)} />
                  {p.title}
                </span>
                <span className="mt-1 block text-xs text-slate-400">{p.desc}</span>
              </label>
            ))}
          </div>

          {s.provider === 'openai-compat' && (
            <div className="mt-3 space-y-3">
              <label className="block">
                <span className="mb-1 block text-slate-400">Base URL</span>
                <input className={field} value={s.compatBaseUrl} onChange={(e) => set('compatBaseUrl', e.target.value)} placeholder="http://localhost:4141/v1" />
              </label>
              <label className="block">
                <span className="mb-1 block text-slate-400">API key (optional)</span>
                <input className={field} type="password" autoComplete="off" value={s.compatKey} onChange={(e) => set('compatKey', e.target.value)} />
              </label>
              <label className="block">
                <span className="mb-1 block text-slate-400">Model (must support vision for whiteboard images)</span>
                <input className={field} list="compat-models" value={s.compatModel} onChange={(e) => set('compatModel', e.target.value)} />
                <datalist id="compat-models">
                  {models.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </label>
              <div className="flex items-center gap-3">
                <Button onClick={() => void loadModels()}>Load models</Button>
                {modelsMsg && <span className="text-xs text-slate-400">{modelsMsg}</span>}
              </div>
            </div>
          )}

          {s.provider === 'cursor-cli' && (
            <div className="mt-3 space-y-3">
              <label className="block">
                <span className="mb-1 block text-slate-400">CLI model (see `agent --list-models`)</span>
                <input className={field} value={s.cliModel} onChange={(e) => set('cliModel', e.target.value)} />
                <span className="mt-1 block text-xs text-slate-500">`auto` lets Cursor route. For the strictest judging try e.g. `claude-sonnet-5-thinking-high`.</span>
              </label>
              <div className="flex items-center gap-3">
                <Button onClick={() => void checkCli()}>Check CLI login</Button>
                {cli && <span className="text-xs text-slate-400">{cli}</span>}
              </div>
              <p className="text-xs text-slate-500">If calls fail with &quot;ALPN protocol failed to negotiate&quot; on a corporate network, set <code>network.useHttp1ForAgent</code> to <code>true</code> in <code>~/.cursor/cli-config.json</code>.</p>
            </div>
          )}

          {s.provider === 'cursor' && (
            <div className="mt-3 space-y-3">
              <label className="block">
                <span className="mb-1 block text-slate-400">Cursor API key (or set CURSOR_API_KEY before `npm run dev`)</span>
                <input className={field} type="password" autoComplete="off" placeholder="cursor_…" value={s.cursorKey} onChange={(e) => set('cursorKey', e.target.value)} />
              </label>
              <label className="block">
                <span className="mb-1 block text-slate-400">Cursor model id</span>
                <input className={field} value={s.cursorModel} onChange={(e) => set('cursorModel', e.target.value)} />
                <span className="mt-1 block text-xs text-slate-500">Use `auto` to let Cursor choose. For the strictest judging pick your strongest available model.</span>
              </label>
            </div>
          )}

          {s.provider === 'anthropic' && (
            <div className="mt-3 space-y-3">
              <label className="block">
                <span className="mb-1 block text-slate-400">Anthropic API key</span>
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
            </div>
          )}
        </div>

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
        <label className={`flex items-center gap-2 ${s.provider === 'manual' ? 'opacity-50' : ''}`}>
          <input type="checkbox" disabled={s.provider === 'manual'} checked={s.activeInterviewer} onChange={(e) => set('activeInterviewer', e.target.checked)} />
          Active interviewer: automatic mid-phase check-in question
        </label>

        <p className="rounded-lg bg-panel2 p-3 text-xs text-slate-400">
          Keys are stored only in this browser&apos;s localStorage and sent per request to the local dev server (<code>/api/anthropic</code>, <code>/api/openai</code>, <code>/api/dev/cursor</code>), which forwards them to the vendor. They are never written to disk or the repo.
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
