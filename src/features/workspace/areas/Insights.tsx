/** A few numbers that tell how the business is doing, from the same reports the other screens use. */
import { QueryState, useCanSee } from '@/core/backend'
import { useGetDashboardQuery, useGetPayablesQuery, useGetPnlQuery } from '@/core/backend/endpoints/finance.api'
import { addMonths, thisMonth } from '@shared/domain/format'
import { Card } from '@/ui'
import { PageHead } from '../parts'
import { Figures } from '../kit'
import { money } from '../format'
import { useMay } from './access'

const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—')

export default function Insights() {
  const may = useMay()
  const seeProfit = useCanSee('profit')
  const now = useGetPnlQuery({ month: thisMonth() }, { skip: !seeProfit })
  const last = useGetPnlQuery({ month: addMonths(thisMonth(), -1) }, { skip: !seeProfit })
  const dash = useGetDashboardQuery(undefined, { skip: !may('dashboard') })
  const owe = useGetPayablesQuery()
  return (
    <>
      <PageHead title="Business insights" sub="How this month compares with last month, and the money owed both ways." />
      {seeProfit && (
        <Card title="Profit" icon="target">
          <QueryState query={now}>
            {(p) => (
              <Figures items={[
                { label: 'Sales this month', value: money(p.sales) },
                { label: 'Change from last month', value: last.data ? pct(p.sales - last.data.sales, last.data.sales) : '…' },
                { label: 'Gross margin', value: pct(p.gross, p.sales + p.exportSales) },
                { label: 'Net margin', value: pct(p.net, p.sales + p.exportSales), tone: p.net >= 0 ? 'good' : 'warn' },
                { label: 'Net profit last month', value: last.data ? money(last.data.net) : '…' },
              ]} />
            )}
          </QueryState>
        </Card>
      )}
      <Card title="Money owed" icon="wallet">
        <div className="ws-pad" style={{ paddingTop: 16 }}>
          <Figures items={[
            { label: 'Dealers owe us', value: dash.data ? money(dash.data.receivable) : may('dashboard') ? '…' : undefined },
            { label: 'We owe', value: owe.data ? money(owe.data.total) : '…' },
            { label: 'Net', value: dash.data && owe.data ? money(dash.data.receivable - owe.data.total) : undefined },
            { label: 'Cash in hand', value: dash.data ? money(dash.data.cash.closing) : undefined },
          ]} />
        </div>
      </Card>
    </>
  )
}
