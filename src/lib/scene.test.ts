import { describe, expect, it } from 'vitest'
import { sceneSummaryToText, summarizeScene, type SceneElement } from './scene'

const box = (id: string, type = 'rectangle'): SceneElement => ({ id, type })
const label = (id: string, containerId: string, text: string): SceneElement => ({ id, type: 'text', containerId, text })

describe('summarizeScene', () => {
  const scene: SceneElement[] = [
    box('lb', 'diamond'),
    label('t1', 'lb', 'Load\nBalancer'),
    box('svc'),
    label('t2', 'svc', 'API Service'),
    box('db', 'ellipse'),
    label('t3', 'db', 'Postgres'),
    box('orphan'),
    { id: 'a1', type: 'arrow', startBinding: { elementId: 'lb' }, endBinding: { elementId: 'svc' } },
    label('t4', 'a1', 'HTTP'),
    { id: 'a2', type: 'arrow', startBinding: { elementId: 'svc' }, endBinding: { elementId: 'db' }, startArrowhead: 'arrow', endArrowhead: 'arrow' },
    { id: 'a3', type: 'arrow' }, // unbound decoration
    { id: 'free', type: 'text', text: '10k QPS', x: 0, y: 0 },
    { id: 'gone', type: 'rectangle', isDeleted: true },
  ]
  const s = summarizeScene(scene)

  it('collects labelled components and ignores deleted elements', () => {
    expect(s.components.map((c) => c.label)).toEqual(['Load Balancer', 'API Service', 'Postgres', ''])
    expect(s.counts.components).toBe(4)
  })

  it('resolves bound arrows to component labels, with arrow labels and direction', () => {
    expect(s.connections).toEqual([
      { from: 'Load Balancer', to: 'API Service', label: 'HTTP', bidirectional: undefined },
      { from: 'API Service', to: 'Postgres', label: undefined, bidirectional: true },
    ])
  })

  it('exposes free-standing annotations and flags the orphan in the text rendering', () => {
    expect(s.freeText).toEqual(['10k QPS'])
    const txt = sceneSummaryToText(s)
    expect(txt).toContain('<unlabelled rectangle>')
    expect(txt).toContain('API Service <-> Postgres')
  })

  it('handles an empty scene', () => {
    expect(sceneSummaryToText(summarizeScene([]))).toBe('(empty diagram)')
  })
})
