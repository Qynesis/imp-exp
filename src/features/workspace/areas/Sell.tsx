import { useState } from 'react'
import { QueryState, useCan } from '@/core/backend'
import { useGetInvoicesQuery } from '@/core/backend/endpoints/sales.api'
import type { Invoice, InvoiceStatus } from '@/core/backend/business.types'
import { Button, Card, useSheets, type Column } from '@/ui'
import { InvoiceSheet } from '../forms/selling'
import { PageHead } from '../parts'
import { Figures, SearchBar, ServerTable, Status, Tabs } from '../kit'
import { day, LIST_SIZE, money, useSearch } from '../format'

type View = 'all' | InvoiceStatus | 'pending'

const columns: Column<Invoice>[] = [
  { label: 'Bill', render: (i) => i.no ?? 'Draft', primary: true },
  { label: 'Date', render: (i) => day(i.date) },
  { label: 'Dealer', render: (i) => i.dealer.name },
  { label: 'Sold by', render: (i) => i.soldBy?.name ?? '—' },
  { label: 'Terms', render: (i) => (i.terms === 'cod' ? 'Cash on delivery' : 'Credit') },
  { label: 'Total', render: (i) => money(i.total), align: 'right', exportValue: (i) => i.total },
  { label: 'Received', render: (i) => money(i.received), align: 'right', exportValue: (i) => i.received },
  { label: 'Status', render: (i) => <Status value={i.sample ? 'sample' : i.status} /> },
]

export default function Sell() {
  const s = useSearch()
  const [view, setView] = useState<View>('all')
  const canEdit = useCan('sell', 'edit')
  const sheets = useSheets()
  const list = useGetInvoicesQuery({
    q: s.q, size: LIST_SIZE,
    ...(view === 'final' || view === 'draft' ? { status: view } : {}),
    ...(view === 'pending' ? { pending: true } : {}),
  })
  return (
    <>
      <PageHead title="Sell to dealer" sub="Pick the dealer and goods, choose cash on delivery or credit, and the bill is made for you."
        action={canEdit && <Button icon="plus" onClick={() => sheets.open(InvoiceSheet, {})}>New bill or estimate</Button>} />
      <QueryState query={list}>
        {(d) => <Figures items={[
          { label: 'Bills listed', value: d.total },
          { label: 'Billed (final)', value: money(d.totalAmount) },
          { label: 'Received on the bills', value: money(d.totalReceived) },
        ]} />}
      </QueryState>
      <Tabs label="Which bills" value={view} onChange={setView} options={[
        { value: 'all', label: 'All' }, { value: 'final', label: 'Final' }, { value: 'draft', label: 'Drafts' }, { value: 'pending', label: 'Waiting for delivery' },
      ]} />
      <Card>
        <SearchBar value={s.text} onChange={s.setText} placeholder="Search bill number or dealer" />
        <ServerTable query={list} columns={columns} exportName="bills" empty="No bills yet." searching={!!s.q} />
      </Card>
    </>
  )
}
