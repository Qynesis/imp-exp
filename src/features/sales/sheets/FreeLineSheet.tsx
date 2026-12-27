import { useState } from 'react'
import { availableQty, byId, fdate, fmt, num, type InvoiceLine } from '@shared/domain'
import { useBooks } from '@/core/store/context'
import { go } from '@/core/router'
import { Field, FormSheet } from '@/ui'

export interface FreeLine {
  productId: string
  qty: number
  free: NonNullable<InvoiceLine['free']>
  returnId?: string
}

/**
 * Goods given free on a bill.
 *  - replacement: a finished product sent in place of goods that came back or were damaged; it can be
 *    tied to one of the dealer's returns, which fills in the product and quantity.
 *  - gift: one of the gift items (bags, T-shirts…) kept in stock under Raw materials → Gift items.
 * Both leave stock through Delivery like any line, and their cost counts as cost of the sale.
 */
export function FreeLineSheet({ mode, dealerId, onAdd }: { mode: FreeLine['free']; dealerId: string; onAdd: (line: FreeLine) => void }) {
  const { db } = useBooks()
  const gift = mode === 'gift'
  const bonus = mode === 'bonus'
  const pool = db.products.filter((p) => p.kind === (gift ? 'gift' : 'finished') && !p.archived)
  // the dealer's returns, newest first, to replace against
  const returns = gift || bonus ? [] : (db.returns || []).filter((r) => r.dealerId === dealerId && !r.sample).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 30)
  const [returnId, setReturnId] = useState('')
  const [productId, setProductId] = useState(pool[0]?.id || '')
  const [qty, setQty] = useState('')
  const p = byId(db.products, productId)
  const pickReturn = (id: string) => {
    setReturnId(id)
    const r = byId(returns, id)
    const first = r?.lines.find((l) => pool.some((x) => x.id === l.productId))
    if (first) {
      setProductId(first.productId)
      setQty(String(first.qty))
    }
  }
  const title = gift ? 'Add a gift' : bonus ? 'Add a free product' : 'Add a replacement'
  const note = !pool.length
    ? gift ? 'No gift items yet. Add bags, T-shirts and other gifts under Raw materials → Gift items, then order or buy them into stock.' : 'No finished products to give.'
    : p ? `${fmt(Math.max(availableQty(db, p), 0))} ${p.unit} free in stock. Given free: the dealer pays nothing for it; it leaves stock on delivery and its cost counts as cost of the sale.` : ''
  return (
    <FormSheet title={title} crumb="Sell to dealer" submit={gift ? 'Add gift' : bonus ? 'Add free product' : 'Add replacement'} note={note}
      onSubmit={() => {
        if (!p) return gift ? 'Choose a gift item.' : 'Choose the product to give.'
        if (num(qty) <= 0) return 'Enter the quantity.'
        if (num(qty) > availableQty(db, p)) return `Only ${fmt(Math.max(availableQty(db, p), 0))} ${p.unit} of ${p.name} is free in stock.`
        onAdd({ productId: p.id, qty: num(qty), free: mode, returnId: returnId || undefined })
      }}>
      {!gift && !bonus && (
        <Field label="Replacing" hint="Pick the return or damage it makes good, or leave it open" wide>
          <select className="in" value={returnId} onChange={(e) => pickReturn(e.target.value)}>
            <option value="">Not tied to a return</option>
            {returns.map((r) => (
              <option key={r.id} value={r.id}>
                {fdate(r.date)} · {r.condition === 'damaged' ? 'Damaged' : 'Returned'} · {r.lines.map((l) => `${fmt(l.qty)} ${byId(db.products, l.productId)?.name || ''}`).join(', ')}{r.reason ? ` · ${r.reason}` : ''}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label={gift ? 'Gift item' : bonus ? 'Free product (offer)' : 'Product given'} wide>
        <select className="in" value={productId} onChange={(e) => setProductId(e.target.value)}>
          {!pool.length && <option value="">{gift ? 'No gift items yet' : 'No products'}</option>}
          {pool.map((x) => <option key={x.id} value={x.id}>{x.name} · {fmt(Math.max(availableQty(db, x), 0))} {x.unit} in stock</option>)}
        </select>
      </Field>
      <Field label={`Quantity${p ? ` (${p.unit})` : ''}`}><input className="in" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="e.g. 2" /></Field>
      {gift && !pool.length && <button type="button" className="link" onClick={() => go('raw-materials')}>Open Raw materials</button>}
    </FormSheet>
  )
}
