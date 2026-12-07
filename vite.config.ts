import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { ProxyOptions } from 'vite'
import { devApi } from './server/devApi'

/**
 * Local-first "zero backend" setup: the browser talks to same-origin /api/* paths and the
 * Vite dev/preview server forwards them to the vendor APIs. This avoids CORS problems and
 * lets us strip the Origin header (Anthropic rejects browser-origin requests otherwise).
 * API keys are entered in the Settings modal, kept in localStorage and sent per request;
 * they are never written to disk by the server.
 */
function vendorProxy(target: string, prefix: string): ProxyOptions {
  return {
    target,
    changeOrigin: true,
    secure: true,
    rewrite: (path) => path.replace(new RegExp(`^${prefix}`), ''),
    configure: (proxy) => {
      proxy.on('proxyReq', (proxyReq) => {
        proxyReq.removeHeader('origin')
        proxyReq.removeHeader('referer')
      })
    },
  }
}

const proxy = {
  '/api/anthropic': vendorProxy('https://api.anthropic.com', '/api/anthropic'),
  '/api/openai': vendorProxy('https://api.openai.com', '/api/openai'),
}

export default defineConfig({
  plugins: [react(), tailwindcss(), devApi()],
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
