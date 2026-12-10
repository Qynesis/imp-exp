/**
 * How every request to exin-be is made. In order:
 *
 *   1. Refuse to send at all when the configured server address is unsafe (config.ts), the device
 *      is offline, or the circuit breaker says the server needs a rest – no request, no token leak,
 *      no extra load on a struggling server.
 *   2. Headers: Authorization (Bearer token from the store), Accept JSON, X-Request-Id (a new id per
 *      request – the server logs it, so an error the user reports can be found in seconds), and
 *      Idempotency-Key on writes (the server may use it to drop a duplicate).
 *   3. 30 s timeout. Errors become ApiQueryError (errors.ts), with the request id.
 *   4. Circuit breaker bookkeeping: "server unavailable" answers count; any other answer proves the
 *      server is alive. 429/503 with Retry-After pause requests for as long as the server asked.
 *   5. A 401 on a signed-in request ends the session once, whatever screen asked.
 *   6. Retries, at most 2, with exponential backoff and full jitter:
 *        reads (GET)  on transient failures (timeout, no connection, 408, 429, 502–504);
 *        writes       only while signed in, only when the outcome is unknown (timeout, connection
 *                     lost) or the server says `retryable` (still saving, write conflict, database
 *                     busy) – and always with the SAME Idempotency-Key, so the server returns the
 *                     first answer instead of saving twice.
 */
import { fetchBaseQuery, retry, type BaseQueryFn, type FetchArgs } from '@reduxjs/toolkit/query/react'
import { API_CONFIG_PROBLEM, API_URL, REQUEST_TIMEOUT_MS, RETRY } from './config'
import { isServerUnavailable, isTransient, localError, normalizeError, type ApiQueryError } from './errors'
import { apiBreaker, jitteredDelay, parseRetryAfter } from './resilience/circuitBreaker'
import { sessionExpired } from './session/authSlice'

interface StateWithAuth {
  auth: { token: string | null }
}

const rawBaseQuery = fetchBaseQuery({
  baseUrl: API_URL,
  timeout: REQUEST_TIMEOUT_MS,
  prepareHeaders: (headers, { getState }) => {
    const token = (getState() as StateWithAuth).auth.token
    if (token) headers.set('Authorization', `Bearer ${token}`)
    headers.set('Accept', 'application/json')
    return headers
  },
})

const methodOf = (args: string | FetchArgs) => (typeof args === 'string' ? 'GET' : (args.method ?? 'GET').toUpperCase())
const urlOf = (args: string | FetchArgs) => (typeof args === 'string' ? args : args.url).replace(/^\/+/, '')

/** 128-bit random id; the server accepts [A-Za-z0-9_-]{1,128} and logs it with the request. */
export function newRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Routes with their own, tighter rate limit (see the API guide, "Limits"). */
const ROUTE_LIMITED = /^(login|password\/|me\/password|emails\/test|scan)(\/|\?|$)/
/**
 * The server's own wording when the signed-in account is held. Only this exact refusal ends the
 * session – an admin acting on SOMEONE ELSE's held account gets other 403 messages and stays in.
 */
const ON_HOLD = /^your account is on hold/i
/**
 * Writes the app never sends twice: the rate-limited routes above, and sign-out – which signs out
 * here whatever the answer, so waiting through retries would only keep the person waiting – and
 * restoring a backup, which replaces everything and may run for minutes.
 */
const NEVER_REPEAT = new RegExp(`${ROUTE_LIMITED.source}|^logout(-others)?$|^books/restore`)

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

function restingMessage(retryAt: number): string {
  const s = Math.max(1, Math.ceil((retryAt - Date.now()) / 1000))
  return `The server is busy or unreachable. The app will try again in ${s} second${s === 1 ? '' : 's'}.`
}

/**
 * One Idempotency-Key per logical change, kept across retry attempts: retry() hands the very same
 * args object to every attempt, so the key is remembered on it. A new save is a new args object.
 */
const idempotencyKeys = new WeakMap<object, string>()
function idempotencyKeyFor(args: string | FetchArgs, fallback: string): string {
  if (typeof args === 'string') return fallback
  let key = idempotencyKeys.get(args)
  if (!key) idempotencyKeys.set(args, (key = fallback))
  return key
}

/** One request, with the safety checks, headers, error shape, breaker and session handling. */
const send: BaseQueryFn<string | FetchArgs, unknown, ApiQueryError> = async (args, api, extra) => {
  if (API_CONFIG_PROBLEM) return { error: localError('config', API_CONFIG_PROBLEM) }
  if (isOffline()) return { error: { status: 0, kind: 'network', message: 'You are offline. Check your internet connection.' } }
  if (!apiBreaker.allowRequest()) {
    const { retryAt } = apiBreaker.snapshot()
    return { error: localError('unavailable', restingMessage(retryAt), retryAt) }
  }
  // allowed while half-open = this request is the breaker's one probe
  const isProbe = apiBreaker.snapshot().state === 'half-open'
  // the token this request carries: a 401 for an OLD token must not end a NEWER session
  const sentToken = (api.getState() as StateWithAuth).auth.token

  const requestId = newRequestId()
  const method = methodOf(args)
  const base: FetchArgs = typeof args === 'string' ? { url: args } : args
  const headers = new Headers(base.headers as HeadersInit | undefined)
  headers.set('X-Request-Id', requestId)
  // a caller that resends one change later (the books bridge, after the connection came back) brings its own key
  if (method !== 'GET' && method !== 'HEAD' && !headers.has('Idempotency-Key')) headers.set('Idempotency-Key', idempotencyKeyFor(args, requestId))

  const result = await rawBaseQuery({ ...base, headers }, api, extra)
  const response = result.meta?.response

  if (!result.error) {
    apiBreaker.recordSuccess()
    return { data: result.data, meta: result.meta }
  }

  const error = normalizeError(result.error, response?.headers.get('x-request-id') ?? requestId)

  const url = urlOf(args)
  // the breaker only learns from real answers: a request this app cancelled says nothing about the server
  if (api.signal.aborted) {
    // …but a cancelled probe must free the slot, or the breaker would wait for it forever
    if (isProbe) apiBreaker.releaseProbe()
  } else {
    if (isServerUnavailable(error)) apiBreaker.recordFailure()
    else apiBreaker.recordSuccess()
    const wait = error.status === 429 || error.status === 503 ? parseRetryAfter(response?.headers.get('retry-after')) : null
    // a limit on one route (sign-in, password codes, test email, scans) is not a reason to pause the whole app
    if (wait && (error.status === 503 || !ROUTE_LIMITED.test(url))) apiBreaker.pauseFor(wait)
  }

  // only the session that sent this request can be ended by its answer
  const sameSession = !!sentToken && (api.getState() as StateWithAuth).auth.token === sentToken
  // a wrong password on /login is a 401 too – that one is the form's business, not the session's
  if (error.status === 401 && sameSession && url !== 'login') {
    api.dispatch(sessionExpired(error.message || 'Please sign in again.'))
  } else if (error.status === 403 && sameSession && ON_HOLD.test(error.message)) {
    api.dispatch(sessionExpired(error.message))
  }
  return { error, meta: result.meta }
}

/**
 * A failed write may be sent again only when the server de-duplicates it (signed in, so the
 * Idempotency-Key is honoured) and the failure says nothing was decided yet: the answer was lost
 * (timeout, connection dropped) or the server asked for a retry. Rate-limited routes (sign-in,
 * password codes, test email, scans) and sign-out are never repeated by the app.
 */
const writeMayRepeat = (e: ApiQueryError, args: string | FetchArgs, signedIn: boolean) =>
  signedIn && !NEVER_REPEAT.test(urlOf(args)) && (e.retryable === true || e.kind === 'timeout' || e.kind === 'network')

/** Decides, per failed attempt, whether retry() may try again. */
const retrySafely: BaseQueryFn<string | FetchArgs, unknown, ApiQueryError> = async (args, api, extra) => {
  const result = await send(args, api, extra)
  if (result.error) {
    const e = result.error
    const method = methodOf(args)
    const signedIn = !!(api.getState() as StateWithAuth).auth.token
    const worth = method === 'GET' || method === 'HEAD' ? isTransient(e) || e.retryable === true : writeMayRepeat(e, args, signedIn)
    const safe = worth && e.kind !== 'unavailable' && e.kind !== 'config' && !isOffline() && !api.signal.aborted
    if (!safe) retry.fail(e, result.meta) // stop here: not safe or not useful to repeat
  }
  return result
}

export const baseQuery = retry(retrySafely, {
  maxRetries: RETRY.maxRetries,
  backoff: (attempt) => new Promise<void>((resolve) => setTimeout(resolve, jitteredDelay(attempt, RETRY.baseDelayMs, RETRY.maxDelayMs))),
})
