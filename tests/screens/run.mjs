/**
 * Draws every screen, every URL tab and every sheet of the app on the server (React SSR through
 * Vite), and lists anything that throws. Nothing is sent to the backend unless you ask for real books.
 *
 *   npm run test:screens                       the app's demo books, in memory only
 *   EXIN_BE_ENV=../exin-be/.env npm run test:screens
 *                                              the real books from a running exin-be (GET /books only;
 *                                              signs in with SUPERADMIN_* from that file, never prints them)
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

// the few browser things the screens touch while drawing
const memory = new Map()
globalThis.window ??= globalThis
globalThis.localStorage ??= { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, String(v)), removeItem: (k) => memory.delete(k), clear: () => memory.clear(), key: () => null, length: 0 }
globalThis.sessionStorage ??= globalThis.localStorage
globalThis.location ??= { hash: '', href: 'http://localhost/', pathname: '/', search: '', origin: 'http://localhost' }
globalThis.document ??= {
  visibilityState: 'visible', addEventListener() {}, removeEventListener() {}, querySelector: () => null, getElementById: () => null,
  createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }), body: { appendChild() {}, classList: { add() {}, remove() {} } },
  documentElement: { style: { setProperty() {} }, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, lang: 'en' },
}
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
globalThis.addEventListener ??= () => {}
globalThis.removeEventListener ??= () => {}

const vite = await createServer({
  root: ROOT, configFile: path.join(ROOT, 'vite.config.ts'), server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error',
  // portals need a real DOM: draw sheets in place instead
  plugins: [{ name: 'inline-portals', enforce: 'post', transform(code, id) { if (/src\/ui\/overlay\//.test(id) && code.includes('createPortal')) return code.replace(/createPortal\(/g, '((n) => n)(') } }],
})

async function realBooks(envFile) {
  const env = Object.fromEntries(readFileSync(envFile, 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, '')] }))
  const api = (env.APP_URL || 'http://localhost:3000').replace(/\/$/, '') + '/api/v1'
  const login = await (await fetch(`${api}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: env.SUPERADMIN_EMAIL || env.SUPERADMIN_PHONE, password: env.SUPERADMIN_PASSWORD }) })).json()
  if (!login.token) throw new Error('sign-in failed: ' + (login.error ?? 'no token'))
  const h = { authorization: `Bearer ${login.token}` }
  const snap = await (await fetch(`${api}/books`, { headers: h })).json()
  await fetch(`${api}/logout`, { method: 'POST', headers: { ...h, 'idempotency-key': crypto.randomUUID() } })
  return { db: snap.db, me: login.user, from: 'the real books' }
}

async function demoBooks() {
  const { demoDb } = await vite.ssrLoadModule('/shared/domain/index.ts')
  const db = demoDb()
  // the demo books have no sign-ins: add the Superadmin with the full-access role
  const role = db.roles.find((r) => r.system) ?? db.roles[0] ?? { id: 'owner', name: 'Superadmin', system: true, perms: {}, see: {} }
  if (!db.roles.includes(role)) db.roles.push(role)
  const owner = { id: 'u-render', name: 'Superadmin', email: 'render@check.local', roleId: role.id, employeeId: '' }
  db.users = [owner, ...(db.users ?? [])]
  const me = {
    id: owner.id, name: owner.name, email: owner.email ?? null, phone: null, employeeId: owner.employeeId ?? null, lastLoginAt: null,
    role: { id: role.id, key: 'superadmin', name: role.name }, isSuperadmin: true, isAdmin: true, see: { cost: true, profit: true }, access: {},
    records: { edit: true, delete: true }, grants: ['records.edit', 'records.delete'],
  }
  return { db, me, from: 'the demo books (in memory)' }
}

let code = 0
try {
  const { db, me, from } = process.env.EXIN_BE_ENV ? await realBooks(path.resolve(process.env.EXIN_BE_ENV)) : await demoBooks()
  const { renderAll, renderSheets, checkInvoiceVisibility } = await vite.ssrLoadModule('/tests/screens/render.tsx')
  console.log(`Drawing with ${from}`)
  if (!process.env.EXIN_BE_ENV) {
    await checkInvoiceVisibility(db, me)
    console.log('Warehouse, Delivery and Superadmin invoice tracking checks passed')
  }
  const screens = await renderAll(db, me)
  const sheets = await renderSheets(db, me)
  for (const r of screens.filter((x) => x.error)) console.log(`CRASH screen ${r.screen}: ${r.error}\n        ${r.where}`)
  for (const r of sheets.filter((x) => x.error)) console.log(`CRASH sheet ${r.sheet}: ${r.error}\n        ${r.where}`)
  const bad = screens.filter((x) => x.error).length + sheets.filter((x) => x.error).length
  console.log(`${screens.length - screens.filter((x) => x.error).length} screens render, ${screens.filter((x) => x.error).length} crash`)
  console.log(`${sheets.length - sheets.filter((x) => x.error).length} sheets render, ${sheets.filter((x) => x.error).length} crash`)
  code = bad ? 1 : 0
} catch (e) {
  console.error(e)
  code = 2
} finally {
  await vite.close()
}
process.exit(code)
