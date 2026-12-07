import type { IncomingMessage, ServerResponse } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Plugin } from 'vite'

/**
 * Local-only dev routes (the "zero backend" proxy's small sibling):
 *   POST /api/dev/cursor                      run the judge/interviewer through the Cursor SDK
 *   POST /api/dev/bundle                      write a judge bundle under ./judge-bundles/<id>/
 *   GET  /api/dev/bundle/<id>/evaluation      read back ./judge-bundles/<id>/evaluation.json
 * Nothing here is reachable in a production build; it only exists on `vite` / `vite preview`.
 */

const MAX_BODY = 60 * 1024 * 1024
const ID_RE = /^[a-z0-9][a-z0-9-]{2,80}$/
const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_BODY) {
        reject(new Error('Request body too large'))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify(body))
}

type WirePart = { kind: 'text'; text: string } | { kind: 'image'; name: string; data: string }

interface CursorReq {
  model?: string
  system: string
  schema: unknown
  extra?: string
  parts: WirePart[]
}

/** Only localhost browsers may call these routes (blocks DNS-rebinding style access to your key/files). */
function isLocal(req: IncomingMessage): boolean {
  const host = String(req.headers.host ?? '')
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)
}

async function runCursor(apiKey: string, r: CursorReq): Promise<string> {
  const { Agent } = await import('@cursor/sdk')
  // An empty scratch directory keeps the agent away from any real project files.
  const cwd = await mkdtemp(path.join(tmpdir(), 'sdmi-cursor-'))
  const images = r.parts.filter((p): p is Extract<WirePart, { kind: 'image' }> => p.kind === 'image')
  try {
    for (const img of images) {
      if (FILE_RE.test(img.name)) await writeFile(path.join(cwd, img.name), Buffer.from(img.data, 'base64'))
    }
    const text = [
      r.system,
      '',
      'IMPORTANT: Do not edit, create or delete any files and do not run commands. Reply with ONLY a single JSON object, with no prose and no code fences, that conforms to this JSON Schema:',
      JSON.stringify(r.schema),
      images.length ? `\nThe whiteboard images are attached to this message and also saved in your working directory as: ${images.map((i) => i.name).join(', ')}.` : '',
      '',
      ...r.parts.map((p) => (p.kind === 'text' ? p.text : `[image: ${p.name}]`)),
      r.extra ? `\n${r.extra}` : '',
    ].join('\n')

    const agent = await Agent.create({
      apiKey,
      model: { id: r.model || 'composer-2.5' },
      local: { cwd, settingSources: [] },
    })
    try {
      const run = await agent.send({ text, images: images.map((i) => ({ data: i.data, mimeType: 'image/png' })) })
      const result = await run.wait()
      if (result.status !== 'finished') throw new Error(`Cursor run ended with status "${result.status}".`)
      return result.result ?? ''
    } finally {
      await agent[Symbol.asyncDispose]?.()
    }
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}

export function devApi(): Plugin {
  let root = process.cwd()
  const handler = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (!url.pathname.startsWith('/api/dev/')) return next()
    if (!isLocal(req)) return send(res, 403, { error: 'Dev routes are only available on localhost.' })
    try {
      // ---- Cursor SDK ----
      if (req.method === 'POST' && url.pathname === '/api/dev/cursor') {
        const apiKey = String(req.headers['x-cursor-api-key'] || process.env.CURSOR_API_KEY || '')
        if (!apiKey) return send(res, 400, { error: 'No Cursor API key. Add one in Settings or set CURSOR_API_KEY before starting the dev server.' })
        const body = JSON.parse(await readBody(req)) as CursorReq
        if (!body?.system || !Array.isArray(body.parts)) return send(res, 400, { error: 'Bad request' })
        return send(res, 200, { text: await runCursor(apiKey, body) })
      }

      // ---- judge bundle: write ----
      if (req.method === 'POST' && url.pathname === '/api/dev/bundle') {
        const body = JSON.parse(await readBody(req)) as { id: string; files: { name: string; text?: string; base64?: string }[] }
        if (!ID_RE.test(body.id ?? '')) return send(res, 400, { error: 'Invalid bundle id' })
        const dir = path.join(root, 'judge-bundles', body.id)
        await mkdir(dir, { recursive: true })
        for (const f of body.files ?? []) {
          if (!FILE_RE.test(f.name)) return send(res, 400, { error: `Invalid file name: ${f.name}` })
          await writeFile(path.join(dir, f.name), f.base64 ? Buffer.from(f.base64, 'base64') : (f.text ?? ''))
        }
        return send(res, 200, { dir })
      }

      // ---- judge bundle: read evaluation.json ----
      const m = url.pathname.match(/^\/api\/dev\/bundle\/([^/]+)\/evaluation$/)
      if (req.method === 'GET' && m) {
        const id = decodeURIComponent(m[1])
        if (!ID_RE.test(id)) return send(res, 400, { error: 'Invalid bundle id' })
        try {
          const text = await readFile(path.join(root, 'judge-bundles', id, 'evaluation.json'), 'utf8')
          res.statusCode = 200
          res.setHeader('content-type', 'application/json')
          return res.end(text)
        } catch {
          return send(res, 404, { error: 'evaluation.json not found' })
        }
      }
      return send(res, 404, { error: 'Unknown dev route' })
    } catch (e) {
      return send(res, 502, { error: String((e as Error).message ?? e) })
    }
  }
  return {
    name: 'sdmi-dev-api',
    configResolved(c) {
      root = c.root
    },
    configureServer(server) {
      server.middlewares.use(handler)
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler)
    },
  }
}
