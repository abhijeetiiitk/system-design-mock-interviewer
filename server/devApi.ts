import type { IncomingMessage, ServerResponse } from 'node:http'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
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


type ImagePart = Extract<WirePart, { kind: 'image' }>

function buildPrompt(r: CursorReq, images: ImagePart[], where: string): string {
  return [
    r.system,
    '',
    'IMPORTANT: Do not edit, create or delete any files and do not run commands. Reply with ONLY a single JSON object, with no prose and no code fences, that conforms to this JSON Schema:',
    JSON.stringify(r.schema),
    images.length ? `\nThe whiteboard images ${where}: ${images.map((i) => i.name).join(', ')}.` : '',
    '',
    ...r.parts.map((p) => (p.kind === 'text' ? p.text : `[image: ${p.name}]`)),
    r.extra ? `\n${r.extra}` : '',
  ].join('\n')
}

function agentBinary(): string | null {
  const candidates = [process.env.CURSOR_AGENT_BIN, path.join(homedir(), '.local', 'bin', 'agent'), path.join(homedir(), '.local', 'bin', 'cursor-agent')]
  return candidates.find((c): c is string => !!c && existsSync(c)) ?? null
}

/** Run a command without a shell (no injection), with a hard timeout. */
function exec(bin: string, args: string[], cwd: string, timeoutMs: number): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    // The CLI must use the interactive login, never a stray API key from this process's environment.
    const env = { ...process.env }
    delete env.CURSOR_API_KEY
    delete env.GROK_BUILD_API_KEY
    const child = spawn(bin, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      reject(new Error(`cursor-agent timed out after ${Math.round(timeoutMs / 1000)} s`))
    }, timeoutMs)
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    })
  })
}

/**
 * Run the judge through the locally installed, interactively logged-in Cursor CLI (`agent login`).
 * Read-only `--mode ask` in an empty scratch workspace; the task is passed as a file so large
 * transcripts never hit argv limits.
 */
async function runCursorCli(r: CursorReq): Promise<string> {
  const bin = agentBinary()
  if (!bin) throw new Error('Cursor CLI not found. Install it (curl https://cursor.com/install -fsS | bash) and run `agent login`.')
  const cwd = await mkdtemp(path.join(tmpdir(), 'sdmi-cli-'))
  const images = r.parts.filter((p): p is ImagePart => p.kind === 'image')
  try {
    for (const img of images) if (FILE_RE.test(img.name)) await writeFile(path.join(cwd, img.name), Buffer.from(img.data, 'base64'))
    await writeFile(path.join(cwd, 'TASK.md'), buildPrompt(r, images, 'are saved in this folder (open and inspect each one)'))
    const model = /^[A-Za-z0-9._\-[\],=]{1,80}$/.test(r.model ?? '') ? (r.model as string) : 'auto'
    const prompt = 'Read TASK.md in your workspace and follow it exactly. Open every image file it mentions. Reply with ONLY the JSON object it asks for.'
    const out = await exec(bin, ['-p', '--mode', 'ask', '--trust', '--workspace', cwd, '--model', model, '--output-format', 'text', prompt], cwd, 12 * 60 * 1000)
    const tail = (out.stderr || out.stdout).trim().split('\n').slice(-4).join(' ').slice(0, 400)
    if (/not logged in|login required|unauthenticated/i.test(out.stderr + out.stdout)) throw new Error('Cursor CLI is not logged in. Run `agent login` in a terminal (on the VPN).')
    if (out.code !== 0 || !out.stdout.trim()) throw new Error(`cursor-agent failed (exit ${out.code}): ${tail}`)
    return out.stdout
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}

async function runCursor(apiKey: string, r: CursorReq): Promise<string> {
  const { Agent } = await import('@cursor/sdk')
  // An empty scratch directory keeps the agent away from any real project files.
  const cwd = await mkdtemp(path.join(tmpdir(), 'sdmi-cursor-'))
  const images = r.parts.filter((p): p is ImagePart => p.kind === 'image')
  try {
    for (const img of images) {
      if (FILE_RE.test(img.name)) await writeFile(path.join(cwd, img.name), Buffer.from(img.data, 'base64'))
    }
    const text = buildPrompt(r, images, 'are attached to this message and also saved in your working directory as')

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

      // ---- Cursor CLI (interactive login, no API key) ----
      if (req.method === 'POST' && url.pathname === '/api/dev/cursor-cli') {
        const body = JSON.parse(await readBody(req)) as CursorReq
        if (!body?.system || !Array.isArray(body.parts)) return send(res, 400, { error: 'Bad request' })
        return send(res, 200, { text: await runCursorCli(body) })
      }
      if (req.method === 'GET' && url.pathname === '/api/dev/cursor-cli/status') {
        const bin = agentBinary()
        if (!bin) return send(res, 200, { installed: false, loggedIn: false, detail: 'Cursor CLI not installed' })
        const out = await exec(bin, ['status'], tmpdir(), 30_000)
        const detail = (out.stdout || out.stderr).replace(/\u001b\[[0-9;]*m/g, '').trim().split('\n').slice(0, 3).join(' | ')
        return send(res, 200, { installed: true, loggedIn: /logged in as/i.test(detail) && !/not logged in/i.test(detail), detail })
      }

      // ---- OpenAI-compatible endpoint (forwarded server-side so the browser needs no CORS) ----
      if (req.method === 'POST' && url.pathname === '/api/dev/openai-compat') {
        const b = JSON.parse(await readBody(req)) as { baseUrl: string; apiKey?: string; path: string; body?: unknown }
        if (b.path !== 'chat/completions' && b.path !== 'models') return send(res, 400, { error: 'Unsupported path' })
        let target: URL
        try {
          target = new URL(`${String(b.baseUrl).replace(/\/+$/, '')}/${b.path}`)
          if (target.protocol !== 'http:' && target.protocol !== 'https:') throw new Error('protocol')
        } catch {
          return send(res, 400, { error: 'Invalid base URL (expected e.g. http://localhost:4141/v1)' })
        }
        const headers: Record<string, string> = { 'content-type': 'application/json' }
        if (b.apiKey) headers.authorization = `Bearer ${b.apiKey}`
        let upstream: Response
        try {
          upstream = await fetch(target, {
            method: b.path === 'models' ? 'GET' : 'POST',
            headers,
            body: b.path === 'models' ? undefined : JSON.stringify(b.body ?? {}),
            signal: AbortSignal.timeout(10 * 60 * 1000),
          })
        } catch (e) {
          const cause = (e as { cause?: { code?: string } }).cause?.code
          return send(res, 502, { error: `Cannot reach ${target.origin}${cause ? ` (${cause})` : ''}. Is the endpoint running?` })
        }
        res.statusCode = upstream.status
        res.setHeader('content-type', upstream.headers.get('content-type') ?? 'application/json')
        return res.end(await upstream.text())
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
