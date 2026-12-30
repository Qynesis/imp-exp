import { useState } from 'react'
import { byId, dealerLedger, num, receivables, tk, todayISO, moneySymbol, type Attachment } from '@shared/domain'
import { MethodSelect } from '@/components/MethodSelect'
import { useBooks } from '@/core/store/context'
import { AttachField } from '@/components/attachments/Attachments'
import { useMessaging, vars } from '@/features/messages/useMessaging'
import { Field, FormSheet, useForm, useToast } from '@/ui'

/** Take money from a dealer against what they owe. */
export function CollectSheet({ dealerId, invoiceId }: { dealerId?: string; invoiceId?: string }) {
  const msg = useMessaging()
  const { db, act, saveNow, sync, syncStatus } = useBooks()
  const toast = useToast()
  const [v, set, bind, nbind] = useForm(() => {
    const start = dealerId || receivables(db).rows[0]?.dealer.id || db.dealers[0]?.id || ''
    return { dealerId: start, invoiceId: invoiceId || '', amount: '', transactionRef: '', method: 'Cash', collectedBy: byId(db.dealers, start)?.salesId || '', date: todayISO() }
  })
  const led = byId(db.dealers, v.dealerId) ? dealerLedger(db, v.dealerId) : null
  const limit = v.invoiceId ? led?.open.find((x) => x.id === v.invoiceId)?.out ?? 0 : led?.due ?? 0
  const [uploading, setUploading] = useState(false)
  const amount = num(v.amount)
  const [files, setFiles] = useState<Attachment[]>([])
  return (
    <FormSheet title={invoiceId ? `Record payment · ${invoiceId}` : 'Collect from dealer'} crumb="Cashbook and dues" submit={uploading ? 'Uploading receipts…' : 'Save payment'}
      note={invoiceId ? `Outstanding on ${invoiceId} · ${tk(limit)}. Enter a partial payment or select the full balance.` : led ? `${led.dealer.name} owes ${tk(led.due)}. The amount is taken off the oldest invoice first unless you pick one.` : 'Add a dealer first.'}
      onSubmit={async () => {
        if (uploading) return 'Wait for the receipt upload to finish.'
        if (!v.date) return 'Choose the payment date.'
        if (!/^(?:\d+|\d{1,3}(?:,\d{2,3})*,\d{3})?(?:\.\d{1,2})?$/.test(v.amount.trim()) || !Number.isSafeInteger(Math.round(amount * 100))) return 'Enter a valid amount with up to two decimal places.'
        if (!led) return 'Choose a dealer.'
        if (v.invoiceId && amount > limit) return `Only ${tk(limit)} is due on this invoice.`
        if (amount <= 0) return 'Enter the amount collected.'
        if (Math.round(amount * 100) > Math.round(led.due * 100)) return `That is more than the ${tk(led.due)} this dealer owes.`
        const refused = act('collect', { dealerId: v.dealerId, invoiceId: v.invoiceId, amount, method: v.method, collectedBy: v.collectedBy, date: v.date, transactionRef: v.transactionRef.trim() || undefined, attachments: files.length ? files : undefined })
        if (refused) return refused
        const error = await saveNow()
        if (error) return error
        if ((syncStatus?.() ?? sync) === 'offline') {
          toast('Payment queued for sync')
          return
        }
        toast(`${tk(amount)} collected from ${led.dealer.name}`)
        // the receipt message, when set to go by itself; the books do not show this payment yet
        void msg.auto('payment', v.dealerId, vars.payment(db, v.dealerId, amount, v.date, amount), v.invoiceId)
      }}>
      <Field label="Dealer">
        <select disabled={!!invoiceId} className="in" value={v.dealerId} onChange={(e) => {
          set('dealerId', e.target.value)
          set('invoiceId', '')
          set('collectedBy', byId(db.dealers, e.target.value)?.salesId || '')
        }}>
          {db.dealers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </Field>
      <Field label="Against invoice">
        <select {...bind('invoiceId')} disabled={!!invoiceId}>
          <option value="">Oldest due first</option>
          {led?.open.filter((x) => x.id !== 'opening').map((x) => <option key={x.id} value={x.id}>{x.label} · due {tk(x.out)}</option>)}
        </select>
      </Field>
      <Field label={`Amount received (${moneySymbol()})`} hint={limit > 0 ? <button type="button" className="link" onClick={() => set('amount', String(limit))}>Full due {tk(limit)}</button> : undefined}>
        <input {...nbind('amount')} placeholder="0" />
      </Field>
      <Field label="Payment method"><MethodSelect {...bind('method')} /></Field>
      <Field label="Transaction ID or receipt number" hint="Optional">
        <input {...bind('transactionRef')} maxLength={100} autoComplete="off" placeholder={v.method === 'Cash' ? 'Written receipt number' : 'Transaction or cheque number'} />
      </Field>
      <Field label="Collected by">
        <select {...bind('collectedBy')}>
          <option value="">Office</option>
          {db.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </Field>
      <Field label="Date"><input type="date" {...bind('date')} /></Field>
      {invoiceId && <div className="note wide" aria-live="polite">
        Due now {tk(limit)} · {amount > limit ? 'Amount exceeds invoice balance' : `Due after payment ${tk(limit - Math.max(0, amount))}`}
      </div>}
      <AttachField value={files} onChange={setFiles} onBusy={setUploading} receiptsOnly
        label="Written receipt" button="Upload receipt photos" hint="Optional · photos or PDF" />
    </FormSheet>
  )
}
