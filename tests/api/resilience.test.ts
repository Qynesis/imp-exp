/**
 * How the request pipeline behaves when things go wrong – against a mock server, no backend needed.
 * Run: npm run test:api
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- tests poke at untyped results on purpose */
import assert from 'node:assert/strict'
import { healthApi } from '../../src/core/backend/endpoints/health.api'
import { api } from '../../src/core/backend/api'
import { API_URL } from '../../src/core/backend/config'
import { fieldErrors, fieldLabel, isCode, normalizeError } from '../../src/core/backend/errors'
import { commands as COMMANDS } from '../../src/core/books/commands'
import { apiBreaker, CircuitBreaker, jitteredDelay, parseRetryAfter } from '../../src/core/backend/resilience/circuitBreaker'
import { signedIn } from '../../src/core/backend/session/authSlice'
import { store } from '../../src/core/backend/store'
import { check, failedCount } from './kit'
import { run as runSync } from './sync.test'

interface Hit { method: string; url: string; headers: Record<string, unknown> }
type Plan = { status: number; body?: unknown; headers?: Record<string, string>; delayMs?: number }
interface Mock { hits: Hit[]; plan: (fn: (req: { method: string; url: string }) => Plan | undefined) => void }

function setOnline(online: boolean) {
  if (!globalThis.navigator) Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true })
  Object.defineProperty(globalThis.navigator, 'onLine', { value: online, configurable: true })
}

export async function run(mock: Mock): Promise<number> {
  const test = (name: string, fn: () => Promise<string | void> | string | void) =>
    check(name, () => {
      mock.hits.length = 0
      apiBreaker.reset() // each check starts with a healthy server and no recovery probe pending
      return fn()
    }, 30_000)

  // ------------------------------------------------------------------ pure parts
  await test('jittered delay stays between 0 and min(max, base·2ⁿ)', () => {
    for (let a = 0; a < 8; a++) for (let i = 0; i < 200; i++) {
      const d = jitteredDelay(a, 400, 8000)
      assert.ok(d >= 0 && d <= Math.min(8000, 400 * 2 ** a))
    }
    assert.equal(jitteredDelay(10, 400, 8000, () => 1), 8000)
  })
  await test('Retry-After: seconds, HTTP date, nonsense, 5-minute cap', () => {
    assert.equal(parseRetryAfter('3'), 3000)
    assert.equal(parseRetryAfter(new Date(10_000 + 5000).toUTCString(), 10_000), 5000)
    assert.equal(parseRetryAfter('soon'), null)
    assert.equal(parseRetryAfter('0'), null)
    assert.equal(parseRetryAfter(null), null)
    assert.equal(parseRetryAfter('99999'), 300_000)
  })
  await test('breaker: trips at threshold, one probe when half-open, cool-down doubles, success closes', () => {
    let now = 0
    const b = new CircuitBreaker({ failureThreshold: 3, baseCooldownMs: 1000, maxCooldownMs: 10_000, now: () => now, random: () => 1 })
    b.recordFailure(); b.recordFailure()
    assert.ok(b.allowRequest())
    b.recordFailure()
    assert.equal(b.snapshot().state, 'open')
    assert.equal(b.allowRequest(), false)
    now = 1000
    assert.ok(b.allowRequest())
    assert.equal(b.snapshot().state, 'half-open')
    assert.equal(b.allowRequest(), false, 'a second probe is refused')
    b.recordFailure()
    assert.equal(b.snapshot().retryAt, 3000, 'cool-down doubled')
    now = 3000
    assert.ok(b.allowRequest())
    b.recordSuccess()
    assert.equal(b.snapshot().state, 'closed')
  })
  await test('breaker: a cancelled probe frees the slot for the next request', () => {
    let now = 0
    const b = new CircuitBreaker({ failureThreshold: 1, baseCooldownMs: 1000, maxCooldownMs: 10_000, now: () => now, random: () => 1 })
    b.recordFailure()
    now = 1000
    assert.ok(b.allowRequest(), 'probe')
    assert.equal(b.allowRequest(), false)
    b.releaseProbe()
    assert.ok(b.allowRequest(), 'a new probe may go out')
  })
  await test('pauseFor opens the breaker; the connection slice mirrors it', () => {
    apiBreaker.pauseFor(5000)
    assert.equal(apiBreaker.allowRequest(), false)
    assert.equal(store.getState().connection.server, 'resting')
    apiBreaker.reset()
    assert.equal(store.getState().connection.server, 'ok')
  })

  // ------------------------------------------------------------------ through the real store
  const probe = api.injectEndpoints({
    endpoints: (b) => ({
      testRead: b.query<unknown, string>({ query: (p) => p }),
      testWrite: b.mutation<unknown, string>({ query: (p) => ({ url: p, method: 'POST', body: { a: 1 } }) }),
      testLogin: b.mutation<unknown, void>({ query: () => ({ url: 'login', method: 'POST', body: {} }) }),
    }),
  })
  const read = (p: string): Promise<any> => store.dispatch(probe.endpoints.testRead.initiate(p, { forceRefetch: true, subscribe: false }))
  const write = (p: string): Promise<any> => store.dispatch(probe.endpoints.testWrite.initiate(p))
  const signIn = (token: string) => store.dispatch(signedIn({ token, user: { id: 'u' } as never, remember: false }))
  const err = (r: any) => r.error as { status: number; kind: string; message: string; requestId?: string; retryAt?: number; issues?: unknown }

  await test('API_URL points at the mock server', () => assert.match(API_URL, /^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/))

  await test('GET: data, X-Request-Id (UUID), Bearer token, no Idempotency-Key', async () => {
    signIn('tok-1')
    mock.plan(() => ({ status: 200, body: { ok: 1 } }))
    assert.deepEqual((await read('ok')).data, { ok: 1 })
    const h = mock.hits[0].headers
    assert.match(String(h['x-request-id']), /^[0-9a-f-]{36}$/)
    assert.equal(h.authorization, 'Bearer tok-1')
    assert.equal(h['idempotency-key'], undefined)
  })
  await test('GET 503, 503, 200 → retried twice, then succeeds', async () => {
    let n = 0
    mock.plan(() => (++n < 3 ? { status: 503, body: { error: 'busy' } } : { status: 200, body: { n } }))
    assert.deepEqual((await read('flaky')).data, { n: 3 })
    assert.equal(mock.hits.length, 3)
  })
  await test('GET 503 every time → error after 3 tries, server message and requestId kept', async () => {
    mock.plan(() => ({ status: 503, body: { error: 'Server busy', requestId: 'srv-1' } }))
    const e = err(await read('down'))
    assert.equal(mock.hits.length, 3)
    assert.equal(e.status, 503)
    assert.equal(e.message, 'Server busy')
    assert.equal(e.requestId, 'srv-1')
  })
  await test('POST 503 → never retried; Idempotency-Key equals the request id', async () => {
    mock.plan(() => ({ status: 503, body: { error: 'busy' } }))
    assert.ok((await write('save')).error)
    assert.equal(mock.hits.length, 1)
    assert.equal(mock.hits[0].headers['idempotency-key'], mock.hits[0].headers['x-request-id'])
  })
  await test('POST the server marks retryable (still saving) → sent again with the SAME Idempotency-Key', async () => {
    signIn('tok-1')
    let n = 0
    mock.plan(() => (++n < 2 ? { status: 409, body: { error: 'still saving', code: 'IN_PROGRESS', retryable: true } } : { status: 201, body: { id: 'CL-1' } }))
    assert.deepEqual((await write('collections')).data, { id: 'CL-1' })
    assert.equal(mock.hits.length, 2)
    assert.equal(mock.hits[0].headers['idempotency-key'], mock.hits[1].headers['idempotency-key'])
    assert.notEqual(mock.hits[0].headers['x-request-id'], mock.hits[1].headers['x-request-id'], 'each attempt has its own request id')
  })
  await test('POST refused by a rule → not retried; code kept for the screen', async () => {
    mock.plan(() => ({ status: 409, body: { error: 'That email is already used.', code: 'DUPLICATE', retryable: false } }))
    const e = err(await write('users')) as ReturnType<typeof err> & { code?: string }
    assert.equal(mock.hits.length, 1)
    assert.equal(e.code, 'DUPLICATE')
  })
  await test('two separate saves get two different Idempotency-Keys', async () => {
    mock.plan(() => ({ status: 201, body: {} }))
    await write('a')
    await write('a')
    assert.notEqual(mock.hits[0].headers['idempotency-key'], mock.hits[1].headers['idempotency-key'])
  })
  await test('POST connection lost → sent again with the same key, so the server returns the first answer', async () => {
    signIn('tok-w')
    let n = 0
    mock.plan(() => (++n === 1 ? { status: 0 } : { status: 201, body: { id: 'e1' } }))
    assert.deepEqual((await write('expenses')).data, { id: 'e1' })
    assert.equal(mock.hits.length, 2)
    assert.equal(mock.hits[0].headers['idempotency-key'], mock.hits[1].headers['idempotency-key'])
  })
  await test('logout is never repeated, even when the answer was lost', async () => {
    signIn('tok-l')
    mock.plan(() => ({ status: 0 }))
    assert.ok((await write('logout')).error)
    assert.equal(mock.hits.length, 1)
  })
  await test('DUPLICATE with fields → isCode, and the message sits next to the field', async () => {
    mock.plan(() => ({ status: 409, body: { error: 'That email is already used.', code: 'DUPLICATE', fields: ['email'], requestId: 'd1' } }))
    const r = await write('users')
    assert.equal(mock.hits.length, 1, 'a duplicate is not retried')
    assert.ok(isCode(r.error, 'DUPLICATE'))
    assert.deepEqual(fieldErrors(r.error), { email: 'That email is already used.' })
    mock.plan(() => ({ status: 400, body: { error: 'email: Enter a valid email', code: 'VALIDATION_FAILED', field: 'email', issues: [{ path: 'email', message: 'Enter a valid email' }] } }))
    assert.deepEqual(fieldErrors((await write('users')).error), { email: 'Enter a valid email' }, 'issues win over the summary')
  })
  await test('GET 400 → not retried, field issues kept', async () => {
    mock.plan(() => ({ status: 400, body: { error: 'Check the form', requestId: 'r', issues: [{ path: 'email', message: 'bad' }] } }))
    const e = err(await read('bad'))
    assert.equal(mock.hits.length, 1)
    assert.deepEqual(e.issues, [{ path: 'email', message: 'bad' }])
  })
  await test('500 with an HTML body → friendly server message', async () => {
    mock.plan(() => ({ status: 500, body: '<html>oops</html>', headers: { 'content-type': 'text/html' } }))
    assert.match(err(await read('html')).message, /went wrong on the server/)
  })
  await test('401 from /login (wrong password) → the session is untouched', async () => {
    signIn('tok-2')
    mock.plan(() => ({ status: 401, body: { error: 'Wrong password' } }))
    await store.dispatch(probe.endpoints.testLogin.initiate())
    assert.equal(store.getState().auth.token, 'tok-2')
    assert.equal(store.getState().auth.status, 'signedIn')
  })
  await test('401 on any other call → session expired, token gone, reason kept', async () => {
    mock.plan(() => ({ status: 401, body: { error: 'Session ended' } }))
    await read('me-ish')
    const a = store.getState().auth
    assert.equal(a.token, null)
    assert.equal(a.status, 'expired')
    assert.equal(a.reason, 'Session ended')
  })
  await test('429 with Retry-After: 2 → requests pause; the next one is not sent', async () => {
    mock.plan(() => ({ status: 429, body: { error: 'Slow down' }, headers: { 'retry-after': '2' } }))
    assert.ok((await read('rate')).error)
    assert.equal(mock.hits.length, 1, 'the pause also stopped the retries')
    assert.equal(store.getState().connection.server, 'resting')
    const e = err(await read('rate2'))
    assert.equal(mock.hits.length, 1, 'second request never reached the server')
    assert.equal(e.kind, 'unavailable')
    assert.ok((e.retryAt ?? 0) > Date.now())
  })
  await test('server unreachable → breaker opens after 4 failures, then fails fast', async () => {
    mock.plan(() => ({ status: 0 }))
    await read('gone') // 3 tries
    await read('gone2') // the 4th failure trips it
    const before = mock.hits.length
    const e = err(await read('gone3'))
    assert.equal(mock.hits.length, before, 'nothing sent while open')
    assert.equal(e.kind, 'unavailable')
    assert.equal(store.getState().connection.server, 'resting')
  })
  await test('offline → nothing sent, offline message', async () => {
    setOnline(false)
    mock.plan(() => ({ status: 200, body: {} }))
    const r = await read('x')
    setOnline(true)
    assert.equal(mock.hits.length, 0)
    assert.match(err(r).message, /offline/)
  })
  await test('100 identical reads at once → one request', async () => {
    mock.plan(() => ({ status: 200, body: { v: 1 } }))
    const subs = Array.from({ length: 100 }, () => store.dispatch(probe.endpoints.testRead.initiate('same')))
    await Promise.all(subs)
    subs.forEach((s) => s.unsubscribe())
    assert.equal(mock.hits.length, 1)
  })

  await test('401 for an OLD token arriving after a new sign-in → the new session stays', async () => {
    signIn('old-token')
    mock.plan(() => ({ status: 401, body: { error: 'Session ended' }, delayMs: 150 }))
    const pending = read('slow')
    signIn('new-token')
    await pending
    assert.equal(store.getState().auth.token, 'new-token')
    assert.equal(store.getState().auth.status, 'signedIn')
  })
  await test('403 about SOMEONE ELSE on hold → stays signed in; "Your account is on hold" → signed out', async () => {
    signIn('tok-h')
    mock.plan(() => ({ status: 403, body: { error: 'Rahim is on hold. Release the account first.' } }))
    await write('users/x/password')
    assert.equal(store.getState().auth.status, 'signedIn')
    mock.plan(() => ({ status: 403, body: { error: 'Your account is on hold: unpaid dues' } }))
    await read('me')
    assert.equal(store.getState().auth.status, 'expired')
    assert.match(store.getState().auth.reason ?? '', /on hold/)
  })
  await test('429 with Retry-After on a route with its own limit (scan) → the app is NOT paused', async () => {
    mock.plan(() => ({ status: 429, body: { error: 'Too many scans' }, headers: { 'retry-after': '30' } }))
    assert.ok((await write('scan')).error)
    assert.equal(store.getState().connection.server, 'ok')
    assert.ok(apiBreaker.allowRequest())
  })
  await test('gateway page without the API body (HTML 413, 502) → a message for that status', async () => {
    mock.plan(() => ({ status: 413, body: '<html>Request Entity Too Large</html>', headers: { 'content-type': 'text/html' } }))
    const e = err(await write('files'))
    assert.equal(e.status, 413)
    assert.equal(e.kind, 'http')
    assert.match(e.message, /too big/)
    mock.plan(() => ({ status: 502, body: '<html>Bad Gateway</html>', headers: { 'content-type': 'text/html' } }))
    assert.match(err(await write('x')).message, /unavailable/)
  })
  await test('the pause ends → the app probes GET /status by itself and closes the breaker', async () => {
    mock.plan(() => ({ status: 200, body: { ok: true } }))
    apiBreaker.pauseFor(200)
    assert.equal(store.getState().connection.server, 'resting')
    const sawProbe = () => mock.hits.some((h) => h.url.endsWith('/api/v1/status'))
    for (let waited = 0; waited < 8000 && !(sawProbe() && apiBreaker.snapshot().state === 'closed'); waited += 50) {
      await new Promise((r) => setTimeout(r, 50))
    }
    assert.ok(sawProbe(), 'a probe was sent')
    assert.equal(store.getState().connection.server, 'ok')
  })

  await test('health diagnostics use the two documented GET routes', async () => {
    const live = { status: 'ok', pid: 10, uptime: 42 }
    const ready = { status: 'ok', details: { database: { status: 'up' } } }
    mock.plan((hit) => ({ status: 200, body: hit.url.endsWith('/health/live') ? live : ready }))
    const options = { subscribe: false, forceRefetch: true }
    assert.deepEqual(await store.dispatch(healthApi.endpoints.healthLive.initiate(undefined, options)).unwrap(), live)
    assert.deepEqual(await store.dispatch(healthApi.endpoints.healthReady.initiate(undefined, options)).unwrap(), ready)
    assert.deepEqual(mock.hits.slice(-2).map(h => h.method + ' ' + h.url), ['GET /api/v1/health/live', 'GET /api/v1/health/ready'])
  })

  // the books bridge's queue (src/core/books/sync.ts) against a fake server
  await runSync()

  await test('sales request fields and nested API validation messages stay linked to the correct invoice', () => {
    const db = { invoices: [{ id: 'INV-42', uuid: 'invoice-uuid' }], warehouses: [{ id: 'east', uuid: 'site-uuid' }] } as any
    const send = (name: string, args: object) => (COMMANDS as any)[name]({ invoiceId: 'INV-42', ...args }, db)
    const handoff = send('sendInvoiceToWarehouse', { siteId: 'east', date: '2026-12-01', warehouseSentById: 'local-user' })
    assert.equal(handoff.url, 'invoices/invoice-uuid/send-to-warehouse')
    assert.deepEqual(handoff.body, { siteId: 'site-uuid', date: '2026-12-01' })
    const review = send('reviewSubInvoice', { id: 'SI-2', decision: 'declined', reason: ' Check quantity ', decidedBy: 'local-user' })
    assert.equal(review.url, 'invoices/invoice-uuid/sub-invoices/SI-2/review')
    assert.deepEqual(review.body, { decision: 'declined', reason: 'Check quantity' })
    const delivery = send('recordDelivery', { siteId: 'east', subInvoiceId: 'SI-2', lines: [{ productId: 'p', qty: 1 }], sample: true })
    assert.equal(delivery.body.siteId, 'site-uuid')
    assert.equal(delivery.body.invoiceId, 'invoice-uuid')
    assert.equal(delivery.body.subInvoiceId, 'SI-2')
    assert.equal('sample' in delivery.body, false)
    const payment = send('collect', { transactionRef: ' 00042 ', attachments: [{ id: 'photo' }] })
    assert.equal(payment.body.transactionRef, '00042')
    assert.equal(payment.body.attachments[0].id, 'photo')
    const err = normalizeError({ status: 400, data: { error: 'lines.1.qty: Too many units', code: 'VALIDATION_FAILED',
      issues: [{ path: 'lines.1.qty', message: 'Too many units' }], requestId: 123 } }, 'fallback-id')
    assert.equal(err.message, 'Items, line 2: Quantity: Too many units')
    assert.equal(fieldErrors(err)['lines.1.qty'], 'Too many units')
    assert.equal(err.requestId, 'fallback-id')
    assert.equal(fieldLabel('transactionRef'), 'Transaction ID or receipt number')
  })

  await test('a validation error names the field as the form does', () => {
    const err = normalizeError({ status: 400, data: { error: 'type: Choose one of: material_supplied, direct', code: 'VALIDATION_FAILED', field: 'type', issues: [{ path: 'type', message: 'Choose one of: material_supplied, direct' }] } })
    assert.equal(err.message, 'Order type: Choose one of: material_supplied, direct')
    assert.equal(fieldLabel('materials.0.given'), 'Raw materials, line 1: Quantity handed over')
    const refused = normalizeError({ status: 409, data: { error: 'FO-12 has goods received.', code: 'CONFLICT' } })
    assert.equal(refused.message, 'FO-12 has goods received.')
  })

  await test('a factory order and estimate send the type as the word every server accepts', () => {
    const db = { estimates: [] } as any
    const order = (COMMANDS as any).newFactoryOrder({ factoryId: 'f', type: 1, productId: 'p', qty: 1, rate: 1, placed: '2026-11-30', materials: [] }, db)
    assert.equal((Array.isArray(order) ? order[0] : order).body.type, 'material_supplied')
    const direct = (COMMANDS as any).newFactoryOrder({ factoryId: 'f', type: 2, productId: 'p', qty: 1, rate: 1, placed: '2026-11-30', materials: [] }, db)
    assert.equal((Array.isArray(direct) ? direct[0] : direct).body.type, 'direct')
    const est = (COMMANDS as any).saveEstimate({ id: 'EST-1', date: '2026-11-30', factoryId: 'f', type: 1, productId: 'p', qty: 1, rate: 1, note: '', materials: [] }, db)
    assert.equal((Array.isArray(est) ? est[0] : est).body.type, 'material_supplied')
  })

  return failedCount()
}
