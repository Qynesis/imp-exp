import { useSession } from '@/core/backend'
import { useState } from 'react'
import { availableQty, byId, fdate, fmt, invoiceDelivery, num, todayISO } from '@shared/domain'
import { useBooks } from '@/core/store/context'
import { Button, Field, Icon, Sheet, useSheetItem, useToast, type SheetComponent } from '@/ui'

interface Row {
  productId: string
  qty: string
  returnId: string
  /** the day an existing replacement was given; new rows take the date below */
  date?: string
}

/**
 * Replacements on an approved bill: give goods in place of returned or damaged ones after the bill is
 * done, and change or remove them later. Free for the dealer; they wait in Delivery like any goods.
 */
export const ReplacementsSheet: SheetComponent<{ invoiceId: string }> = ({ invoiceId }) => {
  const { db, act, saveNow } = useBooks()
  const { records } = useSession()
  const toast = useToast()
  const { close } = useSheetItem()
  const inv = byId(db.invoices, invoiceId)
  const pool = db.products.filter((p) => p.kind === 'finished' && !p.archived)
  const returns = inv ? (db.returns || []).filter((r) => r.dealerId === inv.dealerId && !r.sample).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 30) : []
  const [rows, setRows] = useState<Row[]>(() =>
    (inv?.lines ?? []).filter((l) => l.free === 'replacement').map((l) => ({ productId: l.productId, qty: String(l.qty), returnId: l.returnId || '', date: l.date || inv?.date })),
  )
  const [date, setDate] = useState(todayISO())
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  if (!inv) return null
  const dl = invoiceDelivery(db, inv)
  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const pickReturn = (i: number, id: string) => {
    const r = byId(returns, id)
    const first = r?.lines.find((l) => pool.some((p) => p.id === l.productId))
    setRow(i, first && !rows[i].qty ? { returnId: id, productId: first.productId, qty: String(first.qty) } : { returnId: id })
  }
  const save = async () => {
    if (!records.edit || inv.status !== 'final') return setErr('You need permission to edit saved records on an approved invoice.')
    setErr('')
    for (const r of rows) {
      if (!byId(db.products, r.productId)) return setErr('Choose the product for each replacement, or remove the row.')
      if (num(r.qty) <= 0) return setErr(`Enter the quantity for ${byId(db.products, r.productId)?.name}, or remove the row.`)
    }
    setBusy(true)
    const why = act('saveReplacements', { invoiceId: inv.id, date, lines: rows.map((r) => ({ productId: r.productId, qty: num(r.qty), returnId: r.returnId || undefined, date: r.date })) }) ?? (await saveNow())
    setBusy(false)
    if (why) return setErr(why)
    toast(rows.length ? 'Replacements saved. New goods wait in Delivery for the warehouse.' : 'Replacements removed')
    close()
  }
  return (
    <Sheet title={`Replacements on ${inv.id}`} crumb="Invoice" wide
      footer={
        <>
          <Button variant="secondary" onClick={close}>Cancel</Button>
          <Button icon="check" loading={busy} disabled={busy} onClick={() => void save()}>Save replacements</Button>
        </>
      }>
      <p className="t-muted">Goods given free in place of returned or damaged ones. The dealer's due does not change; the goods leave stock when the warehouse delivers them, and their cost shows in Expenses → Sales costs on the day given. A replacement already delivered cannot be lowered below what went out.</p>
      {err && <div className="err" role="alert">{err}</div>}
      <div className="form-grid">
        <Field label="Given on" hint="For new replacements"><input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <div className="rows flush">
        {rows.map((r, i) => {
          const p = byId(db.products, r.productId)
          const out = dl.lines.find((l) => l.productId === r.productId)
          return (
            <div className="form-grid" key={i}>
              <Field label="Replacing">
                <select className="in" value={r.returnId} onChange={(e) => pickReturn(i, e.target.value)}>
                  <option value="">Not tied to a return</option>
                  {returns.map((x) => (
                    <option key={x.id} value={x.id}>{fdate(x.date)} · {x.condition === 'damaged' ? 'Damaged' : 'Returned'} · {x.lines.map((l) => `${fmt(l.qty)} ${byId(db.products, l.productId)?.name || ''}`).join(', ')}</option>
                  ))}
                </select>
              </Field>
              <Field label="Product given" hint={p ? `${fmt(Math.max(availableQty(db, p), 0))} ${p.unit} free in stock${out?.delivered ? ` · ${fmt(out.delivered)} delivered on this bill` : ''}` : undefined}>
                <select className="in" value={r.productId} onChange={(e) => setRow(i, { productId: e.target.value })}>
                  <option value="">Choose…</option>
                  {pool.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </Field>
              <Field label={`Quantity${p ? ` (${p.unit})` : ''}`} hint={r.date ? `Given ${fdate(r.date)}` : 'New'}>
                <span className="btn-row tight-row">
                  <input className="in" inputMode="decimal" value={r.qty} onChange={(e) => setRow(i, { qty: e.target.value })} placeholder="e.g. 2" />
                  <button type="button" className="icon-btn" aria-label="Remove this replacement" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Icon name="trash" size={18} /></button>
                </span>
              </Field>
            </div>
          )
        })}
        {!rows.length && <p className="t-muted">No replacements on this bill yet.</p>}
      </div>
      <Button icon="plus" variant="dashed" size="sm" onClick={() => setRows([...rows, { productId: '', qty: '', returnId: '' }])}>Add a replacement</Button>
    </Sheet>
  )
}
