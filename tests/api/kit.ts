/** Small helpers shared by the API test suites (no test framework needed). */
/* eslint-disable @typescript-eslint/no-explicit-any -- tests poke at untyped results on purpose */
import { apiBreaker } from '../../src/core/backend/resilience/circuitBreaker'
import type { makeStore } from '../../src/core/backend/store'

export type AnyStore = ReturnType<typeof makeStore>
type Endpoint = { initiate: (arg?: any, opts?: any) => any }

let failures = 0
export const failedCount = () => failures

/** Runs one check with a time limit, prints PASS/FAIL with the time it took. The breaker starts closed. */
export async function check(name: string, fn: () => Promise<string | void> | string | void, timeoutMs = 120_000) {
  apiBreaker.reset()
  const t0 = Date.now()
  let line: string
  try {
    const note = await Promise.race([
      Promise.resolve().then(fn),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`no answer in ${timeoutMs / 1000} s`)), timeoutMs)),
    ])
    line = `PASS  ${name}${note ? '  — ' + note : ''}`
  } catch (e) {
    failures++
    line = `FAIL  ${name}  — ${(e as Error).message}`
  }
  console.log(`${line}  (${Date.now() - t0} ms)`.slice(0, 300))
}

/** A query, always sent (no cache), not kept subscribed. */
export const q = async (s: AnyStore, ep: Endpoint, arg?: unknown): Promise<any> =>
  s.dispatch(ep.initiate(arg, { forceRefetch: true, subscribe: false }))
/** A mutation. */
export const m = async (s: AnyStore, ep: Endpoint, arg?: unknown): Promise<any> => s.dispatch(ep.initiate(arg))

export const show = (e: any) => (e ? `${e.status} ${e.kind} "${e.message}"` : '')
export function ok(r: any, what = ''): any {
  if (r.error) throw new Error(`${what} ${show(r.error)}`.trim())
  return r.data
}
export function refused(r: any, status: number): any {
  if (!r.error) throw new Error(`expected ${status}, got success`)
  if (r.error.status !== status) throw new Error(`expected ${status}, got ${show(r.error)}`)
  return r.error
}
export function has(o: any, keys: string[], what: string) {
  for (const k of keys) if (!(k in (o ?? {}))) throw new Error(`${what} has no "${k}" (has: ${Object.keys(o ?? {}).join(', ')})`)
}
export function isPage(p: any, what: string) {
  has(p, ['items', 'page', 'size', 'total', 'pages'], what)
  if (!Array.isArray(p.items)) throw new Error(`${what}.items is not a list`)
}
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
