/**
 * Runs the books API on your own computer or server, and serves the built app from ./dist when it exists.
 *
 *   npm run server                       development, restarts on changes
 *   npm run build && npm start           production
 *
 * Books go to files in DATA_DIR, or to Postgres when DATABASE_URL is set. Settings come from .env.
 */
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { createApi } from '../shared/api/core'
import { apiOptions, createStore, dataDir, databaseUrl, env, loadDotEnv } from './config'
import { nodeCrypto } from './crypto'
import { handleApi } from './http'
import { securityHeaders } from '../shared/security/headers'

loadDotEnv()

const DIST = path.resolve('dist')
const PORT = Number(env('PORT')) || 8787
const store = createStore({ allowFiles: true })
const options = apiOptions()
const api = createApi(store, nodeCrypto, options)

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.map': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.avif': 'image/avif',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp4': 'video/mp4', '.webm': 'video/webm', '.pdf': 'application/pdf',
  '.webmanifest': 'application/manifest+json',
}

/** The file under dist/ a URL path points to, or null when the path tries to leave dist/. */
function fileFor(pathname: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null // malformed %-escapes
  }
  if (decoded.includes('\0')) return null
  const file = path.resolve(DIST, '.' + path.posix.normalize('/' + decoded))
  // DIST + separator: "/srv/dist-secret" starts with "/srv/dist" but is not inside it
  return file === DIST || file.startsWith(DIST + path.sep) ? file : null
}

function serveStatic(url: URL, req: http.IncomingMessage, res: http.ServerResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain' }).end('Method not allowed')
    return
  }
  let file = fileFor(url.pathname)
  if (!file) {
    res.writeHead(400, { 'Content-Type': 'text/plain' }).end('Bad request')
    return
  }
  const isFile = (f: string) => fs.existsSync(f) && fs.statSync(f).isFile()
  // a missing file with an extension is a real 404; anything else is a screen of the app
  if (!isFile(file)) {
    if (path.extname(file) && !file.endsWith('.html')) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found')
      return
    }
    file = path.join(DIST, 'index.html')
  }
  if (!isFile(file)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.end('Run "npm run build" first, or use "npm run dev".')
    return
  }
  const immutable = file.includes(`${path.sep}assets${path.sep}`)
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  if (req.method === 'HEAD') return void res.end()
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res)
}

/** HTTPS directly, or behind a proxy that says so (only then is HSTS sent). */
const isHttps = (req: http.IncomingMessage) =>
  ('encrypted' in req.socket && !!req.socket.encrypted) || String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https'

http
  .createServer((req, res) => {
    for (const [k, v] of Object.entries(securityHeaders({ https: isHttps(req) }))) res.setHeader(k, v)
    handleApi(api, req, res)
      .then((handled) => handled || serveStatic(new URL(req.url || '/', 'http://localhost'), req, res))
      .catch((e: unknown) => {
        console.error(e)
        if (!res.headersSent) res.writeHead(500).end()
      })
  })
  .listen(PORT, async () => {
    console.log(`Qyndms server on http://localhost:${PORT}  (data: ${store.kind})`)
    if (options.demo) console.log(`Demo logins are ON (password: ${options.demoPassword})`)
    const where = options.platformPassword ? 'from PLATFORM_ADMIN_PASSWORD' : databaseUrl() ? 'printed once below when first generated' : 'see ' + path.join(dataDir(), 'platform-admin.txt')
    console.log(`Platform owner sign-in: ${api.platformEmail}  (password: ${where})`)
    try {
      await api.ready()
    } catch (e) {
      console.error('The data store is not working:', e instanceof Error ? e.message : e)
    }
  })
