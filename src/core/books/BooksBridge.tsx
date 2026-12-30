/**
 * The old screens' store (`useBooks()`/`useStore()`), served by exin-be – so every screen, sheet and
 * calculation of the app works unchanged on the real server (docs 03 §3.2, 08 §8.5).
 *
 *   books   GET /books (role-filtered on the server). Checked with GET /books/version every
 *           15 s and when the window gets focus; downloaded again only when something changed.
 *   act()   1. runs the action on a copy, so the screen changes at once (and local refusals show);
 *           2. sends the matching REST call(s) (commands.ts), one change at a time, in order;
 *           3. then takes the server's books. A refusal rolls back to the server's books and
 *              shows the server's message – the open sheet gets it from saveNow().
 *
 * Sign-in, the session and the connection stay with `@/core/backend` (BackendProvider).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { canReviewSubInvoices } from '@shared/domain'
import type { ActionName, ActionPayload, Db } from '@shared/domain'
import type { HttpMethod, SessionInfo } from '@shared/api/contract'
import { ApiError } from '@/core/api/client'
import { errorMessage, isApiError, useAppDispatch, useSession } from '@/core/backend'
import { useLogoutMutation } from '@/core/backend/endpoints/auth.api'
import { accessGuard, StoreContext, type StoreValue, type SyncState } from '@/core/store/context'
import { API_ROOT } from '@/core/backend/config'
import { newRequestId } from '@/core/backend/baseQuery'
import { booksApi } from './books.api'
import type { Req } from './commands'
import { BrandLoader } from '@/ui/BrandLoader'
import { BooksSync, type SyncDeps } from './sync'
import { attendCall, leaveCalls, reportCall, translateCall, userCalls } from './legacy'

const POLL_MS = 15_000
const RESTORE_TIMEOUT_MS = 200_000

/** For people: the server's message, plus the reference support needs for a server fault. */
const say = (e: unknown) => {
  const text = errorMessage(e, 'The server did not accept the change.')
  return isApiError(e) && e.status >= 500 && e.requestId ? `${text} (reference ${e.requestId})` : text
}
/**
 * The outcome is unknown, or the server asked to try again (IN_PROGRESS, a busy database…): the
 * change stays queued and is sent again later with the SAME key. Any other refusal drops it.
 */
const transient = (e: unknown) => isApiError(e) && (e.kind === 'network' || e.kind === 'timeout' || e.kind === 'unavailable' || e.retryable === true)

/**
 * Unsent changes survive a reload in localStorage, one entry per person, so another account
 * signing in on this browser never sends (or sees) them. Kept until the server has them.
 */
function pendingStore(userId?: string): SyncDeps['store'] {
  if (!userId || typeof localStorage === 'undefined') return undefined
  const key = `exin.pending.${userId}`
  return {
    load: () => localStorage.getItem(key),
    save: (v) => (v === null ? localStorage.removeItem(key) : localStorage.setItem(key, v)),
  }
}

/** The company logo is a path on the API (or an old data: URL): make it something <img> can load. */
function withLogo(db: Db | null): Db | null {
  const logo = db?.company?.logo
  if (!db || !logo || !logo.startsWith('/')) return db
  return { ...db, company: { ...db.company, logo: API_ROOT + logo } }
}

export function BooksBridge({ children }: { children: ReactNode }) {
  const dispatch = useAppDispatch()
  const { user } = useSession()
  const [logout] = useLogoutMutation()


  const send = useCallback((req: Req | { method: 'GET'; url: string }) => dispatch(booksApi.endpoints.send.initiate(req)).unwrap(), [dispatch])
  const [sync] = useState(() => new BooksSync({
    store: pendingStore(user?.id),
    send: (req) => dispatch(booksApi.endpoints.send.initiate(req)).unwrap(),
    fetchBooks: (v) => dispatch(booksApi.endpoints.books.initiate({ v }, { forceRefetch: true, subscribe: false })).unwrap(),
    message: say,
    isTransient: transient,
    newKey: newRequestId,
  }))
  // signing out: a full-screen "Signing out…" until the server answered (or could not be reached)
  const [leaving, setLeaving] = useState(false)
  const leave = useCallback(() => {
    setLeaving(true)
    // changes still on their way get a moment to reach the server first (at most 5 s)
    void Promise.race([sync.saveNow(), new Promise((r) => setTimeout(r, 5000))]).finally(() => void logout())
  }, [sync, logout])
  // re-render on every change of the books, the status or the notice
  const [tick, setTick] = useState(0)
  useEffect(() => sync.subscribe(() => setTick((n) => n + 1)), [sync])

  // closing or reloading the tab with a change not yet on the server: the browser asks first
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!sync.pending) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [sync])

  useEffect(() => {
    void sync.load(true)
    const check = () => {
      if (document.visibilityState !== 'visible') return
      if (sync.status === 'offline') sync.retry()
      else if (!sync.busy) void sync.load()
    }
    const online = () => {
      sync.retry()
      if (!sync.busy) void sync.load()
    }
    const id = window.setInterval(check, POLL_MS)
    window.addEventListener('focus', check)
    window.addEventListener('online', online)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('focus', check)
      window.removeEventListener('online', online)
    }
  }, [sync])

  const load = useCallback((force?: boolean) => sync.load(force), [sync])
  // every refusal act() returned, numbered, so a form can ask "was anything refused while I saved?"
  const refusals = useRef({ n: 0, last: '' })
  const act = useCallback(<K extends ActionName>(name: K, payload: ActionPayload<K>): string | null => {
    if (name === 'sendInvoiceToWarehouse' && !(user?.isSuperadmin || user?.isAdmin)) return 'Only an admin can send an invoice to a warehouse.'
    if (name === 'reviewSubInvoice' && !canReviewSubInvoices(user)) return 'You do not have permission to review sub-invoices.'
    const why = accessGuard.readonly ? 'Your role can only view this screen.' : sync.act(name, payload)
    if (accessGuard.readonly) sync.setNotice(why!)
    if (why) {
      refusals.current.n++
      refusals.current.last = why
    }
    return why
  }, [sync, user])
  const saveNow = useCallback(() => sync.saveNow(), [sync])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `tick` is how the books object's changes reach React
  const shown = useMemo(() => withLogo(sync.shown), [sync, tick])
  const status: SyncState = sync.status

  /** A call the old screens make themselves; errors arrive as the ApiError they expect. */
  const direct = useCallback(async <T,>(reqs: (Req | { method: 'GET'; url: string })[], reload = true): Promise<T> => {
    let last: unknown
    try {
      for (const req of reqs) last = await send(req)
    } catch (e) {
      throw isApiError(e) ? new ApiError(say(e), e.status, e.code, e.detail) : new ApiError(errorMessage(e, 'The server did not accept that.'), 0)
    }
    if (reload) await load(true)
    return last as T
  }, [load, send])

  const session = useMemo<SessionInfo | null>(() => (user ? { userId: user.id, email: user.email ?? user.phone ?? '', tenantId: 'company' } : null), [user])

  const notice = sync.notice
  const value = useMemo<StoreValue>(() => ({
    phase: shown && session ? 'ready' : 'loading',
    db: shown,
    session,
    billing: null,
    setBilling: () => undefined,
    sync: status,
    syncStatus: () => sync.status,
    notice,
    clearNotice: () => sync.clearNotice(),
    act,
    saveNow,
    savedId: (collection, tempId) => sync.savedId(collection, tempId),
    refusalMark: () => refusals.current.n,
    refusedSince: (mark) => (refusals.current.n > mark ? refusals.current.last : null),
    signIn: (async () => { throw new ApiError('Sign in from the sign-in page.', 400) }) as StoreValue['signIn'],
    signOut: leave,
    status: () => direct([{ method: 'GET', url: 'status' }], false),
    platform: async () => { throw new ApiError('Not available on this server.', 404) },
    openCompany: async () => { throw new ApiError('Not available on this server.', 404) },
    platformSignOut: leave,
    users: (method, body, query = '') => direct(userCalls(method, body as Record<string, unknown> | undefined, query)),
    workReport: (body) => direct([reportCall(body, sync.server ?? sync.shown!)]),
    attend: (body) => direct([attendCall(body as Record<string, unknown>)]),
    leave: (body) => direct([leaveCalls(body as Record<string, unknown>, sync.server ?? sync.shown!)]),
    call: <T,>(method: HttpMethod, path: string, body?: unknown) => {
      const t = translateCall(method, path)
      // a restore or its undo replaces every record and is checked in one transaction: it may take minutes
      const timeout = /^books\/restore/.test(t.url) && t.method !== 'GET' ? RESTORE_TIMEOUT_MS : undefined
      return direct<T>([t.method === 'GET' ? { method: 'GET', url: t.url } : { method: t.method as Req['method'], url: t.url, body, timeout }], t.method !== 'GET')
    },
  }), [shown, session, status, notice, sync, act, saveNow, leave, direct])

  if (sync.loadError && !shown) {
    return (
      <div className="bl-screen" role="alert">
        <p>{sync.loadError}</p>
        <button type="button" className="btn btn-secondary" onClick={() => void load(true)}>Try again</button>
      </div>
    )
  }
  return (
    <StoreContext.Provider value={value}>
      {children}
      {leaving && <div className="bl-screen bl-overlay" aria-busy="true"><BrandLoader label="Signing out…" /></div>}
    </StoreContext.Provider>
  )
}
