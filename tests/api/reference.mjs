/** Verify the generated and hand-written client exports without making network requests. */
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../../', import.meta.url))
const reference = readFileSync(process.argv[2] || root + 'docs/backend/09-api-reference.md', 'utf8')
const rows = reference.split('\n').filter((line) => /^\| (GET|POST|PUT|PATCH|DELETE) \|/.test(line))
assert.equal(rows.length, Number(reference.match(/(\d+) routes in /)?.[1]))
const vite = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' })
try {
  const dir = '/src/core/backend/endpoints/'
  const hooks = new Set()
  for (const name of readdirSync(root + dir).filter((f) => f.endsWith('.api.ts'))) {
    const mod = await vite.ssrLoadModule(dir + name)
    for (const [key, value] of Object.entries(mod)) if (typeof value === 'function') hooks.add(key)
  }
  const diagnostics = { 'health/live': 'useHealthLiveQuery', 'health/ready': 'useHealthReadyQuery' }
  const missing = []
  for (const row of rows) {
    const path = row.split('`')[1].slice(1)
    const hook = row.match(/`(use\w+)`/)?.[1] ?? diagnostics[path]
    if (!hook || !hooks.has(hook)) missing.push(hook || row)
  }
  assert.deepEqual(missing, [], 'Missing client exports')
  console.log(`${rows.length} reference rows checked. All listed React hooks are exported.`)
} finally {
  await vite.close()
}
