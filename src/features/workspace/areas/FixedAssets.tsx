import { useState } from 'react'
import { QueryState } from '@/core/backend'
import { useGetFixedAssetsQuery } from '@/core/backend/endpoints/finance.api'
import type { FixedAsset } from '@/core/backend/business.types'
import { Card, type Column } from '@/ui'
import { PageHead } from '../parts'
import { Figures, ServerTable, Status, Tabs } from '../kit'
import { day, LIST_SIZE, money } from '../format'

const METHOD = { straight: 'Straight line', declining: 'Reducing balance', none: 'Not depreciated' } as const
const cols: Column<FixedAsset>[] = [
  { label: 'No', render: (a) => a.no, primary: true },
  { label: 'Asset', render: (a) => a.name },
  { label: 'Category', render: (a) => a.category },
  { label: 'Bought', render: (a) => day(a.date) },
  { label: 'Cost', render: (a) => money(a.cost), align: 'right', exportValue: (a) => a.cost },
  { label: 'Depreciated', render: (a) => money(a.calc.accumulated), align: 'right', exportValue: (a) => a.calc.accumulated },
  { label: 'Book value', render: (a) => money(a.calc.nbv), align: 'right', exportValue: (a) => a.calc.nbv },
  { label: 'Per month', render: (a) => money(a.calc.monthly), align: 'right' },
  { label: 'Method', render: (a) => METHOD[a.method] },
  { label: 'Status', render: (a) => <Status value={a.status} /> },
]

type View = 'active' | 'disposed'

export default function FixedAssets() {
  const [view, setView] = useState<View>('active')
  const list = useGetFixedAssetsQuery({ status: view, size: LIST_SIZE })
  return (
    <>
      <PageHead title="Fixed assets" sub="Machines, vehicles, furniture and what they are worth now." />
      <QueryState query={list}>
        {(d) => <Figures items={[
          { label: 'Assets in use', value: d.summary.active },
          { label: 'Bought for', value: money(d.summary.cost) },
          { label: 'Depreciated so far', value: money(d.summary.accumulated) },
          { label: 'Book value now', value: money(d.summary.nbv) },
          { label: 'Depreciation per month', value: money(d.summary.monthly) },
        ]} />}
      </QueryState>
      <Tabs label="Which" value={view} onChange={setView} options={[{ value: 'active', label: 'In use' }, { value: 'disposed', label: 'Sold or scrapped' }]} />
      <Card><ServerTable query={list} columns={cols} exportName="fixed-assets" empty="No assets here." /></Card>
    </>
  )
}
