import { useState } from 'react'
import { bundleId, chatPrompt, loadBundleEvaluation, parsePastedEvaluation, saveBundle } from '../lib/bundle'
import type { Evaluation, Session } from '../types'
import { Button, Card, Spinner } from './ui'

/** Judge the interview in a Cursor chat: save a bundle, let the agent write evaluation.json, load it back. */
export function ManualJudge({ session, onEvaluation }: { session: Session; onEvaluation: (e: Evaluation) => void }) {
  const [dir, setDir] = useState<string | null>(null)
  const [busy, setBusy] = useState<'save' | 'load' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pasted, setPasted] = useState('')
  const [copied, setCopied] = useState(false)
  const id = bundleId(session)

  const run = async (kind: 'save' | 'load', fn: () => Promise<void>) => {
    setBusy(kind)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(String((e as Error).message ?? e))
    } finally {
      setBusy(null)
    }
  }

  const prompt = dir ? chatPrompt(dir) : ''

  return (
    <Card className="mx-auto w-full max-w-2xl p-5 text-left">
      <h2 className="text-lg font-semibold">Judge this interview in a Cursor chat</h2>
      <p className="mt-1 text-sm text-slate-400">No API key needed. Your transcripts, scratchpads and whiteboard PNGs are saved to a folder; a Cursor agent reads them and writes the evaluation back.</p>

      <ol className="mt-4 space-y-4 text-sm">
        <li>
          <div className="mb-1.5 font-medium">1. Save the judge bundle into this project</div>
          <Button variant="primary" disabled={busy !== null} onClick={() => void run('save', async () => setDir((await saveBundle(session)).dir))}>
            {busy === 'save' ? <Spinner /> : '💾'} Save bundle
          </Button>
          {dir && <div className="mt-2 break-all rounded-lg bg-bg p-2 font-mono text-xs text-slate-400">{dir}</div>}
        </li>
        <li className={dir ? '' : 'opacity-50'}>
          <div className="mb-1.5 font-medium">2. Paste this into a Cursor chat (Agent mode)</div>
          <div className="relative rounded-lg bg-bg p-3 pr-20 text-xs leading-relaxed text-slate-300">
            {prompt || 'Save the bundle first.'}
            {dir && (
              <Button
                className="absolute right-2 top-2 !px-2 !py-1 text-xs"
                onClick={() => {
                  void navigator.clipboard.writeText(prompt)
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1500)
                }}
              >
                {copied ? 'Copied ✓' : 'Copy'}
              </Button>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">The agent needs to be able to open PNG files and write into that folder (any workspace works since the path is absolute).</p>
        </li>
        <li className={dir ? '' : 'opacity-50'}>
          <div className="mb-1.5 font-medium">3. Load the result</div>
          <Button disabled={!dir || busy !== null} onClick={() => void run('load', async () => onEvaluation(await loadBundleEvaluation(id)))}>
            {busy === 'load' ? <Spinner /> : '⬇'} Load evaluation.json
          </Button>
        </li>
      </ol>

      <details className="mt-5 text-sm">
        <summary className="cursor-pointer text-slate-400 hover:text-white">Or paste the evaluation JSON yourself</summary>
        <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder='{"overall": {…}, "phases": […]}' className="mt-2 h-32 w-full rounded-lg border border-line bg-bg p-2 font-mono text-xs focus:border-accent" />
        <Button
          className="mt-2"
          disabled={!pasted.trim()}
          onClick={() => {
            setError(null)
            try {
              onEvaluation(parsePastedEvaluation(pasted))
            } catch (e) {
              setError(String((e as Error).message))
            }
          }}
        >
          Import JSON
        </Button>
      </details>

      {error && <div className="mt-3 rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{error}</div>}
    </Card>
  )
}
