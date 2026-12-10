import { useState } from 'react'
import { QueryState } from '@/core/backend'
import { useGetTaxPaymentsQuery, useGetTaxQuery, useGetVatReportQuery } from '@/core/backend/endpoints/finance.api'
import type { TaxPayment, TaxRate } from '@/core/backend/business.types'
import { todayISO } from '@shared/domain/format'
import { Card, DataTable, Pill, type Column } from '@/ui'
import { PageHead } from '../parts'
import { Figures, ServerTable, Tabs } from '../kit'
import { day, LIST_SIZE, money } from '../format'

const rateCols: Column<TaxRate>[] = [
  { label: 'Name', render: (r) => r.name, primary: true },
  { label: 'Kind', render: (r) => r.kind },
  { label: 'Rate', render: (r) => `${r.rate}%`, align: 'right' },
  { label: 'Applies to', render: (r) => r.appliesTo },
  { label: 'State', render: (r) => (r.active ? <Pill tone="good">In use</Pill> : <Pill tone="muted">Off</Pill>) },
]
const payCols: Column<TaxPayment>[] = [
  { label: 'Date', render: (p) => day(p.date), primary: true },
  { label: 'Kind', render: (p) => p.kind },
  { label: 'Period', render: (p) => p.period },
  { label: 'Method', render: (p) => p.method },
  { label: 'Reference', render: (p) => p.ref || '—' },
  { label: 'Amount', render: (p) => money(p.amount), align: 'right', exportValue: (p) => p.amount },
]

type View = 'vat' | 'rates' | 'payments'

export default function Accounts() {
  const [view, setView] = useState<View>('vat')
  const [from, setFrom] = useState(todayISO().slice(0, 8) + '01')
  const [to, setTo] = useState(todayISO())
  const vat = useGetVatReportQuery({ from, to }, { skip: view !== 'vat' || from > to })
  const tax = useGetTaxQuery(undefined, { skip: view !== 'rates' })
  const payments = useGetTaxPaymentsQuery({ size: LIST_SIZE }, { skip: view !== 'payments' })
  return (
    <>
      <PageHead title="Accounts, tax and VAT" sub="VAT collected and paid, tax rates in use, and payments to the government." />
      <div className="ws-tabs">
        <Tabs label="View" value={view} onChange={setView} options={[{ value: 'vat', label: 'VAT report' }, { value: 'rates', label: 'Tax rates' }, { value: 'payments', label: 'Tax paid' }]} />
        {view === 'vat' && <>
          <input className="in" type="date" aria-label="From" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
          <input className="in" type="date" aria-label="To" value={to} max={todayISO()} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </>}
      </div>
      <Card>
        {view === 'vat' && (
          <QueryState query={vat}>
            {(v) => (
              <div className="ws-pad" style={{ paddingTop: 16 }}>
                <Figures items={[
                  { label: 'VAT on sales (output)', value: money(v.output) },
                  { label: 'VAT on purchases and imports (input)', value: money(v.input) },
                  { label: 'Advance income tax paid', value: money(v.advanceTax) },
                  { label: 'Paid to government', value: money(v.paid) },
                  { label: v.balance >= 0 ? 'Owed to government (to date)' : 'Carried forward (to date)', value: money(Math.abs(v.balance)), tone: v.balance > 0 ? 'warn' : 'good' },
                ]} />
              </div>
            )}
          </QueryState>
        )}
        {view === 'rates' && <QueryState query={tax}>{(t) => <DataTable columns={rateCols} rows={t.rates} exportName="tax-rates" empty="No tax rates set up." />}</QueryState>}
        {view === 'payments' && <ServerTable query={payments} columns={payCols} exportName="tax-payments" empty="No tax paid yet." />}
      </Card>
    </>
  )
}
