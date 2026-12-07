import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { Suspense, lazy, useCallback, useEffect, useRef, useState, type Dispatch } from 'react'
import { PHASES } from '../data/phases'
import { useMicStream, useTranscriber } from '../hooks/useTranscriber'
import { aiConfigured, requestCheckIn } from '../lib/ai'
import { LEVEL_LABEL } from '../lib/prompts'
import { captureSnapshot } from '../lib/snapshot'
import { formatClock, uid, type Action } from '../state/session'
import type { PhaseId, Session, Settings } from '../types'
import { InterviewerPanel } from './InterviewerPanel'
import { MicPanel } from './MicPanel'
import { Scratchpad } from './Scratchpad'
import { TranscriptPanel } from './TranscriptPanel'
import { Badge, Button, Spinner } from './ui'

const Whiteboard = lazy(() => import('./Whiteboard'))

export function Interview({ session, dispatch, settings, onSettings }: { session: Session; dispatch: Dispatch<Action>; settings: Settings; onSettings: () => void }) {
  const phase = PHASES[session.phaseIndex]
  const { timer } = session
  const paused = timer.status === 'paused'
  const lastPhase = session.phaseIndex === PHASES.length - 1

  const [recording, setRecording] = useState(() => Object.values(session.spent).every((v) => v === 0))
  const [muted, setMuted] = useState(false)
  const [pttHeld, setPttHeld] = useState(false)
  const [micError, setMicError] = useState<string | null>(null)
  const [ciLoading, setCiLoading] = useState(false)
  const [ciError, setCiError] = useState<string | null>(null)
  const [split, setSplit] = useState(60)
  const [busy, setBusy] = useState(false)

  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null)
  const sessionRef = useRef(session)
  sessionRef.current = session
  const phaseRef = useRef<PhaseId>(phase.id)
  phaseRef.current = phase.id
  const advancing = useRef(false)
  const requested = useRef(new Set<number>())
  const container = useRef<HTMLDivElement>(null)

  // ---- timer: wall-clock based so background-tab throttling can't make the clock lie ----
  useEffect(() => {
    if (timer.status !== 'running') return
    let last = Date.now()
    const id = setInterval(() => {
      const n = Math.floor((Date.now() - last) / 1000)
      if (n > 0) {
        last += n * 1000
        for (let i = 0; i < Math.min(n, 900); i++) dispatch({ type: 'tick' })
      }
    }, 250)
    return () => clearInterval(id)
  }, [timer.status, dispatch])

  // ---- voice ----
  const active = recording && !muted && timer.status === 'running' && (!settings.pushToTalk || pttHeld)
  const { interim } = useTranscriber({
    active,
    engine: settings.sttEngine,
    lang: settings.lang,
    openaiKey: settings.openaiKey,
    onFinal: (text, source) => {
      setMicError(null)
      dispatch({ type: 'addSegment', segment: { id: uid(), phase: phaseRef.current, text, ts: Date.now(), source } })
    },
    onError: setMicError,
  })
  const stream = useMicStream(active)

  useEffect(() => {
    if (!settings.pushToTalk) return setPttHeld(false)
    const editable = (t: EventTarget | null) => {
      const el = t as HTMLElement | null
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
    }
    const down = (e: KeyboardEvent) => e.code === 'Backquote' && !e.repeat && !editable(e.target) && setPttHeld(true)
    const up = (e: KeyboardEvent) => e.code === 'Backquote' && setPttHeld(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [settings.pushToTalk])

  // ---- phase transitions (snapshot first on whiteboard phases) ----
  const snapshotNow = useCallback(async () => {
    const cfg = PHASES[sessionRef.current.phaseIndex]
    if (cfg.canvas && apiRef.current) {
      try {
        dispatch({ type: 'addSnapshot', snapshot: await captureSnapshot(apiRef.current, cfg.id) })
      } catch (e) {
        console.error('snapshot failed', e)
      }
    }
  }, [dispatch])

  const advance = useCallback(async () => {
    if (advancing.current) return
    advancing.current = true
    setBusy(true)
    try {
      await snapshotNow()
      if (sessionRef.current.phaseIndex >= PHASES.length - 1) dispatch({ type: 'finish' })
      else dispatch({ type: 'advance' })
    } finally {
      advancing.current = false
      setBusy(false)
    }
  }, [dispatch, snapshotNow])

  useEffect(() => {
    if (timer.status === 'running' && timer.grace === 0) void advance()
  }, [timer.status, timer.grace, advance])

  // ---- interviewer check-in ----
  const askCheckIn = useCallback(async () => {
    setCiLoading(true)
    setCiError(null)
    try {
      let s = sessionRef.current
      const cfg = PHASES[s.phaseIndex]
      if (cfg.canvas && apiRef.current) {
        const tmp = await captureSnapshot(apiRef.current, cfg.id)
        s = { ...s, snapshots: [...s.snapshots.filter((x) => x.phase !== cfg.id), tmp] }
      }
      const r = await requestCheckIn(s, settings)
      dispatch({ type: 'addCheckIn', checkIn: { id: uid(), phase: cfg.id, askedAt: Date.now(), ...r } })
    } catch (e) {
      setCiError(String((e as Error).message ?? e))
    } finally {
      setCiLoading(false)
    }
  }, [dispatch, settings])

  useEffect(() => {
    if (!settings.activeInterviewer || !aiConfigured(settings) || timer.status !== 'running' || timer.grace !== null) return
    if (requested.current.has(phase.id) || session.checkIns.some((c) => c.phase === phase.id)) return
    if (timer.remaining <= phase.minutes * 30 && timer.remaining > 10) {
      requested.current.add(phase.id)
      void askCheckIn()
    }
  }, [timer, phase, settings, session.checkIns, askCheckIn])

  // ---- resizable split ----
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault()
    const el = container.current!
    const move = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect()
      setSplit(Math.min(80, Math.max(30, ((ev.clientX - r.left) / r.width) * 100)))
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const low = timer.remaining <= 60 && timer.grace === null
  const critical = timer.remaining <= 30 && timer.grace === null
  const clockColor = timer.grace !== null ? 'text-red-400' : critical ? 'text-red-400' : low ? 'text-amber-300' : 'text-white'

  return (
    <div className="flex h-full flex-col">
      {/* Top bar */}
      <header className="no-print flex flex-wrap items-center gap-4 border-b border-line bg-panel px-4 py-2">
        <div className="min-w-0">
          <div className="truncate font-semibold">{session.problem.title}</div>
          <div className="text-xs text-slate-400">{LEVEL_LABEL[session.level]}</div>
        </div>
        <ol className="flex flex-1 items-center gap-1 overflow-x-auto">
          {PHASES.map((p, i) => {
            const state = i < session.phaseIndex ? 'done' : i === session.phaseIndex ? 'active' : 'todo'
            return (
              <li
                key={p.id}
                className={`flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-1 text-xs ${
                  state === 'active' ? 'bg-accent text-white' : state === 'done' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-panel2 text-slate-400'
                }`}
              >
                <span className="font-semibold">{state === 'done' ? '✓' : p.id}</span>
                {p.short}
                <span className="opacity-70">{p.minutes}m</span>
              </li>
            )
          })}
        </ol>
        <div className="flex items-center gap-2">
          <div className={`font-mono text-3xl tabular-nums ${clockColor} ${critical ? 'animate-pulse' : ''}`}>{formatClock(timer.remaining)}</div>
          <Button onClick={() => dispatch({ type: paused ? 'resume' : 'pause' })}>{paused ? '▶ Resume' : '⏸ Pause'}</Button>
          <Button variant="primary" disabled={busy} onClick={() => void advance()}>
            {busy ? <Spinner /> : null}
            {lastPhase ? 'Finish ✓' : 'Next phase →'}
          </Button>
          <Button
            onClick={() => {
              if (confirm('End the interview now and send it to the judge?')) void (async () => { await snapshotNow(); dispatch({ type: 'finish' }) })()
            }}
            title="End early"
          >
            End
          </Button>
          <Button onClick={onSettings} title="Settings">
            ⚙
          </Button>
        </div>
      </header>

      {timer.grace !== null && (
        <div className="flex items-center justify-center gap-4 bg-red-500/15 px-4 py-2 text-sm text-red-200">
          <span>
            Time&apos;s up for <b>{phase.name}</b>. {lastPhase ? 'Finishing' : 'Moving on'} in {timer.grace}s…
          </span>
          <Button className="!py-1" onClick={() => dispatch({ type: 'extend', seconds: 120 })}>
            +2 min
          </Button>
          <Button className="!py-1" variant="primary" onClick={() => void advance()}>
            {lastPhase ? 'Finish now' : 'Advance now'}
          </Button>
        </div>
      )}

      <div className="border-b border-line bg-panel/50 px-4 py-1.5 text-sm text-slate-400">
        <b className="text-slate-200">Phase {phase.id}:</b> {phase.goal}
      </div>

      {/* Split pane */}
      <div ref={container} className="relative flex min-h-0 flex-1">
        <section className="relative min-w-0 border-r border-line" style={{ width: `${split}%` }}>
          {phase.canvas ? (
            <Suspense fallback={<div className="flex h-full items-center justify-center text-slate-500"><Spinner className="mr-2" /> Loading whiteboard…</div>}>
              <Whiteboard sceneJson={session.sceneJson} onChange={(sceneJson) => dispatch({ type: 'setScene', sceneJson })} onApi={(api) => (apiRef.current = api)} />
            </Suspense>
          ) : (
            <Scratchpad
              key={phase.id}
              phase={phase}
              value={session.scratchpads[String(phase.id) as '1' | '2']}
              onChange={(text) => dispatch({ type: 'setScratchpad', phase: String(phase.id) as '1' | '2', text })}
            />
          )}
        </section>
        <div onPointerDown={startDrag} className="no-print absolute top-0 z-10 h-full w-2 -translate-x-1/2 cursor-col-resize hover:bg-accent/40" style={{ left: `${split}%` }} />
        <aside className="flex min-w-0 flex-1 flex-col bg-panel">
          <MicPanel
            recording={recording}
            muted={muted}
            pushToTalk={settings.pushToTalk}
            pttHeld={pttHeld}
            paused={paused}
            engine={settings.sttEngine}
            stream={stream}
            error={micError}
            onToggleRecording={() => {
              setMicError(null)
              setRecording((r) => !r)
              setMuted(false)
            }}
            onToggleMute={() => setMuted((m) => !m)}
            onPtt={setPttHeld}
          />
          <InterviewerPanel checkIns={session.checkIns} phase={phase.id} loading={ciLoading} error={ciError} auto={settings.activeInterviewer && aiConfigured(settings)} available={aiConfigured(settings)} onAsk={() => void askCheckIn()} />
          <TranscriptPanel
            segments={session.transcript}
            currentPhase={phase.id}
            interim={interim}
            onEdit={(id, text) => dispatch({ type: 'editSegment', id, text })}
            onDelete={(id) => dispatch({ type: 'deleteSegment', id })}
            onAdd={(text) => dispatch({ type: 'addSegment', segment: { id: uid(), phase: phase.id, text, ts: Date.now(), source: 'manual' } })}
          />
        </aside>

        {paused && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-bg/80 backdrop-blur-sm">
            <Badge tone="amber">Paused</Badge>
            <div className="text-slate-300">The clock and microphone are stopped.</div>
            <Button variant="primary" onClick={() => dispatch({ type: 'resume' })}>
              ▶ Resume
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
