/** Dealers, collections, bills (with estimates), deliveries and the rest of a bill closed. */
import { useMemo, useState } from 'react'
import {
  useCollectionsCollectMutation, useDealersCreateMutation, useDealersUpdateMutation, useDeliveriesRecordMutation, useInvoicesCloseMutation,
  useInvoicesCreateMutation, useQuotesCreateQuoteMutation,
} from '@/core/backend/endpoints/more.api'
import { useGetProductsQuery } from '@/core/backend/endpoints/products.api'
import { useGetDealersQuery } from '@/core/backend/endpoints/sales.api'
import type { Dealer, PendingDelivery } from '@/core/backend/business.types'
import { tk } from '@shared/domain/format'
import { Button, Field, FormSheet, Segmented, useForm, useToast } from '@/ui'
import { DealerPicker, EmployeePicker, MethodPicker } from './pickers'
import { num, opt, save, today } from './save'

export function DealerSheet({ dealer }: { dealer?: Dealer }) {
  const toast = useToast()
  const [create] = useDealersCreateMutation()
  const [update] = useDealersUpdateMutation()
  const d = dealer
  const [v, set, bind, numBind] = useForm({
    name: d?.name ?? '', owner: d?.owner ?? '', phone: d?.phone ?? '', area: d?.area ?? '', address: d?.address ?? '', opening: d ? String(d.opening) : '',
    terms: (d?.terms ?? 'credit') as 'credit' | 'cod', creditLimit: d?.creditLimit ? String(d.creditLimit) : '', days: d ? String(d.days) : '30',
    salesId: d?.salesId ?? '', courier: d?.courier ?? false,
  })
  const submit = async () => {
    if (!v.name.trim()) return 'Enter the shop or business name.'
    const body = {
      name: v.name.trim(), owner: v.owner.trim(), phone: v.phone.trim(), area: v.area.trim(), address: v.address.trim(), opening: num(v.opening) ?? 0,
      terms: v.terms, creditLimit: v.terms === 'credit' ? num(v.creditLimit) ?? 0 : 0, days: v.terms === 'credit' ? num(v.days) ?? 0 : 0,
      salesId: v.salesId || null, courier: v.courier,
    }
    return d ? save(update({ id: d.id, body }), () => toast('Dealer saved')) : save(create({ body }), () => toast(`${body.name} added`))
  }
  return (
    <FormSheet crumb="Dealers" title={d ? `Edit ${d.name}` : 'New dealer'} submit="Save dealer" onSubmit={submit}>
      <div className="form-grid">
        <Field label="Shop or business name" wide><input {...bind('name')} placeholder="e.g. Rahman Traders" required /></Field>
        <Field label="Owner name"><input {...bind('owner')} placeholder="Full name" /></Field>
        <Field label="Phone"><input {...bind('phone')} inputMode="tel" placeholder="01XXX-XXXXXX" /></Field>
        <Field label="Area"><input {...bind('area')} placeholder="Market or thana" /></Field>
        <Field label="Opening due (Tk)"><input {...numBind('opening')} placeholder="Amount already owed" /></Field>
        <Field label="Address" wide><input {...bind('address')} placeholder="Shop address" /></Field>
        <Field label="Payment terms" wide>
          <Segmented label="Payment terms" value={v.terms} onChange={(x) => set('terms', x)} options={[{ value: 'cod', label: 'Cash on delivery only' }, { value: 'credit', label: 'Credit allowed' }]} />
        </Field>
        {v.terms === 'credit' && <>
          <Field label="Credit limit (Tk)"><input {...numBind('creditLimit')} placeholder="1,00,000" /></Field>
          <Field label="Credit days"><input {...numBind('days')} placeholder="30" /></Field>
        </>}
        <Field label="Assigned sales employee"><EmployeePicker value={v.salesId} onChange={(x) => set('salesId', x)} empty="Office sale (no one assigned)" /></Field>
        <label className="check" style={{ gridColumn: '1 / -1' }}>
          <input type="checkbox" checked={v.courier} onChange={(e) => set('courier', e.target.checked)} /> Deliver by courier (parcels can be booked for this dealer by themselves)
        </label>
      </div>
    </FormSheet>
  )
}

/** Money from a dealer: against one bill, or the oldest first. */
export function CollectSheet({ dealerId = '' }: { dealerId?: string }) {
  const toast = useToast()
  const [collect] = useCollectionsCollectMutation()
  const [v, set, bind, numBind] = useForm({ dealerId, amount: '', method: 'Cash', date: today(), collectedById: '' })
  const submit = async () => {
    if (!v.dealerId) return 'Choose the dealer.'
    const a = num(v.amount)
    if (!a || a <= 0) return 'Enter the amount received.'
    return save(collect({ body: { dealerId: v.dealerId, amount: a, method: v.method, date: v.date, collectedById: v.collectedById || undefined } }), () => toast(`${tk(a)} collected`))
  }
  return (
    <FormSheet crumb="Dealers" title="Collect payment" note="Pays the oldest bills first. Saved in the cashbook." submit="Save payment" onSubmit={submit}>
      <div className="form-grid">
        <Field label="Dealer"><DealerPicker value={v.dealerId} onChange={(x) => set('dealerId', x)} required /></Field>
        <Field label="Amount (Tk)"><input {...numBind('amount')} required /></Field>
        <Field label="Received by"><MethodPicker value={v.method} onChange={(x) => set('method', x)} /></Field>
        <Field label="Date"><input type="date" {...bind('date')} max={today()} /></Field>
        <Field label="Collected by"><EmployeePicker value={v.collectedById} onChange={(x) => set('collectedById', x)} empty="Office" /></Field>
      </div>
    </FormSheet>
  )
}

type Line = { productId: string; qty: string; price: string }

/**
 * Make a bill (or save a draft or an estimate): dealer, goods, discount, money received now.
 * The server numbers it, checks stock and the credit limit, and moves stock on delivery.
 */
export function InvoiceSheet() {
  const toast = useToast()
  const products = useGetProductsQuery({ kind: 'finished', size: 200 })
  const dealers = useGetDealersQuery({ size: 200, withDue: true })
  const [create] = useInvoicesCreateMutation()
  const [quote] = useQuotesCreateQuoteMutation()
  const [as, setAs] = useState<'final' | 'draft' | 'estimate'>('final')
  const [lines, setLines] = useState<Line[]>([{ productId: '', qty: '', price: '' }])
  const [v, set, bind, numBind] = useForm({ dealerId: '', soldById: '', date: today(), terms: 'credit' as 'credit' | 'cod', discount: '', received: '', method: 'Cash', deliverNow: false, validUntil: '', note: '' })
  const dealer = dealers.data?.items.find((x) => x.id === v.dealerId)
  const byId = useMemo(() => new Map((products.data?.items ?? []).map((p) => [p.id, p])), [products.data])
  const subtotal = lines.reduce((a, l) => a + (num(l.qty) ?? 0) * (num(l.price) ?? 0), 0)
  const total = Math.max(0, subtotal - (num(v.discount) ?? 0))
  const due = total - (num(v.received) ?? 0)
  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => {
    if (j !== i) return l
    const next = { ...l, ...patch }
    // picking a product fills its dealer price
    if (patch.productId && !l.price) next.price = String(byId.get(patch.productId)?.price ?? '')
    return next
  }))

  const pickDealer = (id: string) => {
    set('dealerId', id)
    const d = dealers.data?.items.find((x) => x.id === id)
    if (d) { set('terms', d.terms); if (d.salesId) set('soldById', d.salesId) }
  }

  const submit = async () => {
    if (!v.dealerId) return 'Choose the dealer.'
    const ls = lines.filter((l) => l.productId).map((l) => ({ productId: l.productId, qty: num(l.qty) ?? 0, price: num(l.price) ?? 0 }))
    if (!ls.length) return 'Add at least one product.'
    if (ls.some((l) => l.qty <= 0)) return 'Every product needs a quantity.'
    if (as === 'estimate') {
      return save(quote({ body: { dealerId: v.dealerId, date: v.date, soldById: v.soldById || undefined, terms: v.terms, discount: num(v.discount) ?? 0, validUntil: opt(v.validUntil), note: opt(v.note), lines: ls } }), () => toast('Estimate saved'))
    }
    return save(create({ body: {
      dealerId: v.dealerId, date: v.date, soldById: v.soldById || undefined, terms: v.terms, discount: num(v.discount) ?? 0,
      received: num(v.received) ?? 0, method: v.method, lines: ls, final: as === 'final', deliverNow: as === 'final' && v.deliverNow,
    } }), () => toast(as === 'final' ? 'Bill made' : 'Draft saved'))
  }

  return (
    <FormSheet crumb="Sell to dealer" title={as === 'estimate' ? 'New estimate' : 'New bill'} submit={as === 'final' ? 'Save bill' : as === 'draft' ? 'Save draft' : 'Save estimate'} onSubmit={submit} wide>
      <Segmented label="Save as" value={as} onChange={setAs} options={[{ value: 'final', label: 'Final bill' }, { value: 'draft', label: 'Draft' }, { value: 'estimate', label: 'Estimate' }]} />
      <div className="form-grid" style={{ marginTop: 14 }}>
        <Field label="Dealer"><DealerPicker value={v.dealerId} onChange={pickDealer} required /></Field>
        <Field label="Sold by"><EmployeePicker value={v.soldById} onChange={(x) => set('soldById', x)} empty="Office sale" /></Field>
        <Field label={as === 'estimate' ? 'Estimate date' : 'Invoice date'}><input type="date" {...bind('date')} max={today()} /></Field>
        <Field label="Payment type">
          <Segmented label="Payment type" value={v.terms} onChange={(x) => set('terms', x)} options={[{ value: 'cod', label: 'Cash on delivery' }, { value: 'credit', label: 'Credit' }]} />
        </Field>
        <div className="wide" style={{ gridColumn: '1 / -1' }}>
          <table className="lines-table">
            <thead><tr><th>Product</th><th>Quantity</th><th>Dealer price</th><th className="num">Amount</th><th /></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td>
                    <select className="in" value={l.productId} onChange={(e) => setLine(i, { productId: e.target.value })} aria-label="Product">
                      <option value="">Choose a product</option>
                      {products.data?.items.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.stock} {p.unit} in stock</option>)}
                    </select>
                  </td>
                  <td><input className="in" inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} aria-label="Quantity" placeholder={byId.get(l.productId)?.unit ?? ''} /></td>
                  <td><input className="in" inputMode="decimal" value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} aria-label="Dealer price" /></td>
                  <td className="num">{tk((num(l.qty) ?? 0) * (num(l.price) ?? 0))}</td>
                  <td><Button variant="ghost" icon="trash" aria-label="Remove line" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [{ productId: '', qty: '', price: '' }]))} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <Button variant="secondary" icon="plus" onClick={() => setLines((ls) => [...ls, { productId: '', qty: '', price: '' }])}>Add product</Button>
        </div>
        <Field label="Discount (Tk)"><input {...numBind('discount')} placeholder="0" /></Field>
        {as !== 'estimate' ? <>
          <Field label="Received now (Tk)"><input {...numBind('received')} placeholder="0" /></Field>
          {(num(v.received) ?? 0) > 0 && <Field label="Received by"><MethodPicker value={v.method} onChange={(x) => set('method', x)} /></Field>}
        </> : <>
          <Field label="Estimate valid until"><input type="date" {...bind('validUntil')} min={v.date} /></Field>
          <Field label="Note on the estimate" wide><input {...bind('note')} placeholder="e.g. price includes delivery to Agrabad" /></Field>
        </>}
        {as === 'final' && (
          <label className="check" style={{ gridColumn: '1 / -1' }}>
            <input type="checkbox" checked={v.deliverNow} onChange={(e) => set('deliverNow', e.target.checked)} /> Goods handed over now (counter sale). Otherwise the bill waits in Delivery and stock moves when the goods go.
          </label>
        )}
        <div className="mini-stats" style={{ gridColumn: '1 / -1', marginTop: 0 }}>
          <div><span>Subtotal</span><b>{tk(subtotal)}</b></div>
          <div><span>Total</span><b>{tk(total)}</b></div>
          {as !== 'estimate' && <div><span>Due on this bill</span><b>{tk(due)}</b></div>}
          {dealer && <div><span>Dealer due after this</span><b className={dealer.creditLimit && (dealer.due ?? 0) + due > dealer.creditLimit ? 't-warn' : undefined}>{tk((dealer.due ?? 0) + (as === 'final' ? due : 0))}</b><small>{dealer.creditLimit ? `limit ${tk(dealer.creditLimit)}` : 'no credit limit'}</small></div>}
        </div>
      </div>
    </FormSheet>
  )
}

/** Deliver what is still to go on a bill (all of it or part). */
export function DeliverySheet({ bill }: { bill: PendingDelivery }) {
  const toast = useToast()
  const [record] = useDeliveriesRecordMutation()
  const [qtys, setQtys] = useState<Record<string, string>>(() => Object.fromEntries(bill.lines.map((l) => [l.productId, String(l.toGo)])))
  const [v, , bind] = useForm({ date: today(), via: 'own' as 'own' | 'courier' | 'pickup' | 'hired', receivedBy: '', note: '' })
  const submit = async () => {
    const lines = bill.lines.map((l) => ({ productId: l.productId, qty: num(qtys[l.productId] ?? '') ?? 0 })).filter((l) => l.qty > 0)
    if (!lines.length) return 'Enter what goes out now.'
    const over = bill.lines.find((l) => (num(qtys[l.productId] ?? '') ?? 0) > l.toGo)
    if (over) return `Only ${over.toGo} ${over.unit} of ${over.name} is left on this bill.`
    return save(record({ body: { invoiceId: bill.id, date: v.date, via: v.via, receivedBy: v.receivedBy.trim(), note: v.note.trim(), lines } }), () => toast(`Delivered on ${bill.no ?? 'the bill'}`))
  }
  return (
    <FormSheet crumb={`${bill.no ?? 'Bill'} · ${bill.dealer.name}`} title="Deliver goods" submit="Save delivery" onSubmit={submit}
      note="Stock goes down by what you deliver now. The rest keeps waiting on the bill.">
      <div className="form-grid">
        {bill.lines.map((l) => (
          <Field key={l.productId} label={`${l.name} (${l.toGo} ${l.unit} to go · ${l.stock} in stock)`}>
            <input className="in" inputMode="decimal" value={qtys[l.productId] ?? ''} onChange={(e) => setQtys((q) => ({ ...q, [l.productId]: e.target.value }))} />
          </Field>
        ))}
        <Field label="Date"><input type="date" {...bind('date')} max={today()} /></Field>
        <Field label="Sent by"><select {...bind('via')}><option value="own">Our vehicle</option><option value="hired">Hired vehicle</option><option value="courier">Courier</option><option value="pickup">Dealer picked up</option></select></Field>
        <Field label="Received by"><input {...bind('receivedBy')} placeholder="Name at the shop" /></Field>
        <Field label="Note"><input {...bind('note')} placeholder="Optional" /></Field>
      </div>
    </FormSheet>
  )
}

/** Stop waiting for the rest of a bill: what was not delivered is credited to the dealer. */
export function CloseRemainderSheet({ bill }: { bill: PendingDelivery }) {
  const toast = useToast()
  const [close] = useInvoicesCloseMutation()
  const [v, , bind, numBind] = useForm({ date: today(), credit: '', note: '' })
  const submit = async () => {
    if (!v.note.trim()) return 'Say why the rest will not go, e.g. dealer cancelled.'
    return save(close({ id: bill.id, body: { date: v.date, credit: num(v.credit), note: v.note.trim() } }), () => toast('Rest of the bill closed'))
  }
  return (
    <FormSheet crumb={`${bill.no ?? 'Bill'} · ${bill.dealer.name}`} title="Close the rest of this bill" submit="Close the rest" onSubmit={submit}
      note="Nothing more will be delivered on this bill. Credit what the dealer should not pay for.">
      <div className="form-grid">
        <Field label="Date"><input type="date" {...bind('date')} max={today()} /></Field>
        <Field label="Credit to the dealer (Tk)"><input {...numBind('credit')} placeholder="0" /></Field>
        <Field label="Why" wide><input {...bind('note')} placeholder="e.g. dealer cancelled the rest" required /></Field>
      </div>
    </FormSheet>
  )
}
