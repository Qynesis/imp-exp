import { useState } from 'react'
import { QueryState, useCanSee } from '@/core/backend'
import { useGetPayablesQuery, useGetPnlQuery } from '@/core/backend/endpoints/finance.api'
import { thisMonth } from '@shared/domain/format'
import { Card, DataTable } from '@/ui'
import { PageHead } from '../parts'
import { Figures } from '../kit'
import { money } from '../format'

export default function Reports() {
  const seeProfit = useCanSee('profit')
  const [month, setMonth] = useState(thisMonth())
  const pnl = useGetPnlQuery({ month }, { skip: !seeProfit })
  const owe = useGetPayablesQuery()
  return (
    <>
      <PageHead title="Reports" sub="Profit and loss for a month, and what the business owes." />
      {seeProfit ? (
        <Card title="Profit and loss" icon="chart" action={<input className="in" type="month" aria-label="Month" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} />}>
          <QueryState query={pnl}>
            {(p) => (
              <>
                <Figures items={[
                  { label: `Sales (${p.invoices} bills)`, value: money(p.sales) },
                  { label: 'Cost of goods sold', value: money(p.cogs) },
                  ...(p.exportSales ? [{ label: 'Export sales', value: money(p.exportSales) }] : []),
                  { label: 'Gross profit', value: money(p.gross), tone: p.gross >= 0 ? 'good' as const : 'warn' as const },
                  { label: 'Expenses', value: money(p.expensesTotal) },
                  { label: 'Net profit', value: money(p.net), tone: p.net >= 0 ? 'good' as const : 'warn' as const },
                ]} />
                <DataTable
                  rows={p.expenses} rowKey={(e) => e.label} exportName={`expenses-${p.month}`} empty="No expenses this month."
                  columns={[{ label: 'Expense', render: (e) => e.label, primary: true }, { label: 'Amount', render: (e) => money(e.amount), align: 'right', exportValue: (e) => e.amount }]}
                />
              </>
            )}
          </QueryState>
        </Card>
      ) : (
        <Card><p className="ws-pad" style={{ paddingTop: 16 }}>Your role cannot see profit, so profit and loss is hidden.</p></Card>
      )}
      <Card title="What we owe" icon="store">
        <QueryState query={owe}>
          {(p) => (
            <>
              <Figures items={[{ label: 'Total we owe', value: money(p.total), tone: p.total > 0 ? 'warn' : undefined }]} />
              <DataTable
                rows={[...p.suppliers.map((s) => ({ ...s, who: 'Supplier' })), ...p.factories.map((f) => ({ ...f, who: 'Factory' }))].sort((a, b) => b.due - a.due)}
                exportName="payables" empty="We owe nothing."
                columns={[{ label: 'Name', render: (x) => x.name, primary: true }, { label: 'Kind', render: (x) => x.who }, { label: 'Due', render: (x) => money(x.due), align: 'right', exportValue: (x) => x.due }]}
              />
            </>
          )}
        </QueryState>
      </Card>
    </>
  )
}
