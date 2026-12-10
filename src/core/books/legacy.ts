/**
 * The old screens' few direct server calls (`call`, `users`, `leave`, `attend`, `workReport`),
 * translated to exin-be routes. Bodies stay as the screens send them unless noted.
 */
import type { Db } from '@shared/domain'
import { ref, type Req } from './commands'

type Any = Record<string, unknown>
const RENAME: [RegExp, string][] = [
  [/^courier\/settings$/, 'courier/keys'],
  [/^messaging\/settings$/, 'messages/keys'],
  [/^messaging\/send$/, 'messages/send'],
]
export function translateCall(method: string, path: string): { method: string; url: string } {
  const [p, q] = path.split('?')
  let url = p.replace(/^\/+/, '')
  for (const [re, to] of RENAME) url = url.replace(re, to)
  return { method, url: q ? `${url}?${q}` : url }
}

/** Settings → Users: create, change role/password/employee, delete. */
export function userCalls(method: 'POST' | 'PATCH' | 'DELETE', body: Any | undefined, query: string): Req[] {
  if (method === 'POST') return [{ method: 'POST', url: 'users', body }]
  if (method === 'DELETE') return [{ method: 'DELETE', url: `users/${encodeURIComponent(new URLSearchParams(query.replace(/^\?/, '')).get('id') ?? '')}` }]
  const id = encodeURIComponent(String(body?.id ?? ''))
  const out: Req[] = [{ method: 'PATCH', url: `users/${id}`, body: { roleId: body?.roleId, employeeId: body?.employeeId || null } }]
  if (body?.password) out.push({ method: 'POST', url: `users/${id}/password`, body: { password: body.password } })
  return out
}

export function leaveCalls(body: Any, db: Db): Req {
  return body.op === 'cancel'
    ? { method: 'DELETE', url: `leave/${encodeURIComponent(ref(db, 'leaveRequests', String(body.id)))}` }
    : { method: 'POST', url: 'leave', body: { kind: body.kind, from: body.from, to: body.to, half: body.half, reason: body.reason } }
}

export function attendCall(body: Any): Req {
  return { method: 'POST', url: 'attendance/check', body: { ...body, tz: new Date().getTimezoneOffset() } }
}

/** Employees' reports: submit (new or edit), withdraw, reply and review. */
export function reportCall(body: Any, db: Db): Req {
  const id = body.id ? encodeURIComponent(ref(db, 'workReports', String(body.id))) : ''
  if (body.op === 'submit') {
    const b = { kind: body.kind, from: body.from, to: body.to, title: body.title, body: body.body, attachments: body.attachments }
    return id ? { method: 'PUT', url: `work-reports/${id}`, body: b } : { method: 'POST', url: 'work-reports', body: b }
  }
  if (body.op === 'withdraw') return { method: 'POST', url: `work-reports/${id}/withdraw` }
  if (body.op === 'review' || body.status) return { method: 'POST', url: `work-reports/${id}/review`, body: { status: body.status, comment: body.comment ?? body.text, attachments: body.attachments } }
  return { method: 'POST', url: `work-reports/${id}/reply`, body: { text: body.text, attachments: body.attachments } }
}
