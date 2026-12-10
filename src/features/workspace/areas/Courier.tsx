import { QueryState } from '@/core/backend'
import { useGetParcelsQuery } from '@/core/backend/endpoints/logistics.api'
import type { Parcel } from '@/core/backend/business.types'
import { Card, type Column } from '@/ui'
import { PageHead } from '../parts'
import { Figures, ServerTable, Status } from '../kit'
import { day, LIST_SIZE, money } from '../format'

const cols: Column<Parcel>[] = [
  { label: 'Date', render: (p) => day(p.date), primary: true },
  { label: 'Recipient', render: (p) => p.recipientName },
  { label: 'Phone', render: (p) => p.phone },
  { label: 'Bill', render: (p) => p.invoice?.no ?? '—' },
  { label: 'Courier', render: (p) => p.provider },
  { label: 'Tracking', render: (p) => (p.trackingUrl ? <a href={p.trackingUrl} target="_blank" rel="noreferrer">{p.trackingCode || 'Track'}</a> : p.trackingCode || '—'), exportValue: (p) => p.trackingCode },
  { label: 'Collect on delivery', render: (p) => money(p.cod), align: 'right', exportValue: (p) => p.cod },
  { label: 'Status', render: (p) => <Status value={p.test ? 'test' : p.status} /> },
]

export default function Courier() {
  const list = useGetParcelsQuery({ size: LIST_SIZE })
  return (
    <>
      <PageHead title="Courier" sub="Parcels sent with a courier, and the money they collect for us." />
      <QueryState query={list}>
        {(d) => <Figures items={d.byStatus.map((s) => ({ label: s.status.replace(/[_-]/g, ' '), value: `${s.count} · ${money(s.cod)}` }))} />}
      </QueryState>
      <Card><ServerTable query={list} columns={cols} exportName="parcels" empty="No parcels yet." /></Card>
    </>
  )
}
