/** Table columns shared by more than one screen. */
import type { Purchase } from '@/core/backend/business.types'
import { Pill, type Column } from '@/ui'
import { day, money, qty } from '../format'

/** Supplier bills: on Suppliers (all bills) and Warehouse (goods still to arrive). */
export const purchaseCols: Column<Purchase>[] = [
  { label: 'Bill', render: (p) => p.billNo || '—', primary: true },
  { label: 'Date', render: (p) => day(p.date) },
  { label: 'Supplier', render: (p) => p.supplier.name },
  { label: 'Product', render: (p) => p.product.name },
  { label: 'Qty', render: (p) => qty(p.qty, p.product.unit), align: 'right' },
  { label: 'Amount', render: (p) => money(p.amount), align: 'right', exportValue: (p) => p.amount ?? '' },
  { label: 'Goods', render: (p) => (p.pending ? <Pill tone="warn">Expected {day(p.expected)}</Pill> : <Pill tone="good">Received {qty(p.received)}</Pill>) },
]
