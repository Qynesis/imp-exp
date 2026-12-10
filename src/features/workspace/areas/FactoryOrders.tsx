import { useState } from 'react'
import { useGetFactoriesQuery, useGetFactoryOrdersQuery } from '@/core/backend/endpoints/factory.api'
import type { Factory, FactoryOrder } from '@/core/backend/business.types'
import { useCan } from '@/core/backend'
import { Button, Card, Progress, useSheets, type Column } from '@/ui'
import { FactoryOrderSheet, FactorySheet, PayFactorySheet, ReceiveFactorySheet } from '../forms/buying'
import { PageHead } from '../parts'
import { SearchBar, ServerTable, Status, Tabs } from '../kit'
import { day, LIST_SIZE, money, qty, useSearch } from '../format'

const baseOrderCols: Column<FactoryOrder>[] = [
  { label: 'Order', render: (o) => o.no, primary: true },
  { label: 'Placed', render: (o) => day(o.placed) },
  { label: 'Factory', render: (o) => o.factory.name },
  { label: 'Product', render: (o) => o.product.name },
  { label: 'Ordered', render: (o) => qty(o.qty, o.product.unit), align: 'right' },
  { label: 'Received', render: (o) => qty(o.calc.received), align: 'right' },
  { label: 'Progress', render: (o) => <Progress value={o.calc.pct} />, exportValue: (o) => `${o.calc.pct}%` },
  { label: 'Expected', render: (o) => day(o.expected) },
  { label: 'Money', render: (o) => o.calc.balanceText ?? '—' },
  { label: 'Status', render: (o) => <Status value={o.calc.status} /> },
]
const factoryCols: Column<Factory>[] = [
  { label: 'Factory', render: (f) => f.name, primary: true },
  { label: 'Makes', render: (f) => f.makes || '—' },
  { label: 'Phone', render: (f) => f.phone || '—' },
  { label: 'Orders', render: (f) => f.orders ?? '—', align: 'right' },
  { label: 'Open', render: (f) => f.openOrders ?? '—', align: 'right' },
  { label: 'Billed', render: (f) => money(f.billed), align: 'right' },
  { label: 'Paid', render: (f) => money(f.paid), align: 'right' },
  { label: 'Balance', render: (f) => money(f.balance), align: 'right' },
]

type View = 'open' | 'all' | 'factories'

export default function FactoryOrders() {
  const [view, setView] = useState<View>('open')
  const canEdit = useCan('factory-orders', 'edit')
  const warehouseEdit = useCan('warehouse', 'edit')
  const canReceive = warehouseEdit || canEdit
  const sheets = useSheets()
  const orderCols: Column<FactoryOrder>[] = [
    ...baseOrderCols,
    { label: '', exportValue: () => '', render: (o) => (
      <div className="ws-row-actions">
        {canReceive && o.calc.pending > 0 && <Button size="sm" variant="secondary" onClick={() => sheets.open(ReceiveFactorySheet, { order: o })}>Receive</Button>}
        {canEdit && o.calc.billed !== undefined && <Button size="sm" variant="secondary" onClick={() => sheets.open(PayFactorySheet, { order: o })}>Pay</Button>}
      </div>
    ) },
  ]
  const s = useSearch()
  const orders = useGetFactoryOrdersQuery({ q: s.q, size: LIST_SIZE, ...(view === 'open' ? { open: true } : {}) }, { skip: view === 'factories' })
  const factories = useGetFactoriesQuery({ q: s.q, withTotals: true, size: LIST_SIZE }, { skip: view !== 'factories' })
  return (
    <>
      <PageHead title="Factory orders" sub="Every order placed with a factory, what has arrived and what is still due."
        action={canEdit && (
          <div className="ws-row-actions">
            <Button variant="secondary" icon="plus" onClick={() => sheets.open(FactorySheet, {})}>Add factory</Button>
            <Button icon="factory" onClick={() => sheets.open(FactoryOrderSheet, {})}>New factory order</Button>
          </div>
        )} />
      <Tabs label="View" value={view} onChange={setView} options={[{ value: 'open', label: 'Open orders' }, { value: 'all', label: 'All orders' }, { value: 'factories', label: 'Factories' }]} />
      <Card>
        <SearchBar value={s.text} onChange={s.setText} placeholder={view === 'factories' ? 'Search factory or what it makes' : 'Search order, factory or product'} />
        {view === 'factories'
          ? <ServerTable query={factories} columns={factoryCols} exportName="factories" empty="No factories yet." searching={!!s.q} />
          : <ServerTable query={orders} columns={orderCols} exportName="factory-orders" empty={view === 'open' ? 'No open orders.' : 'No factory orders yet.'} searching={!!s.q} />}
      </Card>
    </>
  )
}
