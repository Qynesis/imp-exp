import type { Delivery, Invoice } from '@shared/domain'

// Warehouse quantities combine paid and free units. Never guess which rate shipped.
export function shipmentValues(inv: Pick<Invoice, 'lines'>, shipment: Pick<Delivery, 'lines'>) {
  const lines = shipment.lines.map(({ productId, qty }) => {
    const rates = new Set(inv.lines.filter((l) => l.productId === productId).map((l) => l.free ? 0 : l.price))
    if (rates.size !== 1) return null
    const [rate] = rates
    return { rate, amount: rate * qty }
  })
  const total = lines.reduce<number | null>((sum, line) => sum === null || !line ? null : sum + line.amount, 0)
  return { lines, total }
}

/** Stable across sorting, backdating and undo of another shipment. */
export const subInvoiceNumber = (x: Pick<Delivery, 'invoiceId' | 'id' | 'subInvoiceId'>) => `${x.invoiceId}/${x.subInvoiceId || x.id}`
