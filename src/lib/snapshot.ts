import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { PhaseId, Snapshot } from '../types'
import { summarizeScene, type SceneElement } from './scene'

const blobToDataUrl = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(b)
  })

/**
 * Capture the current board as (1) a PNG capped at 1600 px on the long edge (keeps the multimodal
 * request small and legible), (2) a structured components/connections summary and (3) raw scene JSON.
 */
export async function captureSnapshot(api: ExcalidrawImperativeAPI, phase: PhaseId): Promise<Snapshot> {
  const elements = api.getSceneElements()
  const sceneJson = JSON.stringify(elements)
  const sceneSummary = summarizeScene(elements as unknown as SceneElement[])
  let png = ''
  if (elements.length) {
    const { exportToBlob } = await import('@excalidraw/excalidraw')
    const blob = await exportToBlob({
      elements,
      appState: { ...api.getAppState(), exportBackground: true, viewBackgroundColor: '#ffffff', exportWithDarkMode: false },
      files: api.getFiles(),
      mimeType: 'image/png',
      maxWidthOrHeight: 1600,
      exportPadding: 24,
    })
    png = await blobToDataUrl(blob)
  }
  return { phase, takenAt: Date.now(), png, sceneSummary, sceneJson }
}
