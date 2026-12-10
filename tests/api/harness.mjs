/**
 * Runs an API test suite through Vite's SSR loader, so the app's real modules (import.meta.env,
 * the @ alias) load exactly as in the browser.
 *
 *   node tests/api/harness.mjs resilience   offline: a mock server on a random port
 *   node tests/api/harness.mjs live         against a running exin-be (see README.md)
 *
 * Exit code 1 when any check fails.
 */
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const suite = process.argv[2]
if (suite !== 'resilience' && suite !== 'live') {
  console.error('Usage: node tests/api/harness.mjs resilience|live')
  process.exit(2)
}

/** Mock API: records every request and answers with whatever the current plan says. */
function mockServer() {
  const hits = []
  let plan = () => ({ status: 200, body: {} })
  const server = http.createServer((req, res) => {
    hits.push({ method: req.method, url: req.url, headers: req.headers })
    const p = plan(req) ?? { status: 200 }
    if (p.status === 0) return void req.socket.destroy() // "server unreachable"
    const body = typeof p.body === 'string' ? p.body : JSON.stringify(p.body ?? {})
    const answer = () => res.writeHead(p.status, { 'content-type': 'application/json', ...(p.headers ?? {}) }).end(body)
    if (p.delayMs) setTimeout(answer, p.delayMs) // a slow answer, e.g. to change the session meanwhile
    else answer()
  })
  return { server, hits, setPlan: (fn) => (plan = fn) }
}

let mock
if (suite === 'resilience') {
  mock = mockServer()
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve))
  process.env.VITE_API_URL = `http://127.0.0.1:${mock.server.address().port}`
} else {
  process.env.VITE_API_URL = process.env.API_TEST_URL || 'http://localhost:3000'
}

const vite = await createServer({
  root: ROOT,
  configFile: path.join(ROOT, 'vite.config.ts'),
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
  logLevel: 'error',
})
try {
  const mod = await vite.ssrLoadModule(path.join(ROOT, `tests/api/${suite}.test.ts`))
  const failed = await mod.run(mock && { hits: mock.hits, plan: mock.setPlan })
  console.log(failed ? `\n${failed} failed` : '\nall passed')
  process.exitCode = failed ? 1 : 0
} finally {
  await vite.close()
  mock?.server.close()
}
