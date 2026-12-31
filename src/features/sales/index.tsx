import { useMemo, useState } from 'react'
import { useSession } from '@/core/backend'
import { nextInvoiceNumber, invoiceNumberError, actorName, awaitingWarehouse, canReviewSubInvoices, addDays, availableQty, invTaxLines, invSubtotal, moneySymbol, taxSettings, byId, dealerLedger, fdate, fmt, invTotal, num, reservedQty, tk, todayISO, type Db, type DealerTerms, type Invoice, type InvoiceData, type InvoiceLine, type OfficeCost, type OfficeCostKind, type SalesQuote, FREE_LINE, salesCostHeads, officeCostHead, officeCostWhat, OFFICE_COST_HEAD } from '@shared/domain'
import type { FeatureRouteProps } from '@/app/features'
import { PageHead } from '@/components/PageHead'
import { ScanBox } from '@/components/barcode/ScanBox'
import { useBooks } from '@/core/store/context'
import { Button, Card, cls, DataTable, Field, Icon, Pill, Segmented, useConfirm, usePrint, useSheets, useToast } from '@/ui'
import { go } from '@/core/router'
import { InvoiceCopies, InvoiceDoc } from './InvoiceDoc'
import type { InvoiceCopy } from './invoiceCopy'
import { InvoiceStatus } from './InvoiceStatus'
import { RecentInvoices } from './RecentInvoices'
import { InvoiceLineSheet } from './sheets/InvoiceLineSheet'
import { FreeLineSheet } from './sheets/FreeLineSheet'
import { useMessaging, vars } from '@/features/messages/useMessaging'
import { QUOTE_TEXT, QUOTE_TONE } from './quoteStatus'
import { QuoteSheet } from './sheets/QuoteSheet'
import { ViewInvoiceSheet } from './sheets/ViewInvoiceSheet'

interface CostDraft {
  /** the cost's name, written in (suggested from the sales-cost heads); it becomes the expense head */
  name: string
  /** what it was, e.g. "truck to Agrabad" */
  label: string
  amount: string
  method: string
}
/** A written name becomes a built-in kind when it is one of their names, otherwise an "other" cost under that head. */
const costOf = (name: string): Pick<OfficeCost, 'kind' | 'head'> => {
  const n = name.trim()
  const kind = (Object.keys(OFFICE_COST_HEAD) as OfficeCostKind[]).find((k) => k !== 'other' && OFFICE_COST_HEAD[k].toLowerCase() === n.toLowerCase())
  return kind ? { kind } : n ? { kind: 'other', head: n } : { kind: 'other' }
}
/** full: paid in full now · part: an advance or part payment now · later: nothing now (COD: on delivery; credit: on account) */
type PayNow = 'full' | 'part' | 'later'
const PAY_METHODS = ['Cash', 'Bank', 'bKash', 'Nagad', 'Rocket']
const payOf = (inv: Pick<Invoice, 'received'> & { total: number }): PayNow => (inv.received <= 0 ? 'later' : inv.received >= inv.total - 0.005 ? 'full' : 'part')
const COST_METHODS = ['Cash', 'Bank', 'bKash', 'Nagad', 'Rocket', 'Courier deduction']

interface LineDraft {
  productId: string
  qty: string
  price: string
  /** money off this line: an amount, or a percent such as "5%" */
  discount: string
  /** given free: a replacement for returned or damaged goods, or a gift item */
  free?: InvoiceLine['free']
  returnId?: string
}
/** The line discount in money: "5%" is 5 % of quantity × price. */
const lineOff = (l: LineDraft) => {
  const t = l.discount.trim()
  const gross = num(l.qty) * num(l.price)
  return Math.round((t.endsWith('%') ? (gross * num(t.slice(0, -1))) / 100 : num(t)) * 100) / 100
}
const toDraft = (l: InvoiceLine): LineDraft => ({ productId: l.productId, qty: String(l.qty), price: String(l.price), discount: l.discount ? String(l.discount) : '', free: l.free, returnId: l.returnId })
interface Draft {
  invoiceNo?: string
  draftId: string
  dealerId: string
  soldBy: string
  date: string
  terms: DealerTerms
  lines: LineDraft[]
  discount: string
  received: string
  method: string
  /** what the dealer pays now, out of the total: all of it, an advance or part, or nothing yet */
  pay: PayNow
  /** Billing or editing this dealer estimate. */
  quoteId?: string
  validUntil?: string
  note?: string
  /** Tax rates ticked for this bill, and whether the prices already include them. */
  taxIds: string[]
  taxInclusive: boolean
  /** company-borne costs of the sale – office copy only */
  costs: CostDraft[]
  officeNote: string
  /** the bill being changed is waiting for approval or was declined */
  status?: Invoice['status']
  declined?: string
}

/** The company's default sales taxes for a new bill. */
const defaultTaxes = (db: Db) => {
  const t = db.company.tax
  const live = new Set((db.taxRates || []).filter((r) => r.active && r.appliesTo !== 'purchases').map((r) => r.id))
  return { taxIds: (t?.salesDefault || []).filter((id) => live.has(id)), taxInclusive: !!t?.pricesIncludeTax }
}

const blank = (db: Db, dealerId?: string): Draft => {
  const d = byId(db.dealers, dealerId) || db.dealers[0]
  return { ...defaultTaxes(db), draftId: '', dealerId: d?.id || '', soldBy: d?.salesId || '', date: todayISO(), terms: d?.terms === 'cod' ? 'cod' : 'credit', lines: [], discount: '', received: '', method: 'Cash', pay: 'later', costs: [], officeNote: '' }
}
const fromInvoice = (inv: Invoice): Draft => ({
  taxIds: (inv.taxes || []).map((t) => t.rateId || '').filter(Boolean), taxInclusive: !!inv.taxes?.some((t) => t.inclusive),
  invoiceNo: inv.invoiceNo, draftId: inv.id, dealerId: inv.dealerId, soldBy: inv.soldBy, date: inv.date, terms: inv.terms, method: inv.method || 'Cash',
  lines: inv.lines.map(toDraft),
  discount: String(inv.discount || ''), received: String(inv.received || ''), pay: payOf({ received: inv.received, total: invTotal(inv) }),
  costs: (inv.officeCosts ?? []).map((c) => ({ name: officeCostHead(c), label: officeCostWhat(c), amount: String(c.amount), method: c.method })), officeNote: inv.officeNote ?? '',
  status: inv.status, declined: inv.status === 'declined' ? inv.approval?.note : undefined,
})

const fromQuote = (db: Db, q: SalesQuote): Draft => ({
  ...defaultTaxes(db),
  draftId: '', dealerId: q.dealerId, soldBy: q.soldBy, date: todayISO(), terms: q.terms, method: 'Cash', quoteId: q.id, validUntil: q.validUntil, note: q.note,
  lines: q.lines.map(toDraft), discount: String(q.discount || ''), received: '', pay: 'later',
  costs: [], officeNote: '',
})

/**
 * #/sell, #/sell/new/<dealer id> to start an invoice for one dealer, #/sell/quote/<estimate id> to bill
 * an estimate, #/sell/edit/<bill id> to change a bill that is not final yet (draft, waiting, declined).
 * Admins make bills final ("Approve and print"); everyone else sends them for approval.
 */
export default function SellPage({ params }: FeatureRouteProps) {
  const { db, act, saveNow, savedId, syncStatus } = useBooks()
  const [saving, setSaving] = useState(false)
  const { records, isAdmin, isSuperadmin } = useSession()
  const approver = isAdmin || isSuperadmin
  const sheets = useSheets()
  const toast = useToast()
  const confirm = useConfirm()
  const print = usePrint()
  const msg = useMessaging()
  const [f, setF] = useState<Draft>(() => {
    const editing = params[0] === 'edit' ? byId(db.invoices, params[1]) : undefined
    if (editing && editing.status !== 'final') return fromInvoice(editing)
    const q = params[0] === 'quote' ? byId(db.quotes || [], params[1]) : undefined
    return q && q.status !== 'invoiced' ? fromQuote(db, q) : blank(db, params[0] === 'new' ? params[1] : undefined)
  })
  const [deliverNow, setDeliverNow] = useState(false)
  const [err, setErr] = useState('')
  const set = (patch: Partial<Draft>) => {
    setF((s) => ({ ...s, ...patch }))
    setErr('')
  }

  const dealer = byId(db.dealers, f.dealerId)
  const led = dealer ? dealerLedger(db, dealer.id) : null
  const data: InvoiceData = {
    invoiceNo: f.invoiceNo?.trim() || undefined,
    dealerId: f.dealerId, soldBy: f.soldBy, date: f.date, terms: f.terms, method: f.method,
    discount: num(f.discount),
    received: 0,
    lines: f.lines.map((l): InvoiceLine => {
      const line: InvoiceLine = { productId: l.productId, qty: num(l.qty), price: l.free ? 0 : num(l.price) }
      if (!l.free && lineOff(l) > 0) line.discount = lineOff(l)
      if (l.free) line.free = l.free
      if (l.free === 'replacement' && l.returnId) line.returnId = l.returnId
      return line
    }),
    taxes: f.taxIds.map((id) => byId(db.taxRates || [], id)).filter((r) => !!r).map((r) => ({ rateId: r.id, name: r.name, kind: r.kind, rate: r.rate, inclusive: f.taxInclusive })),
  }
  if (!data.taxes?.length) delete data.taxes
  const officeCosts: OfficeCost[] = f.costs.filter((c) => num(c.amount) > 0).map((c) => {
    const out: OfficeCost = { ...costOf(c.name), amount: num(c.amount), method: c.method }
    if (c.label.trim()) out.label = c.label.trim()
    return out
  })
  const costHeads = salesCostHeads(db)
  if (officeCosts.length) data.officeCosts = officeCosts
  if (f.officeNote.trim()) data.officeNote = f.officeNote.trim()
  const officeTotal = officeCosts.reduce((s, c) => s + c.amount, 0)
  const [previewCopy, setPreviewCopy] = useState<InvoiceCopy>('customer')
  const setCost = (i: number, patch: Partial<CostDraft>) => set({ costs: f.costs.map((c, j) => (j === i ? { ...c, ...patch } : c)) })
  const subtotal = invSubtotal(data)
  const taxLines = invTaxLines(data)
  const total = invTotal(data)
  const salesRates = (db.taxRates || []).filter((r) => r.active && r.appliesTo !== 'purchases')
  // COD is not paid when the bill is made: what is not paid now stays due until it is collected on delivery
  data.received = f.pay === 'full' ? total : f.pay === 'part' ? num(f.received) : 0
  const due = total - data.received
  const after = (led?.due || 0) + due
  const overLimit = f.terms === 'credit' && !!dealer && after > dealer.limit
  const automatic = useMemo(() => nextInvoiceNumber(db, f.draftId).number, [db, f.draftId])
  const nextId = data.invoiceNo || automatic
  const preview = { ...data, id: nextId, status: 'final' as const }

  const pickDealer = (id: string) => {
    const d = byId(db.dealers, id)
    set({ dealerId: id, soldBy: d?.salesId || '', terms: d?.terms === 'cod' ? 'cod' : f.terms })
  }
  const setLine = (i: number, patch: Partial<LineDraft>) => set({ lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) })

  const check = (final: boolean): string => {
    if (!dealer) return 'Choose a dealer first. You can add one under Dealers.'
    if (!data.lines.length) return 'Add at least one product.'
    const wanted = new Map<string, number>()
    for (const l of data.lines) wanted.set(l.productId, (wanted.get(l.productId) || 0) + l.qty)
    for (const l of data.lines) {
      const p = byId(db.products, l.productId)
      if (!p) return 'One of the products no longer exists. Remove it from the invoice.'
      if (l.free ? l.qty <= 0 : l.qty <= 0 || l.price <= 0) return `Enter a quantity${l.free ? '' : ' and price'} for ${p.name}.`
      if ((l.discount || 0) > l.qty * l.price) return `The discount on ${p.name} cannot be more than the line.`
      // stock already billed to others is spoken for until it is delivered; sold and free lines together
      const qtyAll = wanted.get(l.productId) || 0
      if (final && qtyAll > availableQty(db, p)) return `Only ${fmt(Math.max(availableQty(db, p), 0))} ${p.unit} of ${p.name} is free to sell (${fmt(p.stock)} in the warehouse, ${fmt(reservedQty(db, p.id))} waiting for delivery).`
    }
    if (data.discount < 0 || subtotal - data.discount <= 0) return 'The discount cannot be more than the subtotal.'
    if (data.received < 0 || data.received > total) return 'Received now cannot be more than the invoice total.'
    if (f.pay === 'part' && !(data.received > 0)) return 'Enter the advance or part payment received now, or choose Nothing now.'
    if (final && f.terms === 'credit' && dealer.terms === 'cod' && due > 0) return `${dealer.name} is cash on delivery only. Take the full amount or change the dealer’s terms.`
    for (const c of f.costs) {
      if (!c.amount.trim() && !c.label.trim() && !c.name.trim()) continue
      if (!c.name.trim()) return 'Write the name of each company cost (e.g. Delivery transport), or remove it.'
      if (!(num(c.amount) > 0)) return `Enter the amount for the company cost “${c.name.trim()}”, or remove it.`
    }
    return ''
  }

  /** Keep this as an estimate for the dealer to approve; nothing is billed or taken from stock. */
  const saveEstimate = () => {
    const problem = check(false)
    if (problem) return setErr(problem)
    const lines = data.lines.map((l) => ({ ...l, name: byId(db.products, l.productId)?.name, unit: byId(db.products, l.productId)?.unit }))
    const id = f.quoteId || 'QT-' + (db.seq.qt ?? 101)
    act('saveQuote', { id: f.quoteId, date: f.date, dealerId: f.dealerId, soldBy: f.soldBy, terms: f.terms, lines, discount: data.discount, validUntil: f.validUntil || addDays(f.date, 7), note: f.note || '' })
    toast(`Estimate ${id} saved. Send it from Estimates below.`)
    const q = { id, ts: 0, date: f.date, dealerId: f.dealerId, soldBy: f.soldBy, terms: f.terms, lines, discount: data.discount, validUntil: f.validUntil || addDays(f.date, 7), note: f.note || '', status: 'draft' as const }
    void msg.auto('estimate', f.dealerId, vars.quote(db, q), id)
    setF(blank(db, f.dealerId))
  }

  const saveBill = async (final: boolean, submit = false) => {
    if (saving) return false
    const problem = invoiceNumberError(db, data.invoiceNo || '', f.draftId)
    if (problem) { setErr(problem); return false }
    setSaving(true)
    try {
      const why = act('saveInvoice', { id: f.draftId, data, final, submit, deliverNow: final && deliverNow, quoteId: f.quoteId }) ?? await saveNow()
      if (why) { setErr(why); return false }
      if (syncStatus?.() === 'offline') {
        toast('Invoice queued. Check its number in Sales after syncing.')
        setF(blank(db, f.dealerId))
        setDeliverNow(false)
        if (params[0] === 'edit') go('sell')
        return false
      }
      return true
    } finally {
      setSaving(false)
    }
  }

  const saveDraft = async () => {
    const problem = check(false)
    if (problem) return setErr(problem)
    if (!await saveBill(false)) return
    toast(f.status === 'pending' ? 'Saved as a draft – it no longer waits for approval' : 'Draft saved')
    setF(blank(db, f.dealerId))
    if (params[0] === 'edit') go('sell')
  }
  /** Not an admin: the bill waits for an admin to approve or decline it; nothing is billed yet. */
  const submit = async () => {
    const problem = check(true)
    if (problem) return setErr(problem)
    if (!await saveBill(false, true)) return
    toast(f.status === 'declined' ? 'Sent for approval again' : 'Sent for approval. An admin approves it, then sends it to a selected warehouse.')
    setF(blank(db, f.dealerId))
    if (params[0] === 'edit') go('sell')
  }
  const finalize = async () => {
    if (!approver) return submit()
    const problem = check(true)
    if (problem) return setErr(problem)
    if (overLimit && dealer) {
      const ok = await confirm({
        title: 'Over the credit limit',
        message: `${dealer.name} would owe ${tk(after)} after this sale. Their limit is ${tk(dealer.limit)}.`,
        confirmLabel: 'Sell anyway', destructive: true,
      })
      if (!ok) return
    }
    if (!await saveBill(true)) return
    const id = savedId ? savedId('invoices', nextId) : nextId
    if (id) {
      const confirmed = { ...preview, invoiceNo: undefined, id }
      toast(deliverNow ? `Invoice ${id} saved and delivered` : `Invoice ${id} saved · choose a warehouse in Sales`)
      void msg.auto('invoice', data.dealerId, vars.invoice(db, { ...confirmed, ts: 0 }, total - data.received), id)
      print(<InvoiceCopies db={db} inv={confirmed} />)
    } else toast('Invoice saved. Open it in Sales to print the confirmed number.')
    setDeliverNow(false)
    setF(blank(db, f.dealerId))
    if (params[0] === 'edit') go('sell')

  }

  if ((f.draftId || params[0] === 'edit') && !records.edit) {
    return <PageHead title="Invoice editing restricted" sub="You need permission to edit saved records to change or resubmit this bill." actions={<Button onClick={() => { setF(blank(db)); go('sell') }}>Back to sales</Button>} />
  }

  return (
    <>
      <PageHead title="Sell to dealer" sub="Pick the dealer and goods, choose cash on delivery or credit, and the invoice is made for you." actions={
        <>
          <Button variant="secondary" icon="receipt" disabled={saving} onClick={saveEstimate}>{f.quoteId ? 'Update estimate' : 'Save as estimate'}</Button>
          <Button variant="secondary" disabled={saving} onClick={saveDraft}>Save draft</Button>
          <Button disabled={saving} icon={approver ? 'check' : 'send'} onClick={() => void finalize()}>{approver ? (f.quoteId ? 'Approve and bill this estimate' : 'Approve and print invoice') : f.status === 'declined' ? 'Send for approval again' : 'Send for approval'}</Button>
        </>
      } />
      <div className="grid-sell edit-only">
        <Card>
          <div className="card-body stack-sm">
            {f.quoteId && <div className="note">Working on estimate <b>{f.quoteId}</b>. Update it and send it again, or bill it once the dealer approves. <button type="button" className="link" onClick={() => setF(blank(db, f.dealerId))}>Start fresh</button></div>}
            {f.draftId && <div className="note">{f.status === 'pending' ? 'Changing a bill that waits for approval.' : f.status === 'declined' ? 'Changing a declined bill.' : 'Continuing a saved draft.'} <button type="button" className="link" onClick={() => { setF(blank(db, f.dealerId)); go('sell') }}>Start a new invoice instead</button></div>}
            {f.declined && <div className="err" role="status"><b>Declined:</b> {f.declined}. Change what is needed and send it again.</div>}
            {!approver && <p className="t-muted small tight">Bills you make wait for an admin to approve them. An admin then selects a warehouse. Stock moves on dispatch.</p>}
            {err && <div className="err" role="alert">{err}</div>}
            <div className="form-grid">
              <label className="field">
                <span className="field-label">Dealer</span>
                <select className="in" value={f.dealerId} onChange={(e) => pickDealer(e.target.value)}>
                  {!db.dealers.length && <option value="">No dealers yet</option>}
                  {db.dealers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Sold by</span>
                <select className="in" value={f.soldBy} onChange={(e) => set({ soldBy: e.target.value })}>
                  <option value="">Office sale</option>
                  {db.employees.map((e) => <option key={e.id} value={e.id}>{e.name}{e.payType === 'sales' ? ' (sales basis)' : ''}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Invoice ID</span>
                <input className="in" maxLength={60} autoComplete="off" disabled={saving}
                  value={f.invoiceNo ?? automatic} placeholder={automatic}
                  onChange={e => set({ invoiceNo: e.target.value })}
                  onBlur={() => { if (!f.invoiceNo?.trim()) set({ invoiceNo: undefined }) }} />
                <span className="t-muted small">{f.invoiceNo === undefined ? 'Automatic until approval. Edit to choose your own.' :
                  <button type="button" className="link" onClick={() => set({ invoiceNo: undefined })}>Use automatic ID ({automatic})</button>}</span>
              </label>
              <label className="field">
                <span className="field-label">Invoice date</span>
                <input className="in" type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} />
              </label>
              <div className="field">
                <span className="field-label">Payment type</span>
                <Segmented<DealerTerms> label="Payment type" value={f.terms} onChange={(terms) => set({ terms })} options={[
                  { value: 'cod', label: 'Cash on delivery' },
                  { value: 'credit', label: 'Credit', disabled: dealer?.terms === 'cod' },
                ]} />
              </div>
            </div>
            <p className="t-muted small tight">
              {f.terms === 'cod' ? 'Cash on delivery: what is not paid now stays due on the bill until it is collected when the goods are delivered.' : 'Credit: what is not paid now is added to the dealer due and shows up in Cashbook and dues.'}
            </p>

            <div className="lines">
              <div className="lines-head"><span>Product</span><span>Quantity</span><span>Dealer price</span><span>Discount</span><span>Amount</span><span /></div>
              {f.lines.map((l, i) => {
                const p = byId(db.products, l.productId)
                const short = !!p && num(l.qty) > availableQty(db, p)
                const ret = l.returnId ? byId(db.returns || [], l.returnId) : undefined
                return (
                  <div className={cls('line', l.free && 'free')} key={`${l.free || 'sale'}:${l.productId}:${i}`}>
                    <div className="line-name">
                      <b>{p?.name}{l.free && <span className="test-tag">{FREE_LINE[l.free].label}</span>}</b>
                      <small className={short ? 't-warn' : 't-muted'}>
                        {fmt(p ? availableQty(db, p) : 0)} {p?.unit} free in stock{p && reservedQty(db, p.id) ? ` · ${fmt(reservedQty(db, p.id))} held for delivery` : ''}
                        {ret ? ` · for the ${ret.condition === 'damaged' ? 'damaged' : 'returned'} goods of ${fdate(ret.date)}` : ''}
                      </small>
                      {/* an offer: free units of the same product, right under the sold line (e.g. 10 bought, 1 free) */}
                      {!l.free && !f.lines.some((x, j) => j > i && x.free === 'bonus' && x.productId === l.productId) && (
                        <button type="button" className="link small" onClick={() => set({ lines: [...f.lines.slice(0, i + 1), { productId: l.productId, qty: '1', price: '0', discount: '', free: 'bonus' }, ...f.lines.slice(i + 1)] })}>+ Free {p?.unit || 'units'} of this product</button>
                      )}
                    </div>
                    <label><span>Qty</span><input className="in" inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} aria-label={`Quantity of ${p?.name}`} /></label>
                    {l.free ? <span className="free-tag">0.00</span> : <label><span>Price</span><input className="in" inputMode="decimal" value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} aria-label={`Price of ${p?.name}`} /></label>}
                    {l.free ? <span /> : <label><span>Discount</span><input className="in" value={l.discount} onChange={(e) => setLine(i, { discount: e.target.value })} placeholder="0 or 5%" aria-label={`Discount on ${p?.name}`} title="An amount, or a percent such as 5%" /></label>}
                    <b className="line-amt">{l.free ? tk(0) : <>{tk(num(l.qty) * num(l.price) - lineOff(l))}{lineOff(l) > 0 && <small className="t-muted"> (−{tk(lineOff(l))})</small>}</>}</b>
                    <button type="button" className="icon-btn" aria-label={`Remove ${p?.name}`} onClick={() => set({ lines: f.lines.filter((_, j) => j !== i) })}><Icon name="trash" size={18} /></button>
                  </div>
                )
              })}
              <div className="lines-foot">
                <ScanBox hint="Scan to add a product" onScan={(hit) => {
                  // a scanned gift item is added as a gift; finished goods as a sale
                  const free = hit.product.kind === 'gift' ? 'gift' as const : undefined
                  const at = f.lines.findIndex((l) => l.productId === hit.product.id && l.free === free)
                  if (hit.product.kind !== 'finished' && !free) return `${hit.product.name} is not for sale`
                  if (at >= 0) setLine(at, { qty: String(num(f.lines[at].qty) + hit.qty) })
                  else setF((s) => ({ ...s, lines: [...s.lines, { productId: hit.product.id, qty: String(hit.qty), price: free ? '0' : String(hit.product.price || ''), discount: '', free }] }))
                }} />
                <Button icon="plus" variant="dashed" size="sm" onClick={() => sheets.open(InvoiceLineSheet, {
                  taken: f.lines.filter((l) => !l.free).map((l) => l.productId),
                  onAdd: (line) => setF((s) => ({ ...s, lines: [...s.lines, { productId: line.productId, qty: String(line.qty), price: String(line.price), discount: '' }] })),
                })}>Add product</Button>
                <Button icon="plus" variant="dashed" size="sm" onClick={() => sheets.open(FreeLineSheet, {
                  mode: 'bonus', dealerId: f.dealerId,
                  onAdd: (line) => setF((s) => {
                    // the same free product twice adds up on one line
                    const at = s.lines.findIndex((l) => l.free === 'bonus' && l.productId === line.productId)
                    if (at >= 0) return { ...s, lines: s.lines.map((l, j) => (j === at ? { ...l, qty: String(num(l.qty) + line.qty) } : l)) }
                    return { ...s, lines: [...s.lines, { productId: line.productId, qty: String(line.qty), price: '0', discount: '', free: 'bonus' }] }
                  }),
                })}>Add free product</Button>
                <Button icon="restore" variant="dashed" size="sm" onClick={() => sheets.open(FreeLineSheet, {
                  mode: 'replacement', dealerId: f.dealerId,
                  onAdd: (line) => setF((s) => ({ ...s, lines: [...s.lines, { productId: line.productId, qty: String(line.qty), price: '0', discount: '', free: 'replacement', returnId: line.returnId }] })),
                })}>Add replacement</Button>
                <Button icon="tag" variant="dashed" size="sm" onClick={() => sheets.open(FreeLineSheet, {
                  mode: 'gift', dealerId: f.dealerId,
                  onAdd: (line) => setF((s) => {
                    // the same gift twice adds up on one line
                    const at = s.lines.findIndex((l) => l.free === 'gift' && l.productId === line.productId)
                    if (at >= 0) return { ...s, lines: s.lines.map((l, j) => (j === at ? { ...l, qty: String(num(l.qty) + line.qty) } : l)) }
                    return { ...s, lines: [...s.lines, { productId: line.productId, qty: String(line.qty), price: '0', discount: '', free: 'gift' }] }
                  }),
                })}>Add gift</Button>
              </div>
            </div>

            <div className="totals">
              <div className="kv"><span>Subtotal</span><span>{tk(subtotal)}</span></div>
              <label className="kv"><span>Discount ({moneySymbol()})</span><input className="in sm" inputMode="decimal" value={f.discount} onChange={(e) => set({ discount: e.target.value })} placeholder="0" /></label>
              {salesRates.length > 0 && (
                <div className="kv tax-pick">
                  <span>{taxSettings(db).taxName}</span>
                  <span className="chips">
                    {salesRates.map((r) => (
                      <button key={r.id} type="button" className={cls('chip sm', f.taxIds.includes(r.id) && 'on')} aria-pressed={f.taxIds.includes(r.id)}
                        onClick={() => set({ taxIds: f.taxIds.includes(r.id) ? f.taxIds.filter((x) => x !== r.id) : [...f.taxIds, r.id] })}>{r.name}</button>
                    ))}
                  </span>
                </div>
              )}
              {taxLines.length > 0 && (
                <label className="kv check-row"><span>Prices already include {taxSettings(db).taxName}</span><input type="checkbox" checked={f.taxInclusive} onChange={(e) => set({ taxInclusive: e.target.checked })} /></label>
              )}
              {taxLines.map((t) => (
                <div className="kv" key={t.name}><span>{t.name}{t.inclusive ? ' (included in price)' : ''}</span><span>{tk(t.amount)}</span></div>
              ))}
              <div className="kv total"><span>Invoice total</span><span>{tk(total)}</span></div>
              <div className="kv pay-pick">
                <span>Payment now</span>
                <Segmented<PayNow> label="Payment now" value={f.pay} onChange={(pay) => set({ pay })} options={[
                  { value: 'full', label: 'Full payment' },
                  { value: 'part', label: 'Advance / part' },
                  { value: 'later', label: 'Nothing now' },
                ]} />
              </div>
              {f.pay === 'part' && (
                <label className="kv"><span>Advance received now ({moneySymbol()})</span><input className="in sm" inputMode="decimal" value={f.received} onChange={(e) => set({ received: e.target.value })} placeholder="0" /></label>
              )}
              {f.pay === 'full' && <div className="kv"><span>Received now</span><span>{tk(total)}</span></div>}
              {data.received > 0 && (
                <label className="kv"><span>Paid as</span>
                  <select className="in sm" value={f.method} onChange={(e) => set({ method: e.target.value })} aria-label="How the payment was received">
                    {[...new Set([...PAY_METHODS, f.method])].map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </label>
              )}
              <div className={`kv strong ${due > 0 ? 't-warn' : ''}`}>
                <span>{due > 0 ? (f.terms === 'cod' ? 'Due – collect on delivery' : 'Due – added to the dealer’s account') : 'Due on this invoice'}</span>
                <span>{tk(due)}</span>
              </div>
            </div>

            <div className="office-costs">
              <div className="field-label">Company costs of this sale <small className="t-muted">– office copy only; the dealer does not see them. Write the cost name (or pick a suggested head); they are booked under that name when the bill is approved and show in Expenses → Sales costs.</small></div>
              {f.costs.map((c, i) => (
                <div className="line cost-line" key={i}>
                  <input className="in" list="sales-cost-heads" value={c.name} onChange={(e) => setCost(i, { name: e.target.value })} placeholder="Cost name, e.g. Delivery transport" aria-label="Name of the cost (expense head)" title="Write any name, or pick one of the sales-cost heads" />
                  <input className="in" value={c.label} onChange={(e) => setCost(i, { label: e.target.value })} placeholder="What, e.g. truck to Agrabad" aria-label="What the cost was" />
                  <input className="in" inputMode="decimal" value={c.amount} onChange={(e) => setCost(i, { amount: e.target.value })} placeholder="Amount" aria-label="Amount" />
                  <select className="in" value={c.method} onChange={(e) => setCost(i, { method: e.target.value })} aria-label="Paid by">
                    {COST_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                  <button type="button" className="icon-btn" aria-label="Remove this cost" onClick={() => set({ costs: f.costs.filter((_, j) => j !== i) })}><Icon name="trash" size={18} /></button>
                </div>
              ))}
              <datalist id="sales-cost-heads">{costHeads.map((h) => <option key={h.name} value={h.name} />)}</datalist>
              <div className="btn-row tight-row">
                <Button icon="plus" variant="dashed" size="sm" onClick={() => set({ costs: [...f.costs, { name: f.terms === 'cod' && !f.costs.some((x) => costOf(x.name).kind === 'cod') ? OFFICE_COST_HEAD.cod : OFFICE_COST_HEAD.transport, label: '', amount: '', method: 'Cash' }] })}>Add a company cost</Button>
                <button type="button" className="link" onClick={() => go('expenses/heads')}>Manage cost heads</button>
                {officeTotal > 0 && <span className="t-muted">Company costs {tk(officeTotal)} · left after them {tk(total - officeTotal)}</span>}
              </div>
              <Field label="Office note" hint="Only on the office copy" wide><input className="in" value={f.officeNote} onChange={(e) => set({ officeNote: e.target.value })} placeholder="e.g. driver Karim, 2 trips" /></Field>
            </div>

            <label className="check"><input type="checkbox" checked={deliverNow} disabled={!approver} onChange={(e) => setDeliverNow(e.target.checked)} /> Goods handed over now (counter sale){approver ? '' : ' – only when an admin makes the bill'}. Otherwise select a warehouse after approval.</label>
            <div className="form-grid">
              <Field label="Estimate valid until" hint="Used when saved as an estimate"><input className="in" type="date" value={f.validUntil || ''} onChange={(e) => set({ validUntil: e.target.value })} /></Field>
              <Field label="Note on the estimate"><input className="in" value={f.note || ''} onChange={(e) => set({ note: e.target.value })} placeholder="e.g. price includes delivery to Agrabad" /></Field>
            </div>
            {dealer && led && dealer.terms === 'credit' && (
              <div className={`credit-box ${overLimit ? 'over' : ''}`}>
                <span>Credit limit <b>{tk(dealer.limit)}</b></span>
                <span>Previous due <b>{tk(led.due)}</b></span>
                <span>Total due after this sale <b>{tk(after)}</b></span>
                {overLimit && <span className="t-warn strong">Over the limit by {tk(after - dealer.limit)}</span>}
              </div>
            )}
          </div>
        </Card>

        <div className="stack">
          <Segmented<InvoiceCopy> label="Preview" value={previewCopy} onChange={setPreviewCopy} options={[{ value: 'customer', label: 'Customer copy' }, { value: 'office', label: 'Office copy' }]} />
          <div className="invoice-wrap paper"><InvoiceDoc db={db} inv={preview} copy={previewCopy} /></div>
        </div>
      </div>

      <WarehouseHandoffQueue />
      <SubInvoiceQueue />
      {approver && <ApprovalQueue />}
      {!approver && <SentBack />}

      <Card icon="receipt" title="Estimates for dealers" sub="Prices sent for approval. Once a dealer agrees, open the estimate and make the bill.">
        <DataTable pageSize={10} rows={db.quotes || []} rowKey={(q) => q.id} onRow={(q) => sheets.open(QuoteSheet, { quoteId: q.id })}
          empty="No estimates yet. Fill the form above and press Save as estimate."
          columns={[
            { label: 'Estimate', primary: true, render: (q) => <span className="two-line"><b>{q.id}</b><small>{fdate(q.date)}{q.validUntil ? ` · valid until ${fdate(q.validUntil)}` : ''}</small></span> },
            { label: 'Dealer', render: (q) => byId(db.dealers, q.dealerId)?.name },
            { label: 'Goods', render: (q) => <span className="t-muted">{q.lines.map((l) => `${fmt(l.qty)} ${l.unit || ''}`).join(', ')}</span> },
            { label: 'Total', align: 'right', render: (q) => tk(invSubtotal(q) - q.discount) },
            { label: 'Status', render: (q) => <span className="two-line"><Pill tone={QUOTE_TONE[q.status]}>{QUOTE_TEXT[q.status]}</Pill>{q.invoiceId && <small className="t-muted">{q.invoiceId}</small>}</span> },
          ]} />
      </Card>

      <RecentInvoices />
    </>
  )
}

/** Admins: every bill waiting for approval, oldest first. Opening one shows Approve and Decline. */
function WarehouseHandoffQueue() {
  const { db } = useBooks()
  const { isSuperadmin, isAdmin } = useSession()
  const sheets = useSheets()
  const rows = awaitingWarehouse(db)
  if (!(isSuperadmin || isAdmin) || !rows.length) return null
  return (
    <Card title={`Awaiting warehouse (${rows.length})`} sub="Select a warehouse for each approved invoice.">
      <DataTable rows={rows} pageSize={10} rowKey={(r) => r.inv.id} onRow={(r) => sheets.open(ViewInvoiceSheet, { invoiceId: r.inv.id })} columns={[
        { label: 'Invoice', primary: true, render: ({ inv }) => inv.id },
        { label: 'Dealer', render: ({ inv }) => byId(db.dealers, inv.dealerId)?.name },
        { label: 'Date', render: ({ inv }) => fdate(inv.date) },
        { label: 'Units', render: ({ d }) => fmt(d.remainingUnits) },
        { label: '', render: () => <span className="link">Choose warehouse</span> },
      ]} />
    </Card>
  )
}

function SubInvoiceQueue() {
  const { db } = useBooks()
  const sheets = useSheets()
  const { user } = useSession()
  if (!canReviewSubInvoices(user)) return null
  const rows = (db.subInvoices || []).filter((s) => s.status === 'pending')
  if (!rows.length) return null
  return (
    <Card title={`Sub-invoices awaiting approval (${rows.length})`} sub="Open the parent invoice to review each shipment separately.">
      <DataTable pageSize={10} rows={rows} rowKey={(s) => s.id} onRow={(s) => sheets.open(ViewInvoiceSheet, { invoiceId: s.invoiceId })} columns={[
        { label: 'Sub-invoice', primary: true, render: (s) => `${s.invoiceId}/${s.id}` },
        { label: 'Dealer', render: (s) => byId(db.dealers, byId(db.invoices, s.invoiceId)?.dealerId)?.name },
        { label: 'From warehouse', render: (s) => {
          const parent = byId(db.invoices, s.invoiceId)
          return <span className="two-line"><b>{byId(db.warehouses || [], parent?.warehouseId)?.name || 'Warehouse'}</b><small>{actorName(db, s.createdBy, s.createdByName)}</small></span>
        } },
        { label: 'Submitted', render: (s) => fdate(s.date) },
        { label: 'Goods', render: (s) => s.lines.map((l) => `${fmt(l.qty)} × ${byId(db.products, l.productId)?.name || l.productId}`).join(', ') },
      ]} />
    </Card>
  )
}

function ApprovalQueue() {
  const { db } = useBooks()
  const sheets = useSheets()
  const rows = db.invoices.filter((i) => i.status === 'pending').sort((a, b) => (a.date < b.date ? -1 : 1))
  if (!rows.length) return null
  return (
    <Card icon="check" title={`Waiting for your approval (${rows.length})`} sub="Bills made by managers and the warehouse. Approve the bill first, then choose a warehouse.">
      <DataTable rows={rows} rowKey={(r) => r.id} onRow={(r) => sheets.open(ViewInvoiceSheet, { invoiceId: r.id })} columns={[
        { label: 'Dealer', primary: true, render: (r) => <span className="two-line"><b>{byId(db.dealers, r.dealerId)?.name}</b><small>{r.approval?.submittedByName ? `from ${r.approval.submittedByName} · ` : ''}{fdate(r.date)}</small></span> },
        { label: 'Goods', render: (r) => <span className="t-muted">{r.lines.map((l) => `${fmt(l.qty)} ${byId(db.products, l.productId)?.unit || ''}`).join(', ')}</span> },
        { label: 'Total', align: 'right', render: (r) => tk(invTotal(r)) },
        { label: 'Company costs', align: 'right', render: (r) => tk((r.officeCosts ?? []).reduce((s, c) => s + c.amount, 0)) },
      ]} />
    </Card>
  )
}

/** Everyone else: their declined bills, with the reason. */
function SentBack() {
  const { db } = useBooks()
  const sheets = useSheets()
  const rows = db.invoices.filter((i) => i.status === 'declined' || i.status === 'pending')
  if (!rows.length) return null
  return (
    <Card icon="send" title="Bills sent for approval" sub="Waiting for an admin, or sent back with a reason. Open a bill to see its details.">
      <DataTable rows={rows} rowKey={(r) => r.id} onRow={(r) => sheets.open(ViewInvoiceSheet, { invoiceId: r.id })} columns={[
        { label: 'Dealer', primary: true, render: (r) => <span className="two-line"><b>{byId(db.dealers, r.dealerId)?.name}</b><small>{fdate(r.date)}</small></span> },
        { label: 'Total', align: 'right', render: (r) => tk(invTotal(r)) },
        { label: 'Status', render: (r) => <span className="two-line"><InvoiceStatus inv={r} due={0} />{r.status === 'declined' && r.approval?.note && <small className="t-muted">{r.approval.note}</small>}</span> },
      ]} />
    </Card>
  )
}
