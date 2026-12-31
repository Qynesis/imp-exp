import { useState } from 'react'
import { useSession } from '@/core/backend'
import { shipmentHistory, siteLabel, canReviewSubInvoices, dealerLedger, levelFor, tk, pendingSubInvoices, availableQty, byId, fdate, fmt, invoiceDelivery, todayISO, TRIP_STATUS, trips, type Db, type Invoice } from '@shared/domain'
import { go } from '@/core/router'
import { accessGuard, useBooks } from '@/core/store/context'
import { ClipButton, FileList } from '@/components/attachments/Attachments'
import { CollectSheet } from '@/features/dealers/sheets/CollectSheet'
import { parcelDefaults, useCourier } from '@/features/courier/useCourier'
import { BookCourierSheet } from '@/features/courier/BookCourierSheet'
import { ParcelDetailSheet } from '@/features/courier/ParcelDetailSheet'
import { subInvoiceNumber } from '@/features/deliveries/shipmentValues'
import { DeliveryChallan } from '@/features/deliveries/DeliveryChallan'
import { CloseRestSheet } from '@/features/deliveries/sheets/CloseRestSheet'
import { PlanSubInvoiceSheet } from '@/features/deliveries/sheets/PlanSubInvoiceSheet'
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
  const { db, act, saveNow, syncStatus, session } = useBooks()
  const print = usePrint()
  const confirm = useConfirm()
  const [copy, setCopy] = useState<InvoiceCopy>('customer')
  const { records, user, isSuperadmin, isAdmin: admin } = useSession()
  const reviewer = canReviewSubInvoices(user)
  const courier = useCourier()
  const [siteId, setSiteId] = useState('')
  const [decliningPlan, setDecliningPlan] = useState('')
  const [planReason, setPlanReason] = useState('')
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
  const assigned = byId(db.warehouses || [], inv.warehouseId || '')
  const history = inv.warehouseId ? shipmentHistory(db, inv,
    (db.subInvoices || []).filter((s) => s.invoiceId === inv.id),
    (db.deliveries || []).filter((x) => x.invoiceId === inv.id)) : []
  const warehouseOnly = !admin && !isSuperadmin && levelFor(db, session.userId, 'sell') === 'none' &&
    (levelFor(db, session.userId, 'warehouse') !== 'none' || levelFor(db, session.userId, 'deliveries') !== 'none')
  const ready = inv.warehouseId !== null
  const canProcess = canEdit && ready && (!inv.warehouseId || admin || isSuperadmin ||
    levelFor(db, session.userId, 'warehouse') === 'edit' || levelFor(db, session.userId, 'deliveries') === 'edit')
  const final = inv.status === 'final'
  const trip = trips(db).find((t) => t.invoiceId === inv.id && t.status !== 'cancelled')
  const parcel = (db.parcels || []).find((p) => p.invoiceId === inv.id && !p.status.startsWith('cancel'))
  const dl = final ? invoiceDelivery(db, inv) : null
  const shipments = (db.deliveries || []).filter((x) => x.invoiceId === inv.id && !x.cancelled)
  const pending = pendingSubInvoices(db, inv.id)
  const createSubInvoice = () => sheets.open(PlanSubInvoiceSheet, { invoiceId: inv.id })
  const approver = admin || isSuperadmin
  /** run an action and wait for the server's answer; a refusal stays in the sheet */
  const run = async (what: string, name: Parameters<typeof act>[0], payload: unknown, done: string, closeAfter: boolean) => {
    setErr('')
    setBusy(what)
    const why = act(name, payload as never) ?? (await saveNow())
    setBusy('')
    if (why) return setErr(why)
    toast(syncStatus?.() === 'offline' ? 'Change queued. It will be confirmed when the connection returns.' : done)
    if (closeAfter) close()
  }
  const handoff = async () => {
    const site = byId(db.warehouses || [], siteId)
    if (!site || !(admin || isSuperadmin)) return
    if (!(await confirm({ title: 'Send to warehouse?', message: `${siteLabel(site)} will process ${inv.id} and all its sub-invoices.`, confirmLabel: 'Send to warehouse' }))) return
    setBusy('handoff')
    setErr('')
    const why = act('sendInvoiceToWarehouse', { invoiceId, siteId, warehouseSentById: session.userId, date: todayISO() }) ?? await saveNow()
    setBusy('')
    if (why) return setErr(why)
    if (syncStatus?.() === 'offline') return toast('Warehouse assignment queued for sync')
    toast(`${inv.id} sent to ${siteLabel(site)}`)
    const dealer = byId(db.dealers, inv.dealerId)
    if (!parcel && db.company.courier?.autoBook && dealer?.courier && db.company.courier.provider !== 'manual') {
      const req = parcelDefaults(db, inv)
      if (!req.phone || !req.address) return toast(`Courier not booked: ${dealer.name} has no phone or address`)
      try {
        const id = await courier.book(req, { invoice: { ...inv, warehouseId: siteId } })
        toast(`Courier booked for ${inv.id} · ${id}`)
      } catch (error) {
        toast(`Courier not booked: ${error instanceof Error ? error.message : 'try again from the invoice'}`)
      }
    }
  }
  const review = async (id: string, decision: 'approved' | 'declined') => {
    await run(id, 'reviewSubInvoice', { invoiceId, id, decidedBy: session.userId, decision, date: todayISO(), reason: decision === 'declined' ? planReason.trim() : undefined },
      decision === 'approved' ? 'Sub-invoice approved for dispatch' : 'Sub-invoice declined', false)
  }
  const approve = async () => {
    const short = shortOf(db, inv)
    if (short) return setErr(short)
    await run('approve', 'approveInvoice', { id: inv.id, date: todayISO() }, 'Approved. Choose a warehouse in the Awaiting warehouse list.', true)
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
          {ready && final && dl && dl.remainingUnits > 0 && (parcel
            ? <Button variant="secondary" icon="parcel" onClick={() => sheets.open(ParcelDetailSheet, { parcelId: parcel.id })}>Parcel {parcel.consignmentId}</Button>
            : <Button variant="secondary" icon="parcel" onClick={() => sheets.open(BookCourierSheet, { invoiceId: inv.id })}>Book courier</Button>)}
          {ready && final && dl && dl.remainingUnits > 0 && (trip
            ? <Button variant="secondary" icon="truck" onClick={() => sheets.open(TripDetailSheet, { tripId: trip.id })}>{trip.id} · {TRIP_STATUS[trip.status]}</Button>
            : <Button variant="secondary" icon="truck" onClick={() => sheets.open(TripSheet, { purpose: 'delivery', dealerId: inv.dealerId, invoiceId: inv.id })}>Arrange trip</Button>)}
          <Button variant="secondary" icon="print" onClick={() => print(<InvoiceDoc db={db} inv={inv} copy="customer" />)}>Customer copy</Button>
          {!warehouseOnly && <Button variant="secondary" icon="print" onClick={() => print(<InvoiceDoc db={db} inv={inv} copy="office" />)}>Office copy</Button>}
          {!warehouseOnly && <Button variant="secondary" icon="print" onClick={() => print(<InvoiceCopies db={db} inv={inv} />)}>Print both</Button>}
          {!final && records.edit && <Button variant="secondary" icon="edit" disabled={!!busy} onClick={edit}>Edit</Button>}
          {!final && canEdit && <Button variant="danger" icon="trash" loading={busy === 'remove'} disabled={!!busy} onClick={() => void remove()}>Delete</Button>}
          {inv.status === 'pending' && approver && !declining && <Button variant="secondary" icon="close" disabled={!!busy} onClick={() => setDeclining(true)}>Decline</Button>}
          {inv.status === 'pending' && approver && <Button icon="check" loading={busy === 'approve'} disabled={!!busy} onClick={() => void approve()}>{busy === 'approve' ? 'Approving…' : 'Approve'}</Button>}
          {final && dl && dl.remainingUnits > 0 && !pending.length && canProcess && <Button icon="check" onClick={() => sheets.open(DeliverSheet, { invoiceId: inv.id })}>Deliver</Button>}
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
      {dl && dl.remainingUnits > 0 && (!ready || (!assigned && !inv.sample && canEdit && (admin || isSuperadmin))) && (
        <div className="delivery-box">
          <b>{ready ? 'Assign remaining goods to a warehouse' : 'Approved · awaiting warehouse'}</b>
          {canEdit && (admin || isSuperadmin) ? (
            db.warehouses?.length ? <div className="warehouse-handoff">
              <select className="in" aria-label="Processing warehouse" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
                <option value="">Choose a warehouse</option>
                {db.warehouses.map((site) => <option key={site.id} value={site.id}>{siteLabel(site)}{site.manager ? ` · ${site.manager}` : ''}</option>)}
              </select>
              <Button icon="send" disabled={!siteId || !!busy} loading={busy === 'handoff'} onClick={() => void handoff()}>Send to warehouse</Button>
            </div> : <p>Add a location in <a href="#/warehouse/sites" onClick={close}>Warehouse → Warehouses</a> first.</p>
          ) : <p>An Admin or Superadmin must select a warehouse before processing.</p>}
        </div>
      )}
      {assigned && <p className="note">Processing warehouse · <b>{siteLabel(assigned)}</b>{inv.warehouseSentOn && ` · Sent ${fdate(inv.warehouseSentOn)}`}</p>}
      {history.length > 0 && <details className="invoice-history" open>
        <summary>Warehouse tracking</summary>
        <ol>{history.map((event, index) => <li key={index}>
          <time dateTime={event.date}>{event.date ? fdate(event.date) : 'Date unavailable'}</time>
          <span>{event.text}</span>
        </li>)}</ol>
      </details>}
      {dl && !warehouseOnly && <InvoicePayment inv={inv} />}
      {dl && (
        <div className="delivery-box">
          <div className="delivery-head">
            <b><Icon name="truck" size={16} /> Delivery</b>
            <Pill tone={dl.status === 'delivered' ? 'good' : dl.status === 'partial' ? 'info' : 'warn'}>{dl.status === 'delivered' ? 'Delivered in full' : dl.status === 'partial' ? 'Part delivered' : 'Waiting for delivery'}</Pill>
            {canProcess && !pending.length && dl.remainingUnits > 0 && <button type="button" className="link" onClick={() => sheets.open(CloseRestSheet, { invoiceId: inv.id })}>Close the rest</button>}
            {canEdit && dl.lines.some((l) => l.returnable > 0) && <button type="button" className="link" onClick={() => sheets.open(ReturnSheet, { invoiceId: inv.id })}>Record a return</button>}
            {final && records.edit && !inv.sample && <button type="button" className="link" onClick={() => sheets.open(ReplacementsSheet, { invoiceId: inv.id })}>{inv.lines.some((l) => l.free === 'replacement') ? 'Edit replacements' : 'Give a replacement'}</button>}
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
          {ready && (shipments.length > 0 || dl.remainingUnits > 0) && (
            <div className="rows flush sub-invoices">
              <div className="delivery-head">
                <b>Sub-invoices ({shipments.length + pending.length})</b>
                {canProcess && !inv.sample && !shipments.length && dl.remainingUnits > 0 && <Button size="sm" onClick={createSubInvoice}>{shipments.length + pending.length ? 'Add another sub-invoice' : 'Create sub-invoice'}</Button>}
              </div>
              {!shipments.length && !inv.sample && <small>Plan all partial shipments before the first dispatch.</small>}
              {pending.map((plan) => (
                <div className="row" key={plan.id}>
                  <span className="name two-line">
                    <b>{subInvoiceNumber(plan)}</b>
                    <small>{fdate(plan.date)} · {plan.status === 'approved' ? 'Approved for dispatch' : plan.status === 'declined' ? 'Declined' : 'Awaiting approval'}{plan.decidedByName && ` · ${plan.decidedByName}`}</small>
                    {plan.status === 'declined' && <small className="t-warn">{plan.decisionNote}{!shipments.length && ' · Cancel and create a corrected sub-invoice.'}</small>}
                    <small>{plan.lines.map((l) => `${fmt(l.qty)} × ${dl.lines.find((x) => x.productId === l.productId)?.name || l.productId}`).join(', ')}</small>
                  </span>
                  {canEdit && reviewer && plan.status === 'pending' && (decliningPlan === plan.id ?
                    <div className="sub-decline">
                      <input className="in" placeholder="Reason for declining" aria-label="Reason for declining" maxLength={500} value={planReason} onChange={(e) => setPlanReason(e.target.value)} />
                      <Button size="sm" variant="danger" disabled={!!busy || planReason.trim().length < 3} onClick={() => void review(plan.id, 'declined')}>Confirm decline</Button>
                      <Button size="sm" variant="ghost" onClick={() => setDecliningPlan('')}>Back</Button>
                    </div> : <>
                      <Button size="sm" disabled={!!busy} onClick={() => void review(plan.id, 'approved')}>Approve</Button>
                      <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => { setDecliningPlan(plan.id); setPlanReason('') }}>Decline</Button>
                    </>)}
                  {canProcess && <>
                    {plan.status === 'approved' && <Button size="sm" disabled={!!busy} onClick={() => sheets.open(DeliverSheet, { invoiceId, subInvoiceId: plan.id })}>Dispatch</Button>}
                    <button className="link" type="button" disabled={!!busy} onClick={async () => {
                      if (await confirm({ title: 'Cancel sub-invoice?', message: 'These goods will be available for another sub-invoice.', confirmLabel: 'Cancel sub-invoice', destructive: true }))
                        await run('cancelPlan', 'cancelSubInvoice', { invoiceId, id: plan.id }, 'Sub-invoice cancelled', false)
                    }}>Cancel</button>
                  </>}
                </div>
              ))}
              {!pending.length && !shipments.length && <small>Choose the products for each dispatch. The balance stays on this invoice.</small>}
              {shipments.map((x) => (
                <div key={x.id} className="row">
                  <span className="name two-line">
                    <button type="button" className="link" onClick={() => sheets.open(SubInvoiceSheet, { deliveryId: x.id })}>{subInvoiceNumber(x)} · Dispatched {fdate(x.date)}</button>
                    <small>{x.lines.map((l) => {
                      const item = dl.lines.find((line) => line.productId === l.productId)
                      return `${fmt(l.qty)} ${item?.unit || ''} ${item?.name || l.productId}`
                    }).join(', ')}</small>
                  </span>
                  <button type="button" className="link" onClick={() => print(<DeliveryChallan db={db} x={x} subInvoice />)}>Print sub-invoice</button>
                  <button type="button" className="link" onClick={() => print(<DeliveryChallan db={db} x={x} />)}>Challan</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {!warehouseOnly && <div className="btn-row tight-row">
        <Button size="sm" variant={copy === 'customer' ? 'primary' : 'ghost'} onClick={() => setCopy('customer')}>Customer copy</Button>
        <Button size="sm" variant={copy === 'office' ? 'primary' : 'ghost'} onClick={() => setCopy('office')}>Office copy</Button>
      </div>}
      <div className="invoice-wrap"><InvoiceDoc db={db} inv={inv} copy={warehouseOnly ? 'customer' : copy} /></div>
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


const SubInvoiceSheet: SheetComponent<{ deliveryId: string }> = ({ deliveryId }) => {
  const { db } = useBooks()
  const print = usePrint()
  const { close } = useSheetItem()
  const x = byId(db.deliveries || [], deliveryId)
  if (!x || x.cancelled) return null
  const inv = byId(db.invoices, x.invoiceId)
  const document = <DeliveryChallan db={db} x={x} subInvoice />
  return (
    <Sheet title={subInvoiceNumber(x)} crumb="Sub-invoice" wide footer={
      <>
        <Button variant="secondary" onClick={close}>Back to invoice</Button>
        <Button icon="print" onClick={() => print(document)}>Print sub-invoice</Button>
      </>
    }>
      {inv && <InvoicePayment inv={inv} />}
      <div className="invoice-wrap">{document}</div>
    </Sheet>
  )
}
SubInvoiceSheet.readOnlySafe = true


function InvoicePayment({ inv }: { inv: Invoice }) {
  const { db, session } = useBooks()
  const sheets = useSheets()
  if (levelFor(db, session.userId, 'sell') === 'none' && levelFor(db, session.userId, 'cashbook') === 'none') return null
  if (inv.sample || inv.status !== 'final' || !byId(db.dealers, inv.dealerId)) return null
  const debt = dealerLedger(db, inv.dealerId).debts.find((d) => d.id === inv.id)
  if (!debt) return null
  const due = debt.out
  const allowed = !accessGuard.readonly && (levelFor(db, session.userId, 'sell') === 'edit' ||
    levelFor(db, session.userId, 'cashbook') === 'edit')
  return (
    <div className="delivery-box">
      <div className="delivery-head">
        <b>Payments · {inv.id}</b>
        {due > 0 ? <>
          <Pill tone="warn">Due {tk(due)}</Pill>
          {allowed && <Button size="sm" icon="wallet" onClick={() => sheets.open(CollectSheet, { dealerId: inv.dealerId, invoiceId: inv.id })}>Record payment</Button>}
        </> : <Pill tone="good">Paid</Pill>}
      </div>
      <div className="rows flush">
        {inv.received > 0 && <div className="row">
          <span className="name">At sale · {inv.method} · {fdate(inv.date)}</span>
          <span className="amt">{tk(inv.received)}</span>
        </div>}
        {debt.allocations.map(({ payment, amount }) => (
          <div key={payment.id} className="row">
            <span className="name two-line">
              <b>{payment.method} · {fdate(payment.date)}</b>
              <small>{payment.transactionRef ? `Ref. ${payment.transactionRef} · ` : ''}{payment.id}</small>
            </span>
            {allowed ? <ClipButton target="collection" id={payment.id} files={payment.attachments || []} title={payment.id} />
              : <FileList files={payment.attachments || []} />}
            <span className="amt">{tk(amount)}</span>
          </div>
        ))}
        {debt.credited > 0 && <div className="row"><span className="name">Credits</span><span className="amt">{tk(debt.credited)}</span></div>}
      </div>
    </div>
  )
}
