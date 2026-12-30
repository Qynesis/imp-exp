import { useState } from 'react'
import { byId, fmt, invoiceDelivery, num, pendingSubInvoices, todayISO } from '@shared/domain'
import { useBooks } from '@/core/store/context'
import { Field, FormSheet } from '@/ui'

export function PlanSubInvoiceSheet({ invoiceId }: { invoiceId: string }) {
  const { db, act, session } = useBooks()
  const [qty, setQty] = useState<Record<string, string>>({})
  const inv = byId(db.invoices, invoiceId)
  if (!inv) return null
  const assigned = pendingSubInvoices(db, invoiceId).flatMap((s) => s.lines)
  const rows = invoiceDelivery(db, inv).lines.map((l) => ({
    ...l, available: l.remaining - assigned.reduce((sum, x) => sum + (x.productId === l.productId ? x.qty : 0), 0),
  })).filter((l) => l.available > 1e-9)
  return (
    <FormSheet title={`New sub-invoice · ${invoiceId}`} submit="Send for approval"
      note="Create a numbered sub-invoice under this invoice and send it to the Superadmin or an authorized admin. Plan all partial shipments before the first dispatch. Stock moves on dispatch."
      onSubmit={() => {
        const lines = rows.map(({ productId }) => ({ productId, qty: num(qty[productId] || '0') })).filter((l) => l.qty !== 0)
        return act('planSubInvoice', { invoiceId, createdBy: session.userId, date: todayISO(), lines }) ?? undefined
      }}>
      {!rows.length && <p>All remaining goods are already assigned.</p>}
      {rows.map((l) => (
        <Field key={l.productId} label={l.name} hint={`${fmt(l.available)} ${l.unit} unassigned`}>
          <input className="in" type="number" min="0" max={l.available} step="any" placeholder="0"
            value={qty[l.productId] || ''} onChange={(e) => setQty({ ...qty, [l.productId]: e.target.value })} />
        </Field>
      ))}
    </FormSheet>
  )
}
