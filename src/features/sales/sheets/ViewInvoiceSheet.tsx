import { useState } from 'react'
import { availableQty, byId, fdate, fmt, invoiceDelivery, isAdmin, todayISO, TRIP_STATUS, trips, type Db, type Invoice } from '@shared/domain'
import { go } from '@/core/router'
import { accessGuard, useBooks } from '@/core/store/context'
import { BookCourierSheet } from '@/features/courier/BookCourierSheet'
import { ParcelDetailSheet } from '@/features/courier/ParcelDetailSheet'
import { DeliveryChallan } from '@/features/deliveries/DeliveryChallan'
import { CloseRestSheet } from '@/features/deliveries/sheets/CloseRestSheet'
import { DeliverSheet } from '@/features/deliveries/sheets/DeliverSheet'
import { ReturnSheet } from '@/features/deliveries/sheets/ReturnSheet'
import { useMessaging, vars } from '@/features/messages/useMessaging'
import { TripDetailSheet } from '@/features/transport/sheets/TripDetailSheet'
import { TripSheet } from '@/features/transport/sheets/TripSheet'
import { Button, Field, Icon, Pill, Sheet, useConfirm, usePrint, useSheetItem, useSheets, useToast, type SheetComponent } from '@/ui'
import { InvoiceCopies, InvoiceDoc } from '../InvoiceDoc'
import { ReplacementsSheet } from './ReplacementsSheet'
import type { InvoiceCopy } from '../invoiceCopy'

/** A bill: print or send it, see what has been delivered or returned, and deliver the rest. */
export const ViewInvoiceSheet: SheetComponent<{ invoiceId: string }> = ({ invoiceId }) => {
  const { db, act, saveNow, session } = useBooks()
  const print = usePrint()
  const confirm = useConfirm()
  const [copy, setCopy] = useState<InvoiceCopy>('customer')
  const [declining, setDeclining] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const toast = useToast()
  const msg = useMessaging()
  const { close } = useSheetItem()
  const sheets = useSheets()
  const inv = byId(db.invoices, invoiceId)
  if (!inv) return null
  const canEdit = !accessGuard.readonly
  const final = inv.status === 'final'
  const trip = trips(db).find((t) => t.invoiceId === inv.id && t.status !== 'cancelled')
  const parcel = (db.parcels || []).find((p) => p.invoiceId === inv.id && !p.status.startsWith('cancel'))
  const dl = final ? invoiceDelivery(db, inv) : null
  const approver = isAdmin(db, session.userId)
  /** run an action and wait for the server's answer; a refusal stays in the sheet */
  const run = async (what: string, name: Parameters<typeof act>[0], payload: unknown, done: string, closeAfter: boolean) => {
    setErr('')
    setBusy(what)
    const why = act(name, payload as never) ?? (await saveNow())
    setBusy('')
    if (why) return setErr(why)
    toast(done)
    if (closeAfter) close()
  }
  const approve = async () => {
    const short = shortOf(db, inv)
    if (short) return setErr(short)
    await run('approve', 'approveInvoice', { id: inv.id, date: todayISO() }, 'Approved. The bill is numbered and waits in Delivery for the warehouse.', true)
  }
  const decline = async () => {
    if (reason.trim().length < 3) return setErr('Write why the bill is declined (at least 3 characters). The person who made it sees this.')
    await run('decline', 'declineInvoice', { id: inv.id, date: todayISO(), reason: reason.trim() }, 'Declined and sent back with your reason', true)
  }
  const remove = async () => {
    if (!(await confirm({ title: 'Delete this bill?', message: 'It has not been billed yet, so nothing else changes. This cannot be undone.', confirmLabel: 'Delete bill', destructive: true }))) return
    await run('remove', 'removeInvoice', inv.id, 'Bill deleted', true)
  }
  const edit = () => {
    close()
    go(`sell/edit/${inv.id}`)
  }
  const send = async (channel: 'whatsapp' | 'sms') => toast((await msg.send('invoice', channel, inv.dealerId, msg.render('invoice', vars.invoice(db, inv)), inv.id)).text)
  return (
    <Sheet title={final ? inv.id : inv.status === 'pending' ? 'Bill waiting for approval' : inv.status === 'declined' ? 'Declined bill' : 'Draft bill'} crumb="Invoice" wide
      footer={
        <>
          <Button variant="secondary" onClick={close}>Close</Button>
          {final && msg.channels.includes('whatsapp') && <Button variant="secondary" icon="send" onClick={() => void send('whatsapp')}>WhatsApp</Button>}
          {final && msg.channels.includes('sms') && <Button variant="secondary" icon="send" onClick={() => void send('sms')}>SMS</Button>}
          {final && dl && dl.remainingUnits > 0 && (parcel
            ? <Button variant="secondary" icon="parcel" onClick={() => sheets.open(ParcelDetailSheet, { parcelId: parcel.id })}>Parcel {parcel.consignmentId}</Button>
            : <Button variant="secondary" icon="parcel" onClick={() => sheets.open(BookCourierSheet, { invoiceId: inv.id })}>Book courier</Button>)}
          {final && dl && dl.remainingUnits > 0 && (trip
            ? <Button variant="secondary" icon="truck" onClick={() => sheets.open(TripDetailSheet, { tripId: trip.id })}>{trip.id} · {TRIP_STATUS[trip.status]}</Button>
            : <Button variant="secondary" icon="truck" onClick={() => sheets.open(TripSheet, { purpose: 'delivery', dealerId: inv.dealerId, invoiceId: inv.id })}>Arrange trip</Button>)}
          <Button variant="secondary" icon="print" onClick={() => print(<InvoiceDoc db={db} inv={inv} copy="customer" />)}>Customer copy</Button>
          <Button variant="secondary" icon="print" onClick={() => print(<InvoiceDoc db={db} inv={inv} copy="office" />)}>Office copy</Button>
          <Button variant="secondary" icon="print" onClick={() => print(<InvoiceCopies db={db} inv={inv} />)}>Print both</Button>
          {!final && canEdit && <Button variant="secondary" icon="edit" disabled={!!busy} onClick={edit}>Edit</Button>}
          {!final && canEdit && <Button variant="danger" icon="trash" loading={busy === 'remove'} disabled={!!busy} onClick={() => void remove()}>Delete</Button>}
          {inv.status === 'pending' && approver && !declining && <Button variant="secondary" icon="close" disabled={!!busy} onClick={() => setDeclining(true)}>Decline</Button>}
          {inv.status === 'pending' && approver && <Button icon="check" loading={busy === 'approve'} disabled={!!busy} onClick={() => void approve()}>{busy === 'approve' ? 'Approving…' : 'Approve'}</Button>}
          {final && dl && dl.remainingUnits > 0 && canEdit && <Button icon="check" onClick={() => sheets.open(DeliverSheet, { invoiceId: inv.id })}>Deliver</Button>}
        </>
      }>
      {err && <div className="err" role="alert">{err}</div>}
      {inv.status === 'pending' && <div className="note">Waiting for an admin{inv.approval?.submittedByName ? ` · sent by ${inv.approval.submittedByName}` : ''}{inv.approval?.submittedOn ? ` on ${fdate(inv.approval.submittedOn)}` : ''}. Nothing is billed and no stock is held until it is approved.</div>}
      {inv.status === 'declined' && <div className="err" role="status"><b>Declined{inv.approval?.decidedByName ? ` by ${inv.approval.decidedByName}` : ''}:</b> {inv.approval?.note || 'no reason given'}. Edit it and send it again, or delete it.</div>}
      {declining && (
        <div className="form-grid">
          <Field label="Why is it declined?" hint="The person who made the bill sees this" wide>
            <input className="in" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Price for Soap is below the list price" autoFocus maxLength={500} />
          </Field>
          <div className="field wide btn-row">
            <Button variant="danger" icon="close" loading={busy === 'decline'} disabled={!!busy} onClick={() => void decline()}>Decline the bill</Button>
            <Button variant="secondary" disabled={!!busy} onClick={() => { setDeclining(false); setReason('') }}>Cancel</Button>
          </div>
        </div>
      )}
      {dl && (
        <div className="delivery-box">
          <div className="delivery-head">
            <b><Icon name="truck" size={16} /> Delivery</b>
            <Pill tone={dl.status === 'delivered' ? 'good' : dl.status === 'partial' ? 'info' : 'warn'}>{dl.status === 'delivered' ? 'Delivered in full' : dl.status === 'partial' ? 'Part delivered' : 'Waiting for delivery'}</Pill>
            {canEdit && dl.remainingUnits > 0 && <button type="button" className="link" onClick={() => sheets.open(CloseRestSheet, { invoiceId: inv.id })}>Close the rest</button>}
            {canEdit && dl.lines.some((l) => l.returnable > 0) && <button type="button" className="link" onClick={() => sheets.open(ReturnSheet, { invoiceId: inv.id })}>Record a return</button>}
            {canEdit && !inv.sample && <button type="button" className="link" onClick={() => sheets.open(ReplacementsSheet, { invoiceId: inv.id })}>{inv.lines.some((l) => l.free === 'replacement') ? 'Edit replacements' : 'Give a replacement'}</button>}
          </div>
          <div className="rows flush">
            {dl.lines.map((l) => (
              <div key={l.productId} className="row">
                <span className="name normal">{l.name}</span>
                <span className="meta">{fmt(l.delivered)} of {fmt(l.ordered)} delivered{l.cancelled ? ` · ${fmt(l.cancelled)} closed` : ''}{l.returned ? ` · ${fmt(l.returned)} returned` : ''}</span>
                <span className={l.remaining ? 'amt t-warn' : 'amt t-good'}>{l.remaining ? `${fmt(l.remaining)} ${l.unit} to go` : 'Done'}</span>
              </div>
            ))}
          </div>
          {inv.lines.some((l) => l.free === 'replacement') && (
            <div className="rows flush">
              {inv.lines.filter((l) => l.free === 'replacement').map((l, i) => {
                const ret = l.returnId ? byId(db.returns || [], l.returnId) : undefined
                return (
                  <div key={i} className="row">
                    <span className="name normal">Replacement · {l.name || byId(db.products, l.productId)?.name}</span>
                    <span className="meta">given {fdate(l.date || inv.date)}{ret ? ` · for the ${ret.condition === 'damaged' ? 'damaged' : 'returned'} goods of ${fdate(ret.date)}` : ''}</span>
                    <span className="amt">{fmt(l.qty)} {l.unit || byId(db.products, l.productId)?.unit}</span>
                  </div>
                )
              })}
            </div>
          )}
          {(db.deliveries || []).some((x) => x.invoiceId === inv.id && !x.cancelled) && (
            <div className="chips delivery-trail">
              {(db.deliveries || []).filter((x) => x.invoiceId === inv.id && !x.cancelled).map((x) => (
                <button key={x.id} type="button" className="chip" title="Print this delivery's challan" onClick={() => print(<DeliveryChallan db={db} x={x} />)}>
                  {fdate(x.date)} · {x.lines.reduce((s, l) => s + l.qty, 0)} units · challan
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="btn-row tight-row">
        <Button size="sm" variant={copy === 'customer' ? 'primary' : 'ghost'} onClick={() => setCopy('customer')}>Customer copy</Button>
        <Button size="sm" variant={copy === 'office' ? 'primary' : 'ghost'} onClick={() => setCopy('office')}>Office copy</Button>
      </div>
      <div className="invoice-wrap"><InvoiceDoc db={db} inv={inv} copy={copy} /></div>
    </Sheet>
  )
}
ViewInvoiceSheet.readOnlySafe = true

/** The first line the warehouse cannot cover now (free stock = stock − billed but not delivered), or ''. */
function shortOf(db: Db, inv: Invoice): string {
  for (const l of inv.lines) {
    const p = byId(db.products, l.productId)
    if (!p) return 'One of the products no longer exists. Edit the bill first.'
    // sold and free lines of one product together
    const qty = inv.lines.filter((x) => x.productId === l.productId).reduce((s, x) => s + x.qty, 0)
    if (qty > availableQty(db, p)) return `Only ${fmt(Math.max(availableQty(db, p), 0))} ${p.unit} of ${p.name} is free to sell. Edit the bill or add stock first.`
  }
  return ''
}
