import type { PhaseConfig, PhaseId } from '../types'

export const PHASES: PhaseConfig[] = [
  {
    id: 1,
    name: 'Requirements & Estimation',
    short: 'Requirements',
    minutes: 5,
    canvas: false,
    goal: 'Scope the problem, state functional and non-functional requirements, and do back-of-envelope capacity math.',
    rubric: [
      'Asked clarifying questions / stated assumptions instead of jumping to boxes',
      'Separated functional vs non-functional requirements (latency, availability, consistency, durability)',
      'Prioritised and explicitly descoped',
      'Capacity math: QPS (avg and peak), storage/day and over retention, bandwidth; numbers drive later decisions',
    ],
    scratchpadTemplates: [
      {
        label: 'Functional requirements',
        text: '## Functional requirements\n- Users can ...\n- Users can ...\n\n### Out of scope\n- ...\n',
      },
      {
        label: 'Non-functional',
        text: '## Non-functional requirements\n- Availability: \n- Latency (p99): \n- Consistency: \n- Durability: \n- Scale: \n',
      },
      {
        label: 'Capacity math',
        text: '## Back-of-envelope\n- DAU: \n- Writes/s (avg / peak): \n- Reads/s (avg / peak): \n- Storage/day: \n- Storage over retention: \n- Bandwidth: \n',
      },
    ],
  },
  {
    id: 2,
    name: 'Core Entities & Interface',
    short: 'Entities & API',
    minutes: 5,
    canvas: false,
    goal: 'Define the core entities / data model and the system interface (APIs, events) that satisfy the requirements.',
    rubric: [
      'Entities and relationships are complete and tied to requirements',
      'API shape (REST/gRPC/events): verbs, resources, pagination, idempotency, auth',
      'Key access patterns identified; keys/indexes hinted at',
      'Sensible schema/storage-type choice with a stated reason',
    ],
    scratchpadTemplates: [
      {
        label: 'Entities',
        text: '## Core entities\n- **User**(id, ...)\n- **...**(id, ...)\n\n### Relationships\n- ...\n',
      },
      {
        label: 'API',
        text: '## API\n```\nPOST /v1/... -> 201 { id }\nGET  /v1/.../{id}\nGET  /v1/...?cursor=&limit=\n```\n',
      },
      {
        label: 'Schema',
        text: '## Schema / access patterns\n| Table | PK | Sort/Index | Notes |\n|---|---|---|---|\n| | | | |\n',
      },
    ],
  },
  {
    id: 3,
    name: 'High-Level Design',
    short: 'HLD',
    minutes: 15,
    canvas: true,
    goal: 'Draw the end-to-end architecture that satisfies the functional requirements and walk through it.',
    rubric: [
      'Clear components with single responsibilities; client -> edge -> services -> data stores',
      'Covers every functional requirement; no orphan or missing components',
      'Data-store and messaging choices justified by access patterns and numbers from phase 1',
      'Sync vs async boundaries, caching and fan-out placement make sense',
      'Explicit trade-offs, not a buzzword list',
    ],
  },
  {
    id: 4,
    name: 'Data Flow',
    short: 'Data Flow',
    minutes: 8,
    canvas: true,
    goal: 'Trace the critical read and write paths through the design, including failure behaviour and consistency.',
    rubric: [
      'Walks the write path and read path step by step against the diagram',
      'Annotates sequencing, ordering, idempotency and retries',
      'Names consistency model and where it is enforced',
      'Handles failure on the path (timeouts, partial failure, duplicate delivery)',
    ],
  },
  {
    id: 5,
    name: 'Deep Dive & Bottlenecks',
    short: 'Deep Dive',
    minutes: 12,
    canvas: true,
    goal: 'Find and remove bottlenecks, scale the design, and discuss resilience, operability and cost.',
    rubric: [
      'Identifies the real bottleneck/hot spot with numbers, not generic sharding',
      'Concrete mitigations (partitioning key, backpressure, caching, batching) and their costs',
      'Failure modes, blast radius, degradation strategy, DR/multi-region',
      'Operability: metrics, SLOs, alerting, rollout/rollback, capacity planning',
      'Level-appropriate depth and ownership, and unprompted trade-off reasoning',
    ],
  },
]

export const PHASE_BY_ID = Object.fromEntries(PHASES.map((p) => [p.id, p])) as Record<PhaseId, PhaseConfig>
export const TOTAL_MINUTES = PHASES.reduce((a, p) => a + p.minutes, 0)
export const GRACE_SECONDS = 15
export const SNAPSHOT_PHASES: PhaseId[] = [3, 4, 5]
