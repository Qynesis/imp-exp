/**
 * One error shape for every API call. Components never inspect raw fetch errors – they get
 * `ApiQueryError` and usually just show `errorMessage(error)`.
 */
import type { SerializedError } from '@reduxjs/toolkit'
import type { FetchBaseQueryError } from '@reduxjs/toolkit/query'
import type { ApiErrorBody } from './types'

export type ApiErrorKind =
  /** The server answered with an error status. */
  | 'http'
  /** No connection (offline, DNS, CORS, server down). */
  | 'network'
  /** No answer in time. */
  | 'timeout'
  /** An answer the app could not read. */
  | 'parse'
  /** Not sent: the server is resting after repeated failures, or asked the app to slow down. */
  | 'unavailable'
  /** Not sent: the app's server address is unsafe or invalid (see config.ts). */
  | 'config'

export interface ApiQueryError {
  /** HTTP status, or 0 when nothing came back from the server. */
  status: number
  /** Written for people – show it as it is. */
  message: string
  /** Quote this to support: it finds the exact request in the server logs. */
  requestId?: string
  /** Validation problems per field, e.g. { path: 'email', message: 'Enter a valid email' }. */
  issues?: { path: string; message: string }[]
  kind: ApiErrorKind
  /** The server's stable reason (VALIDATION_FAILED, DUPLICATE, NOT_FOUND, IN_PROGRESS …), when it sent one. */
  code?: string
  /** The server says the same request may be sent again safely. */
  retryable?: boolean
  /** DUPLICATE: the fields whose value is taken, e.g. ['email'] – fieldErrors() puts the message there. */
  fields?: string[]
  /** A broken database rule, for support. */
  constraint?: string
  /** For 'unavailable': when requests go out again (ms since epoch). */
  retryAt?: number
  /** Anything else the server put in the error body (e.g. CONFIRM_REQUIRED's record counts). */
  detail?: Record<string, unknown>
}

const KNOWN_BODY = new Set(['error', 'requestId', 'issues', 'code', 'retryable', 'fields', 'field', 'constraint', 'statusCode', 'message'])
function detailOf(body: object): Record<string, unknown> | undefined {
  const rest = Object.entries(body).filter(([k]) => !KNOWN_BODY.has(k))
  return rest.length ? Object.fromEntries(rest) : undefined
}

const isBody = (v: unknown): v is ApiErrorBody => !!v && typeof v === 'object' && typeof (v as ApiErrorBody).error === 'string'

const MESSAGES = {
  offline: 'You are offline. Check your internet connection.',
  network: 'Cannot reach the server. Check your internet connection.',
  timeout: 'The server took too long to answer. Please try again.',
  server: 'Something went wrong on the server. Please try again shortly.',
  unreadable: 'The server sent an answer the app could not read.',
  refused: 'The request was not accepted.',
}

/**
 * For answers WITHOUT the API's `{ error }` body – usually a proxy, gateway or CDN page (HTML 413,
 * 502…) that never reached exin-be. The server's own message always wins when there is one.
 */
const BY_STATUS: Record<number, string> = {
  401: 'Please sign in again.',
  403: 'You do not have access to this.',
  404: 'Not found. It may have been removed.',
  408: MESSAGES.timeout,
  409: 'This was changed at the same time by someone else. Reload and try again.',
  413: 'This is too big to send. Use a smaller file.',
  415: 'This kind of file is not accepted.',
  429: 'Too many requests. Please wait a moment and try again.',
  502: 'The server is unavailable right now. Please try again shortly.',
  503: 'The server is unavailable right now. Please try again shortly.',
  504: MESSAGES.timeout,
}
const statusMessage = (status: number) => BY_STATUS[status] ?? (status >= 500 ? MESSAGES.server : MESSAGES.refused)

const validIssues = (v: unknown): ApiQueryError['issues'] =>
  Array.isArray(v) ? v.filter((i): i is { path: string; message: string } => !!i && typeof i.message === 'string').map((i) => ({ path: String(i.path ?? ''), message: i.message })) : undefined

/** `fields` (DUPLICATE) or the single `field` (VALIDATION_FAILED), as a list of names. */
function fieldsOf(body: ApiErrorBody): string[] | undefined {
  const list = Array.isArray(body.fields) ? body.fields.filter((f): f is string => typeof f === 'string' && !!f) : []
  if (!list.length && typeof body.field === 'string' && body.field) list.push(body.field)
  return list.length ? list : undefined
}

/** Field names the server reports, as the forms call them. */
const FIELD_LABEL: Record<string, string> = {
  type: 'Order type', factoryId: 'Factory', productId: 'Product', supplierId: 'Supplier', dealerId: 'Dealer',
  employeeId: 'Employee', invoiceId: 'Bill', siteId: 'Warehouse', fromId: 'From warehouse', toId: 'To warehouse',
  qty: 'Quantity', rate: 'Rate', price: 'Price', amount: 'Amount', advance: 'Advance', method: 'Paid by',
  date: 'Date', placed: 'Order date', expected: 'Expected date', given: 'Quantity handed over', name: 'Name',
  phone: 'Phone', email: 'Email', password: 'Password', reason: 'Reason', note: 'Note', head: 'Head',
  invoiceNo: 'Invoice number', subInvoiceId: 'Sub-invoice', transactionRef: 'Transaction ID or receipt number',
  attachments: 'Receipts', collectedById: 'Collected by', soldById: 'Sold by', decision: 'Approval decision',
  materials: 'Raw materials', lines: 'Items', estimateId: 'Estimate', roleId: 'Role', unit: 'Unit',
}
/** "materials.0.given" → "Raw materials, line 1: Quantity handed over" */
export function fieldLabel(path: string): string {
  const parts = path.split('.').filter(Boolean)
  const out: string[] = []
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    if (/^\d+$/.test(p)) { out[out.length - 1] = `${out[out.length - 1] ?? 'Item'}, line ${Number(p) + 1}`; continue }
    out.push(FIELD_LABEL[p] ?? p.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase()))
  }
  return out.join(': ') || path
}
/** "type: Choose one of: …" → "Order type: Choose one of: …" (only a leading field path is renamed). */
function readable(message: string, issues: ApiQueryError['issues']): string {
  const m = /^([A-Za-z][\w.]*):\s(.+)$/s.exec(message)
  if (!m || !(issues?.some((i) => i.path === m[1]) || /^[a-z]/.test(m[1]))) return message
  return `${fieldLabel(m[1])}: ${m[2]}`
}

/** fetchBaseQuery's error → ApiQueryError. `requestId` is the id this request was sent with. */
export function normalizeError(e: FetchBaseQueryError, requestId?: string): ApiQueryError {
  if (e.status === 'FETCH_ERROR') {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    return { status: 0, kind: 'network', message: offline ? MESSAGES.offline : MESSAGES.network, requestId }
  }
  if (e.status === 'TIMEOUT_ERROR') return { status: 0, kind: 'timeout', message: MESSAGES.timeout, requestId }
  if (e.status === 'PARSING_ERROR') {
    // an error status with an unreadable body is still that error (e.g. a gateway's HTML 502)
    if (e.originalStatus >= 400) return { status: e.originalStatus, kind: 'http', message: statusMessage(e.originalStatus), requestId }
    return { status: e.originalStatus, kind: 'parse', message: MESSAGES.unreadable, requestId }
  }
  if (e.status === 'CUSTOM_ERROR') return { status: 0, kind: 'network', message: e.error, requestId }
  const body = e.data
  if (isBody(body) && body.error.trim()) {
    const issues = validIssues(body.issues)
    const fields = fieldsOf(body)
    const detail = detailOf(body)
    return {
      status: e.status,
      kind: 'http',
      message: body.code === 'VALIDATION_FAILED' ? readable(body.error, issues) : body.error,
      requestId: typeof body.requestId === 'string' && body.requestId.trim() ? body.requestId : requestId,
      issues,
      ...(typeof body.code === 'string' ? { code: body.code } : {}),
      ...(body.retryable === true ? { retryable: true } : {}),
      ...(fields ? { fields } : {}),
      ...(typeof body.constraint === 'string' ? { constraint: body.constraint } : {}),
      ...(detail ? { detail } : {}),
    }
  }
  return { status: e.status, kind: 'http', message: statusMessage(e.status), requestId }
}

/** An error made by the app itself, before anything was sent. */
export const localError = (kind: 'unavailable' | 'config', message: string, retryAt?: number): ApiQueryError => ({ status: 0, kind, message, retryAt })

/** The message to show for any error a hook or `unwrap()` can produce. */
export function errorMessage(error: unknown, fallback = 'Something went wrong.'): string {
  if (!error) return ''
  if (typeof error === 'object' && 'message' in error && typeof (error as ApiQueryError).message === 'string') {
    return (error as ApiQueryError | SerializedError).message || fallback
  }
  return fallback
}

/**
 * Field → message, for showing errors next to inputs: every validation issue, and for a
 * DUPLICATE ("That email is already used.") the server's message on each field that is taken.
 */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!isApiError(error)) return {}
  const out: Record<string, string> = {}
  for (const i of error.issues ?? []) if (i.path && !out[i.path]) out[i.path] = i.message
  for (const f of error.fields ?? []) if (!out[f]) out[f] = error.message
  return out
}

export const isApiError = (e: unknown): e is ApiQueryError => !!e && typeof e === 'object' && 'kind' in e && 'status' in e
export const isStatus = (e: unknown, status: number) => isApiError(e) && e.status === status
/** e.g. isCode(err, 'DUPLICATE') – prefer this over matching the message text. */
export const isCode = (e: unknown, code: string) => isApiError(e) && e.code === code

/** The server is down or overloaded: the circuit breaker counts these. */
export const isServerUnavailable = (e: ApiQueryError) =>
  e.kind === 'network' || e.kind === 'timeout' || e.status === 502 || e.status === 503 || e.status === 504

/** Worth sending the same READ again later: offline, timeout, rate limit or server busy. */
export const isTransient = (e: ApiQueryError) => isServerUnavailable(e) || e.status === 408 || e.status === 429
