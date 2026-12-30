import { invoiceTracking, isWarehouseInvoice, shipmentHistory } from '../shared/domain/calc/invoiceTracking'
import assert from 'node:assert/strict'
import { applyAction, awaitingWarehouse, pendingDeliveries, qtyAt, reservedQty, type Db, type Dealer, type Invoice } from '../shared/domain'
import { invoiceFields, matchesInvoice, matchPattern } from '../src/features/sales/invoiceSearch'

const date = '2026-12-01'
const inv = { id: 'INV-12', status: 'final', date, stockOnDelivery: true, warehouseId: null, dealerId: 'dealer',
  lines: [{ productId: 'soap', qty: 5, price: 10 }] } as Invoice
const dealer = { name: 'Rahman Store', owner: 'Amin Ahmed', phone: '+880 1712-345678' } as Dealer
const fields = invoiceFields(inv, dealer)
for (const term of ['rahman', 'AMIN', '01712345678', '1712-345', 'INV-12', date]) assert.ok(matchesInvoice(fields, term), term)
assert.equal(matchesInvoice(fields, 'unrelated'), false)
assert.deepEqual(matchPattern('^01712|ahmed$', [fields, ['different']]), [0])
assert.throws(() => matchPattern('[', [fields]))
const invoiceId = inv.id
const lines = [{ productId: 'soap', qty: 2 }]
let db = { seq: { id: 0, ts: 0 }, invoices: [inv], warehouses: [{ id: 'main', main: true }, { id: 'east' }],
  products: [{ id: 'soap', name: 'Soap', stock: 10 }], purchases: [], factoryOrders: [], imports: [],
  stockTransfers: [{ from: 'main', to: 'east', lines }] } as unknown as Db
const send = (siteId: string) => applyAction(db, 'sendInvoiceToWarehouse', { invoiceId, siteId, date })
const dispatch = (qty: number, subInvoiceId?: string) => applyAction(db, 'recordDelivery', { invoiceId, date,
  lines: [{ productId: 'soap', qty }], via: 'own', subInvoiceId, receivedBy: '', note: '' })
assert.equal(awaitingWarehouse(db).length, 1)
assert.equal(pendingDeliveries(db).length, 0)
assert.equal(reservedQty(db, 'soap'), 5)
assert.throws(() => dispatch(5), /warehouse/)
assert.throws(() => applyAction(db, 'planSubInvoice', { invoiceId, date, lines }), /warehouse/)
assert.throws(() => send('missing'))
db = send('east')
assert.throws(() => send('main'), /already/)
assert.equal(pendingDeliveries(db).length, 1)
assert.equal(awaitingWarehouse(db).length, 0)
assert.equal(reservedQty(db, 'soap'), 5)
assert.throws(() => dispatch(5), /enough/)
assert.throws(() => dispatch(2), /sub-invoice/)
db = applyAction(db, 'planSubInvoice', { invoiceId, date, lines })
assert.throws(() => dispatch(2, 'SI-1'), /approval/)
db = applyAction(db, 'reviewSubInvoice', { invoiceId, id: 'SI-1', date, decision: 'approved' })
db = dispatch(2, 'SI-1')
assert.equal(qtyAt(db, 'east', 'soap'), 0)
assert.equal(qtyAt(db, 'main', 'soap'), 8)
assert.equal(db.deliveries![0].siteId, 'east')
db = applyAction(db, 'undoDelivery', db.deliveries![0].id)
assert.equal(qtyAt(db, 'east', 'soap'), 2)
assert.equal(qtyAt(db, 'main', 'soap'), 8)

const linked = db.invoices[0]
const tracked = invoiceTracking(db)[0]
assert.equal(tracked.status, 'Approved (1)')
assert.equal(tracked.remaining, 5)
assert.equal(isWarehouseInvoice(linked), true)
assert.equal(isWarehouseInvoice(inv), false)
const sentAgain = dispatch(2, 'SI-1')
const row = invoiceTracking(sentAgain)[0]
assert.equal(row.progress, 'Part delivered')
assert.equal(row.remaining, 3)
assert.equal(row.status, '')
assert.ok(row.references.includes('SI-1'))
const events = shipmentHistory(sentAgain, linked, sentAgain.subInvoices!, sentAgain.deliveries!)
assert.ok(events.some(e => e.text.includes('SI-1 · Approved')))
assert.ok(events.some(e => e.text.includes('Dispatched')))
