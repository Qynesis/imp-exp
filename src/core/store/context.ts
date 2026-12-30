import { createContext, useContext } from 'react'
import type { HttpMethod, LoginRequest, SessionInfo, SignupRequest, StatusResponse } from '@shared/api/contract'
import type { BillingSummary } from '@shared/billing'
import type { ActionName, ActionPayload, Db } from '@shared/domain'

export type Phase = 'loading' | 'signedOut' | 'platform' | 'ready'
export type SyncState = 'saved' | 'saving' | 'offline'

export interface StoreValue {
  phase: Phase
  db: Db | null
  session: SessionInfo | null
  /** The company's subscription, as the server last said. */
  billing: BillingSummary | null
  /** Take a fresh subscription status from the server (after paying). */
  setBilling(b: BillingSummary): void
  sync: SyncState
  /** Live status after awaiting saveNow, including a connection lost during the request. */
  syncStatus?(): SyncState
  /** A message for the person, shown once as a toast. */
  notice: string
  clearNotice(): void
  /** Change the books. Applies on screen at once and is saved in the background. Returns why it was refused, or null. */
  act<K extends ActionName>(name: K, payload: ActionPayload<K>): string | null
  /** Send changes made so far to the server now; resolves with why it was refused, or null once saved (or queued while offline). */
  saveNow(): Promise<string | null>
  /**
   * The id a record made here has now – the server gives numbered records (FO-12, IMP-007, bills) their
   * own number, which can differ from the one shown before it answered. Undefined when it is not in the books.
   */
  savedId?(collection: string, tempId: string): string | undefined
  /**
   * Refusals the app itself raised (a change that does not fit the books). A form takes a mark before
   * it saves and asks afterwards, so a refusal is shown in the form even when the screen's code did not
   * look at what act() returned.
   */
  refusalMark?(): number
  refusedSince?(mark: number): string | null
  signIn(path: 'login', body: LoginRequest): Promise<void>
  signIn(path: 'signup', body: SignupRequest): Promise<void>
  signOut(): void
  status(): Promise<StatusResponse>
  /** Platform owner calls: list companies, reset a password. */
  platform<T>(method: HttpMethod, path: string, body?: unknown): Promise<T>
  openCompany(tenantId: string): Promise<void>
  platformSignOut(): void
  /** User management goes through the API because it owns the passwords. */
  users(method: 'POST' | 'PATCH' | 'DELETE', body?: unknown, query?: string): Promise<void>
  /** Employees' reports: submit, withdraw, reply, review (any role; the server checks who may). */
  workReport(body: Record<string, unknown>): Promise<void>
  /** The signed-in employee checks in or out (any role). */
  attend(body: { op: 'in'; lat?: number; lng?: number } | { op: 'out'; work: string; output?: number }): Promise<void>
  /** The signed-in employee asks for leave or withdraws a request (any role). */
  leave(body: { op: 'request'; kind: string; from: string; to: string; half?: boolean; reason: string } | { op: 'cancel'; id: string }): Promise<void>
  /** Any other API call made as the signed-in user, e.g. courier booking. */
  call<T>(method: HttpMethod, path: string, body?: unknown): Promise<T>
}

export const StoreContext = createContext<StoreValue | null>(null)

export function useStore(): StoreValue {
  const v = useContext(StoreContext)
  if (!v) throw new Error('useStore must be used inside <StoreProvider>')
  return v
}

/** For screens inside the signed-in app, where books and session are always there. */
export function useBooks() {
  const s = useStore()
  if (!s.db || !s.session) throw new Error('useBooks needs a signed-in company')
  return { ...s, db: s.db, session: s.session }
}

/**
 * Set by the app shell: true while the signed-in role may only view the current screen.
 * Changes and editing sheets are refused while it is set.
 */
export const accessGuard = { readonly: false }
