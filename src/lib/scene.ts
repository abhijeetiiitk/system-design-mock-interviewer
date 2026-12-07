import type { SceneSummary } from '../types'

/** Minimal structural subset of Excalidraw elements so this stays pure and testable. */
export interface SceneElement {
  id: string
  type: string
  isDeleted?: boolean
  text?: string
  containerId?: string | null
  startBinding?: { elementId: string } | null
  endBinding?: { elementId: string } | null
  startArrowhead?: string | null
  endArrowhead?: string | null
  x?: number
  y?: number
}

const SHAPES = new Set(['rectangle', 'ellipse', 'diamond', 'image', 'frame', 'magicframe', 'embeddable', 'iframe'])
const clean = (t?: string) => (t ?? '').replace(/\s+/g, ' ').trim()

/**
 * Turn an Excalidraw scene into a compact, model-friendly structure: labelled components and
 * the arrows that connect them. This accompanies the PNG so the judge can verify what is
 * actually connected (arrows bound to shapes) rather than guessing from pixels.
 */
export function summarizeScene(all: readonly SceneElement[]): SceneSummary {
  const els = all.filter((e) => !e.isDeleted)
  const byId = new Map(els.map((e) => [e.id, e]))
  const labelOf = new Map<string, string>()
  for (const e of els) {
    if (e.type === 'text' && e.containerId) {
      const prev = labelOf.get(e.containerId)
      labelOf.set(e.containerId, clean([prev, e.text].filter(Boolean).join(' ')))
    }
  }

  const components = els
    .filter((e) => SHAPES.has(e.type))
    .map((e) => ({ id: e.id, type: e.type, label: labelOf.get(e.id) ?? '' }))

  const nameOf = (id: string) => {
    const e = byId.get(id)
    if (!e) return id
    return labelOf.get(id) || `${e.type}#${id.slice(0, 4)}`
  }

  const connections: SceneSummary['connections'] = []
  for (const e of els) {
    if (e.type !== 'arrow' && e.type !== 'line') continue
    const s = e.startBinding?.elementId
    const t = e.endBinding?.elementId
    if (!s && !t) continue
    const bidirectional = Boolean(e.startArrowhead && e.endArrowhead)
    connections.push({
      from: s ? nameOf(s) : '(unbound)',
      to: t ? nameOf(t) : '(unbound)',
      label: labelOf.get(e.id) || undefined,
      bidirectional: bidirectional || undefined,
    })
  }

  const freeText = els
    .filter((e) => e.type === 'text' && !e.containerId && clean(e.text))
    .sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0))
    .map((e) => clean(e.text))

  return {
    components,
    connections,
    freeText,
    counts: { elements: els.length, components: components.length, connections: connections.length },
  }
}

export function sceneSummaryToText(s: SceneSummary): string {
  if (!s.counts.elements) return '(empty diagram)'
  const lines = [
    `Components (${s.components.length}): ${s.components.map((c) => c.label || `<unlabelled ${c.type}>`).join('; ') || 'none'}`,
    `Connections (${s.connections.length}):`,
    ...s.connections.map((c) => `  ${c.from} ${c.bidirectional ? '<->' : '->'} ${c.to}${c.label ? ` [${c.label}]` : ''}`),
  ]
  if (s.freeText.length) lines.push(`Free-standing annotations: ${s.freeText.join(' | ')}`)
  return lines.join('\n')
}
