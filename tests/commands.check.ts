/**
 * Every old-app action (src/core/books/commands.ts) must become a call to a route exin-be really has.
 * Run after `npm run gen:api` (it refreshes the route list): npm run test:commands
 */
import { readFileSync } from 'node:fs'
import { commands } from '../src/core/books/commands'

// every route of exin-be, from the generated reference
const routes = [...readFileSync(new URL('../docs/backend/09-api-reference.md', import.meta.url), 'utf8')
  .matchAll(/^\| (GET|POST|PUT|PATCH|DELETE) \| `\/([^`]+)`/gm)].map((m) => ({ method: m[1], re: new RegExp('^' + m[2].replace(/:\w+/g, '[^/?]+') + '(\\?.*)?$') }))

// routes specified for exin-be but not built yet (docs/backend/11-invoice-approval.md): reported, not failed
const SPECS = ['11-invoice-approval.md', '12-deletes.md', '14-sales-discount-replace-gift-costs.md'].map((f) => readFileSync(new URL('../docs/backend/' + f, import.meta.url), 'utf8')).join('\n')
const planned = [...SPECS
  .matchAll(/^\| (GET|POST|PUT|PATCH|DELETE) `\/([^`]+)` \| planned/gm)].map((m) => ({ method: m[1], re: new RegExp('^' + m[2].replace(/:\w+/g, '[^/?]+') + '(\\?.*)?$') }))
let waiting = 0

// a payload that answers anything: strings for fields, [] for lists, nested objects for the rest
const any = (): unknown => new Proxy(function () {}, {
  get: (_t, k) => (k === 'map' || k === 'filter' ? () => [] : k === Symbol.toPrimitive ? () => 'x1' : k === 'then' ? undefined : k === 'length' ? 0 : typeof k === 'symbol' ? undefined : k === 'id' || k.endsWith('Id') ? 'x1' : any()),
})
const db = new Proxy({}, { get: () => [] }) as never
let bad = 0, ok = 0
for (const [name, make] of Object.entries(commands)) {
  let reqs
  try { reqs = (make as (p: unknown, d: unknown) => unknown)(any(), db) } catch (e) { console.log('THROWS', name, (e as Error).message); bad++; continue }
  for (const r of (Array.isArray(reqs) ? reqs : [reqs]) as { method: string; url: string }[]) {
    const url = r.url.replace(/\[object Function\]|function[^/]*/g, 'x1')
    if (routes.some((x) => x.method === r.method && x.re.test(url))) ok++
    else if (planned.some((x) => x.method === r.method && x.re.test(url))) { console.log('WAITING FOR EXIN-BE', name, r.method, url); waiting++ }
    else { console.log('NO ROUTE', name, r.method, url); bad++ }
  }
}
console.log(`${ok} calls match a route, ${waiting} wait for exin-be (docs/backend/11, 12), ${bad} problems`)
if (bad) process.exit(1)
