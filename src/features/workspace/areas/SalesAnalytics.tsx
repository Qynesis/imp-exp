import { useState } from 'react'
import { QueryState, useCanSee } from '@/core/backend'
import { useGetSalesReportQuery } from '@/core/backend/endpoints/finance.api'
import { addDays, todayISO } from '@shared/domain/format'
import { Card, DataTable } from '@/ui'
import { PageHead } from '../parts'
import { Figures, Tabs } from '../kit'
import { money, qty } from '../format'

type Range = '30' | '90' | '365'

export default function SalesAnalytics() {
  const seeProfit = useCanSee('profit')
  const [range, setRange] = useState<Range>('30')
  const to = todayISO()
  const from = addDays(to, -Number(range) + 1)
  const grain = range === '365' ? 'month' : 'day'
  const report = useGetSalesReportQuery({ from, to, grain })
  return (
    <>
      <PageHead title="Sales analytics" sub="Sales over time, and the dealers, products and people behind them." />
      <Tabs label="Period" value={range} onChange={setRange} options={[{ value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }, { value: '365', label: 'Last 12 months' }]} />
      <QueryState query={report}>
        {(r) => {
          const profit = seeProfit ? r.series.reduce((a, x) => a + (x.profit ?? 0), 0) : undefined
          return (
            <>
              <Figures items={[
                { label: 'Sales', value: money(r.total) },
                { label: 'Bills', value: r.series.reduce((a, x) => a + x.bills, 0) },
                ...(profit !== undefined ? [{ label: 'Gross profit', value: money(profit) }] : []),
              ]} />
              <Card title={grain === 'month' ? 'By month' : 'By day'} icon="trend">
                <DataTable
                  rows={[...r.series].reverse()} rowKey={(x) => x.key} exportName={`sales-by-${grain}`} empty="No sales in this period."
                  columns={[
                    { label: grain === 'month' ? 'Month' : 'Day', render: (x) => x.key, primary: true },
                    { label: 'Bills', render: (x) => x.bills, align: 'right' },
                    { label: 'Sales', render: (x) => money(x.amount), align: 'right', exportValue: (x) => x.amount },
                    ...(seeProfit ? [{ label: 'Profit', render: (x: (typeof r.series)[number]) => money(x.profit), align: 'right' as const }] : []),
                  ]}
                />
              </Card>
              <div className="ws-split">
                <Card title="Top dealers" icon="users">
                  <DataTable rows={r.byDealer} exportName="top-dealers" empty="No sales." pageSize={10}
                    columns={[{ label: 'Dealer', render: (x) => x.name, primary: true }, { label: 'Sales', render: (x) => money(x.amount), align: 'right' }]} />
                </Card>
                <Card title="Top products" icon="box">
                  <DataTable rows={r.byItem} exportName="top-products" empty="No sales." pageSize={10}
                    columns={[{ label: 'Product', render: (x) => x.name, primary: true }, { label: 'Qty', render: (x) => qty(x.qty), align: 'right' }, { label: 'Sales', render: (x) => money(x.amount), align: 'right' }]} />
                </Card>
              </div>
              <Card title="By salesperson" icon="badge">
                <DataTable rows={r.byPerson} rowKey={(x, i) => x.id ?? `none-${i}`} exportName="sales-by-person" empty="No sales." pageSize={10}
                  columns={[{ label: 'Salesperson', render: (x) => x.name ?? 'Not set', primary: true }, { label: 'Sales', render: (x) => money(x.amount), align: 'right' }]} />
              </Card>
            </>
          )
        }}
      </QueryState>
    </>
  )
}
