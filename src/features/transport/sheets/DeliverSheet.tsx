import { levelFor, byId, fmt, invoiceDelivery, invoiceDue, num, tk, todayISO, trips } from '@shared/domain'
import { useBooks } from '@/core/store/context'
import { Field, FormSheet, useForm, useToast } from '@/ui'

/** Close a trip as delivered, with who received the goods. */
export function DeliverSheet({ tripId }: { tripId: string }) {
  const { db, act, session, saveNow, syncStatus } = useBooks()
  const canCollect = levelFor(db, session.userId, 'sell') === 'edit' || levelFor(db, session.userId, 'cashbook') === 'edit'
  const toast = useToast()
  const t = byId(trips(db), tripId)
  const dealer = byId(db.dealers, t?.dealerId)
  const inv = byId(db.invoices, t?.invoiceId)
  const left = inv ? invoiceDelivery(db, inv) : null
  // cash on delivery: what is still due on the bill is collected as the goods arrive
  const due = canCollect && inv && inv.terms === 'cod' ? Math.max(invoiceDue(db, inv), 0) : 0
  const [v, , bind] = useForm({ date: todayISO(), receivedBy: dealer?.owner || '', note: '', goods: 'all', cash: due > 0 ? String(Math.round(due * 100) / 100) : '', cashMethod: 'Cash' })
  if (!t) return null
  return (
    <FormSheet title="Mark delivered" crumb={`Trip ${t.id}`} submit="Mark delivered"
      onSubmit={async () => {
        if (inv && due > 0 && num(v.cash) > due + 0.005) return `Collected now can be at most the ${tk(due)} still due on the bill.`
        // the bill's goods leave stock with the trip, unless they are recorded separately
        if (inv && left && left.remainingUnits > 0 && v.goods === 'all') {
          const refused = act('recordDelivery', { siteId: inv.warehouseId || undefined, invoiceId: inv.id, date: v.date || todayISO(), lines: left.lines.filter((l) => l.remaining > 0).map((l) => ({ productId: l.productId, qty: l.remaining })), via: 'own', tripId: t.id, receivedBy: v.receivedBy.trim(), note: v.note.trim() })
          if (refused) return `${refused}. Choose “Record the goods separately” to deliver part.`
        }
        if (inv && due > 0 && num(v.cash) > 0) {
          const why = act('collect', { dealerId: inv.dealerId, invoiceId: inv.id, amount: num(v.cash), method: v.cashMethod, collectedBy: '', date: v.date || todayISO() })
          if (why) return why
        }
        const refused = act('setTripStatus', { id: t.id, status: 'done', date: v.date || todayISO(), receivedBy: v.receivedBy.trim(), deliveryNote: v.note.trim() })
        const error = refused ?? await saveNow()
        if (error) return error
        toast(syncStatus?.() === 'offline' ? 'Trip update queued for sync' : `${t.id} delivered`)
      }}>
      <Field label="Delivered on"><input type="date" {...bind('date')} /></Field>
      <Field label="Received by" hint="Who signed the challan"><input {...bind('receivedBy')} placeholder="Name" /></Field>
      {inv && left && left.remainingUnits > 0 && (
        <Field label={`Goods on bill ${inv.id}`} hint={`${fmt(left.remainingUnits)} units still to deliver on this bill`}>
          <select {...bind('goods')}><option value="all">All of it went on this trip</option><option value="none">Record the goods separately (part delivery)</option></select>
        </Field>
      )}
      {inv && due > 0 && (
        <>
          <Field label={`Cash collected (${tk(due)} due on ${inv.id})`} hint="Cash on delivery: the bill stays due until this is collected"><input {...bind('cash')} inputMode="decimal" placeholder="0" /></Field>
          <Field label="Collected as"><select {...bind('cashMethod')}>{['Cash', 'Bank', 'bKash', 'Nagad', 'Rocket'].map((m) => <option key={m} value={m}>{m}</option>)}</select></Field>
        </>
      )}
      <Field label="Delivery note" wide><input {...bind('note')} placeholder="e.g. 2 cartons wet, taken back" /></Field>
    </FormSheet>
  )
}
