import { useState } from 'react'
import { QueryState, useCan } from '@/core/backend'
import { useGetCollectionsQuery, useGetDealersQuery, useGetReceivablesQuery } from '@/core/backend/endpoints/sales.api'
import type { Collection, Dealer, Receivable } from '@/core/backend/business.types'
import { Button, Card, DataTable, Pill, useSheets, type Column } from '@/ui'
import { CollectSheet, DealerSheet } from '../forms/selling'
import { PageHead } from '../parts'
import { Figures, SearchBar, ServerTable, Tabs } from '../kit'
import { day, LIST_SIZE, money, useSearch } from '../format'

const baseDealerCols: Column<Dealer>[] = [
  { label: 'Dealer', render: (d) => d.name, primary: true },
  { label: 'Owner', render: (d) => d.owner || '—' },
  { label: 'Phone', render: (d) => d.phone || '—' },
  { label: 'Area', render: (d) => d.area || '—' },
  { label: 'Salesperson', render: (d) => d.salesPerson?.name ?? '—' },
  { label: 'Terms', render: (d) => (d.terms === 'cod' ? 'Cash on delivery' : `Credit · ${d.days} days`) },
  { label: 'Credit limit', render: (d) => (d.creditLimit ? money(d.creditLimit) : 'None'), align: 'right' },
  { label: 'Due', render: (d) => (d.overLimit ? <Pill tone="warn">{money(d.due)}</Pill> : money(d.due)), align: 'right', exportValue: (d) => d.due ?? 0 },
]
const owedCols: Column<Receivable>[] = [
  { label: 'Dealer', render: (r) => r.dealer?.name ?? '—', primary: true },
  { label: 'Area', render: (r) => r.dealer?.area || '—' },
  { label: 'Open bills', render: (r) => r.openBills, align: 'right' },
  { label: 'Due', render: (r) => money(r.due), align: 'right', exportValue: (r) => r.due },
  { label: 'Status', render: (r) => (r.overdue ? <Pill tone="warn">{r.statusText}</Pill> : r.statusText) },
  { label: 'Last payment', render: (r) => (r.lastPayment ? `${money(r.lastPayment.amount)} · ${day(r.lastPayment.date)}` : 'Never') },
]
const paidCols: Column<Collection>[] = [
  { label: 'Date', render: (c) => day(c.date), primary: true },
  { label: 'Dealer', render: (c) => c.dealer.name },
  { label: 'Bill', render: (c) => c.invoice?.no ?? 'Oldest first' },
  { label: 'Method', render: (c) => c.method },
  { label: 'Collected by', render: (c) => c.collectedBy?.name ?? '—' },
  { label: 'Amount', render: (c) => money(c.amount), align: 'right', exportValue: (c) => c.amount },
]

type View = 'all' | 'owing' | 'collections'

export default function Dealers() {
  const [view, setView] = useState<View>('all')
  const canEdit = useCan('dealers', 'edit')
  const collectCash = useCan('cashbook', 'edit')
  const collectSell = useCan('sell', 'edit')
  const canCollect = collectCash || collectSell
  const sheets = useSheets()
  const dealerCols: Column<Dealer>[] = [
    ...baseDealerCols,
    { label: '', exportValue: () => '', render: (d) => (
      <div className="ws-row-actions">
        {canEdit && <Button size="sm" variant="secondary" onClick={() => sheets.open(DealerSheet, { dealer: d })}>Edit</Button>}
        {canCollect && (d.due ?? 0) > 0 && <Button size="sm" onClick={() => sheets.open(CollectSheet, { dealerId: d.id })}>Collect</Button>}
      </div>
    ) },
  ]
  const s = useSearch()
  const dealers = useGetDealersQuery({ q: s.q, withDue: true, size: LIST_SIZE }, { skip: view !== 'all' })
  const owed = useGetReceivablesQuery(undefined, { skip: view !== 'owing' })
  const paid = useGetCollectionsQuery({ q: s.q, size: LIST_SIZE }, { skip: view !== 'collections' })
  return (
    <>
      <PageHead title="Dealers" sub="Everyone we sell to, their payment terms and what they still owe."
        action={(canEdit || canCollect) && (
          <div className="ws-row-actions">
            {canCollect && <Button variant="secondary" icon="wallet" onClick={() => sheets.open(CollectSheet, {})}>Collect payment</Button>}
            {canEdit && <Button icon="plus" onClick={() => sheets.open(DealerSheet, {})}>New dealer</Button>}
          </div>
        )} />
      <Tabs label="View" value={view} onChange={setView} options={[
        { value: 'all', label: 'All dealers' }, { value: 'owing', label: 'Who owes' }, { value: 'collections', label: 'Money collected' },
      ]} />
      {view === 'owing' ? (
        <Card>
          <QueryState query={owed}>
            {(r) => (
              <>
                <Figures items={[{ label: 'Total due', value: money(r.total), tone: r.total > 0 ? 'warn' : undefined }, { label: 'Dealers owing', value: r.rows.length }, { label: 'Overdue', value: r.rows.filter((x) => x.overdue).length }]} />
                <DataTable columns={owedCols} rows={r.rows} rowKey={(x, i) => x.dealer?.id ?? i} exportName="who-owes" empty="No dealer owes money." />
              </>
            )}
          </QueryState>
        </Card>
      ) : (
        <Card>
          <SearchBar value={s.text} onChange={s.setText} placeholder={view === 'all' ? 'Search name, owner, phone or area' : 'Search dealer'} />
          {view === 'all'
            ? <ServerTable query={dealers} columns={dealerCols} exportName="dealers" empty="No dealers yet." searching={!!s.q} />
            : <ServerTable query={paid} columns={paidCols} exportName="collections" empty="No money collected yet." searching={!!s.q} />}
        </Card>
      )}
    </>
  )
}
