import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { Briefing } from './components/Briefing'
import { Interview } from './components/Interview'
import { Results } from './components/Results'
import { SettingsModal } from './components/SettingsModal'
import { Setup } from './components/Setup'
import { evaluateInterview, judgeReady } from './lib/ai'
import { clearSession, loadSession, loadSettings, saveSession, saveSettings } from './lib/storage'
import { createSession, reducer } from './state/session'
import type { Evaluation, Session, Settings } from './types'

export default function App() {
  const [session, dispatch] = useReducer(reducer, null)
  const [saved, setSaved] = useState<Session | null>(null)
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [showSettings, setShowSettings] = useState(false)
  const [evaluating, setEvaluating] = useState(false)

  const sessionRef = useRef(session)
  sessionRef.current = session
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const inFlight = useRef(false)
  const dirty = useRef(false)

  useEffect(() => {
    void loadSession().then(setSaved)
  }, [])

  // ---- persistence: throttled while the clock ticks, immediate on milestones ----
  useEffect(() => {
    if (session) dirty.current = true
  }, [session])
  useEffect(() => {
    const id = setInterval(() => {
      if (dirty.current && sessionRef.current) {
        dirty.current = false
        void saveSession(sessionRef.current)
      }
    }, 3000)
    return () => clearInterval(id)
  }, [])
  const milestone = session && `${session.phaseIndex}|${session.finishedAt}|${!!session.evaluation}|${session.snapshots.length}|${session.timer.status}|${session.checkIns.length}`
  useEffect(() => {
    if (sessionRef.current) {
      dirty.current = false
      void saveSession(sessionRef.current)
    }
  }, [milestone])

  // ---- evaluation ----
  const runEval = useCallback(async () => {
    const s = sessionRef.current
    if (!s || inFlight.current) return
    inFlight.current = true
    setEvaluating(true)
    try {
      dispatch({ type: 'setEvaluation', evaluation: await evaluateInterview(s, settingsRef.current) })
    } catch (e) {
      dispatch({ type: 'setEvaluationError', error: String((e as Error).message ?? e) })
    } finally {
      inFlight.current = false
      setEvaluating(false)
    }
  }, [])

  useEffect(() => {
    if (settings.provider === 'manual') return
    if (session?.finishedAt && !session.evaluation && !session.evaluationError && !inFlight.current) void runEval()
  }, [session?.finishedAt, session?.evaluation, session?.evaluationError, settings.provider, runEval])

  const reset = async () => {
    await clearSession()
    setSaved(null)
    dispatch({ type: 'load', session: null })
  }

  const saveSettingsAndApply = (s: Settings) => {
    saveSettings(s)
    setSettings(s)
  }

  let screen
  if (!session) {
    screen = (
      <div className="h-full overflow-auto">
        <Setup
          saved={saved}
          hasKey={judgeReady(settings)}
          onSettings={() => setShowSettings(true)}
          onResume={() => saved && dispatch({ type: 'load', session: saved })}
          onDiscard={() => void reset()}
          onContinue={(problem, level, guided) => dispatch({ type: 'load', session: createSession(problem, level, guided) })}
        />
      </div>
    )
  } else if (session.finishedAt) {
    screen = (
      <Results
        session={session}
        evaluating={evaluating}
        provider={settings.provider}
        onEvaluation={(evaluation: Evaluation) => dispatch({ type: 'setEvaluation', evaluation })}
        onRetry={() => {
          dispatch({ type: 'setEvaluationError', error: null })
          void runEval()
        }}
        onNew={() => void reset()}
        onSettings={() => setShowSettings(true)}
      />
    )
  } else if (session.timer.status === 'idle' && session.phaseIndex === 0 && Object.values(session.spent).every((v) => v === 0)) {
    screen = (
      <div className="h-full overflow-auto">
        <Briefing session={session} provider={settings.provider} hasKey={judgeReady(settings)} onSettings={() => setShowSettings(true)} onBack={() => void reset()} onStart={() => dispatch({ type: 'start' })} />
      </div>
    )
  } else {
    screen = <Interview session={session} dispatch={dispatch} settings={settings} onSettings={() => setShowSettings(true)} />
  }

  return (
    <div className="h-full">
      {screen}
      {showSettings && <SettingsModal settings={settings} onSave={saveSettingsAndApply} onClose={() => setShowSettings(false)} />}
    </div>
  )
}
