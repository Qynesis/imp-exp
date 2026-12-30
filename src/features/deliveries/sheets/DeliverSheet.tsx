import { useState } from 'react'
import { levelFor, qtyAt, siteLabel, byId, fmt, invoiceDelivery, invoiceDue, num, tk, todayISO, type DeliveryVia } from '@shared/domain'
import { useBooks } from '@/core/store/context'
import { ScanBox } from '@/components/barcode/ScanBox'
import { useMessaging, vars } from '@/features/messages/useMessaging'
import { Button, Field, FormSheet, useForm, useToast } from '@/ui'

const VIA: Record<DeliveryVia, string> = { own: 'Our vehicle', courier: 'Courier', hired: 'Hired transport', pickup: 'Dealer collected it' }

/** Hand over all or part of an invoice. Stock leaves the warehouse now, line by line. */
export function DeliverSheet({ invoiceId, tripId, receivedBy = '', subInvoiceId }: { invoiceId: string; tripId?: string; receivedBy?: string; subInvoiceId?: string }) {
  const { db, act, session, saveNow, syncStatus } = useBooks()
  const canCollect = levelFor(db, session.userId, 'sell') === 'edit' || levelFor(db, session.userId, 'cashbook') === 'edit'
  const toast = useToast()
  const msg = useMessaging()
  const inv = byId(db.invoices, invoiceId)
  const d = inv ? invoiceDelivery(db, inv) : null
  const plan = db.subInvoices?.find((s) => s.id === subInvoiceId && s.invoiceId === invoiceId)
  const warehouse = byId(db.warehouses || [], inv?.warehouseId || '')
  const stockOf = (id: string) => warehouse ? qtyAt(db, warehouse.id, id) : byId(db.products, id)?.stock ?? 0
  // each line starts at what can go now: what is left on the bill, but no more than the warehouse holds
  const canGo = (l: { productId: string; remaining: number }) => Math.max(Math.min(l.remaining, stockOf(l.productId)), 0)
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries((d?.lines || []).map((l) => [l.productId, String(plan ? plan.lines.find((x) => x.productId === l.productId)?.qty || 0 : canGo(l))])))
  const [v, , bind] = useForm({ date: todayISO(), via: 'own' as DeliveryVia, receivedBy, note: '', notify: (msg.settings.auto.delivery || []).length > 0 ? 'yes' : 'no' })
  // the first scan starts the count from zero, so the scans say exactly what was loaded
  const [scanning, setScanning] = useState(false)
  // cash on delivery: what is still due on the bill is collected as the goods go (the courier collects its own)
  const due = inv && inv.terms === 'cod' ? Math.max(invoiceDue(db, inv), 0) : 0
  const [cash, setCash] = useState(() => (due > 0 && !subInvoiceId ? String(Math.round(due * 100) / 100) : ''))
  const [cashMethod, setCashMethod] = useState('Cash')
  if (!inv || !d || (subInvoiceId && !plan)) return null
  const collecting = canCollect && due > 0 && v.via !== 'courier'
  const dealer = byId(db.dealers, inv.dealerId)
  const going = d.lines.map((l) => ({ ...l, now: Math.min(num(qty[l.productId]), l.remaining) }))
  const total = going.reduce((s, l) => s + l.now, 0)
  return (
    <FormSheet title={plan ? `Dispatch ${inv.id}/${plan.id}` : `Deliver ${inv.id}`} crumb={dealer?.name || 'Delivery'} submit={plan ? `Dispatch ${fmt(total)} units` : total ? `Deliver ${fmt(total)} units` : 'Deliver'} wide
      note={warehouse && !plan ? `Dispatch the full balance from ${siteLabel(warehouse)}. For a partial shipment, create a sub-invoice and send it for approval.` : plan ? "Confirm the saved quantities. Stock leaves the warehouse when you dispatch." : "Enter only what ships now. The rest stays pending on this bill."}
      onSubmit={async () => {
        for (const l of d.lines) {
          const n = num(qty[l.productId])
          if (n < 0) return 'Quantities cannot be below zero.'
          if (n > l.remaining) return `Only ${fmt(l.remaining)} ${l.unit} of ${l.name} is left to deliver.`
          const p = byId(db.products, l.productId)
          if (p && n > stockOf(l.productId)) return `Only ${fmt(stockOf(l.productId))} ${l.unit} of ${l.name} in the warehouse.`
        }
        if (warehouse && !plan && total < d.remainingUnits - 1e-9) return 'For a partial dispatch, open the invoice and create a sub-invoice for approval.'
        if (!total) return 'Enter what is going now.'
        if (collecting && (num(cash) < 0 || num(cash) > due + 0.005)) return `Collected now can be at most the ${tk(due)} still due on the bill.`
        const lines = going.filter((l) => l.now > 0).map((l) => ({ productId: l.productId, qty: l.now }))
        const refused = act('recordDelivery', { subInvoiceId, siteId: inv.warehouseId || undefined, invoiceId: inv.id, date: v.date || todayISO(), lines, via: v.via, tripId, receivedBy: v.receivedBy.trim(), note: v.note.trim() })
        if (refused) return refused
        if (collecting && num(cash) > 0) {
          const why = act('collect', { dealerId: inv.dealerId, invoiceId: inv.id, amount: num(cash), method: cashMethod, collectedBy: '', date: v.date || todayISO() })
          if (why) return why
        }
        const error = await saveNow()
        if (error) return error
        if (syncStatus?.() === 'offline') {
          toast('Delivery queued for sync. Check the invoice before dispatching again.')
          return
        }
        toast(total < d.remainingUnits ? `Part delivered: ${fmt(total)} of ${fmt(d.remainingUnits)} units` : `${inv.id} delivered in full`)
        if (v.notify === 'yes') void msg.auto('delivery', inv.dealerId, vars.delivery(db, inv, lines, v.receivedBy.trim()), inv.id)
      }}>
      {warehouse && <b className="wide">Dispatch from {siteLabel(warehouse)}</b>}
      {plan ? <div className="field wide">{going.filter((l) => l.now > 0).map((l) => <div key={l.productId}>{l.name} · {fmt(l.now)} {l.unit}</div>)}</div> : <div className="field wide">
        <span className="field-label">What goes now</span>
        <div className="btn-row tight-row">
          <Button size="sm" variant="secondary" onClick={() => setQty(Object.fromEntries(d.lines.map((l) => [l.productId, String(canGo(l))])))}>Deliver all that can go</Button>
          <Button size="sm" variant="secondary" onClick={() => setQty(Object.fromEntries(d.lines.map((l) => [l.productId, '0'])))}>Clear</Button>
        </div>
        <ScanBox hint="Scan each pack or carton as it is loaded" onScan={(hit) => {
          const line = d.lines.find((l) => l.productId === hit.product.id)
          if (!line) return `${hit.product.name} is not on this bill`
          const base = scanning ? qty : Object.fromEntries(d.lines.map((l) => [l.productId, '0']))
          const next = num(base[line.productId]) + hit.qty
          if (next > line.remaining) return `Only ${fmt(line.remaining)} ${line.unit} of ${line.name} is left on the bill`
          setScanning(true)
          setQty({ ...base, [line.productId]: String(next) })
        }} />
        <div className="deliver-lines">
          {d.lines.map((l) => {
            const short = l.remaining > stockOf(l.productId)
            return (
              <div key={l.productId} className={'deliver-line' + (l.remaining ? '' : ' done')}>
                <span className="two-line">
                  <b>{l.name}</b>
                  <small className="t-muted">Billed {fmt(l.ordered)} · delivered {fmt(l.delivered)}{l.cancelled ? ` · closed ${fmt(l.cancelled)}` : ''} · <b>{fmt(l.remaining)} left</b> {l.unit}</small>
                  {l.remaining > 0 && <small className={short ? 't-warn' : 't-muted'}>{fmt(stockOf(l.productId))} {l.unit} in the warehouse{short ? ' · not enough for all of it' : ''}</small>}
                </span>
                {l.remaining ? (
                  <input className="in" inputMode="decimal" value={qty[l.productId] ?? ''} aria-label={`${l.name} to deliver`} onChange={(e) => setQty({ ...qty, [l.productId]: e.target.value })} />
                ) : <span className="t-good deliver-done">Done</span>}
              </div>
            )
          })}
        </div>
        {total > 0 && total < d.remainingUnits && <small>Part delivery: {fmt(total)} of {fmt(d.remainingUnits)} units go now; {fmt(d.remainingUnits - total)} stay pending on this bill.</small>}
      </div>}
      <Field label="Delivered on"><input type="date" {...bind('date')} /></Field>
      <Field label="How it went"><select {...bind('via')}>{Object.entries(VIA).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <Field label="Received by"><input {...bind('receivedBy')} placeholder={dealer?.owner || 'Name'} /></Field>
      {collecting && (
        <>
          <Field label={`Cash collected now (${tk(due)} due)`} hint="Cash on delivery: the bill stays due until this is collected. Leave 0 if nothing was taken.">
            <input className="in" inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} placeholder="0" />
          </Field>
          <Field label="Collected as">
            <select className="in" value={cashMethod} onChange={(e) => setCashMethod(e.target.value)}>{['Cash', 'Bank', 'bKash', 'Nagad', 'Rocket'].map((m) => <option key={m} value={m}>{m}</option>)}</select>
          </Field>
        </>
      )}
      {due > 0 && v.via === 'courier' && <p className="t-muted small wide">Cash on delivery by courier: the courier collects {tk(due)}. Record it as a collection on this bill when the courier pays it to you; until then the bill stays due.</p>}
      <Field label="Note"><input {...bind('note')} placeholder="e.g. challan 214, 2 cartons short" /></Field>
      {msg.channels.length > 0 && (
        <Field label="Tell the dealer">
          <select {...bind('notify')}><option value="yes">Send a delivery message</option><option value="no">No message</option></select>
        </Field>
      )}
    </FormSheet>
  )
}
