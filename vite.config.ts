import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { contentSecurityPolicy, originOf } from './shared/security/headers'

/** exin-be (NestJS). Only used when VITE_API_URL is empty: the app then calls /api/v1 on its own address. */
const API_PORT = Number(process.env.EXIN_API_PORT || 3000)
const api = { '/api': `http://localhost:${API_PORT}` }
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url))

/**
 * Puts the Content-Security-Policy into the built index.html. Build only: the dev server needs an
 * inline script for hot reload, which the policy would block. The API's origin comes from
 * VITE_API_URL at build time (see shared/security/headers.ts).
 */
function contentSecurity(apiUrl: string | undefined): Plugin {
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy(originOf(apiUrl)) }, injectTo: 'head-prepend' },
    ],
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), contentSecurity(loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL)],
  resolve: {
    alias: { '@': at('./src'), '@shared': at('./shared') },
  },
  server: { proxy: api },
  preview: { proxy: api },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
}))
