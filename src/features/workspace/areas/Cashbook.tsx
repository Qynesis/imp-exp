import { useState } from 'react'
import { QueryState } from '@/core/backend'
import { useGetCashAccountsQuery, useGetCashDayQuery, useGetCashEntriesQuery } from '@/core/backend/endpoints/finance.api'
import type { CashEntry } from '@/core/backend/business.types'
import { todayISO } from '@shared/domain/format'
import { Card, DataTable, type Column } from '@/ui'
import { PageHead } from '../parts'
import { Figures, ServerTable, Tabs } from '../kit'
import { day, LIST_SIZE, money } from '../format'

const entryCols = (withDate: boolean): Column<CashEntry>[] => [
  ...(withDate ? [{ label: 'Date', render: (e: CashEntry) => day(e.date), primary: true }] : []),
  { label: 'Details', render: (e) => e.details, primary: !withDate },
  { label: 'Head', render: (e) => e.head },
  { label: 'Account', render: (e) => e.account },
  { label: 'In', render: (e) => (e.in ? money(e.in) : ''), align: 'right', exportValue: (e) => e.in },
  { label: 'Out', render: (e) => (e.out ? money(e.out) : ''), align: 'right', exportValue: (e) => e.out },
  ...(withDate ? [] : [{ label: 'Balance', render: (e: CashEntry) => money(e.balance), align: 'right' as const }]),
]

type View = 'day' | 'accounts' | 'range'

export default function Cashbook() {
  const [view, setView] = useState<View>('day')
  const [date, setDate] = useState(todayISO())
  const [from, setFrom] = useState(todayISO().slice(0, 8) + '01')
  const [to, setTo] = useState(todayISO())
  const dayQ = useGetCashDayQuery({ date }, { skip: view !== 'day' })
  const acc = useGetCashAccountsQuery({ date }, { skip: view !== 'accounts' })
  const range = useGetCashEntriesQuery({ from, to, size: LIST_SIZE }, { skip: view !== 'range' || from > to })
  return (
    <>
      <PageHead title="Cashbook and dues" sub="Every taka in and out: sales, collections, payments and expenses." />
      <div className="ws-tabs">
        <Tabs label="View" value={view} onChange={setView} options={[{ value: 'day', label: 'One day' }, { value: 'accounts', label: 'Accounts' }, { value: 'range', label: 'Date range' }]} />
        {view !== 'range'
          ? <input className="in" type="date" aria-label="Day" value={date} max={todayISO()} onChange={(e) => e.target.value && setDate(e.target.value)} />
          : <>
              <input className="in" type="date" aria-label="From" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
              <input className="in" type="date" aria-label="To" value={to} max={todayISO()} onChange={(e) => e.target.value && setTo(e.target.value)} />
            </>}
      </div>
      <Card>
        {view === 'day' && (
          <QueryState query={dayQ}>
            {(d) => (
              <>
                <Figures items={[{ label: 'Opening', value: money(d.opening) }, { label: 'Money in', value: money(d.in), tone: 'good' }, { label: 'Money out', value: money(d.out), tone: 'warn' }, { label: 'Closing', value: money(d.closing) }]} />
                <DataTable columns={entryCols(false)} rows={d.entries} rowKey={(e, i) => `${e.at}-${i}`} exportName={`cashbook-${d.date}`} empty="Nothing in or out on this day." />
              </>
            )}
          </QueryState>
        )}
        {view === 'accounts' && (
          <QueryState query={acc}>
            {(a) => (
              <DataTable
                rows={a.accounts} rowKey={(r) => r.account} exportName="accounts" empty="No accounts."
                columns={[
                  { label: 'Account', render: (r) => r.account, primary: true },
                  { label: 'Opening', render: (r) => money(r.opening), align: 'right' },
                  { label: 'In', render: (r) => money(r.in), align: 'right' },
                  { label: 'Out', render: (r) => money(r.out), align: 'right' },
                  { label: 'Balance', render: (r) => <b>{money(r.balance)}</b>, align: 'right', exportValue: (r) => r.balance },
                ]}
              />
            )}
          </QueryState>
        )}
        {view === 'range' && (
          <>
            <QueryState query={range}>
              {(d) => <Figures items={[{ label: 'Money in', value: money(d.totals.in), tone: 'good' }, { label: 'Money out', value: money(d.totals.out), tone: 'warn' }, { label: 'Net', value: money(d.totals.in - d.totals.out) }]} />}
            </QueryState>
            <ServerTable query={range} columns={entryCols(true)} exportName={`cashbook-${from}-to-${to}`} empty="Nothing in or out in these days." />
          </>
        )}
      </Card>
    </>
  )
}
