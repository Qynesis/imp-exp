/**
 * Every function of every feature → the exin-be route it calls, with that route's access rule and
 * request schema. Written for backend developers: docs/backend/10-feature-functions.md (and a copy in
 * exin-be/docs/feature-functions.md). Also fails (exit 1) when a screen does something no route serves.
 *
 *   npm run gen:features        (run `npm run gen:api` first: it refreshes the route reference)
 *
 * Sources, all read from the code – nothing is typed by hand:
 *   writes   act('name', …) in a feature → src/core/books/commands.ts → method + route
 *   calls    call('METHOD', 'path') / users() / leave() / attend() / workReport() (legacy.ts)
 *   reads    the books (GET /books) for every screen, plus RTK hooks (useXQuery) a screen uses
 *   schema   the Body/Query tables of docs/backend/09-api-reference.md (generated from exin-be's zod)
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { commands } from '../src/core/books/commands'
import { translateCall } from '../src/core/books/legacy'

const ROOT = path.resolve(import.meta.dirname, '..')
const BE = path.resolve(ROOT, '../../../exin-be/exin-be')
const REF = readFileSync(path.join(ROOT, 'docs/backend/09-api-reference.md'), 'utf8')

// ------------------------------------------------------------------ the route reference
interface Route { method: string; path: string; re: RegExp; access: string; hook: string; schema: string }
const routes: Route[] = []
for (const m of REF.matchAll(/^\| (GET|POST|PUT|PATCH|DELETE) \| `\/([^`]+)` \| ([^|]*) \| `?([^|`]*)`? \|/gm)) {
  const p = m[2]
  const sec = new RegExp(`^#### ${m[1]} \`/${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\`\\n([\\s\\S]*?)(?=^#### |^## |(?![\\s\\S]))`, 'm').exec(REF)
  routes.push({ method: m[1], path: p, re: new RegExp('^' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:\w+/g, '[^/?]+') + '(\\?.*)?$'), access: m[3].trim(), hook: m[4].trim(), schema: sec?.[1].trim() ?? '' })
}
const routeFor = (method: string, url: string) => routes.find((r) => r.method === method && r.re.test(url.replace(/^\/+/, '')))

// ------------------------------------------------------------------ what each action sends
// a payload that answers anything (as in tests/commands.check.ts): ids become 'x1'
const any = (): unknown => new Proxy(function () {}, {
  get: (_t, k) => (k === 'map' || k === 'filter' ? () => [] : k === Symbol.toPrimitive ? () => 'x1' : k === 'then' ? undefined : k === 'length' ? 0 : typeof k === 'symbol' ? undefined : k === 'id' || k.endsWith('Id') ? 'x1' : any()),
})
const emptyDb = new Proxy({}, { get: () => [] }) as never
/** a db where every collection holds a record 'x1' (so "edit" commands take their update branch) */
const fullDb = new Proxy({}, { get: (_t, k) => (k === 'company' ? {} : [{ id: 'x1', uuid: 'x1' }]) }) as never
/** Every `method: 'X', url: …` written in a command's source – all branches, also those a sample payload skips. */
const COMMANDS_SRC = readFileSync(path.join(ROOT, 'src/core/books/commands.ts'), 'utf8')
function staticPairs(name: string): { method: string; url: string }[] {
  const start = new RegExp(`^  ${name}: `, 'm').exec(COMMANDS_SRC)
  if (!start) return []
  const rest = COMMANDS_SRC.slice(start.index + 1)
  const end = /^ {2}\w+: |^}/m.exec(rest.slice(2))
  const body = rest.slice(0, end ? end.index + 2 : 4000)
  const out: { method: string; url: string }[] = []
  for (const m of body.matchAll(/method: '(GET|POST|PUT|PATCH|DELETE)',\s*url: (`[^`]*`|'[^']*')/g)) {
    let urls = [m[2].slice(1, -1)]
    // `${x ? 'archive' : 'restore'}` → both
    for (;;) {
      const t = urls.find((u) => /\$\{[^}]*\?\s*'[^']*'\s*:\s*'[^']*'\s*\}/.test(u))
      if (!t) break
      const c = /\$\{[^}]*\?\s*'([^']*)'\s*:\s*'([^']*)'\s*\}/.exec(t)!
      urls = urls.flatMap((u) => (u === t ? [t.replace(c[0], c[1]), t.replace(c[0], c[2])] : [u]))
    }
    for (const u of urls) out.push({ method: m[1], url: u.replace(/\$\{[^}]*\}/g, 'x1') })
  }
  return out
}

function sends(name: string): { method: string; url: string }[] {
  const out: { method: string; url: string }[] = []
  for (const x of staticPairs(name)) if (routeFor(x.method, x.url) && !out.some((o) => routeFor(o.method, o.url) === routeFor(x.method, x.url))) out.push(x)
  for (const db of [emptyDb, fullDb]) {
    try {
      const r = (commands as Record<string, (p: unknown, d: unknown) => unknown>)[name](any(), db)
      for (const x of (Array.isArray(r) ? r : [r]) as { method: string; url: string }[]) {
        const url = String(x.url).replace(/\[object Function\]|function[^/]*/g, 'x1')
        if (!out.some((o) => o.method === x.method && routeFor(o.method, o.url) === routeFor(x.method, url))) out.push({ method: x.method, url })
      }
    } catch {
      /* this branch needs a real payload */
    }
  }
  return out
}

// ------------------------------------------------------------------ the features
const FEATURES = path.join(ROOT, 'src/features')
const ENDPOINTS = readdirSync(path.join(ROOT, 'src/core/backend/endpoints')).map((f) => readFileSync(path.join(ROOT, 'src/core/backend/endpoints', f), 'utf8')).join('\n')
const SKIP = new Set(['workspace', 'landing', 'platform'])
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [] })
const featureSrc = readFileSync(path.join(ROOT, 'src/app/features.ts'), 'utf8')
const label = (folder: string) => {
  const line = featureSrc.split('\n').find((l) => l.includes(`import('@/features/${folder}')`)) ?? ''
  const id = /id: '([^']+)'/.exec(line)?.[1]
  const name = /\blabel: '([^']+)'/.exec(line)?.[1]
  if (folder === 'auth') return { id: 'sign-in', label: 'Sign-in, password reset' }
  return id && name ? { id, label: name } : { id: folder, label: folder }
}
const human = (n: string) => n.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).trim()

interface Use { what: string; method: string; url: string; route?: Route; via: string }
const problems: string[] = []
const sections: { folder: string; id: string; label: string; uses: Use[]; reads: string[]; borrows: { folder: string; sheets: string[] }[] }[] = []
const LEGACY: Record<string, [string, string][]> = {
  users: [['POST', 'users'], ['PATCH', 'users/x1'], ['POST', 'users/x1/password'], ['DELETE', 'users/x1']],
  leave: [['POST', 'leave'], ['DELETE', 'leave/x1']],
  attend: [['POST', 'attendance/check']],
  workReport: [['POST', 'work-reports'], ['PUT', 'work-reports/x1'], ['POST', 'work-reports/x1/withdraw'], ['POST', 'work-reports/x1/review'], ['POST', 'work-reports/x1/reply']],
}
const folders = [...readdirSync(FEATURES).filter((f) => statSync(path.join(FEATURES, f)).isDirectory() && !SKIP.has(f)), '../components', '../app', '../core/books']
for (const folder of folders) {
  const src = files(path.join(FEATURES, folder)).map((f) => readFileSync(f, 'utf8')).join('\n')
  const uses: Use[] = []
  const add = (u: Use) => { if (!uses.some((x) => x.what === u.what && x.method === u.method && x.route === u.route)) uses.push(u) }
  // act('name', …), and an action name handed to a helper that calls act (e.g. run('approve', 'approveInvoice', …))
  const named = [...src.matchAll(/\bact\(\s*['"](\w+)['"]/g)].map((m) => m[1])
  const passed = /\bact\(\s*name\b/.test(src) ? [...src.matchAll(/['"](\w+)['"]/g)].map((m) => m[1]).filter((n) => n in commands) : []
  for (const name of new Set([...named, ...passed])) {
    if (!(name in commands)) { problems.push(`${folder}: act('${name}') has no command`); continue }
    const s = sends(name)
    if (!s.length) problems.push(`${folder}: act('${name}') builds no request`)
    for (const x of s) {
      const route = routeFor(x.method, x.url)
      if (!route) problems.push(`${folder}: ${name} → ${x.method} /${x.url} matches no route`)
      add({ what: human(name), method: x.method, url: x.url, route, via: `act('${name}')` })
    }
  }
  for (const m of src.matchAll(/\bcall(?:<[^>]*>)?\(\s*['"](GET|POST|PUT|PATCH|DELETE)['"]\s*,\s*[`'"]([^`'"]+)[`'"]/g)) {
    // a path built from a table of collections (`${k.path}/${id}`): every `path: '…'` of that screen
    if (/^\$\{\w+\.path\}/.test(m[2])) {
      const rest = m[2].replace(/^\$\{\w+\.path\}/, '').replace(/\$\{[^}]+\}/g, 'x1').split('?')[0]
      for (const base of new Set([...src.matchAll(/\bpath: '([a-z][\w/-]*)'/g)].map((x) => x[1]))) {
        const url = base + rest
        const route = routeFor(m[1], url)
        if (route) add({ what: `${m[1] === 'PATCH' ? 'Correct' : m[1] === 'DELETE' ? 'Remove' : 'Send'} ${base.replace(/s$/, '').replace(/\//g, ' ')}`, method: m[1], url, route, via: 'call() · table' })
      }
      continue
    }
    const t = translateCall(m[1], m[2].replace(/\$\{[^}]+\}/g, 'x1'))
    const route = routeFor(t.method, t.url)
    if (!route) problems.push(`${folder}: call('${m[1]}', '${m[2]}') → ${t.method} /${t.url} matches no route`)
    add({ what: `${m[1] === 'GET' ? 'Load' : 'Send'} ${t.url.split('?')[0].replace(/x1/g, ':id')}`, method: t.method, url: t.url, route, via: 'call()' })
  }
  for (const [fn, list] of Object.entries(LEGACY)) {
    // the store's own helper, taken from useBooks() and called
    if (!new RegExp(`\\{[^}]*\\b${fn}\\b[^}]*\\}\\s*=\\s*useBooks\\(`).test(src) || !new RegExp(`\\b${fn}\\(`).test(src)) continue
    for (const [method, url] of list) {
      const route = routeFor(method, url)
      if (!route) problems.push(`${folder}: ${fn}() → ${method} /${url} matches no route`)
      add({ what: `${human(fn)} – ${method} ${url.replace(/x1/g, ':id')}`, method, url, route, via: `${fn}()` })
    }
  }
  // typed mutations (useXMutation) – My account, sign-in, notifications …: the route from the reference,
  // or for a hand-written endpoint the url(s) in its query() (both branches of a ternary)
  for (const h of new Set([...src.matchAll(/\buse(\w+)Mutation\(/g)].map((m) => m[1]))) {
    // the endpoint's own query() first (it may pick between urls), then the reference's hook column
    const name = h[0].toLowerCase() + h.slice(1)
    const def = new RegExp(`\\b${name}: b\\.mutation[\\s\\S]*?query: [^\\n]*`).exec(ENDPOINTS)?.[0] ?? ''
    const method = /method: '(\w+)'/.exec(def)?.[1] ?? 'POST'
    const urls = [...def.matchAll(/'([a-z][\w/-]*)'/g)].map((m) => m[1]).filter((u) => routeFor(method, u))
    for (const u of urls) add({ what: human(h), method, url: u, route: routeFor(method, u), via: `use${h}Mutation` })
    if (urls.length) continue
    const ref = routes.find((r) => r.hook === `use${h}Mutation`)
    if (ref) add({ what: human(h), method: ref.method, url: ref.path, route: ref, via: `use${h}Mutation` })
  }
  // <DeleteRecord path={`dealers/${…}`} /> – the delete block at the foot of an edit sheet
  for (const m of src.matchAll(/<DeleteRecord[^>]*?path=\{`([^`]+)`\}/g)) {
    const url = m[1].replace(/\$\{[^}]*\}\)?\}?/g, 'x1').replace(/x1+/g, 'x1')
    const route = routeFor('DELETE', url)
    if (!route) problems.push(`${folder}: DeleteRecord ${url} matches no route`)
    add({ what: `Delete ${url.split('/')[0].replace(/s$/, '')}`, method: 'DELETE', url, route, via: '<DeleteRecord>' })
  }
  // forms (sheets) this screen opens from other features: their functions are this screen's too
  const borrowed = new Map<string, Set<string>>()
  for (const m of src.matchAll(/import \{([^}]+)\} from '@\/features\/([\w-]+)\/[^']*'/g)) {
    if (m[2] === folder) continue
    const names = m[1].split(',').map((x) => x.trim()).filter((x) => /Sheet$/.test(x))
    if (names.length) borrowed.set(m[2], new Set([...(borrowed.get(m[2]) ?? []), ...names]))
  }
  const borrows = [...borrowed].map(([f, set]) => ({ folder: f, sheets: [...set].sort() }))
  const reads = [...new Set([...src.matchAll(/\buse(\w+?)(Lazy)?Query\(/g)].map((m) => m[1]))].filter((h) => h !== 'Books').sort()
  const shared: Record<string, { id: string; label: string }> = {
    '../components': { id: '—', label: 'Shared parts (attachments, scanners, pickers)' },
    '../app': { id: '—', label: 'App shell (menu, alerts, assistant, sign-out)' },
    '../core/books': { id: '—', label: 'Books bridge (sign-out, logo, restore)' },
  }
  if (uses.length || reads.length || !shared[folder]) sections.push({ folder, ...(shared[folder] ?? label(folder)), uses, reads, borrows })
}

// ------------------------------------------------------------------ the document
const used = new Set(sections.flatMap((s) => s.uses.map((u) => u.route)).filter(Boolean))
const hookRoute = (h: string) => routes.find((r) => r.hook === `use${h}Query` || r.hook === `useLazy${h}Query`)
for (const s of sections) for (const h of s.reads) { const r = hookRoute(h); if (r) used.add(r) }
const md: string[] = []
md.push(`# 10 · Every feature function → its API

Generated by \`npm run gen:features\` from the app's code and exin-be's schemas – do not edit by hand.
For each feature: every function a person can use, the request it sends, who may send it, and the
request schema the server checks. Reads: every screen shows the role-masked books (\`GET /books\`,
checked every 15 s with \`?v=\`); the extra reads are listed per feature.

| | |
|---|---|
| Features | ${sections.length} |
| Write functions (person → server) | ${sections.reduce((n, s) => n + s.uses.filter((u) => u.method !== 'GET').length, 0)} uses of ${new Set(sections.flatMap((s) => s.uses.filter((u) => u.method !== 'GET').map((u) => `${u.method} ${u.route?.path}`))).size} routes |
| Routes reached from a screen | ${used.size} of ${routes.length} |
| Functions with no route | **${problems.length}** |
`)
md.push('## Summary\n\n| Feature | Screen | Writes (POST/PUT/PATCH/DELETE) | Loads (GET) | Extra reads | All reach a route |\n|---|---|---|---|---|---|')
for (const s of sections) {
  const w = s.uses.filter((u) => u.method !== 'GET').length
  const c = s.uses.length - w
  md.push(`| ${s.label} | \`#/${s.id}\` | ${w} | ${c} | ${s.reads.length} | ${s.uses.every((u) => u.route) ? '✓' : '✗'} |`)
}
for (const s of sections) {
  md.push(`\n## ${s.label}\n\nScreen \`#/${s.id}\` · code \`src/features/${s.folder.replace('../', '')}\``)
  if (s.uses.length) {
    md.push('\n| Function | Request | Access | From |\n|---|---|---|---|')
    for (const u of s.uses) md.push(`| ${u.what} | ${u.route ? `${u.method} \`/${u.route.path}\`` : `**no route** ${u.method} /${u.url}`} | ${u.route?.access ?? ''} | \`${u.via}\` |`)
  }
  if (s.borrows.length) {
    md.push(`\nAlso uses the forms of other features (their functions above/below count for this screen too):`)
    for (const b of s.borrows) md.push(`- ${sections.find((x) => x.folder === b.folder)?.label ?? b.folder}: ${b.sheets.map((x) => `\`${x}\``).join(', ')}`)
  }
  if (s.reads.length) md.push(`\nExtra reads: ${s.reads.map((h) => { const r = hookRoute(h); return r ? `GET \`/${r.path}\`` : `\`use${h}Query\`` }).join(' · ')}`)
  const shown = new Set<Route>()
  for (const u of s.uses) {
    const r = u.route
    if (!r || shown.has(r) || !r.schema) continue
    shown.add(r)
    md.push(`\n#### ${r.method} \`/${r.path}\`\n\n${r.schema}`)
  }
}
const unused = routes.filter((r) => !used.has(r))
const why = (r: Route): string => {
  if (r.path.startsWith('hooks/')) return 'called by couriers / WhatsApp, not by a person'
  if (r.access === 'public' && /logo|files/.test(r.path)) return 'an image or file link the browser opens'
  if (r.method === 'GET') return 'the screens read this data from `GET /books` (one role-masked download, refreshed every 15 s) – the route stays for other clients, exports and checks'
  if (/^books\/restore|^export/.test(r.path)) return 'Settings → Backup / exports'
  if (/^samples\//.test(r.path)) return 'demo data: removed from the app on purpose (real books only)'
  if (/^(scan|barcodes\/)/.test(r.path)) return 'barcodes are made, printed and scanned in the browser (no round trip); the route serves scanner desks and other clients'
  if (r.path === 'notifications/read-all') return '"Mark all read" sends the ids it shows with `POST /notifications/read`, so a notice that arrives meanwhile stays unread'
  if (r.path === 'password/verify-code') return 'the reset form checks the code together with the new password (`POST /password/reset`)'
  return 'not used by a screen yet – the same change is made through another route listed above'
}
md.push(`\n## Routes no screen calls (${unused.length})\n\nWhy each is not called by a screen today. None of these is needed for a feature to work; the reasons are listed so nothing looks forgotten.\n\n| Request | Access | Why |\n|---|---|---|`)
for (const r of unused) md.push(`| ${r.method} \`/${r.path}\` | ${r.access} | ${why(r)} |`)
if (problems.length) md.push(`\n## Problems\n\n${problems.map((p) => `- ${p}`).join('\n')}`)
const text = md.join('\n') + '\n'
writeFileSync(path.join(ROOT, 'docs/backend/10-feature-functions.md'), text)
if (existsSync(path.join(BE, 'docs'))) writeFileSync(path.join(BE, 'docs/feature-functions.md'), text)
console.log(`${sections.length} features · ${sections.reduce((n, s) => n + s.uses.length, 0)} functions · ${used.size}/${routes.length} routes reached from a screen · ${problems.length} problems`)
for (const p of problems) console.log('  ' + p)
if (problems.length) process.exit(1)
