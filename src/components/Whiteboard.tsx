import { Excalidraw, convertToExcalidrawElements } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect, useMemo, useRef } from 'react'

interface Palette {
  label: string
  shape: 'rectangle' | 'ellipse' | 'diamond'
  bg: string
  w: number
  h: number
}

const PALETTE: Palette[] = [
  { label: 'Client', shape: 'rectangle', bg: '#a5d8ff', w: 130, h: 60 },
  { label: 'CDN', shape: 'ellipse', bg: '#d0bfff', w: 140, h: 80 },
  { label: 'Load Balancer', shape: 'diamond', bg: '#ffec99', w: 220, h: 110 },
  { label: 'API Gateway', shape: 'rectangle', bg: '#b2f2bb', w: 150, h: 60 },
  { label: 'Service', shape: 'rectangle', bg: '#b2f2bb', w: 140, h: 60 },
  { label: 'Database', shape: 'ellipse', bg: '#ffc9c9', w: 170, h: 90 },
  { label: 'Cache', shape: 'ellipse', bg: '#ffd8a8', w: 140, h: 80 },
  { label: 'Queue / Stream', shape: 'rectangle', bg: '#fcc2d7', w: 190, h: 60 },
  { label: 'Blob Storage', shape: 'rectangle', bg: '#e9ecef', w: 150, h: 60 },
  { label: 'Worker', shape: 'rectangle', bg: '#99e9f2', w: 120, h: 60 },
]

export default function Whiteboard({
  sceneJson,
  onChange,
  onApi,
}: {
  sceneJson: string | null
  onChange: (sceneJson: string) => void
  onApi: (api: ExcalidrawImperativeAPI) => void
}) {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const initial = useMemo(() => {
    let elements: unknown[] = []
    try {
      elements = sceneJson ? JSON.parse(sceneJson) : []
    } catch {
      /* ignore corrupt scene */
    }
    return { elements, appState: { theme: 'dark', currentItemFontFamily: 1 } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  const insert = (p: Palette) => {
    const api = apiRef.current
    if (!api) return
    const st = api.getAppState()
    const z = st.zoom.value || 1
    const cx = -st.scrollX + st.width / 2 / z
    const cy = -st.scrollY + st.height / 2 / z
    // Deterministic 3x3 grid around the viewport centre so rapid inserts never stack on top of each other.
    const n = api.getSceneElements().filter((e) => e.type !== 'text' && e.type !== 'arrow' && e.type !== 'line').length
    const dx = ((n % 3) - 1) * 230
    const dy = ((Math.floor(n / 3) % 3) - 1) * 130
    const created = convertToExcalidrawElements([
      {
        type: p.shape,
        x: cx - p.w / 2 + dx,
        y: cy - p.h / 2 + dy,
        width: p.w,
        height: p.h,
        backgroundColor: p.bg,
        fillStyle: 'solid',
        strokeColor: '#1e1e1e',
        label: { text: p.label, fontSize: 18, strokeColor: '#1e1e1e' },
      },
    ])
    api.updateScene({ elements: [...api.getSceneElements(), ...created] })
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line p-2">
        <span className="mr-1 text-xs uppercase tracking-wide text-slate-500">Add</span>
        {PALETTE.map((p) => (
          <button key={p.label} onClick={() => insert(p)} className="rounded-md border border-line bg-panel2 px-2 py-1 text-xs hover:brightness-125" title={`Insert ${p.label}`}>
            <span className="mr-1 inline-block h-2 w-2 rounded-sm align-middle" style={{ background: p.bg }} />
            {p.label}
          </button>
        ))}
        <span className="ml-auto text-xs text-slate-500">Tip: drag from a shape&apos;s edge to draw a bound arrow; double-click an arrow to label it.</span>
      </div>
      <div className="excalidraw-host min-h-0 flex-1">
        <Excalidraw
          theme="dark"
          initialData={initial as never}
          excalidrawAPI={(api) => {
            apiRef.current = api
            onApi(api)
          }}
          onChange={(elements) => {
            if (timer.current) clearTimeout(timer.current)
            timer.current = setTimeout(() => onChange(JSON.stringify(elements.filter((e) => !e.isDeleted))), 700)
          }}
          UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false } }}
        />
      </div>
    </div>
  )
}
