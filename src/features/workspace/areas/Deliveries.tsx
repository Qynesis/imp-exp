import { useState } from 'react'
import { useCan } from '@/core/backend'
import { useDeliveriesUndoMutation } from '@/core/backend/endpoints/more.api'
import { CloseRemainderSheet, DeliverySheet } from '../forms/selling'
import { useAct } from '../forms/act'
import { useGetDeliveriesQuery, useGetLoadingListQuery, useGetPendingDeliveriesQuery, useGetReturnsQuery } from '@/core/backend/endpoints/sales.api'
import type { Delivery, LoadingRow, PendingDelivery, SalesReturn } from '@/core/backend/business.types'
import { Button, Card, Pill, useSheets, type Column } from '@/ui'
import { PageHead } from '../parts'
import { ArrayTable, SearchBar, ServerTable, Tabs } from '../kit'
import { day, LIST_SIZE, money, qty, useSearch } from '../format'

const lines = (ls: { qty: number; product?: { name: string; unit: string } }[] | undefined) =>
  (ls ?? []).map((l) => `${l.product?.name ?? 'Item'} × ${qty(l.qty)}`).join(', ') || '—'

const basePendingCols: Column<PendingDelivery>[] = [
  { label: 'Bill', render: (p) => p.no ?? '—', primary: true },
  { label: 'Date', render: (p) => day(p.date) },
  { label: 'Dealer', render: (p) => p.dealer.name },
  { label: 'Area', render: (p) => p.dealer.area || '—' },
  { label: 'Phone', render: (p) => p.dealer.phone || '—' },
  { label: 'Still to go', render: (p) => p.lines.map((l) => `${l.name} × ${qty(l.toGo, l.unit)}`).join(', ') || '—' },
  { label: 'State', render: (p) => (p.status === 'partial' ? <Pill tone="info">Part delivered</Pill> : <Pill tone="warn">Waiting</Pill>) },
]
const loadCols: Column<LoadingRow>[] = [
  { label: 'Product', render: (r) => r.name, primary: true },
  { label: 'To deliver', render: (r) => qty(r.toGo, r.unit), align: 'right' },
  { label: 'In stock', render: (r) => qty(r.stock, r.unit), align: 'right' },
  { label: 'Short', render: (r) => (r.short > 0 ? <Pill tone="warn">{qty(r.short, r.unit)}</Pill> : '—'), align: 'right' },
  { label: 'Bills', render: (r) => r.bills, align: 'right' },
]
const baseDoneCols: Column<Delivery>[] = [
  { label: 'Challan', render: (x) => x.no, primary: true },
  { label: 'Date', render: (x) => day(x.date) },
  { label: 'Bill', render: (x) => x.invoice.no ?? '—' },
  { label: 'Dealer', render: (x) => x.dealer.name },
  { label: 'Goods', render: (x) => lines(x.lines) },
  { label: 'Via', render: (x) => x.via },
  { label: 'Received by', render: (x) => x.receivedBy || '—' },
  { label: 'State', render: (x) => (x.cancelled ? <Pill tone="muted">Undone</Pill> : <Pill tone="good">Delivered</Pill>) },
]
const returnCols: Column<SalesReturn>[] = [
  { label: 'Return', render: (r) => r.no, primary: true },
  { label: 'Date', render: (r) => day(r.date) },
  { label: 'Bill', render: (r) => r.invoice.no ?? '—' },
  { label: 'Dealer', render: (r) => r.dealer.name },
  { label: 'Goods', render: (r) => lines(r.lines) },
  { label: 'Reason', render: (r) => r.reason },
  { label: 'Credit', render: (r) => money(r.credit), align: 'right', exportValue: (r) => r.credit },
]

type View = 'pending' | 'loading' | 'done' | 'returns'

export default function Deliveries() {
  const [view, setView] = useState<View>('pending')
  const canEdit = useCan('deliveries', 'edit')
  const sheets = useSheets()
  const act = useAct()
  const [undo] = useDeliveriesUndoMutation()
  const pendingCols: Column<PendingDelivery>[] = [
    ...basePendingCols,
    ...(canEdit ? [{ label: '', exportValue: () => '', render: (p: PendingDelivery) => (
      <div className="ws-row-actions">
        <Button size="sm" onClick={() => sheets.open(DeliverySheet, { bill: p })}>Deliver</Button>
        <Button size="sm" variant="ghost" onClick={() => sheets.open(CloseRemainderSheet, { bill: p })}>Close rest</Button>
      </div>
    ) }] : []),
  ]
  const doneCols: Column<Delivery>[] = [
    ...baseDoneCols,
    ...(canEdit ? [{ label: '', exportValue: () => '', render: (x: Delivery) => (x.cancelled ? null
      : <Button size="sm" variant="ghost" onClick={() => act(() => undo({ id: x.id }), `${x.no} undone`, { title: `Undo ${x.no}?`, message: 'The goods go back into stock and the bill waits for delivery again.', confirmLabel: 'Undo delivery', destructive: true })}>Undo</Button>) }] : []),
  ]
  const s = useSearch()
  const pending = useGetPendingDeliveriesQuery({ q: s.q, size: LIST_SIZE }, { skip: view !== 'pending' })
  const loading = useGetLoadingListQuery(undefined, { skip: view !== 'loading' })
  const done = useGetDeliveriesQuery({ q: s.q, size: LIST_SIZE }, { skip: view !== 'done' })
  const returns = useGetReturnsQuery({ q: s.q, size: LIST_SIZE }, { skip: view !== 'returns' })
  return (
    <>
      <PageHead title="Delivery and returns" sub="What still has to go out, what went, and what came back." />
      <Tabs label="View" value={view} onChange={setView} options={[
        { value: 'pending', label: 'Waiting' }, { value: 'loading', label: 'Loading list' }, { value: 'done', label: 'Delivered' }, { value: 'returns', label: 'Returns' },
      ]} />
      <Card>
        {view !== 'loading' && <SearchBar value={s.text} onChange={s.setText} placeholder="Search bill, challan or dealer" />}
        {view === 'pending' && <ServerTable query={pending} columns={pendingCols} exportName="waiting-for-delivery" empty="Every bill is delivered." searching={!!s.q} />}
        {view === 'loading' && <ArrayTable query={loading} columns={loadCols} exportName="loading-list" empty="Nothing to load." />}
        {view === 'done' && <ServerTable query={done} columns={doneCols} exportName="deliveries" empty="No deliveries yet." searching={!!s.q} />}
        {view === 'returns' && <ServerTable query={returns} columns={returnCols} exportName="returns" empty="No returns yet." searching={!!s.q} />}
      </Card>
    </>
  )
}
