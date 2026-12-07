import { useEffect, useRef, useState } from 'react'

/* Minimal typings: SpeechRecognition is still vendor-prefixed and absent from lib.dom in many TS versions. */
interface SRResult {
  isFinal: boolean
  0: { transcript: string }
}
interface SREvent {
  resultIndex: number
  results: { length: number; [i: number]: SRResult }
}
interface SRInstance {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult: ((e: SREvent) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
}
type SRCtor = new () => SRInstance

export function getSpeechRecognition(): SRCtor | null {
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export const WHISPER_VOCAB =
  'System design interview. Kafka, DynamoDB, Postgres, Redis, CDN, sharding, partitioning, idempotency, p99 latency, QPS, ' +
  'consistent hashing, eventual consistency, write-ahead log, CDC, S3, load balancer, rate limiter, fan-out, backpressure, SLO, replication.'

export interface TranscriberOptions {
  /** True only while audio should be captured (recording && !muted && PTT held if enabled). */
  active: boolean
  engine: 'webspeech' | 'whisper'
  lang: string
  openaiKey: string
  onFinal: (text: string, source: 'speech' | 'whisper') => void
  onError: (message: string) => void
}

const CHUNK_MS = 8000

export function useTranscriber(opts: TranscriberOptions) {
  const { active, engine, lang, openaiKey } = opts
  const [interim, setInterim] = useState('')
  const cb = useRef(opts)
  cb.current = opts

  // ---- Web Speech API ----
  useEffect(() => {
    if (!active || engine !== 'webspeech') return
    const SR = getSpeechRecognition()
    if (!SR) {
      cb.current.onError('Web Speech API is not available in this browser. Use Chrome/Edge/Safari, or switch to Whisper in Settings.')
      return
    }
    let stopped = false
    let backoff = 250
    const rec = new SR()
    rec.continuous = true
    rec.interimResults = true
    rec.lang = lang
    rec.onresult = (ev) => {
      let partial = ''
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i]
        if (r.isFinal) {
          const t = r[0].transcript.trim()
          if (t) cb.current.onFinal(t, 'speech')
        } else partial += r[0].transcript
      }
      setInterim(partial)
    }
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        stopped = true
        cb.current.onError('Microphone permission was denied. Allow mic access in the browser and try again.')
      } else if (e.error === 'network') {
        backoff = 3000
        cb.current.onError('Speech recognition lost its network connection (Chrome uses a cloud service). Retrying…')
      } else if (e.error !== 'no-speech' && e.error !== 'aborted') {
        cb.current.onError(`Speech recognition error: ${e.error}`)
      }
    }
    // Chrome ends a continuous session after silence or ~60 s; restart while we are still active.
    rec.onend = () => {
      setInterim('')
      if (!stopped) {
        setTimeout(() => {
          if (stopped) return
          try {
            rec.start()
          } catch {
            /* already started */
          }
        }, backoff)
        backoff = 250
      }
    }
    try {
      rec.start()
    } catch (err) {
      cb.current.onError(`Could not start speech recognition: ${String(err)}`)
    }
    return () => {
      stopped = true
      rec.onend = null // keep onresult attached so the final flush after stop() is still captured
      try {
        rec.stop()
      } catch {
        /* noop */
      }
      setInterim('')
    }
  }, [active, engine, lang])

  // ---- OpenAI Whisper (chunked MediaRecorder -> /api/openai) ----
  useEffect(() => {
    if (!active || engine !== 'whisper') return
    if (!openaiKey) {
      cb.current.onError('Add your OpenAI API key in Settings to use Whisper.')
      return
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      cb.current.onError('Audio recording is not supported in this browser.')
      return
    }
    let stopped = false
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let current: MediaRecorder | null = null
    let queue: Promise<void> = Promise.resolve()

    const transcribe = async (blob: Blob) => {
      const ext = blob.type.includes('mp4') ? 'mp4' : blob.type.includes('ogg') ? 'ogg' : 'webm'
      const form = new FormData()
      form.append('file', blob, `chunk.${ext}`)
      form.append('model', 'whisper-1')
      form.append('language', lang.split('-')[0])
      form.append('prompt', WHISPER_VOCAB)
      const res = await fetch('/api/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${openaiKey}` },
        body: form,
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error?.message ?? `HTTP ${res.status}`)
      const text = String(body?.text ?? '').trim()
      if (text.length > 1) cb.current.onFinal(text, 'whisper')
    }

    const startChunk = () => {
      if (!stream) return
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m))
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
      const parts: Blob[] = []
      rec.ondataavailable = (e) => e.data.size && parts.push(e.data)
      rec.onstop = () => {
        const blob = new Blob(parts, { type: rec.mimeType })
        if (blob.size > 3000) {
          queue = queue.then(() => transcribe(blob)).catch((err) => cb.current.onError(`Whisper error: ${String(err.message ?? err)}`))
        }
        if (stopped) stream?.getTracks().forEach((t) => t.stop())
        else startChunk()
      }
      current = rec
      rec.start()
      timer = setTimeout(() => rec.state !== 'inactive' && rec.stop(), CHUNK_MS)
    }

    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop())
        stream = s
        startChunk()
      })
      .catch(() => cb.current.onError('Microphone permission was denied.'))

    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
      if (current && current.state !== 'inactive') current.stop()
      else stream?.getTracks().forEach((t) => t.stop())
    }
  }, [active, engine, lang, openaiKey])

  return { interim }
}

/** Separate mic stream used only to drive the level visualiser. */
export function useMicStream(enabled: boolean) {
  const [stream, setStream] = useState<MediaStream | null>(null)
  useEffect(() => {
    if (!enabled || !navigator.mediaDevices?.getUserMedia) return
    let s: MediaStream | null = null
    let cancelled = false
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((m) => {
        if (cancelled) return m.getTracks().forEach((t) => t.stop())
        s = m
        setStream(m)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
      s?.getTracks().forEach((t) => t.stop())
      setStream(null)
    }
  }, [enabled])
  return stream
}
