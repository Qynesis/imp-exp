/**
 * Keeps the books on screen in step with the server. Plain TypeScript (no React), so it is tested
 * against a mock server (tests/api/resilience.test.ts → "books sync").
 *
 *   act(name, payload)  applies the change at once on a copy (instant screen, local refusals shown),
 *                       queues it, and sends it as REST call(s) (commands.ts) – one change at a time,
 *                       in the order made.
 *   after a burst       ONE download of the books (GET /books), not one per change.
 *   a new record        keeps its temporary id on screen; when the server answers with the real id,
 *                       later changes that refer to it are rewritten to that id (and only for those
 *                       the books are reloaded first, so "new" and "change" are told apart).
 *   no connection       (connection lost, timeout, server resting) the change stays queued and on
 *                       screen; it is sent again with the SAME Idempotency-Key when the server can be
 *                       reached (online event or the next tick), so it is never saved twice. A change
 *                       held longer than the server remembers its key (23 h of 24) is dropped with a
 *                       message instead of being sent.
 *   a refusal           (any other error) stops the queue, rolls the screen back to the server's
 *                       books, and gives the server's message to the open sheet (saveNow) and the
 *                       notice.
 *   a reload            changes not yet confirmed are kept in the browser (deps.store, per person) and
 *                       picked up by the next BooksSync for that person: shown again on top of the
 *                       server's books and sent with their ORIGINAL keys – a change that did reach the
 *                       server before the reload is answered from its key, never saved twice.
 */
import { applyAction, isDb, type ActionName, type Db } from '@shared/domain'
import { command, type Req } from './commands'

export type BooksAnswer = { same: true; version: string } | { version: string; db: Db }
export type SyncStatus = 'saved' | 'saving' | 'offline'

export interface SyncDeps {
  /** One REST call; throws the API error. */
  send: (req: Req) => Promise<unknown>
  /** GET /books?v= */
  fetchBooks: (version?: string) => Promise<BooksAnswer>
  /** An error as a sentence for people. */
  message: (e: unknown) => string
  /** True when the outcome is unknown and the same call may simply be sent again later. */
  isTransient: (e: unknown) => boolean
  /** A new Idempotency-Key. */
  newKey: () => string
  /** the clock (tests) */
  now?: () => number
  /** Where unsent changes survive a reload (localStorage, per person). Without it they live in memory only. */
  store?: { load: () => string | null; save: (value: string | null) => void }
}

/** What is kept in the browser for a reload: the queue and the temporary ids already answered. */
interface Kept {
  v: 1
  queue: Job[]
  ids: [string, string][]
}

interface Job {
  name: ActionName
  payload: unknown
  /** rows this change added on screen, with their temporary ids */
  created: { collection: string; id: string }[]
  reqs?: Req[]
  next: number
  /** when it was made (ms) – a change held longer than the server remembers its key is not sent */
  at: number
}

/** The server remembers an Idempotency-Key for 24 h; a held change older than this could be saved twice. */
export const HOLD_LIMIT_MS = 23 * 3_600_000

/** Which books collection a route's records live in (to know which new row the answer's id belongs to). */
const ROUTE_COLLECTION: Record<string, string> = {
  products: 'products', categories: 'categories', factories: 'factories', 'factory-orders': 'factoryOrders', 'factory-estimates': 'estimates',
  productions: 'productions', suppliers: 'suppliers', warehouses: 'warehouses', 'stock-transfers': 'stockTransfers', purchases: 'purchases',
  'supplier-payments': 'supplierPayments', shipments: 'imports', dealers: 'dealers', invoices: 'invoices', deliveries: 'deliveries', returns: 'returns',
  quotes: 'quotes', collections: 'collections', messages: 'messages', vehicles: 'vehicles', trips: 'trips', parcels: 'parcels', expenses: 'expenses',
  'account-heads': 'accountHeads', 'expense-accounts': 'expenseAccounts', 'expense-entries': 'expenseEntries', advances: 'advances', employees: 'employees',
  workplaces: 'workplaces', 'staff-transfers': 'staffTransfers', 'work-reports': 'workReports', leave: 'leaveRequests', 'account-transfers': 'transfers',
  'change-notes': 'changeNotes', 'fixed-assets': 'assets', investors: 'investors', 'investor-money': 'investorTxns', roles: 'roles', fields: 'fieldDefs',
}

/** Rows that are in `next` but were not in `cur`, per top-level collection. */
export function newRows(cur: Db, next: Db): { collection: string; id: string }[] {
  const out: { collection: string; id: string }[] = []
  for (const [k, v] of Object.entries(next)) {
    if (!Array.isArray(v)) continue
    const before = (cur as unknown as Record<string, unknown>)[k]
    const had = new Set(Array.isArray(before) ? before.map((r: { id?: string }) => r?.id) : [])
    for (const r of v as { id?: unknown }[]) if (typeof r?.id === 'string' && !had.has(r.id)) out.push({ collection: k, id: r.id })
  }
  return out
}

/** Does the payload refer to any of these temporary ids? */
export function mentions(value: unknown, ids: ReadonlyMap<string, string>): boolean {
  if (!ids.size) return false
  if (typeof value === 'string') return ids.has(value)
  if (Array.isArray(value)) return value.some((v) => mentions(v, ids))
  if (value && typeof value === 'object') return Object.values(value).some((v) => mentions(v, ids))
  return false
}

/** Every string equal to a temporary id, replaced by the server's id. */
export function remap<T>(value: T, ids: ReadonlyMap<string, string>): T {
  if (!ids.size) return value
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return ids.get(v) ?? v
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'invoiceNo' ? x : walk(x)]))
    return v
  }
  return walk(value) as T
}

export class BooksSync {
  server: Db | null = null
  shown: Db | null = null
  version = ''
  status: SyncStatus = 'saved'
  notice = ''
  loadError = ''

  private queue: Job[] = []
  private running = false
  private waiters: ((why: string | null) => void)[] = []
  /** temporary id → the server's id, for records made in this session */
  private ids = new Map<string, string>()
  /** a record was made since the last download: reload before building the next change */
  private stale = false
  private refreshNeeded = false
  private loadSequence = 0
  private listeners = new Set<() => void>()

  /** changes kept from before a reload, put back after the first download */
  private kept: Kept | null = null

  constructor(private readonly deps: SyncDeps) {
    try {
      const raw = deps.store?.load()
      const k = raw ? (JSON.parse(raw) as Kept) : null
      if (k?.v === 1 && Array.isArray(k.queue) && k.queue.length) this.kept = k
    } catch {
      deps.store?.save(null)
    }
  }

  /** Write the unsent changes to the browser (or clear them when everything is saved). */
  private persist() {
    if (!this.deps.store) return
    try {
      this.deps.store.save(this.queue.length ? JSON.stringify({ v: 1, queue: this.queue, ids: [...this.ids] } satisfies Kept) : null)
    } catch {
      /* storage full or blocked: the queue still works in memory */
    }
  }

  /** After the first download: show the kept changes on top of the server's books and send them. */
  private resume(server: Db) {
    const k = this.kept
    this.kept = null
    if (!k) return
    let shown = server
    const queue: Job[] = []
    for (const job of k.queue) {
      // every call of it already answered: the server's books have it, only the bookkeeping is left
      if (job.reqs && job.next >= job.reqs.length) {
        queue.push(job)
        continue
      }
      try {
        // a change already built keeps its keys; one not built yet is built against today's books
        shown = applyAction(shown, job.name, remap(job.payload, new Map(k.ids)) as never)
        queue.push(job)
      } catch {
        // the books moved on (e.g. the record was removed meanwhile): this change no longer fits
      }
    }
    this.ids = new Map(k.ids)
    this.queue = [...queue, ...this.queue]
    this.shown = shown
    const lost = k.queue.length - queue.length
    if (queue.length) this.notice = `${queue.length} change${queue.length === 1 ? '' : 's'} made before the page reloaded ${queue.length === 1 ? 'is' : 'are'} being saved now.`
    if (lost) this.notice = `${this.notice ? this.notice + ' ' : ''}${lost} change${lost === 1 ? '' : 's'} no longer fit${lost === 1 ? 's' : ''} the books and ${lost === 1 ? 'was' : 'were'} not sent.`
    this.persist()
    void this.run()
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  private emit() {
    for (const fn of this.listeners) fn()
  }

  /**
   * The id a record made on this screen has now: its temporary id until the server answers, then
   * the server's (its number, e.g. FO-12, or its uuid). Undefined when the record is not in the books
   * (it was refused and rolled back, or it was removed).
   */
  savedId(collection: string, tempId: string): string | undefined {
    const rows = ((this.shown as unknown as Record<string, unknown>)?.[collection] ?? []) as { id: string; uuid?: string }[]
    const real = this.ids.get(tempId)
    const hit = (real ? rows.find((r) => r.id === real || r.uuid === real) : undefined) ?? rows.find((r) => r.id === tempId)
    return hit?.id
  }

  /** Changes still waiting for the server. */
  get pending(): number {
    return this.queue.length
  }
  get busy(): boolean {
    return this.running || this.queue.length > 0
  }

  clearNotice() {
    this.notice = ''
    this.emit()
  }
  setNotice(text: string) {
    this.notice = text
    this.emit()
  }

  /** Download the books when they changed (always, with force). */
  async load(force = false): Promise<void> {
    const sequence = ++this.loadSequence
    const version = force || this.refreshNeeded ? undefined : this.version || undefined
    try {
      const a = await this.deps.fetchBooks(version)
      if (sequence !== this.loadSequence) return
      if (!a || typeof a.version !== 'string' || ('db' in a ? !isDb(a.db) : !version || a.same !== true))
        throw new Error('The server returned incomplete books. Please refresh.')
      if ('db' in a) {
        this.refreshNeeded = false
        this.version = a.version
        this.server = a.db
        this.stale = false
        // with changes still on their way, the screen keeps showing them until the queue is done
        if (!this.busy) this.shown = a.db
        if (this.kept) this.resume(a.db)
      }
      this.loadError = ''
    } catch (e) {
      if (sequence !== this.loadSequence) return
      this.refreshNeeded = true
      if (!this.server) this.loadError = this.deps.message(e)
    }
    this.emit()
  }

  act(name: ActionName, payload: unknown): string | null {
    const cur = this.shown
    if (!cur) return 'The books are still loading.'
    let next: Db
    try {
      next = applyAction(cur, name, payload as never)
    } catch (e) {
      const why = e instanceof Error && e.message ? e.message : 'That change could not be made.'
      this.setNotice(why)
      return why
    }
    this.shown = next
    this.queue.push({ name, payload, created: newRows(cur, next), next: 0, at: this.deps.now?.() ?? Date.now() })
    this.persist()
    this.emit()
    void this.run()
    return null
  }

  /** Resolves when everything made so far is on the server (null), refused (the reason), or held for the connection (null). */
  saveNow(): Promise<string | null> {
    if (!this.busy || this.status === 'offline') return Promise.resolve(null)
    return new Promise((resolve) => this.waiters.push(resolve))
  }

  /** The connection is back (or a tick): send what is waiting. */
  retry() {
    if (this.queue.length && !this.running) void this.run()
  }

  private settle(why: string | null) {
    const list = this.waiters
    this.waiters = []
    for (const w of list) w(why)
  }

  /** The server's id for the new row this call made, so later changes can refer to it. */
  private learn(job: Job, req: Req, answer: unknown) {
    const id = (answer as { id?: unknown } | null)?.id
    if ((req.method !== 'POST' && !(job.name === 'saveInvoice' && req.method === 'PUT')) || typeof id !== 'string' || !job.created.length) return
    const want = ROUTE_COLLECTION[req.url.split(/[/?]/)[0]]
    const row = job.created.find((c) => c.collection === want) ?? (job.created.length === 1 ? job.created[0] : undefined)
    if (row && row.id !== id) {
      this.ids.set(row.id, id)
      this.stale = true
    }
  }

  private async run() {
    if (this.running) return
    this.running = true
    this.status = 'saving'
    this.emit()
    let why: string | null = null
    let previous: ActionName | undefined
    while (this.queue.length) {
      const job = this.queue[0]
      if ((this.deps.now?.() ?? Date.now()) - job.at > HOLD_LIMIT_MS) {
        why = 'Changes made more than a day ago without a connection were not sent, so nothing is saved twice. Please make them again.'
        break
      }
      if (!job.reqs) {
        // it refers to a record made a moment ago: take the server's books first, so that record is known
        if (this.stale && mentions(job.payload, this.ids)) await this.load(true)
        let built: Req[] | string
        try {
          built = command(job.name, remap(job.payload, this.ids) as never, this.server ?? this.shown!)
        } catch (error) {
          why = this.deps.message(error) || 'This change could not be prepared. Check the form and try again.'
          break
        }
        if (typeof built === 'string') {
          why = built
          break
        }
        // the key is fixed now: a later attempt of the same call is recognised by the server
        job.reqs = built.map((r) => ({ ...r, key: this.deps.newKey() }))
        // keep the keys before sending: after a reload the same call goes with the same key
        this.persist()
      }
      try {
        while (job.next < job.reqs.length) {
          const req = job.reqs[job.next]
          let answer: unknown
          try {
            answer = await this.deps.send(req)
          } catch (e) {
            // the key was used before for a different body (docs: "Changes made while the server is away"):
            // this is a new change as far as the server knows – once, with a fresh key
            if ((e as { code?: string } | null)?.code !== 'IDEMPOTENCY_MISMATCH' || req.renewed) throw e
            req.key = this.deps.newKey()
            req.renewed = true
            this.persist()
            answer = await this.deps.send(req)
          }
          this.learn(job, req, answer)
          job.next++
          this.persist()
        }
      } catch (e) {
        if (this.deps.isTransient(e)) {
          // keep everything; the screen keeps showing it; try again when the server can be reached
          this.running = false
          this.status = 'offline'
          this.settle(null)
          this.emit()
          return
        }
        why = this.deps.message(e)
        break
      }
      previous = job.name
      this.queue.shift()
      this.persist()
    }
    if (why) {
      if (previous === 'recordDelivery' && this.queue[0]?.name === 'collect') {
        why = `Delivery saved. Payment was refused. Record the payment separately from the invoice. ${why}`
      } else if (previous === 'collect' && this.queue[0]?.name === 'setTripStatus') {
        why = `Payment saved. The trip status was not updated. Check the invoice before trying again. ${why}`
      }
      this.queue = []
      this.notice = why
      this.persist()
    }
    // one download for the whole burst; on a refusal it also rolls the screen back.
    // Still `running` meanwhile, so a change made now waits for this burst instead of racing it.
    await this.load(true)
    this.running = false
    if (this.queue.length) {
      // changes made while this burst was finishing: carry on (their sheets are still waiting)
      if (why) this.settle(why)
      void this.run()
      return
    }
    // A confirmed change must not disappear or be sent again if only the follow-up read failed.
    if (this.refreshNeeded && !why) {
      this.notice = 'Changes saved. The latest records could not be loaded. Refreshing automatically.'
    } else if (this.server) this.shown = this.server
    this.status = 'saved'
    this.settle(why)
    this.emit()
  }
}
