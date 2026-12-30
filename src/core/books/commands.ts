/**
 * Every change the old screens make – `act(name, payload)` – as the exin-be REST call(s) that make
 * it on the server. The screens stay exactly as they are; only where a change goes is new.
 *
 *   command(name, payload, db) → [{ method, url, body }, …]   sent in order, stopping at the first refusal
 *
 * `db` is the books as the server last sent them (GET /books), used to tell "new" from "change"
 * and to find a record's server id: numbered documents (bills, orders, shipments…) carry their
 * number as `id` in the books and their database id as `uuid` (see ref()).
 *
 * An action missing here is refused with a message (UNSUPPORTED) instead of being dropped.
 */
import type { CollectionBody, DeliveryBody, HandoffBody, PlanBody, SalesReviewBody, InvoiceBody } from '../backend/api.requests'
import type { ActionName, ActionPayload, Db } from '@shared/domain'

export interface Req {
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  url: string
  body?: unknown
  /** ms; only for calls that may run longer than the usual 30 s (restoring a backup) */
  timeout?: number
  /** Idempotency-Key, set once when the change is first sent and reused for every later attempt */
  key?: string
  /** the server said the key belonged to another body (IDEMPOTENCY_MISMATCH) and a fresh one was made */
  renewed?: boolean
}
type Cmd<K extends ActionName> = (p: ActionPayload<K>, db: Db) => Req | Req[]

/** The id the server routes take for a record of the books (its uuid when it has a number). */
export function ref(db: Db, collection: keyof Db, id: string | undefined | null): string {
  if (!id) return ''
  const rows = db[collection] as unknown
  if (Array.isArray(rows)) {
    const row = rows.find((r: { id?: string; uuid?: string }) => r?.id === id || r?.uuid === id) as { uuid?: string } | undefined
    if (row?.uuid) return row.uuid
  }
  return id
}
/** Is it already on the server? (by its app id, or by the database id a just-made record was given) */
const has = (db: Db, collection: keyof Db, id: string | undefined) => !!id && Array.isArray(db[collection]) && (db[collection] as { id: string; uuid?: string }[]).some((r) => r.id === id || r.uuid === id)
const e = encodeURIComponent
/** The books keep a factory order type as 1 | 2; the API takes the word (every server version accepts it). */
const orderType = (t: unknown) => (t === 1 || t === '1' || t === 'material_supplied' ? 'material_supplied' : 'direct')
const files = (a?: { id: string }[]) => a?.map((f) => f.id)
/** Drop keys the server does not know; keep everything else as is. */
const omit = <T extends object>(o: T, ...keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)))

export const commands: { [K in ActionName]?: Cmd<K> } = {
  // ---------------------------------------------------------------- company, roles, settings
  saveCompany: (p) => {
    const out: Req[] = []
    const fields = { name: p.name, tagline: p.tagline, phone: p.phone, address: p.address, invoicePrefix: p.invoicePrefix, invoiceNote: p.invoiceNote }
    if (Object.values(fields).some((v) => v !== undefined)) out.push({ method: 'PATCH', url: 'company', body: fields })
    // the logo has its own routes: a picture (data URL from the settings screen) or '' to remove it
    if (p.logo === '') out.push({ method: 'DELETE', url: 'company/logo' })
    else if (typeof p.logo === 'string' && p.logo.startsWith('data:')) {
      const m = /^data:([^;,]+);base64,(.*)$/.exec(p.logo)
      if (m) out.push({ method: 'POST', url: 'company/logo', body: { type: m[1], data: m[2] } })
    }
    return out
  },
  /** Settings → Backup → Restore: one transaction on the server; it refuses (422) and changes nothing if the checks fail. */
  replaceAll: (db) => ({ method: 'POST', url: 'books/restore?dryRun=false', body: db, timeout: 200_000 }),
  setBusinessTypes: (p) => ({ method: 'PATCH', url: 'company', body: { businessTypes: p } }),
  // Settings is for admins only and My work follows the linked employee: neither is part of a role on the server
  saveRole: (p, db) => {
    const perms = Object.fromEntries(Object.entries(p.perms ?? {}).filter(([k]) => k !== 'settings' && k !== 'my-work'))
    return has(db, 'roles', p.id)
      ? { method: 'PATCH', url: `roles/${e(ref(db, 'roles', p.id))}`, body: { name: p.name, perms, see: p.see } }
      : { method: 'POST', url: 'roles', body: { name: p.name, perms, see: p.see } }
  },
  removeRole: (id, db) => ({ method: 'DELETE', url: `roles/${e(ref(db, 'roles', id))}` }),
  addField: (p) => ({ method: 'POST', url: 'fields', body: p }),
  removeField: (id) => ({ method: 'DELETE', url: `fields/${e(id)}` }),
  saveMessaging: (p) => ({ method: 'PUT', url: 'messages/settings', body: omit(p, 'lastReminderRun') }),
  saveCourierSettings: (p) => ({ method: 'PUT', url: 'courier/settings', body: p }),

  // ---------------------------------------------------------------- products and stock
  addCategory: (p) => ({ method: 'POST', url: 'categories', body: { name: p.name, parentId: p.parentId || null } }),
  saveCategory: (p) => ({ method: 'PATCH', url: `categories/${e(p.id)}`, body: { name: p.name, parentId: p.parentId || null } }),
  removeCategory: (id) => ({ method: 'DELETE', url: `categories/${e(id)}` }),
  saveProduct: (p, db) => {
    const body = {
      code: p.code || undefined, name: p.name, categoryId: p.categoryId || null, kind: p.kind, unit: p.unit, pack: p.pack, cost: p.cost, price: p.price,
      lowAt: p.lowAt, sources: p.sources, barcode: p.barcode || null, perCarton: p.perCarton ?? null, custom: p.custom, recipe: p.recipe, supplierIds: p.supplierIds,
    }
    return has(db, 'products', p.id)
      ? { method: 'PATCH', url: `products/${e(ref(db, 'products', p.id))}`, body }
      : { method: 'POST', url: 'products', body: { ...body, openingStock: p.stock || undefined } }
  },
  archiveProduct: (p, db) => ({ method: 'POST', url: `products/${e(ref(db, 'products', p.id))}/${p.archived ? 'archive' : 'restore'}` }),
  removeProduct: (id, db) => ({ method: 'DELETE', url: `products/${e(ref(db, 'products', id))}` }),
  adjustStock: (p) => ({ method: 'POST', url: 'stock/adjust', body: { productId: p.productId, qty: p.qty, reason: p.reason, note: p.note, date: p.date } }),
  updateCost: (p) => ({ method: 'POST', url: 'products/cost-change', body: { productId: p.productId, cost: p.cost, note: p.note, date: p.date } }),
  produce: (p) => ({ method: 'POST', url: 'productions', body: { date: p.date, productId: p.productId, qty: p.qty, extraCost: p.extraCost, note: p.note, materials: p.materials } }),

  // ---------------------------------------------------------------- factories
  addFactory: (p) => ({ method: 'POST', url: 'factories', body: omit(p, 'archived') }),
  saveFactory: (p, db) => (has(db, 'factories', p.id)
    ? { method: 'PUT', url: `factories/${e(ref(db, 'factories', p.id))}`, body: omit(p, 'id', 'archived') }
    : { method: 'POST', url: 'factories', body: omit(p, 'id', 'archived') }),
  archiveFactory: (p, db) => ({ method: 'POST', url: `factories/${e(ref(db, 'factories', p.id))}/${p.archived ? 'archive' : 'restore'}` }),
  newFactoryOrder: (p) => ({ method: 'POST', url: 'factory-orders', body: { ...p, type: orderType(p.type), expected: p.expected || undefined, estimateId: p.estimateId || undefined } }),
  saveEstimate: (p, db) => {
    const body = { date: p.date, factoryId: p.factoryId, type: orderType(p.type), productId: p.productId, qty: p.qty, rate: p.rate, wanted: p.wanted || undefined, validUntil: p.validUntil || undefined, note: p.note, materials: p.materials.map((m) => ({ productId: m.productId, qty: m.given })) }
    return has(db, 'estimates', p.id) ? { method: 'PUT', url: `factory-estimates/${e(ref(db, 'estimates', p.id))}`, body } : { method: 'POST', url: 'factory-estimates', body }
  },
  setEstimateStatus: (p, db) => ({ method: 'POST', url: `factory-estimates/${e(ref(db, 'estimates', p.id))}/status`, body: omit(p, 'id') }),
  removeEstimate: (id, db) => ({ method: 'DELETE', url: `factory-estimates/${e(ref(db, 'estimates', id))}` }),
  amendOrder: (p, db) => ({ method: 'POST', url: `factory-orders/${e(ref(db, 'factoryOrders', p.orderId))}/amend`, body: omit(p, 'orderId') }),
  settleFactoryMaterial: (p, db) => ({ method: 'POST', url: `factory-orders/${e(ref(db, 'factoryOrders', p.orderId))}/settle`, body: omit(p, 'orderId') }),
  receiveShipment: (p, db) => ({ method: 'POST', url: `factory-orders/${e(ref(db, 'factoryOrders', p.orderId))}/receive`, body: omit(p, 'orderId', 'by') }),
  factoryBill: (p, db) => ({ method: 'POST', url: `factory-orders/${e(ref(db, 'factoryOrders', p.orderId))}/bills`, body: omit(p, 'orderId') }),
  payFactory: (p, db) => ({ method: 'POST', url: `factory-orders/${e(ref(db, 'factoryOrders', p.orderId))}/payments`, body: omit(p, 'orderId') }),

  // ---------------------------------------------------------------- suppliers and warehouses
  addSupplier: (p) => ({ method: 'POST', url: 'suppliers', body: p }),
  saveSupplier: (p, db) => (has(db, 'suppliers', p.id)
    ? { method: 'PUT', url: `suppliers/${e(ref(db, 'suppliers', p.id))}`, body: omit(p, 'id') }
    : { method: 'POST', url: 'suppliers', body: omit(p, 'id') }),
  saveWarehouse: (p, db) => (has(db, 'warehouses', p.id)
    ? { method: 'PUT', url: `warehouses/${e(ref(db, 'warehouses', p.id))}`, body: omit(p, 'id') }
    : { method: 'POST', url: 'warehouses', body: omit(p, 'id') }),
  removeWarehouse: (id, db) => ({ method: 'DELETE', url: `warehouses/${e(ref(db, 'warehouses', id))}` }),
  transferStock: (p) => ({ method: 'POST', url: 'stock-transfers', body: { date: p.date, fromId: p.from, toId: p.to, lines: p.lines, note: p.note } }),
  cancelTransfer: (id, db) => ({ method: 'DELETE', url: `stock-transfers/${e(ref(db, 'stockTransfers', id))}` }),
  newPurchase: (p) => ({ method: 'POST', url: 'purchases', body: { ...p, attachments: p.attachments } }),
  confirmPurchase: (p, db) => ({ method: 'POST', url: `purchases/${e(ref(db, 'purchases', p.purchaseId))}/receive`, body: omit(p, 'purchaseId', 'by') }),
  cancelPurchase: (id, db) => ({ method: 'DELETE', url: `purchases/${e(ref(db, 'purchases', id))}` }),
  paySupplier: (p, db) => ({ method: 'POST', url: 'supplier-payments', body: { ...p, purchaseId: p.purchaseId ? ref(db, 'purchases', p.purchaseId) : undefined } }),

  // ---------------------------------------------------------------- imports, exports and customs
  newImport: (p) => ({ method: 'POST', url: 'shipments', body: p }),
  saveShipmentBasics: (p, db) => ({ method: 'PATCH', url: `shipments/${e(ref(db, 'imports', p.importId))}/basics`, body: omit(p, 'importId') }),
  saveTrade: (p, db) => ({ method: 'PUT', url: `shipments/${e(ref(db, 'imports', p.importId))}/trade`, body: omit(p, 'importId') }),
  setStepDate: (p, db) => ({ method: 'PATCH', url: `shipments/${e(ref(db, 'imports', p.importId))}/steps/${e(p.key)}`, body: { date: p.date, expected: p.expected, note: p.note } }),
  markImportStep: (p, db) => ({ method: 'POST', url: `shipments/${e(ref(db, 'imports', p.importId))}/steps/${e(p.key)}`, body: { date: p.date, note: p.note, siteId: p.siteId } }),
  addImportCost: (p, db) => ({ method: 'POST', url: `shipments/${e(ref(db, 'imports', p.importId))}/costs`, body: omit(p, 'importId') }),
  updateImportCost: (p, db) => ({ method: 'PUT', url: `shipments/${e(ref(db, 'imports', p.importId))}/costs/${e(p.costId)}`, body: omit(p, 'importId', 'costId') }),
  removeImportCost: (p, db) => ({ method: 'DELETE', url: `shipments/${e(ref(db, 'imports', p.importId))}/costs/${e(p.costId)}` }),
  refundDeposit: (p, db) => ({ method: 'POST', url: `shipments/${e(ref(db, 'imports', p.importId))}/costs/${e(p.costId)}/refund`, body: { date: p.date } }),
  postDuties: (p, db) => ({ method: 'POST', url: `shipments/${e(ref(db, 'imports', p.importId))}/duties`, body: omit(p, 'importId') }),
  addTrackEvent: (p, db) => ({ method: 'POST', url: `shipments/${e(ref(db, 'imports', p.importId))}/events`, body: omit(p, 'importId') }),
  updateTrackEvent: (p, db) => ({ method: 'PUT', url: `shipments/${e(ref(db, 'imports', p.importId))}/events/${e(p.eventId)}`, body: omit(p, 'importId', 'eventId') }),
  removeTrackEvent: (p, db) => ({ method: 'DELETE', url: `shipments/${e(ref(db, 'imports', p.importId))}/events/${e(p.eventId)}` }),
  realiseExport: (p, db) => ({ method: 'POST', url: `shipments/${e(ref(db, 'imports', p.importId))}/realise`, body: omit(p, 'importId') }),
  removeShipment: (id, db) => ({ method: 'DELETE', url: `shipments/${e(ref(db, 'imports', id))}` }),
  saveCustoms: (p, db) => ({ method: 'PUT', url: `shipments/${e(ref(db, 'imports', p.importId))}/customs`, body: p.data }),
  toggleCustomsDoc: (p, db) => ({ method: 'POST', url: `shipments/${e(ref(db, 'imports', p.importId))}/customs/docs`, body: { name: p.name } }),
  markCustomsStage: (p, db) => ({ method: 'POST', url: `shipments/${e(ref(db, 'imports', p.importId))}/customs/stages/${e(p.key)}`, body: { date: p.date, note: p.note } }),

  // ---------------------------------------------------------------- dealers, bills, delivery, returns, quotes
  saveDealer: (p, db) => {
    const body = { name: p.name, owner: p.owner, phone: p.phone, area: p.area, address: p.address, opening: p.opening, terms: p.terms, creditLimit: p.limit, days: p.days, salesId: p.salesId || null, courier: p.courier, custom: p.custom }
    return has(db, 'dealers', p.id) ? { method: 'PUT', url: `dealers/${e(ref(db, 'dealers', p.id))}`, body } : { method: 'POST', url: 'dealers', body }
  },
  saveInvoice: (p, db) => {
    const d = p.data
    const body = {
      invoiceNo: d.invoiceNo || null, dealerId: d.dealerId, date: d.date, soldById: d.soldBy || undefined, terms: d.terms, discount: d.discount, received: d.received, method: d.method,
      lines: d.lines.map((l) => ({ productId: l.productId, qty: l.qty, price: l.price, discount: l.discount || undefined, free: l.free, returnId: l.returnId ? ref(db, 'returns', l.returnId) : undefined })), taxes: d.taxes, final: p.final, submit: p.submit || undefined, deliverNow: p.deliverNow, quoteId: p.quoteId ? ref(db, 'quotes', p.quoteId) : undefined,
      officeCosts: d.officeCosts?.length ? d.officeCosts : undefined, officeNote: d.officeNote || undefined,
    } satisfies InvoiceBody
    // a bill not yet final (draft, waiting for approval, declined) is changed in place
    const draft = (db.invoices ?? []).find((i) => i.id === p.id && i.status !== 'final')
    return draft ? { method: 'PUT', url: `invoices/${e(ref(db, 'invoices', p.id))}`, body } : { method: 'POST', url: 'invoices', body }
  },
  removeFactoryOrder: (id, db) => ({ method: 'DELETE', url: `factory-orders/${e(ref(db, 'factoryOrders', id))}` }),
  approveInvoice: (p, db) => ({ method: 'POST', url: `invoices/${e(ref(db, 'invoices', p.id))}/approve`, body: { date: p.date, note: p.note || undefined } }),
  declineInvoice: (p, db) => ({ method: 'POST', url: `invoices/${e(ref(db, 'invoices', p.id))}/decline`, body: { reason: p.reason } }),
  saveReplacements: (p, db) => ({ method: 'PUT', url: `invoices/${e(ref(db, 'invoices', p.invoiceId))}/replacements`, body: { date: p.date, lines: p.lines.map((l) => ({ productId: l.productId, qty: l.qty, returnId: l.returnId ? ref(db, 'returns', l.returnId) : undefined, date: l.date })) } }),
  removeInvoice: (id, db) => ({ method: 'DELETE', url: `invoices/${e(ref(db, 'invoices', id))}` }),
  sendInvoiceToWarehouse: (p, db) => ({ method: 'POST', url: `invoices/${e(ref(db, 'invoices', p.invoiceId))}/send-to-warehouse`, body: { siteId: ref(db, 'warehouses', p.siteId), date: p.date } satisfies HandoffBody }),
  planSubInvoice: (p, db) => ({ method: 'POST', url: `invoices/${e(ref(db, 'invoices', p.invoiceId))}/sub-invoices`, body: { date: p.date, lines: p.lines } satisfies PlanBody }),
  reviewSubInvoice: (p, db) => ({ method: 'POST', url: `invoices/${e(ref(db, 'invoices', p.invoiceId))}/sub-invoices/${e(p.id)}/review`, body: (p.decision === 'approved'
    ? { decision: p.decision }
    : { decision: p.decision, reason: p.reason?.trim() || '' }) satisfies SalesReviewBody }),
  cancelSubInvoice: (p, db) => ({ method: 'DELETE', url: `invoices/${e(ref(db, 'invoices', p.invoiceId))}/sub-invoices/${e(p.id)}` }),
  recordDelivery: (p, db) => ({
    method: 'POST', url: 'deliveries',
    body: {
      invoiceId: ref(db, 'invoices', p.invoiceId), date: p.date, via: p.via,
      subInvoiceId: p.subInvoiceId, siteId: p.siteId ? ref(db, 'warehouses', p.siteId) : undefined,
      tripId: p.tripId ? ref(db, 'trips', p.tripId) : undefined, parcelId: p.parcelId ? ref(db, 'parcels', p.parcelId) : undefined,
      lines: p.lines.map(({ productId, qty }) => ({ productId, qty })), receivedBy: p.receivedBy, note: p.note,
    } satisfies DeliveryBody,
  }),
  undoDelivery: (id, db) => ({ method: 'DELETE', url: `deliveries/${e(ref(db, 'deliveries', id))}` }),
  closeRemainder: (p, db) => ({ method: 'POST', url: `invoices/${e(ref(db, 'invoices', p.invoiceId))}/close-remainder`, body: { date: p.date, credit: p.credit, note: p.note } }),
  recordReturn: (p, db) => ({ method: 'POST', url: 'returns', body: { ...omit(p, 'sample'), invoiceId: ref(db, 'invoices', p.invoiceId) } }),
  saveQuote: (p, db) => {
    const body = { date: p.date, dealerId: p.dealerId, soldById: p.soldBy || undefined, terms: p.terms, discount: p.discount, validUntil: p.validUntil || undefined, note: p.note, lines: p.lines.map((l) => ({ productId: l.productId, qty: l.qty, price: l.price, discount: l.discount || undefined, free: l.free, returnId: l.returnId ? ref(db, 'returns', l.returnId) : undefined })) }
    return has(db, 'quotes', p.id) ? { method: 'PUT', url: `quotes/${e(ref(db, 'quotes', p.id))}`, body } : { method: 'POST', url: 'quotes', body }
  },
  setQuoteStatus: (p, db) => ({ method: 'POST', url: `quotes/${e(ref(db, 'quotes', p.id))}/status`, body: omit(p, 'id') }),
  removeQuote: (id, db) => ({ method: 'DELETE', url: `quotes/${e(ref(db, 'quotes', id))}` }),
  collect: (p, db) => ({ method: 'POST', url: 'collections', body: { ...(p.transactionRef?.trim() ? { transactionRef: p.transactionRef.trim() } : {}), dealerId: p.dealerId, invoiceId: p.invoiceId ? ref(db, 'invoices', p.invoiceId) : undefined, date: p.date, amount: p.amount, method: p.method, collectedById: p.collectedBy || undefined, attachments: p.attachments } satisfies CollectionBody }),
  loadSampleDelivery: () => ({ method: 'POST', url: 'samples/deliveries' }),
  removeSampleDelivery: () => ({ method: 'DELETE', url: 'samples/deliveries' }),

  // ---------------------------------------------------------------- messages, transport, courier
  logMessage: (p) => ({ method: 'POST', url: 'messages', body: p }),
  saveVehicle: (p, db) => {
    const body = { ...omit(p, 'id', 'archived'), driverId: p.driverId || undefined }
    return has(db, 'vehicles', p.id) ? { method: 'PUT', url: `vehicles/${e(ref(db, 'vehicles', p.id))}`, body } : { method: 'POST', url: 'vehicles', body }
  },
  archiveVehicle: (p, db) => ({ method: 'POST', url: `vehicles/${e(ref(db, 'vehicles', p.id))}/${p.archived ? 'archive' : 'restore'}` }),
  saveTrip: (p, db) => {
    const t = p.trip
    const body = {
      date: t.date, purpose: t.purpose, vehicleId: t.vehicleId || undefined, hire: t.hire, from: t.from, to: t.to, dealerId: t.dealerId || undefined,
      invoiceId: t.invoiceId ? ref(db, 'invoices', t.invoiceId) : undefined, factoryOrderId: t.orderId ? ref(db, 'factoryOrders', t.orderId) : undefined,
      shipmentId: t.shipmentId ? ref(db, 'imports', t.shipmentId) : undefined, load: t.load, kmStart: t.kmStart ?? null, kmEnd: t.kmEnd ?? null, note: t.note, costs: p.costs,
    }
    return has(db, 'trips', t.id) ? { method: 'PUT', url: `trips/${e(ref(db, 'trips', t.id))}`, body } : { method: 'POST', url: 'trips', body }
  },
  setTripStatus: (p, db) => ({ method: 'POST', url: `trips/${e(ref(db, 'trips', p.id))}/status`, body: omit(p, 'id') }),
  addTransportCost: (p, db) => ({ method: 'POST', url: 'transport/costs', body: {
    date: p.date, amount: p.amount, method: p.method, details: p.details, kind: p.link.kind, vehicleId: p.link.vehicleId || undefined,
    tripId: p.link.tripId ? ref(db, 'trips', p.link.tripId) : undefined, transporter: p.link.transporter, odometer: p.link.odometer,
  } }),
  saveParcel: (p, db) => {
    const body = { ...omit(p, 'id', 'history', 'test'), invoiceId: p.invoiceId ? ref(db, 'invoices', p.invoiceId) : undefined, dealerId: p.dealerId || undefined }
    return has(db, 'parcels', p.id) ? { method: 'PUT', url: `parcels/${e(ref(db, 'parcels', p.id))}`, body } : { method: 'POST', url: 'parcels', body }
  },
  setParcelStatus: (p, db) => ({ method: 'POST', url: `parcels/${e(ref(db, 'parcels', p.id))}/status`, body: { status: p.status, date: p.date } }),
  loadSampleParcels: () => ({ method: 'POST', url: 'samples/parcels' }),
  removeSampleParcels: () => ({ method: 'DELETE', url: 'parcels/test' }),

  // ---------------------------------------------------------------- expenses
  addExpense: (p) => (p.transport
    ? { method: 'POST', url: 'transport/costs', body: { date: p.date, amount: p.amount, method: p.method, details: p.details, kind: p.transport.kind, vehicleId: p.transport.vehicleId, tripId: p.transport.tripId, transporter: p.transport.transporter, odometer: p.transport.odometer } }
    : { method: 'POST', url: 'expenses', body: { date: p.date, head: p.head, details: p.details, amount: p.amount, method: p.method, attachments: files(p.attachments) } }),
  saveAccountHead: (p) => (p.id
    ? { method: 'PUT', url: `account-heads/${e(p.id)}`, body: omit(p, 'id', 'archived') }
    : { method: 'POST', url: 'account-heads', body: omit(p, 'archived') }),
  archiveAccountHead: (p) => ({ method: 'POST', url: `account-heads/${e(p.id)}/archive`, body: { archived: p.archived } }),
  saveExpenseAccount: (p, db) => (has(db, 'expenseAccounts', p.id)
    ? { method: 'PATCH', url: `expense-accounts/${e(ref(db, 'expenseAccounts', p.id))}`, body: { ...omit(p, 'id'), end: p.end || null } }
    : { method: 'POST', url: 'expense-accounts', body: { ...omit(p, 'id'), end: p.end || null } }),
  expenseEntry: (p) => ({ method: 'POST', url: 'expense-entries', body: { ...p, attachments: files(p.attachments) } }),
  removeExpenseEntry: (id) => ({ method: 'DELETE', url: `expense-entries/${e(id)}` }),

  // ---------------------------------------------------------------- people
  addAdvance: (p) => ({ method: 'POST', url: 'advances', body: p }),
  setSalesTargets: (p) => ({ method: 'PUT', url: 'sales-targets', body: p }),
  saveEmployee: (p, db) => {
    const body = { ...omit(p, 'id', 'role', 'status', 'leftOn', 'extra', 'history'), jobTitle: p.role }
    return has(db, 'employees', p.id) ? { method: 'PUT', url: `employees/${e(ref(db, 'employees', p.id))}`, body } : { method: 'POST', url: 'employees', body }
  },
  addJobEvent: (p, db) => ({ method: 'POST', url: `employees/${e(ref(db, 'employees', p.employeeId))}/history`, body: omit(p, 'employeeId') }),
  removeJobEvent: (p, db) => ({ method: 'DELETE', url: `employees/${e(ref(db, 'employees', p.employeeId))}/history/${e(p.eventId)}` }),
  setEmployeeStatus: (p, db) => ({ method: 'POST', url: `employees/${e(ref(db, 'employees', p.employeeId))}/status`, body: omit(p, 'employeeId') }),
  savePlace: (p, db) => (has(db, 'workplaces', p.id)
    ? { method: 'PUT', url: `workplaces/${e(ref(db, 'workplaces', p.id))}`, body: omit(p, 'id', 'archived') }
    : { method: 'POST', url: 'workplaces', body: omit(p, 'id', 'archived') }),
  removePlace: (id, db) => ({ method: 'DELETE', url: `workplaces/${e(ref(db, 'workplaces', id))}` }),
  transferStaff: (p) => ({ method: 'POST', url: 'staff-transfers', body: { employeeId: p.employeeId, toId: p.to, date: p.date, orderNo: p.orderNo, reason: p.reason, newRole: p.newRole, allowance: p.allowance, note: p.note } }),
  cancelStaffTransfer: (p, db) => ({ method: 'DELETE', url: `staff-transfers/${e(ref(db, 'staffTransfers', p.id))}` }),
  submitReport: (p, db) => (p.id
    ? { method: 'PUT', url: `work-reports/${e(ref(db, 'workReports', p.id))}`, body: { kind: p.kind, from: p.from, to: p.to, title: p.title, body: p.body, attachments: p.attachments } }
    : { method: 'POST', url: 'work-reports', body: { kind: p.kind, from: p.from, to: p.to, title: p.title, body: p.body, attachments: p.attachments } }),
  withdrawReport: (p, db) => ({ method: 'POST', url: `work-reports/${e(ref(db, 'workReports', p.id))}/withdraw` }),
  reviewReport: (p, db) => ({ method: 'POST', url: `work-reports/${e(ref(db, 'workReports', p.id))}/review`, body: { status: p.status, comment: p.comment, attachments: p.attachments } }),
  replyReport: (p, db) => ({ method: 'POST', url: `work-reports/${e(ref(db, 'workReports', p.id))}/reply`, body: { text: p.text, attachments: p.attachments } }),
  requestLeave: (p) => ({ method: 'POST', url: 'leave', body: { employeeId: p.employeeId, kind: p.kind, from: p.from, to: p.to, half: p.half, reason: p.reason } }),
  cancelLeave: (p, db) => ({ method: 'DELETE', url: `leave/${e(ref(db, 'leaveRequests', p.id))}` }),
  decideLeave: (p, db) => ({ method: 'POST', url: `leave/${e(ref(db, 'leaveRequests', p.id))}/decide`, body: { approve: p.approve, answer: p.answer } }),
  setLeaveQuota: (p) => ({ method: 'PUT', url: 'leave/quota', body: p }),
  saveAttendance: (p) => ({ method: 'PUT', url: 'attendance/register', body: { date: p.date, rows: p.rows.map((r) => ({ employeeId: r.employeeId, status: r.status, work: r.work, output: r.output, note: r.note, hours: r.hours })) } }),
  checkIn: (p) => ({ method: 'POST', url: 'attendance/check', body: { op: 'in', tz: new Date().getTimezoneOffset(), lat: p.lat, lng: p.lng } }),
  checkOut: (p) => ({ method: 'POST', url: 'attendance/check', body: { op: 'out', tz: new Date().getTimezoneOffset(), work: p.work, output: p.output } }),
  editWorkDay: (p) => ({ method: 'PUT', url: 'attendance/day', body: omit(p, 'by') }),
  payPayroll: (p) => ({ method: 'POST', url: 'payroll', body: p }),

  // ---------------------------------------------------------------- money
  setOpeningBalances: (p) => ({ method: 'PUT', url: 'cashbook/opening', body: p }),
  addTransfer: (p) => ({ method: 'POST', url: 'account-transfers', body: p }),
  removeTransfer: (id) => ({ method: 'DELETE', url: `account-transfers/${e(id)}` }),
  setCountry: (p) => ({ method: 'PUT', url: 'tax/country', body: { country: p.country, currency: p.currency, note: p.note, replaceRates: p.replaceRates } }),
  saveTaxSettings: (p) => ({ method: 'PUT', url: 'tax/settings', body: p }),
  saveTaxRate: (p) => (p.rate.id
    ? { method: 'PUT', url: `tax/rates/${e(p.rate.id)}`, body: { rate: omit(p.rate, 'id'), note: p.note, effective: p.effective } }
    : { method: 'POST', url: 'tax/rates', body: { rate: p.rate, note: p.note, effective: p.effective } }),
  addChangeNote: (p) => ({ method: 'POST', url: 'change-notes', body: omit(p, 'by') }),
  removeChangeNote: (id) => ({ method: 'DELETE', url: `change-notes/${e(id)}` }),
  payTax: (p) => ({ method: 'POST', url: 'tax/payments', body: p }),
  removeTaxPayment: (id) => ({ method: 'DELETE', url: `tax/payments/${e(id)}` }),
  attach: (p, db) => ({ method: 'POST', url: 'attachments/attach', body: { target: p.target, id: ref(db, attachCollection[p.target], p.id), file: p.file.id } }),
  detach: (p, db) => ({ method: 'POST', url: 'attachments/detach', body: { target: p.target, id: ref(db, attachCollection[p.target], p.id), file: p.fileId } }),
  saveAsset: (p, db) => (has(db, 'assets', p.id)
    ? { method: 'PUT', url: `fixed-assets/${e(ref(db, 'assets', p.id))}`, body: omit(p, 'id') }
    : { method: 'POST', url: 'fixed-assets', body: omit(p, 'id') }),
  removeAsset: (id, db) => ({ method: 'DELETE', url: `fixed-assets/${e(ref(db, 'assets', id))}` }),
  runDepreciation: (p) => ({ method: 'POST', url: 'fixed-assets/depreciation', body: { month: p.month } }),
  undoDepreciation: (p) => ({ method: 'POST', url: 'fixed-assets/depreciation/undo', body: { month: p.month, assetId: p.assetId } }),
  disposeAsset: (p, db) => ({ method: 'POST', url: `fixed-assets/${e(ref(db, 'assets', p.id))}/dispose`, body: omit(p, 'id') }),
  undoDisposal: (id, db) => ({ method: 'POST', url: `fixed-assets/${e(ref(db, 'assets', id))}/undo-dispose` }),
  saveInvestor: (p, db) => {
    const body = omit(p.investor, 'id')
    if (has(db, 'investors', p.investor.id)) return { method: 'PUT', url: `investors/${e(ref(db, 'investors', p.investor.id))}`, body }
    // the first money in comes as its own entry once the server has made the investor (see BooksBridge)
    return { method: 'POST', url: 'investors', body: { ...body, ...(p.capital ? { capital: p.capital, method: p.method, date: p.date } : {}) } }
  },
  investorMoney: (p) => ({ method: 'POST', url: 'investor-money', body: p }),
  removeInvestorTxn: (id) => ({ method: 'DELETE', url: `investor-money/${e(id)}` }),
  setInvestorStatus: (p, db) => ({ method: 'POST', url: `investors/${e(ref(db, 'investors', p.id))}/status`, body: { status: p.status } }),
  distributeProfit: (p) => ({ method: 'POST', url: 'profit-distributions', body: { date: p.date, amount: p.amount, period: p.period, note: p.note } }),
  undoDistribution: (id) => ({ method: 'DELETE', url: `profit-distributions/${e(id)}` }),
}

/** Which books collection holds the payment an attachment belongs to. */
const attachCollection: Record<string, keyof Db> = {
  collection: 'collections', supplierPayment: 'supplierPayments', factoryPayment: 'factoryOrders', expense: 'expenses', advance: 'advances',
  investorTxn: 'investorTxns', transfer: 'transfers', taxPayment: 'taxPayments', expenseEntry: 'expenseEntries',
}

/** The calls for one action, or why it cannot be sent. */
export function command<K extends ActionName>(name: K, payload: ActionPayload<K>, db: Db): Req[] | string {
  const make = commands[name] as Cmd<K> | undefined
  if (!make) return `“${name}” is not available on the server yet.`
  const r = make(payload, db)
  return Array.isArray(r) ? r : [r]
}
