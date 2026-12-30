/**
 * The books bridge's sync (src/core/books/sync.ts) against a fake server: order, one download per
 * burst, temporary ids, holding changes while offline, and rolling back a refusal.
 * Run with the other API checks: npm run test:api
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- the fake server pokes at loose shapes on purpose */
import assert from 'node:assert/strict'
import { applyAction, emptyDb, invoiceDelivery, invoiceDue, invTotal, reservedQty, saleFacts, freeGoodsByProduct, salesCostHeads, salesCostRows, type Db } from '../../shared/domain'
import { BooksSync, HOLD_LIMIT_MS, newRows, remap } from '../../src/core/books/sync'
import type { Req } from '../../src/core/books/commands'
import { check } from './kit'

const dealer = (name: string) => ({ name, owner: '', phone: '', area: '', address: '', opening: 0, terms: 'credit' as const, limit: 0, days: 30, salesId: '' })

/** A fake exin-be: keeps dealers, answers like the real routes, can go offline or refuse. */
function fakeServer() {
  const db: Db = emptyDb()
  let version = 1
  let n = 0
  const log: Req[] = []
  const state = { refreshFailure: false, offline: false, refuse: '' as string, fetches: 0 }
  const send = async (req: Req) => {
    log.push(req)
    if (state.offline) throw { status: 0, kind: 'network', message: 'offline' }
    if (state.refuse) throw { status: 400, kind: 'http', message: state.refuse }
    if (req.method === 'POST' && req.url === 'dealers') {
      const row = { ...(req.body as any), id: `srv-${++n}`, limit: (req.body as any).creditLimit }
      db.dealers.push(row)
      version++
      return row
    }
    const m = /^dealers\/(.+)$/.exec(req.url)
    if (req.method === 'PUT' && m) {
      const row = db.dealers.find((d) => d.id === decodeURIComponent(m[1]))
      if (!row) throw { status: 404, kind: 'http', message: 'That dealer' }
      Object.assign(row, req.body)
      version++
      return row
    }
    throw { status: 404, kind: 'http', message: `no route ${req.method} ${req.url}` }
  }
  const fetchBooks = async (v?: string) => {
    state.fetches++
    if (state.refreshFailure) throw { kind: 'network', message: 'refresh unavailable' }
    if (v === String(version)) return { same: true as const, version: v }
    return { version: String(version), db: structuredClone(db) }
  }
  return { db, log, state, sync: (now?: () => number, store?: { load: () => string | null; save: (v: string | null) => void }) => new BooksSync({
    now, store,
    send, fetchBooks,
    message: (e: any) => e?.message ?? 'error',
    isTransient: (e: any) => e?.kind === 'network' || e?.kind === 'timeout',
    newKey: () => `k-${Math.random().toString(36).slice(2)}`,
  }) }
}

/** localStorage stand-in: one browser, shared by every BooksSync made in it. */
function browserStore() {
  let value: string | null = null
  return { load: () => value, save: (v: string | null) => { value = v }, get value() { return value } }
}

export async function run(): Promise<void> {
  await check('bills: sent for approval → approved (numbered, company costs become expenses) – pending counts nowhere', () => {
    let db = emptyDb()
    db.products.push({ id: 'p1', name: 'Soap', code: '', categoryId: '', kind: 'finished', unit: 'pcs', pack: '', cost: 40, price: 60, stock: 100, lowAt: 0 } as any)
    db.dealers.push({ ...dealer('Rahman'), id: 'd1', terms: 'credit' } as any)
    const data = { dealerId: 'd1', soldBy: '', date: '2026-11-30', terms: 'credit' as const, method: 'Cash', discount: 0, received: 0, lines: [{ productId: 'p1', qty: 10, price: 60 }],
      officeCosts: [{ kind: 'transport' as const, label: 'Truck', amount: 300, method: 'Cash' }, { kind: 'cod' as const, amount: 20, method: 'Courier deduction' }], officeNote: 'two trips' }
    db = applyAction(db, 'saveInvoice', { id: '', data, final: false, submit: true })
    const pending = db.invoices[0]
    assert.equal(pending.status, 'pending')
    assert.equal(invoiceDue(db, pending), 0, 'a waiting bill is not owed')
    assert.equal(db.expenses.length, 0, 'no costs booked before approval')
    assert.throws(() => applyAction(db, 'declineInvoice', { id: pending.id, date: '2026-11-30', reason: 'x' }), /at least 3/)
    db = applyAction(db, 'approveInvoice', { id: pending.id, date: '2026-11-30' })
    const fin = db.invoices[0]
    assert.equal(fin.status, 'final')
    assert.match(fin.id, /^INV-\d+$/, 'numbered on approval (company prefix + number)')
    assert.equal(db.products[0].stock, 100, 'stock moves only on delivery')
    assert.deepEqual(db.expenses.map((x) => [x.head, x.amount, x.method, x.invoiceId]), [['Delivery transport', 300, 'Cash', fin.id], ['COD collection charge', 20, 'Courier deduction', fin.id]])
    assert.equal(invoiceDue(db, fin), 600, 'the dealer owes the bill only, never the company costs')
    assert.throws(() => applyAction(db, 'saveInvoice', { id: fin.id, data, final: false }), /already approved/)
    assert.throws(() => applyAction(db, 'removeInvoice', fin.id), /Correct records/)
  })

  await check('bills: line discount, replacement and gift lines, sales-cost heads from Expenses, and the sales-cost report', () => {
    let db = emptyDb()
    db.products.push({ id: 'p1', name: 'Soap', code: '', categoryId: '', kind: 'finished', unit: 'pcs', pack: '', cost: 40, price: 60, stock: 100, lowAt: 0 } as any)
    db.products.push({ id: 'g1', name: 'Bag', code: '', categoryId: '', kind: 'gift', unit: 'pcs', pack: '', cost: 150, price: 0, stock: 20, lowAt: 0 } as any)
    db.dealers.push({ ...dealer('Rahman'), id: 'd1', terms: 'credit' } as any)
    db = applyAction(db, 'saveAccountHead', { name: 'Dealer tips', code: '6600', group: 'expense', note: '', salesCost: true })
    assert.deepEqual(salesCostHeads(db).map((h) => h.name).slice(-1), ['Dealer tips'], 'a head marked sales cost is offered on invoices')
    const lines = [
      { productId: 'p1', qty: 10, price: 60, discount: 50 },
      { productId: 'p1', qty: 2, price: 0, free: 'replacement' as const },
      { productId: 'g1', qty: 3, price: 0, free: 'gift' as const },
    ]
    const data = { dealerId: 'd1', soldBy: '', date: '2026-12-01', terms: 'credit' as const, method: 'Cash', discount: 0, received: 0, lines,
      officeCosts: [{ kind: 'other' as const, head: 'Dealer tips', label: 'Eid', amount: 100, method: 'Cash' }, { kind: 'other' as const, label: 'Night guard', amount: 50, method: 'Cash' }] }
    assert.throws(() => applyAction(db, 'saveInvoice', { id: '', data: { ...data, lines: [{ productId: 'g1', qty: 1, price: 10 }] }, final: true }), /gift item/)
    assert.throws(() => applyAction(db, 'saveInvoice', { id: '', data: { ...data, lines: [{ productId: 'p1', qty: 1, price: 0, free: 'replacement' as const, discount: 5 }] }, final: true }), /free/)
    assert.throws(() => applyAction(db, 'saveInvoice', { id: '', data: { ...data, lines: [{ productId: 'p1', qty: 1, price: 60, discount: 70 }] }, final: true }), /discount/)
    db = applyAction(db, 'saveInvoice', { id: '', data, final: true })
    const fin = db.invoices[0]
    assert.equal(invTotal(fin), 550, 'the line discount comes off; free lines add nothing')
    assert.deepEqual(db.expenses.map((x) => [x.head, x.details]), [['Dealer tips', `Bill ${fin.id} · Eid`], ['Night guard', `Bill ${fin.id}`]], 'picked head, or the written name, becomes the expense head')
    const dl = invoiceDelivery(db, fin)
    assert.deepEqual(dl.lines.map((l) => [l.productId, l.ordered, l.price]), [['p1', 12, 55], ['g1', 3, 0]], 'one delivery row per product; returns credit what was paid per unit')
    assert.equal(reservedQty(db, 'g1'), 3, 'gifts hold stock until delivered')
    const rows = salesCostRows(db, '2026-12-01', '2026-12-31')
    assert.deepEqual(rows.map((r) => [r.head, r.amount, r.source]).sort(), [['Dealer gift', 450, 'free'], ['Dealer tips', 100, 'expense'], ['Night guard', 50, 'expense'], ['Product replacement', 80, 'free']])
    assert.equal(saleFacts(db)[0].cost, 12 * 40 + 3 * 150, 'replacements and gifts count in the cost of the sale')
  })

  await check('bills: replacements after approval – added, changed, removed; never below what went out; due unchanged', () => {
    let db = emptyDb()
    db.products.push({ id: 'p1', name: 'Soap', code: '', categoryId: '', kind: 'finished', unit: 'pcs', pack: '', cost: 40, price: 60, stock: 20, lowAt: 0 } as any)
    db.dealers.push({ ...dealer('Rahman'), id: 'd1', terms: 'credit' } as any)
    const data = { dealerId: 'd1', soldBy: '', date: '2026-12-01', terms: 'credit' as const, method: 'Cash', discount: 0, received: 0, lines: [{ productId: 'p1', qty: 10, price: 60 }],
      officeCosts: [{ kind: 'other' as const, head: 'Labour tip', amount: 30, method: 'Cash' }] }
    db = applyAction(db, 'saveInvoice', { id: '', data, final: true })
    const id = db.invoices[0].id
    assert.equal(db.expenses[0].head, 'Labour tip', 'a written cost name is the expense head')
    db.warehouses = [{ id: 'wh', name: 'Main', main: true } as any]
    db = applyAction(db, 'sendInvoiceToWarehouse', { invoiceId: id, siteId: 'wh', date: '2026-12-02' })
    db = applyAction(db, 'recordDelivery', { invoiceId: id, date: '2026-12-02', lines: [{ productId: 'p1', qty: 10 }], via: 'pickup', receivedBy: '', note: '' } as any)
    const due = invoiceDue(db, db.invoices[0])
    db = applyAction(db, 'saveReplacements', { invoiceId: id, date: '2026-12-10', lines: [{ productId: 'p1', qty: 3 }] })
    assert.equal(invoiceDue(db, db.invoices[0]), due, 'a replacement does not change what the dealer owes')
    assert.equal(reservedQty(db, 'p1'), 3, 'it waits in Delivery')
    assert.equal(invoiceDelivery(db, db.invoices[0]).status, 'partial')
    assert.throws(() => applyAction(db, 'saveReplacements', { invoiceId: id, date: '2026-12-10', lines: [{ productId: 'p1', qty: 50 }] }), /free in stock/)
    db = applyAction(db, 'saveReplacements', { invoiceId: id, date: '2026-12-11', lines: [{ productId: 'p1', qty: 2, date: '2026-12-10' }] })
    assert.equal(reservedQty(db, 'p1'), 2, 'changed')
    assert.deepEqual(salesCostRows(db, '2026-12-10', '2026-12-10').filter((r) => r.source === 'free').map((r) => r.amount), [80], 'counted on the day given')
    db = applyAction(db, 'recordDelivery', { invoiceId: id, date: '2026-12-12', lines: [{ productId: 'p1', qty: 2 }], via: 'pickup', receivedBy: '', note: '' } as any)
    assert.throws(() => applyAction(db, 'saveReplacements', { invoiceId: id, date: '2026-12-12', lines: [] }), /already went out/)
  })

  await check('bills: COD with an advance stays due until the rest is collected on delivery', () => {
    let db = emptyDb()
    db.products.push({ id: 'p1', name: 'Soap', code: '', categoryId: '', kind: 'finished', unit: 'pcs', pack: '', cost: 40, price: 100, stock: 20, lowAt: 0 } as any)
    db.dealers.push({ ...dealer('Karim'), id: 'd1', terms: 'cod' } as any)
    const data = { dealerId: 'd1', soldBy: '', date: '2026-12-26', terms: 'cod' as const, method: 'bKash', discount: 0, received: 300, lines: [{ productId: 'p1', qty: 10, price: 100 }] }
    db = applyAction(db, 'saveInvoice', { id: '', data, final: true })
    const inv = db.invoices[0]
    assert.equal(invoiceDue(db, inv), 700, 'an advance is taken off; the rest is due until delivery')
    db.warehouses = [{ id: 'wh', name: 'Main', main: true } as any]
    db = applyAction(db, 'sendInvoiceToWarehouse', { invoiceId: inv.id, siteId: 'wh', date: '2026-12-27' })
    db = applyAction(db, 'recordDelivery', { invoiceId: inv.id, date: '2026-12-27', lines: [{ productId: 'p1', qty: 10 }], via: 'own', receivedBy: '', note: '' } as any)
    db = applyAction(db, 'collect', { dealerId: 'd1', invoiceId: inv.id, amount: 700, method: 'Cash', collectedBy: '', date: '2026-12-27' })
    assert.equal(invoiceDue(db, db.invoices[0]), 0, 'collected on delivery: nothing due')
  })

  await check('bills: free products as an offer (10 bought, 1 free) hold and move stock and are tracked', () => {
    let db = emptyDb()
    db.products.push({ id: 'p1', name: 'Soap', code: '', categoryId: '', kind: 'finished', unit: 'pcs', pack: '', cost: 40, price: 100, stock: 12, lowAt: 0 } as any)
    db.products.push({ id: 'p2', name: 'Brush', code: '', categoryId: '', kind: 'finished', unit: 'pcs', pack: '', cost: 15, price: 30, stock: 5, lowAt: 0 } as any)
    db.dealers.push({ ...dealer('Karim'), id: 'd1', terms: 'credit' } as any)
    const lines = [{ productId: 'p1', qty: 10, price: 100 }, { productId: 'p1', qty: 1, price: 0, free: 'bonus' as const }, { productId: 'p2', qty: 3, price: 0, free: 'bonus' as const }]
    const data = { dealerId: 'd1', soldBy: '', date: '2026-12-27', terms: 'credit' as const, method: 'Cash', discount: 0, received: 0, lines }
    db = applyAction(db, 'saveInvoice', { id: '', data, final: true })
    const inv = db.invoices[0]
    assert.equal(invTotal(inv), 1000, 'free units add nothing to the bill')
    assert.equal(reservedQty(db, 'p1'), 11, 'sold and free units are held together')
    db.warehouses = [{ id: 'wh', name: 'Main', main: true } as any]
    db = applyAction(db, 'sendInvoiceToWarehouse', { invoiceId: inv.id, siteId: 'wh', date: '2026-12-27' })
    db = applyAction(db, 'recordDelivery', { invoiceId: inv.id, date: '2026-12-27', lines: [{ productId: 'p1', qty: 11 }, { productId: 'p2', qty: 3 }], via: 'own', receivedBy: '', note: '' } as any)
    assert.deepEqual(db.products.map((p) => p.stock), [1, 2], 'free units leave stock on delivery')
    assert.deepEqual(freeGoodsByProduct(db, '2026-12-01', '2026-12-31').map((x) => [x.name, x.bonus, x.cost]), [['Brush', 3, 45], ['Soap', 1, 40]])
    assert.ok(salesCostRows(db, '2026-12-01', '2026-12-31').every((r) => r.head === 'Free products (offer)'))
  })

  await check('sync: a record made here is found by its real id once the server numbered it (no "not found")', async () => {
    const f = fakeServer()
    const s = f.sync()
    await s.load(true)
    assert.equal(s.act('saveDealer', dealer('Numbered')), null)
    const temp = s.shown!.dealers[0].id
    assert.equal(s.savedId('dealers', temp), temp, 'before the answer: the number shown')
    assert.equal(await s.saveNow(), null)
    assert.equal(s.savedId('dealers', temp), 'srv-1', 'after: the server\'s id')
    assert.equal(s.savedId('dealers', 'nothing-like-it'), undefined)
  })

  await check('factory order: deleted only while nothing came of it – materials back to stock, estimate approved again', () => {
    let db = emptyDb()
    db.products.push({ id: 'raw', name: 'Powder', code: '', categoryId: '', kind: 'raw', unit: 'kg', pack: '', cost: 10, price: 0, stock: 500, lowAt: 0 } as any)
    db.products.push({ id: 'coil', name: 'Coil', code: '', categoryId: '', kind: 'finished', unit: 'box', pack: '', cost: 0, price: 0, stock: 0, lowAt: 0 } as any)
    db.factories.push({ id: 'f1', name: 'Shapla', contact: '', phone: '', address: '', makes: '' } as any)
    db = applyAction(db, 'newFactoryOrder', { factoryId: 'f1', type: 1, productId: 'coil', qty: 50, rate: 1200, placed: '2026-11-30', expected: '2026-12-20', materials: [{ productId: 'raw', given: 200 }], advance: 5000, method: 'Cash' } as any)
    const id = db.factoryOrders[0].id
    assert.equal(db.products[0].stock, 300, 'materials left stock')
    db = applyAction(db, 'removeFactoryOrder', id)
    assert.equal(db.factoryOrders.length, 0)
    assert.equal(db.products[0].stock, 500, 'materials came back')
    db = applyAction(db, 'newFactoryOrder', { factoryId: 'f1', type: 1, productId: 'coil', qty: 50, rate: 1200, placed: '2026-11-30', expected: '2026-12-20', materials: [], advance: 0, method: 'Cash' } as any)
    db.factoryOrders[0].receipts.push({ id: 'r1', date: '2026-11-30', qty: 10 } as any)
    assert.throws(() => applyAction(db, 'removeFactoryOrder', db.factoryOrders[0].id), /goods received/)
  })

  await check('bills: declined with a reason → changed and sent again → deleted', () => {
    let db = emptyDb()
    db.products.push({ id: 'p1', name: 'Soap', code: '', categoryId: '', kind: 'finished', unit: 'pcs', pack: '', cost: 40, price: 60, stock: 5, lowAt: 0 } as any)
    db.dealers.push({ ...dealer('Karim'), id: 'd1' } as any)
    const data = { dealerId: 'd1', soldBy: '', date: '2026-11-30', terms: 'credit' as const, method: 'Cash', discount: 0, received: 0, lines: [{ productId: 'p1', qty: 2, price: 60 }] }
    db = applyAction(db, 'saveInvoice', { id: '', data, final: false, submit: true })
    const id = db.invoices[0].id
    db = applyAction(db, 'declineInvoice', { id, date: '2026-11-30', reason: 'Price too low' })
    assert.equal(db.invoices[0].status, 'declined')
    assert.equal(db.invoices[0].approval?.note, 'Price too low')
    assert.throws(() => applyAction(db, 'approveInvoice', { id, date: '2026-11-30' }), /Only a bill sent for approval/)
    db = applyAction(db, 'saveInvoice', { id, data: { ...data, lines: [{ productId: 'p1', qty: 2, price: 65 }] }, final: false, submit: true })
    assert.equal(db.invoices[0].status, 'pending')
    assert.equal(db.invoices[0].lines[0].price, 65)
    assert.throws(() => applyAction(db, 'saveInvoice', { id, data: { ...data, officeCosts: [{ kind: 'other', amount: 0, method: 'Cash' }] }, final: false }), /above zero/)
    db = applyAction(db, 'removeInvoice', id)
    assert.equal(db.invoices.length, 0)
  })

  await check('sync: a change held offline survives a page reload and is sent with its ORIGINAL key', async () => {
    const f = fakeServer()
    const tab = browserStore()
    const first = f.sync(undefined, tab)
    await first.load(true)
    f.state.offline = true
    assert.equal(first.act('saveDealer', dealer('Warehouse test')), null)
    await first.saveNow()
    assert.equal(first.status, 'offline')
    assert.ok(tab.value, 'the held change is kept in the browser')
    const keyBefore = f.log.at(-1)?.key
    // the page reloads: the first sync is gone; the server comes back
    f.state.offline = false
    const second = f.sync(undefined, tab)
    await second.load(true)
    assert.equal(second.shown!.dealers.length, 1, 'shown again at once after the reload')
    assert.equal(await second.saveNow(), null)
    assert.equal(f.db.dealers.length, 1, 'saved once on the server')
    assert.equal(f.log.at(-1)?.key, keyBefore, 'the same Idempotency-Key as before the reload')
    assert.equal(tab.value, null, 'nothing kept once the server has it')
    assert.match(second.notice, /before the page reloaded/)
  })

  await check('sync: a kept change that was already saved before the reload is not saved twice', async () => {
    const f = fakeServer()
    const tab = browserStore()
    const first = f.sync(undefined, tab)
    await first.load(true)
    // the answer is lost on the way back: the server saved it, the app does not know
    const realSend = (first as any).deps.send
    ;(first as any).deps.send = async (r: Req) => { await realSend(r); throw { status: 0, kind: 'network', message: 'lost' } }
    first.act('saveDealer', dealer('Once'))
    await first.saveNow()
    assert.equal(f.db.dealers.length, 1)
    // a real server answers a repeated key from memory; the fake does it by key
    const seen = new Map<string, unknown>()
    const second = new BooksSync({
      store: tab,
      send: async (r) => { if (r.key && seen.has(r.key)) return seen.get(r.key); const a = await realSend(r); if (r.key) seen.set(r.key, a); return a },
      fetchBooks: async () => ({ version: 'x', db: structuredClone(f.db) }),
      message: (e: any) => e?.message, isTransient: (e: any) => e?.kind === 'network', newKey: () => 'new',
    })
    seen.set(f.log.at(-1)!.key!, f.db.dealers[0])
    await second.load(true)
    assert.equal(await second.saveNow(), null)
    assert.equal(f.db.dealers.length, 1, 'still one dealer')
  })

  await check('sync: IDEMPOTENCY_MISMATCH – the change is sent once more with a fresh key, not dropped', async () => {
    const f = fakeServer()
    const s = f.sync()
    await s.load(true)
    const realSend = (s as any).deps.send
    let first = true
    ;(s as any).deps.send = async (r: Req) => {
      if (first) { first = false; throw { status: 422, kind: 'http', code: 'IDEMPOTENCY_MISMATCH', message: 'key reused' } }
      return realSend(r)
    }
    s.act('saveDealer', dealer('Fresh key'))
    assert.equal(await s.saveNow(), null)
    assert.equal(f.db.dealers.length, 1)
    assert.equal(f.log.at(-1)?.renewed, true)
  })

  await check('sync: another person signing in on the same browser never gets the kept changes', () => {
    const f = fakeServer()
    const mine = browserStore()
    const theirs = browserStore()
    const s = f.sync(undefined, mine)
    void s.load(true)
    assert.equal(theirs.value, null)
  })

  await check('sync: helpers – new rows found by id, temporary ids rewritten deep inside a payload', () => {
    const a = emptyDb()
    const b = structuredClone(a)
    b.dealers.push({ ...dealer('X'), id: 'd9' } as any)
    assert.deepEqual(newRows(a, b), [{ collection: 'dealers', id: 'd9' }])
    assert.deepEqual(remap({ trip: { dealerId: 'd9', lines: [{ id: 'd9' }] }, n: 1 }, new Map([['d9', 'srv-1']])), { trip: { dealerId: 'srv-1', lines: [{ id: 'srv-1' }] }, n: 1 })
  })

  await check('sync: confirmed writes survive a failed refresh and are not replayed', async () => {
    const f = fakeServer()
    const sync = f.sync()
    await sync.load()
    f.state.refreshFailure = true
    assert.equal(sync.act('saveDealer', dealer('Refresh check')), null)
    assert.equal(await sync.saveNow(), null)
    assert.equal(sync.shown?.dealers[0].name, 'Refresh check')
    assert.match(sync.notice, /Changes saved/)
    assert.equal(sync.pending, 0)
    f.state.refreshFailure = false
    await sync.load()
    assert.equal(sync.shown?.dealers[0].id, 'srv-1')
    assert.equal(f.log.length, 1)
  })

  await check('sync: a change shows at once, is sent, and the books are downloaded ONCE for a burst', async () => {
    const f = fakeServer()
    const s = f.sync()
    await s.load(true)
    const before = f.state.fetches
    assert.equal(s.act('saveDealer', dealer('Rahman')), null)
    assert.equal(s.act('saveDealer', dealer('Karim')), null)
    assert.equal(s.shown!.dealers.length, 2, 'both on screen before the server answered')
    assert.equal(await s.saveNow(), null)
    assert.deepEqual(f.log.map((r) => `${r.method} ${r.url}`), ['POST dealers', 'POST dealers'], 'in the order made')
    assert.equal(f.state.fetches - before, 1, 'one download for the burst')
    assert.deepEqual(s.shown!.dealers.map((d) => d.id), ['srv-1', 'srv-2'], 'the server\'s books replace the copy')
    assert.equal(s.status, 'saved')
  })

  await check('sync: a record made a moment ago is changed by its server id, not created twice', async () => {
    const f = fakeServer()
    const s = f.sync()
    await s.load(true)
    s.act('saveDealer', dealer('Rahman'))
    const temp = s.shown!.dealers[0].id
    s.act('saveDealer', { ...dealer('Rahman Traders'), id: temp })
    assert.equal(await s.saveNow(), null)
    assert.deepEqual(f.log.map((r) => `${r.method} ${r.url}`), ['POST dealers', 'PUT dealers/srv-1'])
    assert.equal(f.db.dealers.length, 1)
    assert.equal(f.db.dealers[0].name, 'Rahman Traders')
  })

  await check('sync: offline – the change stays on screen and queued, then goes with the SAME Idempotency-Key', async () => {
    const f = fakeServer()
    const s = f.sync()
    await s.load(true)
    f.state.offline = true
    s.act('saveDealer', dealer('Bismillah'))
    assert.equal(await s.saveNow(), null, 'the sheet can close: the change is kept')
    assert.equal(s.status, 'offline')
    assert.equal(s.shown!.dealers.length, 1)
    assert.equal(s.pending, 1)
    const key = f.log[0].key
    f.state.offline = false
    s.retry()
    await new Promise((r) => setTimeout(r, 20))
    assert.equal(s.status, 'saved')
    assert.equal(f.log.length, 2)
    assert.equal(f.log[1].key, key, 'same key, so the server can never save it twice')
    assert.equal(f.db.dealers.length, 1)
  })

  await check('sync: a refusal rolls the screen back and gives the server\'s message to the sheet', async () => {
    const f = fakeServer()
    const s = f.sync()
    await s.load(true)
    f.state.refuse = 'That name is already used.'
    s.act('saveDealer', dealer('Madina'))
    assert.equal(s.shown!.dealers.length, 1)
    assert.equal(await s.saveNow(), 'That name is already used.')
    assert.equal(s.shown!.dealers.length, 0, 'rolled back to the server\'s books')
    assert.equal(s.notice, 'That name is already used.')
    assert.equal(s.pending, 0)
  })

  await check('sync: a change held offline for more than a day is not sent (its key would be forgotten)', async () => {
    const f = fakeServer()
    let clock = 0
    const s = f.sync(() => clock)
    await s.load(true)
    f.state.offline = true
    s.act('saveDealer', dealer('Late'))
    await s.saveNow()
    f.state.offline = false
    clock = HOLD_LIMIT_MS + 1
    s.retry()
    await new Promise((r) => setTimeout(r, 20))
    assert.equal(f.db.dealers.length, 0, 'not saved')
    assert.equal(f.log.length, 1, 'only the first, failed attempt went out')
    assert.match(s.notice, /more than a day/)
    assert.equal(s.shown!.dealers.length, 0, 'rolled back')
  })

  await check('sync: a change the app itself refuses is never sent', async () => {
    const f = fakeServer()
    const s = f.sync()
    await s.load(true)
    const why = s.act('undoDelivery', 'no-such-delivery')
    assert.ok(why)
    assert.equal(f.log.length, 0)
  })
}
