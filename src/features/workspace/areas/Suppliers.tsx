import { useState } from 'react'
import { useGetPurchasesQuery, useGetSupplierPaymentsQuery, useGetSuppliersQuery } from '@/core/backend/endpoints/purchasing.api'
import type { Supplier, SupplierPayment } from '@/core/backend/business.types'
import { useCan } from '@/core/backend'
import { Button, Card, Pill, useSheets, type Column } from '@/ui'
import { PaySupplierSheet, PurchaseSheet, SupplierSheet } from '../forms/buying'
import { PageHead } from '../parts'
import { purchaseCols } from './columns'
import { SearchBar, ServerTable, Tabs } from '../kit'
import { day, LIST_SIZE, money, useSearch } from '../format'

const baseSupplierCols: Column<Supplier>[] = [
  { label: 'Supplier', render: (s) => s.name, primary: true },
  { label: 'Contact', render: (s) => s.contact || '—' },
  { label: 'Phone', render: (s) => s.phone || '—' },
  { label: 'Goods', render: (s) => s.goods || '—' },
  { label: 'Bought', render: (s) => money(s.purchased), align: 'right' },
  { label: 'Paid', render: (s) => money(s.paid), align: 'right' },
  { label: 'We owe', render: (s) => ((s.due ?? 0) > 0 ? <Pill tone="warn">{money(s.due)}</Pill> : money(s.due)), align: 'right', exportValue: (s) => s.due ?? 0 },
  { label: 'Goods awaited', render: (s) => s.pendingBills || '—', align: 'right' },
]
const paymentCols: Column<SupplierPayment>[] = [
  { label: 'Date', render: (p) => day(p.date), primary: true },
  { label: 'Supplier', render: (p) => p.supplier.name },
  { label: 'Bill', render: (p) => p.purchase?.billNo || 'Oldest first' },
  { label: 'Method', render: (p) => p.method },
  { label: 'Note', render: (p) => p.note || '—' },
  { label: 'Amount', render: (p) => money(p.amount), align: 'right', exportValue: (p) => p.amount },
]

type View = 'suppliers' | 'bills' | 'payments'

export default function Suppliers() {
  const [view, setView] = useState<View>('suppliers')
  const canEdit = useCan('suppliers', 'edit')
  const sheets = useSheets()
  const supplierCols: Column<Supplier>[] = [
    ...baseSupplierCols,
    ...(canEdit ? [{ label: '', exportValue: () => '', render: (s: Supplier) => (
      <div className="ws-row-actions">
        <Button size="sm" variant="secondary" onClick={() => sheets.open(SupplierSheet, { supplier: s })}>Edit</Button>
        <Button size="sm" variant="secondary" onClick={() => sheets.open(PurchaseSheet, { supplierId: s.id })}>Purchase</Button>
        {(s.due ?? 0) > 0 && <Button size="sm" onClick={() => sheets.open(PaySupplierSheet, { supplier: s })}>Pay</Button>}
      </div>
    ) }] : []),
  ]
  const s = useSearch()
  const suppliers = useGetSuppliersQuery({ q: s.q, withDue: true, size: LIST_SIZE }, { skip: view !== 'suppliers' })
  const bills = useGetPurchasesQuery({ q: s.q, size: LIST_SIZE }, { skip: view !== 'bills' })
  const payments = useGetSupplierPaymentsQuery({ q: s.q, size: LIST_SIZE }, { skip: view !== 'payments' })
  return (
    <>
      <PageHead title="Suppliers" sub="Who we buy raw materials and packaging from, on cash or credit."
        action={canEdit && (
          <div className="ws-row-actions">
            <Button variant="secondary" icon="wallet" onClick={() => sheets.open(PaySupplierSheet, {})}>Pay supplier</Button>
            <Button variant="secondary" icon="cart" onClick={() => sheets.open(PurchaseSheet, {})}>New purchase</Button>
            <Button icon="plus" onClick={() => sheets.open(SupplierSheet, {})}>Add supplier</Button>
          </div>
        )} />
      <Tabs label="View" value={view} onChange={setView} options={[{ value: 'suppliers', label: 'Suppliers' }, { value: 'bills', label: 'Bills' }, { value: 'payments', label: 'Payments' }]} />
      <Card>
        {view !== 'payments' && <SearchBar value={s.text} onChange={s.setText} placeholder={view === 'suppliers' ? 'Search name, phone or goods' : 'Search bill, product or supplier'} />}
        {view === 'suppliers' && <ServerTable query={suppliers} columns={supplierCols} exportName="suppliers" empty="No suppliers yet." searching={!!s.q} />}
        {view === 'bills' && <ServerTable query={bills} columns={purchaseCols} exportName="supplier-bills" empty="No supplier bills yet." searching={!!s.q} />}
        {view === 'payments' && <ServerTable query={payments} columns={paymentCols} exportName="supplier-payments" empty="No payments yet." />}
      </Card>
    </>
  )
}
