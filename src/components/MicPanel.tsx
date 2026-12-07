import { useEffect, useRef } from 'react'
import { Badge, Button } from './ui'

function Visualizer({ stream, muted }: { stream: MediaStream | null; muted: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!
    const draw = (levels: number[]) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      const bw = canvas.width / levels.length
      levels.forEach((l, i) => {
        const h = Math.max(2, l * canvas.height)
        ctx.fillStyle = muted ? '#475569' : '#6d8bff'
        ctx.fillRect(i * bw + 1, (canvas.height - h) / 2, bw - 2, h)
      })
    }
    if (!stream) {
      draw(new Array(32).fill(0.02))
      return
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const audio = new AC()
    const src = audio.createMediaStreamSource(stream)
    const analyser = audio.createAnalyser()
    analyser.fftSize = 128
    src.connect(analyser)
    const data = new Uint8Array(analyser.frequencyBinCount)
    let raf = 0
    const loop = () => {
      analyser.getByteFrequencyData(data)
      draw(Array.from(data.slice(0, 32), (v) => v / 255))
      raf = requestAnimationFrame(loop)
    }
    loop()
    return () => {
      cancelAnimationFrame(raf)
      src.disconnect()
      void audio.close()
    }
  }, [stream, muted])
  return <canvas ref={ref} width={320} height={44} className="h-11 w-full rounded-lg bg-bg" />
}

export function MicPanel({
  recording,
  muted,
  pushToTalk,
  pttHeld,
  paused,
  engine,
  stream,
  error,
  onToggleRecording,
  onToggleMute,
  onPtt,
}: {
  recording: boolean
  muted: boolean
  pushToTalk: boolean
  pttHeld: boolean
  paused: boolean
  engine: string
  stream: MediaStream | null
  error: string | null
  onToggleRecording: () => void
  onToggleMute: () => void
  onPtt: (down: boolean) => void
}) {
  const live = recording && !muted && !paused && (!pushToTalk || pttHeld)
  return (
    <div className="border-b border-line p-3">
      <div className="mb-2 flex items-center gap-2">
        <Button variant={recording ? 'danger' : 'primary'} onClick={onToggleRecording}>
          {recording ? '■ Stop' : '● Record'}
        </Button>
        <Button onClick={onToggleMute} disabled={!recording}>
          {muted ? '🔇 Unmute' : '🎙 Mute'}
        </Button>
        {pushToTalk && recording && (
          <button
            onPointerDown={() => onPtt(true)}
            onPointerUp={() => onPtt(false)}
            onPointerLeave={() => pttHeld && onPtt(false)}
            className={`rounded-lg border px-3 py-1.5 text-sm ${pttHeld ? 'border-accent bg-accent/30' : 'border-line'}`}
          >
            Hold to talk (`)
          </button>
        )}
        <div className="ml-auto flex items-center gap-2">
          <Badge tone={live ? 'green' : muted ? 'amber' : 'slate'}>{live ? 'listening' : muted ? 'muted' : paused ? 'paused' : recording ? 'standby' : 'off'}</Badge>
          <Badge>{engine === 'whisper' ? 'Whisper' : 'Web Speech'}</Badge>
        </div>
      </div>
      <Visualizer stream={live ? stream : null} muted={muted} />
      {error && <div className="mt-2 rounded-md bg-red-500/10 p-2 text-xs text-red-300">{error}</div>}
    </div>
  )
}
