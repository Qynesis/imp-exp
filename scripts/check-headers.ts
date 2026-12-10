/**
 * vercel.json must send the same security headers as shared/security/headers.ts.
 *
 *   npm run check:headers            fails (exit 1) when they differ – run in CI
 *   npm run check:headers -- --write rewrites vercel.json from headers.ts
 */
import fs from 'node:fs'
import { securityHeaders } from '../shared/security/headers'

const FILE = 'vercel.json'
const config = JSON.parse(fs.readFileSync(FILE, 'utf8')) as { headers?: { source: string; headers: { key: string; value: string }[] }[] }
const wanted = Object.entries(securityHeaders({ https: true })).map(([key, value]) => ({ key, value }))
const rest = (config.headers ?? []).filter((h) => h.source !== '/(.*)')
const current = config.headers?.find((h) => h.source === '/(.*)')?.headers ?? []

if (JSON.stringify(current) === JSON.stringify(wanted)) {
  console.log('vercel.json security headers match shared/security/headers.ts')
} else if (process.argv.includes('--write')) {
  config.headers = [{ source: '/(.*)', headers: wanted }, ...rest]
  fs.writeFileSync(FILE, JSON.stringify(config, null, 2) + '\n')
  console.log('vercel.json updated')
} else {
  console.error('vercel.json security headers differ from shared/security/headers.ts. Run: npm run check:headers -- --write')
  process.exit(1)
}
