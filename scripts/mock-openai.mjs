#!/usr/bin/env node
// Tiny fake OpenAI-compatible server for testing the "OpenAI-compatible endpoint" provider offline.
//   node scripts/mock-openai.mjs            -> http://localhost:4242/v1 (tool calls supported)
//   MOCK_NO_TOOLS=1 node ...                -> rejects `tools` with 400 (exercises the JSON fallback)
//   MOCK_FAIL=500 node ...                  -> always fails with that status
import http from 'node:http'

const PORT = Number(process.env.PORT || 4242)

const phase = (n) => ({
  phase: n,
  score: [2, 3, 3, 2, 3][n - 1],
  summary: `Mock summary for phase ${n}.`,
  what_went_well: [{ point: 'Clear framing', evidence: 'mock evidence' }],
  red_flags: [{ issue: 'No peak numbers', why_it_matters: 'Cannot justify the design.', correction: 'State avg and peak QPS.' }],
  model_answer: '## Mock model answer\n- Derive QPS',
  diagram_observations: n >= 3 ? ['Mock: arrows missing'] : [],
  follow_up_questions: ['How does this fail?'],
})
const evaluation = {
  overall: { score: 3, summary: 'Mock evaluation.', hire_rationale: 'Mock.', level_calibration: 'Mock.', top_strengths: ['structure'], top_risks: ['numbers'] },
  phases: [1, 2, 3, 4, 5].map(phase),
}
const followups = { questions: ['What happens when the counter store is unavailable?'], observations: ['No failure story yet'] }

const pick = (messages) => {
  const sys = String(messages?.find((m) => m.role === 'system')?.content ?? '')
  return sys.includes('submit_evaluation') || sys.includes('Bar Raiser') ? ['submit_evaluation', evaluation] : ['ask_followups', followups]
}

http
  .createServer((req, res) => {
    const json = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    if (process.env.MOCK_FAIL) return json(Number(process.env.MOCK_FAIL), { error: { message: 'mock failure' } })
    if (req.method === 'GET' && req.url === '/v1/models') return json(200, { object: 'list', data: [{ id: 'mock-vision-1', object: 'model' }, { id: 'mock-small', object: 'model' }] })
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      let raw = ''
      req.on('data', (c) => (raw += c))
      req.on('end', () => {
        const body = JSON.parse(raw)
        const images = body.messages.flatMap((m) => (Array.isArray(m.content) ? m.content.filter((c) => c.type === 'image_url') : [])).length
        console.log(`chat.completions model=${body.model} tools=${!!body.tools} images=${images}`)
        const [name, payload] = pick(body.messages)
        if (body.tools) {
          if (process.env.MOCK_NO_TOOLS) return json(400, { error: { message: 'tools are not supported by this mock' } })
          return json(200, {
            choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name, arguments: JSON.stringify(payload) } }] } }],
          })
        }
        return json(200, { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '```json\n' + JSON.stringify(payload) + '\n```' } }] })
      })
      return
    }
    json(404, { error: { message: 'not found' } })
  })
  .listen(PORT, '127.0.0.1', () => console.log(`mock OpenAI-compatible server on http://localhost:${PORT}/v1`))
