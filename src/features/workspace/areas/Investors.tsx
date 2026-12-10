import { QueryState } from '@/core/backend'
import { useGetInvestorsQuery } from '@/core/backend/endpoints/finance.api'
import type { InvestorRow } from '@/core/backend/business.types'
import { Card, DataTable, type Column } from '@/ui'
import { PageHead } from '../parts'
import { Figures, Status } from '../kit'
import { day, money } from '../format'

const cols: Column<InvestorRow>[] = [
  { label: 'Investor', render: (r) => r.investor.name, primary: true },
  { label: 'Phone', render: (r) => r.investor.phone || '—' },
  { label: 'Joined', render: (r) => day(r.investor.joined) },
  { label: 'Capital', render: (r) => money(r.capital), align: 'right', exportValue: (r) => r.capital },
  { label: 'Share', render: (r) => `${(r.ownership * 100).toFixed(1)}%`, align: 'right' },
  { label: 'Profit given', render: (r) => money(r.shared), align: 'right' },
  { label: 'Taken out', render: (r) => money(r.taken), align: 'right' },
  { label: 'Can take', render: (r) => money(r.available), align: 'right' },
  { label: 'Status', render: (r) => <Status value={r.investor.status} /> },
]

export default function Investors() {
  const q = useGetInvestorsQuery()
  return (
    <>
      <PageHead title="Investors" sub="Who put money into the business, their share, and profit given to them." />
      <QueryState query={q}>
        {(d) => (
          <>
            <Figures items={[
              { label: 'Total capital', value: money(d.totalCapital) },
              { label: 'Profit so far', value: d.profit === undefined ? undefined : money(d.profit) },
              { label: 'Already distributed', value: d.distributed === undefined ? undefined : money(d.distributed) },
              { label: 'Left to distribute', value: d.pool === undefined ? undefined : money(d.pool) },
            ]} />
            <Card><DataTable columns={cols} rows={d.rows} rowKey={(r) => r.investor.id} exportName="investors" empty="No investors yet." /></Card>
          </>
        )}
      </QueryState>
    </>
  )
}
