import { canReviewSubInvoices } from '../shared/domain/permissions'
import assert from 'node:assert/strict'
import { shipmentValues } from '../src/features/deliveries/shipmentValues'
import { invoiceDelivery } from '../shared/domain/calc/delivery'
import type { Db, Invoice } from '../shared/domain/types'
import { actions } from '../shared/domain/actions'
import { subInvoiceNumber } from '../src/features/deliveries/shipmentValues'
import { dealerLedger, invoiceDue } from '../shared/domain/calc/dealers'

const soap = { productId: 's', qty: 10, price: 5 }
const towels = { productId: 't', qty: 5, price: 20 }
const inv = { id: 'A', date: '2026-01-01', status: 'final', stockOnDelivery: true, lines: [soap, towels] } as Invoice
const first = { invoiceId: 'A', lines: [{ productId: 's', qty: 4 }] }
const second = { invoiceId: 'A', lines: [{ productId: 's', qty: 6 }, towels] }
const progress = (...deliveries: typeof first[]) => invoiceDelivery({ deliveries, products: [] } as unknown as Db, inv)
assert.equal(progress(first).remainingUnits, 11)
assert.equal(progress(first, second).status, 'delivered')
assert.equal(shipmentValues(inv, first).total, 20)
assert.equal(shipmentValues(inv, second).total, 130)
const free = { ...soap, free: 'replacement' as const }
assert.equal(shipmentValues({ lines: [free] }, first).total, 0)
assert.equal(shipmentValues({ lines: [soap, free] }, first).total, null)


const db = { seq: { id: 0, ts: 0 }, invoices: [inv], products: [{ id: 's', stock: 10 }, { id: 't', stock: 5 }] } as unknown as Db
const dispatch = (lines: typeof first.lines) => actions.recordDelivery(db, { invoiceId: inv.id, lines, via: 'own', receivedBy: '', note: '', date: inv.date })
dispatch(first.lines)
assert.throws(() => dispatch([...first.lines, ...first.lines]))
assert.throws(() => dispatch([soap]))
dispatch(second.lines)
const children = db.deliveries!
assert.deepEqual(children.map(subInvoiceNumber), ['A/DL-1', 'A/DL-2'])
assert.equal(db.invoices.length, 1)
assert.deepEqual(db.products.map(p => p.stock), [0, 0])
actions.undoDelivery(db, children[0].id)
assert.equal(subInvoiceNumber(db.deliveries![0]), 'A/DL-2')
assert.equal(invoiceDelivery(db, inv).remainingUnits, 4)

const books = { ...db, seq: { id: 0, ts: 0 }, deliveries: [], products: [{ id: 's', stock: 10 }, { id: 't', stock: 5 }] } as unknown as Db
const plan = (lines: typeof first.lines) => actions.planSubInvoice(books, { invoiceId: inv.id, date: inv.date, lines })
plan(first.lines)
plan(second.lines)
assert.throws(() => plan(first.lines))
assert.deepEqual(books.products.map(p => p.stock), [10, 5])
const ship = (subInvoiceId: string, lines: typeof first.lines) => actions.recordDelivery(books, { invoiceId: inv.id, subInvoiceId, lines, via: 'own', receivedBy: '', note: '', date: inv.date })
assert.throws(() => ship('SI-2', second.lines), /approval/)
const approve = (id: string) => actions.reviewSubInvoice(books, { invoiceId: inv.id, id, decision: 'approved', date: inv.date })
approve('SI-2')
assert.throws(() => approve('SI-2'))
assert.throws(() => ship('SI-1', first.lines), /approval/)
approve('SI-1')
assert.throws(() => ship('SI-2', first.lines))
ship('SI-2', second.lines)
assert.throws(() => ship('SI-2', second.lines))
assert.deepEqual(books.products.map(p => p.stock), [4, 0])
ship('SI-1', first.lines)
assert.deepEqual(books.deliveries!.map(subInvoiceNumber), ['A/SI-2', 'A/SI-1'])
actions.undoDelivery(books, books.deliveries![0].id)
ship('SI-2', second.lines)
assert.deepEqual(books.products.map(p => p.stock), [0, 0])
actions.undoDelivery(books, books.deliveries![0].id)
actions.cancelSubInvoice(books, { invoiceId: inv.id, id: 'SI-1' })
assert.throws(() => plan(first.lines), /before the first dispatch/)
actions.undoDelivery(books, books.deliveries![0].id)
plan(first.lines)

const billed = { ...inv, dealerId: 'dealer', received: 10, discount: 0 }
const ledgerBooks = { ...books, dealers: [{ id: 'dealer', opening: 0 }], invoices: [billed], collections: [] } as unknown as Db
const payment = { invoiceId: inv.id, dealerId: 'dealer', date: inv.date, method: 'Cash', collectedBy: '' }
actions.collect(ledgerBooks, { ...payment, amount: 40 })
assert.equal(invoiceDue(ledgerBooks, billed), 100)
const creditedBooks = { ...ledgerBooks, returns: [{ ...payment, credit: 20, ts: 100 }] } as unknown as Db
assert.equal(invoiceDue(creditedBooks, billed), 80)
assert.equal(dealerLedger(creditedBooks, 'dealer').debts[0].credited, 20)
const paidBooks = { ...creditedBooks, collections: [...creditedBooks.collections] }
actions.collect(paidBooks, { ...payment, amount: 80 })
assert.equal(invoiceDue(paidBooks, billed), 0)

const referenced = { ...ledgerBooks, collections: [], seq: { id: 0, ts: 0 } } as Db
const attachments = ['front', 'back'].map(id => ({ id, name: id + '.jpg', type: 'image/jpeg', size: 3400 }))
actions.collect(referenced, { ...payment, method: 'bKash', transactionRef: '  0012ABC  ', amount: 20, attachments })
assert.throws(() => actions.collect(referenced, { ...payment, method: 'bKash', transactionRef: '0012abc', amount: 20 }), /already recorded/)
const allocation = dealerLedger(referenced, 'dealer').debts[0].allocations[0]
assert.equal(allocation.payment.transactionRef, '0012ABC')
assert.deepEqual(allocation.payment.attachments, attachments)
assert.equal(allocation.amount, 20)
assert.equal(invoiceDue(referenced, billed), 120)
const split = { ...referenced, collections: [], invoices: [billed, { ...billed, id: 'B', date: '2026-01-02' }] } as Db
actions.collect(split, { ...payment, invoiceId: '', amount: 160 })
assert.deepEqual(dealerLedger(split, 'dealer').debts.map(d => d.allocations[0].amount), [140, 20])

assert.equal(canReviewSubInvoices({ isSuperadmin: true, isAdmin: false }), true)
assert.equal(canReviewSubInvoices({ isSuperadmin: false, isAdmin: true, grants: ['records.edit'] }), false)
assert.equal(canReviewSubInvoices({ isSuperadmin: false, isAdmin: true, grants: ['subInvoices.approve'] }), true)
assert.equal(canReviewSubInvoices({ isSuperadmin: false, isAdmin: false, grants: ['subInvoices.approve'] }), false)
const remainingPlan = books.subInvoices!.at(-1)!
const decline = (reason: string) => actions.reviewSubInvoice(books, { invoiceId: inv.id, id: remainingPlan.id, decision: 'declined', date: inv.date, reason })
assert.throws(() => decline(''))
decline('Verify quantities')
assert.equal(remainingPlan.decisionNote, 'Verify quantities')
assert.throws(() => ship(remainingPlan.id, first.lines), /approval/)
assert.throws(() => approve(remainingPlan.id))
assert.deepEqual(books.products.map(p => p.stock), [10, 5])
