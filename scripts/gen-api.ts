/**
 * Reads exin-be (controllers, services and zod DTOs) and writes, so nothing can be missed or drift:
 *
 *   src/core/backend/api.requests.ts         a type for every request body and query the server validates
 *   src/core/backend/endpoints/more.api.ts   an RTK Query hook for every route the hand-written
 *                                            endpoint files do not cover yet
 *   docs/backend/09-api-reference.md         every route: method, path, who may call it, body and query
 *   <exin-be>/docs/api-reference.md          the same reference, next to the API
 *
 *   npm run gen:api                          exin-be next to this repo (../../../exin-be/exin-be)
 *   EXIN_BE_DIR=/path/to/exin-be npm run gen:api
 *
 * Run it after any backend change to a route or DTO. Types use the schemas' INPUT side, so a
 * field with a server default is optional for the sender.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type * as Zod from 'zod'

const ROOT = path.resolve(import.meta.dirname, '..')
const BE = path.resolve(process.env.EXIN_BE_DIR ?? path.join(ROOT, '../../../exin-be/exin-be'))
const MODULES = path.join(BE, 'src/modules')
if (!existsSync(MODULES)) {
  console.error(`exin-be not found at ${BE}. Set EXIN_BE_DIR.`)
  process.exit(1)
}

// =================================================================================== JSON schema → TS
type JS = {
  type?: string | string[]; properties?: Record<string, JS>; required?: string[]; items?: JS; prefixItems?: JS[]
  enum?: unknown[]; const?: unknown; anyOf?: JS[]; oneOf?: JS[]; allOf?: JS[]
  additionalProperties?: boolean | JS; propertyNames?: JS; description?: string; default?: unknown
  minimum?: number; maximum?: number; minLength?: number; maxLength?: number; pattern?: string; format?: string
}
const lit = (v: unknown) => JSON.stringify(v)
const key = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : lit(k))
const wrap = (t: string) => (/[|&]/.test(t) ? `(${t})` : t)

function ts(s: JS | undefined, ind = ''): string {
  if (!s || Object.keys(s).length === 0) return 'unknown'
  if (s.const !== undefined) return lit(s.const)
  if (s.enum) return s.enum.map(lit).join(' | ')
  const union = s.anyOf ?? s.oneOf
  if (union) return [...new Set(union.map((x) => ts(x, ind)))].join(' | ')
  if (s.allOf) return s.allOf.map((x) => ts(x, ind)).join(' & ')
  if (Array.isArray(s.type)) return s.type.map((t) => ts({ ...s, type: t }, ind)).join(' | ')
  switch (s.type) {
    case 'string': return 'string'
    case 'number': case 'integer': return 'number'
    case 'boolean': return 'boolean'
    case 'null': return 'null'
    case 'array': return s.prefixItems ? `[${s.prefixItems.map((x) => ts(x, ind)).join(', ')}]` : `${wrap(ts(s.items, ind))}[]`
    case 'object': {
      const req = new Set(s.required ?? [])
      const inner = ind + '  '
      const lines = Object.entries(s.properties ?? {}).map(([k, v]) =>
        `${v.description ? `${inner}/** ${v.description.replace(/\*\//g, '* /')} */\n` : ''}${inner}${key(k)}${req.has(k) ? '' : '?'}: ${ts(v, inner)}`)
      const extra = s.additionalProperties
      if (extra && typeof extra === 'object') {
        const rec = s.propertyNames?.enum ? `Partial<Record<${s.propertyNames.enum.map(lit).join(' | ')}, ${ts(extra, ind)}>>` : `Record<string, ${ts(extra, ind)}>`
        return lines.length ? `{\n${lines.join('\n')}\n${ind}} & ${rec}` : rec
      }
      return lines.length ? `{\n${lines.join('\n')}\n${ind}}` : 'Record<string, never>'
    }
  }
  return 'unknown'
}

/** A short type for the docs' field tables. */
function short(s: JS | undefined): string {
  if (!s || !Object.keys(s).length) return 'any'
  if (s.const !== undefined) return lit(s.const)
  if (s.enum) return s.enum.map((v) => `\`${String(v)}\``).join(' \\| ')
  const u = s.anyOf ?? s.oneOf
  if (u) return [...new Set(u.map(short))].join(' or ')
  if (Array.isArray(s.type)) return s.type.join(' or ')
  if (s.type === 'array') return `${short(s.items)}[]`
  if (s.type === 'object') return s.properties ? 'object' : 'map'
  if (s.type === 'integer') return 'integer'
  if (s.type === 'string' && s.format === 'uuid') return 'id'
  if (s.type === 'string' && s.pattern?.includes('\\d{4}-')) return s.pattern.includes('(0[1-9]|1[0-2])$') && !s.pattern.includes('\\d{2}$') ? 'month' : 'date'
  return s.type ?? 'any'
}
function limits(s: JS): string {
  const out: string[] = []
  if (s.minLength) out.push(`min ${s.minLength} chars`)
  if (s.maxLength) out.push(`max ${s.maxLength} chars`)
  if (s.minimum !== undefined) out.push(`≥ ${s.minimum}`)
  if (s.maximum !== undefined) out.push(`≤ ${s.maximum}`)
  if (s.default !== undefined) out.push(`default ${lit(s.default)}`)
  return out.join(', ')
}
function fieldRows(s: JS | undefined, prefix = ''): string[] {
  if (!s) return []
  const target = s.anyOf?.find((x) => x.type === 'object') ?? s
  if (target.type !== 'object' || !target.properties) return []
  const req = new Set(target.required ?? [])
  return Object.entries(target.properties).flatMap(([k, v]) => {
    const name = prefix + k
    const item = v.type === 'array' ? v.items : undefined
    const nested = v.type === 'object' && v.properties ? fieldRows(v, name + '.') : item?.type === 'object' && item.properties ? fieldRows(item, name + '[].') : []
    const note = [v.description ?? '', limits(v)].filter(Boolean).join(' · ')
    return [`| \`${name}\` | ${short(v)} | ${req.has(k) ? 'yes' : ''} | ${note.replace(/\|/g, '\\|')} |`, ...nested]
  })
}

// =================================================================================== DTOs
function files(dir: string, re: RegExp): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f)
    return statSync(p).isDirectory() ? files(p, re) : re.test(f) ? [p] : []
  }).sort()
}
const typeName = (exp: string) => {
  const n = exp[0].toUpperCase() + exp.slice(1)
  return n.endsWith('Schema') ? n.slice(0, -6) + 'Body' : n
}
const area = (file: string) => path.relative(MODULES, file).split(path.sep)[0]
const pascal = (s: string) => s.replace(/(^|[-_/])(\w)/g, (_m, _a, c: string) => c.toUpperCase())

const { z } = (await import(pathToFileURL(path.join(BE, 'node_modules/zod/index.js')).href)) as typeof Zod
/** "<dto file>#<export>" → { type name, JSON schema } */
const schemas = new Map<string, { name: string; json: JS }>()
const used = new Set<string>()
const typeBlocks: string[] = []
for (const file of files(MODULES, /\.dto\.ts$/)) {
  const mod = (await import(pathToFileURL(file).href)) as Record<string, unknown>
  const block: string[] = []
  for (const [exp, val] of Object.entries(mod)) {
    if (!val || typeof val !== 'object' || !('_zod' in val) || !/(Schema|Query)$/.test(exp)) continue
    let name = typeName(exp)
    if (used.has(name)) name = pascal(area(file)) + name
    used.add(name)
    const json = z.toJSONSchema(val as never, { io: 'input', unrepresentable: 'any' }) as JS
    schemas.set(`${file}#${exp}`, { name, json })
    block.push(`export type ${name} = ${ts(json)}`)
  }
  if (block.length) typeBlocks.push(`// ---------------------------------------------------------------- ${path.relative(BE, file)}\n${block.join('\n')}`)
}

// =================================================================================== routes
interface Route {
  area: string; controller: string; handler: string; method: string; path: string; params: string[]
  body?: { name: string; json: JS }; query?: { name: string; json: JS }; who: string; doc: string
}
const SERVICE_SRC = new Map(files(MODULES, /\.service\.ts$/).map((f) => [f, readFileSync(f, 'utf8')]))

/** Who may call it: the route's decorators, else the class's, else the first check in the service method. */
function whoFrom(decos: string, classDecos: string, call: string | undefined, areaName: string, service?: string): string {
  const pick = (d: string) => {
    if (/@Public\(\)/.test(d)) return 'public'
    if (/@SuperadminOnly\(\)/.test(d)) return 'Superadmin'
    if (/@AdminOnly\(\)/.test(d)) return 'admin'
    const a = /@Access\(([^)]*)\)/.exec(d)
    return a ? access(a[1]) : ''
  }
  const fromDecos = pick(decos) || pick(classDecos)
  if (fromDecos) return fromDecos
  if (call && service) {
    for (const [, src] of SERVICE_SRC) {
      if (!new RegExp(`export class ${service}\\b`).test(src)) continue
      const found = checkIn(src, call, 0)
      if (found) return found
    }
  }
  if (call) {
    for (const [file, src] of SERVICE_SRC) {
      if (area(file) !== areaName) continue
      const found = checkIn(src, call, 0)
      if (found) return found
    }
    for (const [, src] of SERVICE_SRC) {
      const found = checkIn(src, call, 0)
      if (found) return found
    }
  }
  return 'signed in'
}

/** Constants a service uses for pages, e.g. `const PAGE = 'factory-orders'` or `const PAGES = ['a', 'b'] as const`. */
function constants(src: string): Map<string, string[]> {
  const m = new Map<string, string[]>()
  for (const c of src.matchAll(/const (\w+)(?::[^=]+)?\s*=\s*(\[[^\]]*\]|'[a-z-]+')/g)) m.set(c[1], [...c[2].matchAll(/'([a-z-]+)'/g)].map((x) => x[1]))
  return m
}
/** The first access rule in a service method (following one level into this.helpers). */
function checkIn(src: string, method: string, depth: number): string {
  const at = new RegExp(`\\n  (?:private |public )?(?:readonly )?(?:async )?${method}(?:<[^>]*>)?(?:\\s*=\\s*(?:async\\s*)?)?\\(`).exec(src)
  if (!at) return ''
  const end = src.indexOf('\n  }\n', at.index)
  const body = src.slice(at.index, end > 0 ? end : at.index + 3000)
  const consts = constants(src)
  const pagesOf = (expr: string) => expr.split(/[,[\]]/).map((x) => x.trim()).flatMap((x) => (x.startsWith("'") ? [x.replace(/'/g, '')] : consts.get(x.replace(/^\.\.\./, '')) ?? [])).filter(Boolean)
  const rules: { at: number; text: string }[] = []
  for (const c of body.matchAll(/(?:requireLevel|hasLevel)\(\s*\w+,\s*(\[[^\]]*\]|[\w']+[\w-]*'?)\s*,\s*'(view|edit)'\)/g)) {
    const pages = pagesOf(c[1])
    if (pages.length) rules.push({ at: c.index!, text: `${[...new Set(pages)].join(' or ')}: ${c[2]}` })
  }
  for (const c of body.matchAll(/requireCorrection\(\s*\w+\s*,\s*'(records\.\w+)'/g)) rules.push({ at: c.index!, text: `Superadmin, or an admin granted ${c[1]}` })
  for (const c of body.matchAll(/requireAdmin\(/g)) rules.push({ at: c.index!, text: 'admin' })
  for (const c of body.matchAll(/requireSuperadmin\(/g)) rules.push({ at: c.index!, text: 'Superadmin' })
  for (const c of body.matchAll(/DomainError\.forbidden\(\s*'([^']+)'/g)) rules.push({ at: c.index!, text: c[1] })
  for (const c of body.matchAll(/this\.assertLevel\(\s*\w+,[^,]*,\s*'(view|edit)'/g)) rules.push({ at: c.index!, text: `products or raw-materials (by kind): ${c[1]}` })
  // a helper that checks the pages it is given: `this.db(who, WAREHOUSE)` with `db(who, pages) { requireLevel(who, pages, 'view') … }`
  for (const c of body.matchAll(/this\.(\w+)\(\s*\w+\s*,\s*(\[[^\]]*\]|[\w']+[\w-]*'?)/g)) {
    const level = levelParam(src, c[1])
    const pages = level ? pagesOf(c[2]) : []
    if (pages.length) rules.push({ at: c.index!, text: `${[...new Set(pages)].join(' or ')}: ${level}` })
  }
  rules.sort((a, b) => a.at - b.at)
  if (rules.length) return rules[0].text
  if (depth < 2) {
    for (const c of body.matchAll(/this\.(\w+)\(/g)) {
      if (c[1] === method) continue
      const inner = checkIn(src, c[1], depth + 1)
      if (inner) return inner
    }
  }
  return ''
}

/** For a method `name(who, pages…)` whose body runs requireLevel(who, pages, level): that level. */
function levelParam(src: string, name: string): string {
  const head = new RegExp(`\\n  (?:private |public )?(?:async )?${name}\\(\\s*\\w+\\s*:[^,]+,\\s*(\\w+)\\s*:`).exec(src)
  if (!head) return ''
  const end = src.indexOf('\n  }\n', head.index)
  const body = src.slice(head.index, end > 0 ? end : head.index + 1500)
  return new RegExp(`requireLevel\\(\\s*\\w+\\s*,\\s*${head[1]}\\s*,\\s*'(view|edit)'`).exec(body)?.[1] ?? ''
}

/** Rules the code shows only in prose (doc comments of the controller), stated by exin-be. */
const ACCESS_NOTES: Record<string, string> = {
  'GET home': 'signed in – each part filtered by the screens the role can open (stock value only with see-cost)',
  'POST assistant/chat': 'signed in – reads only the role-masked books, no tools for screens the role cannot open (20 a minute)',
  'GET employees/:id/profile': 'employees: view, or the person themself',
  'POST invoices/:id/approve': 'admin (Superadmin or Admin) – pending bills only',
  'POST invoices/:id/sub-invoices/:number/review': 'Superadmin or admin granted subInvoices.approve',
  'POST invoices/:id/decline': 'admin (Superadmin or Admin) – pending bills only',
  'GET books': 'signed in – role-masked: only the screens the role can open, costs/profit/pay per role',
  'GET books/version': 'signed in – the version of their own role-masked books',
  'POST notifications/read': 'signed in – their own read marks only',
  'POST notifications/read-all': 'signed in – their own read marks only',
  'POST notifications/unread': 'signed in – their own read marks only',
}

function access(args: string): string {
  const level = /'(view|edit)'\s*$/.exec(args.trim())?.[1] ?? 'view'
  const pages = [...args.replace(/'(view|edit)'\s*$/, '').matchAll(/'([a-z-]+)'/g)].map((m) => m[1])
  return pages.length ? `${pages.join(' or ')}: ${level}` : 'signed in'
}

const routes: Route[] = []
for (const file of files(MODULES, /\.controller\.ts$/)) {
  const src = readFileSync(file, 'utf8')
  const areaName = area(file)
  const imports = new Map<string, string>()
  for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*'([^']+\.dto\.js)'/g)) {
    const dto = path.resolve(path.dirname(file), m[2].replace(/\.js$/, '.ts'))
    for (const n of m[1].split(',').map((x) => x.replace(/\btype\b/, '').trim()).filter(Boolean)) imports.set(n.split(/\s+as\s+/).pop()!, `${dto}#${n.split(/\s+as\s+/)[0]}`)
  }
  const cls = /((?:@\w+\([^)]*\)\s*)*)export class (\w+)/.exec(src)
  const prefix = /@Controller\(\s*'([^']*)'\s*\)/.exec(src)?.[1] ?? ''
  const classDecos = cls?.[1] ?? ''
  const head = src.slice(0, cls?.index ?? 0)
  const docLines = new Map<string, string>()
  for (const m of head.matchAll(/^[ \t]*\*[ \t]+(GET|POST|PUT|PATCH|DELETE)[ \t]+(\/api\/v1)?(\/?[^\s?]+)\S*[ \t]*(.*)$/gim)) docLines.set(`${m[1].toUpperCase()} ${m[3].replace(/^\//, '').replace(/\?.*$/, '')}`, m[4].trim())

  // each handler: decorators, then `name(params) {`
  const re = /((?:\s*@\w+\((?:[^()]|\([^()]*\))*\)\s*)+)\s*(?:async\s+)?(\w+)\s*\(([\s\S]*?)\)\s*(?::[^{]+)?\{/g
  for (const m of src.matchAll(re)) {
    const decos = m[1]
    const verb = /@(Get|Post|Put|Patch|Delete)\(\s*(?:'([^']*)')?\s*\)/.exec(decos)
    if (!verb) continue
    const p = [prefix, verb[2] ?? ''].filter(Boolean).join('/')
    const args = m[3]
    const bodyId = /@Body\(\s*\{\s*schema:\s*(\w+)/.exec(args)?.[1]
    const queryId = /@Query\(\s*\{\s*schema:\s*(\w+)/.exec(args)?.[1]
    const look = (id?: string) => (id && imports.get(id) ? schemas.get(imports.get(id)!) : undefined)
    // the service method it calls: this.x.method(
    const after = src.slice(m.index! + m[0].length, m.index! + m[0].length + 600)
    const callM = /this\.(\w+)\.(\w+)\(/.exec(after)
    const call = callM?.[2]
    const service = callM ? new RegExp(`(?:private|public|protected)?\\s*(?:readonly\\s+)?${callM[1]}\\s*:\\s*(\\w+)`).exec(src)?.[1] : undefined
    const method = verb[1].toUpperCase()
    routes.push({
      area: areaName, controller: cls?.[2] ?? '', handler: m[2], method, path: p,
      params: [...p.matchAll(/:(\w+)/g)].map((x) => x[1]),
      body: look(bodyId), query: look(queryId),
      who: ACCESS_NOTES[`${method} ${p}`] ?? whoFrom(decos, classDecos, call, areaName, service),
      doc: docLines.get(`${method} ${p}`) ?? '',
    })
  }
}
routes.sort((a, b) => a.area.localeCompare(b.area) || a.path.localeCompare(b.path) || a.method.localeCompare(b.method))

// =================================================================================== client
/** Routes the hand-written endpoint files already have (their `url` strings). */
/** "METHOD path" → hook name, for the hand-written endpoint files. */
const handwritten = new Map<string, string>()
const EP = path.join(ROOT, 'src/core/backend/endpoints')
for (const f of readdirSync(EP).filter((f) => f.endsWith('.api.ts') && f !== 'more.api.ts')) {
  const src = readFileSync(path.join(EP, f), 'utf8')
  for (const m of src.matchAll(/(\w+):\s*b\.(query|mutation)<[\s\S]*?query:\s*\(([^)]*)\)\s*=>\s*(?:\(\{\s*url:\s*)?([`'])([^`']+)\4(?:[^}]*?method:\s*'(\w+)')?/g)) {
    const url = m[5].replace(/\$\{[^}]+\}/g, ':x')
    const hookName = `use${m[1][0].toUpperCase()}${m[1].slice(1)}${m[2] === 'query' ? 'Query' : 'Mutation'}`
    handwritten.set(`${(m[6] ?? 'GET').toUpperCase()} ${url}`, hookName)
  }
}
const norm = (r: Route) => `${r.method} ${r.path.replace(/:\w+/g, ':x')}`

/** Every change refreshes the data of its area (coarse but always right; writes are rare). */
const AREA_TAGS: Record<string, string[]> = {
  auth: ['Me'], users: ['User', 'Admin', 'Role', 'Email'], roles: ['Role', 'Me'], company: ['Company'],
  files: ['File', 'Expense', 'ExpenseAccount', 'Collection', 'SupplierPayment', 'Cash'],
  products: ['Product', 'StockMove', 'Category', 'Warehouse', 'Dashboard', 'Report'],
  barcode: ['Scan', 'Product', 'StockMove'],
  expenses: ['Expense', 'ExpenseAccount', 'ExpenseOverview', 'Cash', 'Dashboard', 'Report'],
  email: ['Email'],
  purchasing: ['Supplier', 'Purchase', 'SupplierPayment', 'Warehouse', 'Product', 'StockMove', 'Cash', 'Dashboard', 'Report'],
  sales: ['Dealer', 'Invoice', 'Collection', 'Delivery', 'Return', 'Product', 'StockMove', 'Cash', 'Dashboard', 'Report', 'Parcel', 'Trip'],
  factory: ['Factory', 'FactoryOrder', 'Product', 'StockMove', 'Warehouse', 'Purchase', 'Cash', 'Dashboard', 'Report'],
  trade: ['Shipment', 'Product', 'StockMove', 'Warehouse', 'Cash', 'Dashboard', 'Report'],
  logistics: ['Vehicle', 'Trip', 'Parcel', 'Message', 'Cash', 'Expense', 'Dashboard', 'Report'],
  people: ['Employee', 'Attendance', 'Leave', 'WorkReport', 'Cash', 'Report', 'Me'],
  finance: ['Cash', 'Tax', 'Asset', 'Investor', 'Report', 'Dashboard', 'Product', 'Company'],
  settings: ['Field', 'AccountHead', 'Company', 'Expense'],
}

const camel = (s: string) => s.replace(/[-_/](\w)/g, (_m, c: string) => c.toUpperCase())
const nameOf = (r: Route) => {
  const seg = camel(r.path.split('/').find((s) => s && !s.startsWith(':')) ?? r.area)
  const h = r.handler[0].toUpperCase() + r.handler.slice(1)
  return seg.toLowerCase().endsWith(r.handler.toLowerCase()) ? seg : seg + h
}
const todo = routes.filter((r) => !handwritten.has(norm(r)) && r.area !== 'health' && r.area !== 'setup')
const names = new Map<string, number>()
for (const r of todo) names.set(nameOf(r), (names.get(nameOf(r)) ?? 0) + 1)
const firstName = (r: Route) => (names.get(nameOf(r))! > 1 ? nameOf(r) + r.method[0] + r.method.slice(1).toLowerCase() : nameOf(r))
/** Still clashing (same resource, method and handler name): add the rest of the path, e.g. workplacesGetOverview. */
const finalNames = new Map<Route, string>()
{
  const count = new Map<string, number>()
  for (const r of todo) count.set(firstName(r), (count.get(firstName(r)) ?? 0) + 1)
  for (const r of todo) {
    const base = firstName(r)
    const rest = r.path.split('/').slice(1).filter((s) => s && !s.startsWith(':')).map((s) => camel(s)).map((s) => s[0].toUpperCase() + s.slice(1)).join('')
    finalNames.set(r, count.get(base)! > 1 && rest ? base + rest : base)
  }
}
const uniq = (r: Route) => finalNames.get(r) ?? firstName(r)

const usedTypes = new Set<string>()
const defs = todo.map((r) => {
  const n = uniq(r)
  const isGet = r.method === 'GET'
  const parts = [...r.params.map((p) => `${p}: string`)]
  if (r.body) { parts.push(`body: ${r.body.name}`); usedTypes.add(r.body.name) }
  if (r.query) { parts.push(`params${isGet ? '?' : '?'}: ${r.query.name}`); usedTypes.add(r.query.name) }
  const arg = parts.length ? `{ ${parts.join('; ')} }` : 'void'
  const url = '`' + r.path.replace(/:(\w+)/g, (_m, p: string) => '${encodeURIComponent(a.' + p + ')}') + '`'
  const usesArg = parts.length > 0
  const q = `(${usesArg ? 'a' : ''}) => ({ url: ${url}${isGet ? '' : `, method: '${r.method}'`}${r.body ? ', body: a.body' : ''}${r.query ? ', params: a.params' : ''} })`
  const tags = (AREA_TAGS[r.area] ?? []).map((t) => `'${t}'`).join(', ')
  const doc = `/** ${r.method} /${r.path}${r.doc ? ` – ${r.doc.replace(/\*\//g, '')}` : ''} · ${r.who} */`
  return isGet
    ? `    ${doc}\n    ${n}: b.query<unknown, ${arg}>({ query: ${q}, providesTags: [${tags}] }),`
    : `    ${doc}\n    ${n}: b.mutation<unknown, ${arg}>({ query: ${q}, invalidatesTags: [${tags}] }),`
})
const hook = (r: Route) => {
  const n = uniq(r)
  return `use${n[0].toUpperCase()}${n.slice(1)}${r.method === 'GET' ? 'Query' : 'Mutation'}`
}
writeFileSync(path.join(EP, 'more.api.ts'), `/**
 * GENERATED by scripts/gen-api.ts – do not edit by hand. Run \`npm run gen:api\` after a backend change.
 *
 * A hook for every exin-be route the hand-written endpoint files (\`*.api.ts\`) do not cover yet,
 * so every function of the API is callable from the app: ${todo.length} routes here, ${routes.length - todo.length} hand-written.
 * Request bodies and queries are typed from the server's own schemas (api.requests.ts); answers
 * are \`unknown\` until a screen needs them – then move the route into its area's file with a
 * typed answer and re-run the generator, which drops it from here.
 *
 * A change refreshes every cached query of its area (and the dashboard, cash and reports it moves).
 */
import { api } from '../api'
import type {
  ${[...usedTypes].sort().join(', ')},
} from '../api.requests'

export const moreApi = api.injectEndpoints({
  endpoints: (b) => ({
${defs.join('\n')}
  }),
})

export const {
${todo.map((r) => `  ${hook(r)},`).join('\n')}
} = moreApi
`)
writeFileSync(path.join(ROOT, 'src/core/backend/api.requests.ts'), `/**
 * GENERATED by scripts/gen-api.ts from exin-be's zod schemas – do not edit by hand.
 * Run \`npm run gen:api\` after a backend DTO changes.
 *
 * One type per request body (…Body) and query (…Query) the server validates. Fields with a
 * server default are optional here. ${schemas.size} types.
 */
${typeBlocks.join('\n\n')}
`)

// =================================================================================== reference
const AREA_TITLE: Record<string, string> = {
  auth: 'Sign-in and your own account', password: 'Forgot password', users: 'Users and admins', roles: 'Roles and permissions',
  company: 'Company', settings: 'Settings: custom fields, account heads, courier, messaging', files: 'Files and receipts',
  products: 'Products, categories and stock', barcode: 'Barcodes and scanning', purchasing: 'Suppliers, purchases and warehouses',
  factory: 'Factories, orders and production', trade: 'Imports, exports and customs', sales: 'Dealers, bills, delivery and returns',
  logistics: 'Transport, courier and messages', people: 'Employees, attendance, leave, payroll and reports',
  expenses: 'Expenses', finance: 'Cashbook, tax, fixed assets, investors and reports', email: 'Email log', health: 'Health and status', setup: 'Setup',
}
const hookOf = new Map(routes.map((r) => [r, handwritten.get(norm(r)) ?? (todo.includes(r) ? hook(r) : '')]))
/** Hooks the app actually calls (anywhere in src but the endpoint files), so the reference shows what has a UI. */
const onScreen = new Set<string>()
for (const f of files(path.join(ROOT, 'src'), /\.tsx?$/).filter((f) => !f.includes(`${path.sep}endpoints${path.sep}`))) {
  for (const m of readFileSync(f, 'utf8').matchAll(/\b(use\w+(?:Query|Mutation))\b/g)) onScreen.add(m[1])
}
/** Routes the original screens reach through the books bridge (src/core/books/commands.ts). */
const viaCommands = new Set<Route>()
{
  const { commands } = (await import(pathToFileURL(path.join(ROOT, 'src/core/books/commands.ts')).href)) as { commands: Record<string, (p: unknown, d: unknown) => unknown> }
  const any = (): unknown => new Proxy(function () {}, {
    get: (_t, k) => (k === 'map' || k === 'filter' ? () => [] : k === Symbol.toPrimitive ? () => 'x1' : k === 'then' ? undefined : k === 'length' ? 0 : typeof k === 'symbol' ? undefined : any()),
  })
  const db = new Proxy({}, { get: () => [] })
  for (const make of Object.values(commands)) {
    const out = make(any(), db)
    for (const q of (Array.isArray(out) ? out : [out]) as { method: string; url: string }[]) {
      const hit = routes.find((r) => r.method === q.method && new RegExp('^' + r.path.replace(/:\w+/g, '[^/?]+') + '(\\?.*)?$').test(q.url))
      if (hit) viaCommands.add(hit)
    }
  }
}
const withUi = routes.filter((r) => onScreen.has(hookOf.get(r) ?? '') || viaCommands.has(r))
const byArea = new Map<string, Route[]>()
for (const r of routes) byArea.set(r.area, [...(byArea.get(r.area) ?? []), r])
const order = Object.keys(AREA_TITLE).filter((a) => byArea.has(a)).concat([...byArea.keys()].filter((a) => !(a in AREA_TITLE)))
const anchor = (a: string) => a
const md: string[] = [`# exin-be API reference

**Generated** by \`exin-app/scripts/gen-api.ts\` from exin-be's controllers, services and zod DTOs – do not edit by hand;
run \`npm run gen:api\` in exin-app after any backend change. ${routes.length} routes in ${order.length} areas.

All paths are under \`/api/v1\`. Send \`Authorization: Bearer <token>\` except on *public* routes, and an
\`Idempotency-Key\` on every change. Answers: money and quantities are numbers, business days \`YYYY-MM-DD\`,
moments ISO timestamps; lists are \`{ items, page, size, total, pages }\`. Errors are
\`{ error, code, requestId, retryable?, field?, fields?, issues? }\` – see the frontend guide, "Errors".

**Who**: *public* – no sign-in · *signed in* – anyone signed in · *admin* – Admin or Superadmin ·
*Superadmin* · or screen and level, e.g. \`expenses: edit\` (any of the listed screens is enough).
Figures a role may not see (costs, profit, pay) are left out of answers.

**In the app**: "Hook" is the RTK Query hook (\`src/core/backend/endpoints/\`); every route has one.
"Screen" is ✓ when a screen of the app calls it (directly, or as an action through src/core/books/commands.ts) – ${withUi.length} of ${routes.length} routes today. The rest are ready to
use from code but have no form or button yet.

## Contents
${order.map((a) => `- [${AREA_TITLE[a] ?? a}](#${anchor(a)}) – ${byArea.get(a)!.length}`).join('\n')}
`]
for (const a of order) {
  md.push(`\n---\n\n## ${AREA_TITLE[a] ?? a} {#${anchor(a)}}\n\n| Method | Path | Who | Hook | Screen | What |\n|---|---|---|---|---|---|`)
  for (const r of byArea.get(a)!) md.push(`| ${r.method} | \`/${r.path}\` | ${r.who} | ${hookOf.get(r) ? `\`${hookOf.get(r)}\`` : '–'} | ${onScreen.has(hookOf.get(r) ?? '') || viaCommands.has(r) ? '✓' : ''} | ${r.doc.replace(/\|/g, '\\|')} |`)
  for (const r of byArea.get(a)!) {
    if (!r.body && !r.query) continue
    md.push(`\n#### ${r.method} \`/${r.path}\``)
    if (r.query) md.push(`\nQuery (\`${r.query.name}\`):\n\n| Field | Type | Required | Notes |\n|---|---|---|---|\n${fieldRows(r.query.json).join('\n') || '| – | | | |'}`)
    if (r.body) {
      const rows = fieldRows(r.body.json)
      md.push(`\nBody (\`${r.body.name}\`):\n\n${rows.length ? `| Field | Type | Required | Notes |\n|---|---|---|---|\n${rows.join('\n')}` : `\`${short(r.body.json)}\``}`)
    }
  }
}
const text = md.join('\n') + '\n'
writeFileSync(path.join(ROOT, 'docs/backend/09-api-reference.md'), text)
if (existsSync(path.join(BE, 'docs'))) writeFileSync(path.join(BE, 'docs/api-reference.md'), text)

console.log(`${schemas.size} request types · ${routes.length} routes · ${todo.length} generated hooks · ${routes.length - todo.length} hand-written · ${withUi.length} used on a screen`)
const noWho = routes.filter((r) => r.who === 'signed in' && !/^(auth|files|company|settings|health)$/.test(r.area))
if (noWho.length) console.log(`routes with no access check found (check by hand): ${noWho.map((r) => `${r.method} /${r.path}`).join(', ')}`)
