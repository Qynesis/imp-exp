import { useState, type FormEvent } from 'react'
import { QueryState, useCan } from '@/core/backend'
import { useAddExpenseMutation, useGetExpenseHeadsQuery, useGetExpenseOverviewQuery, useGetExpensesQuery } from '@/core/backend/endpoints/expenses.api'
import type { Expense } from '@/core/backend/types'
import { Button, Card, DataTable, Field, Stat, useForm, type Column } from '@/ui'
import { FormMsg, PageHead } from '../parts'
import { fmtMoney, monthStart, today, useAction } from '../helpers'

const METHODS = ['cash', 'bank', 'bkash', 'nagad', 'card', 'cheque']

function AddExpense({ onDone }: { onDone: () => void }) {
  const [v, , bind, numBind] = useForm({ date: today(), head: '', details: '', amount: '', method: 'cash' })
  const heads = useGetExpenseHeadsQuery()
  const [add] = useAddExpenseMutation()
  const a = useAction()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const amount = Number(v.amount)
    if (!v.head.trim()) return a.setError('Enter what the expense is for (the head), e.g. Rent.')
    if (!(amount > 0)) return a.setError('Enter an amount above zero.')
    const ok = await a.run(() => add({ date: v.date, head: v.head.trim(), details: v.details.trim() || undefined, amount, method: v.method }).unwrap())
    if (ok) onDone()
  }
  return (
    <Card title="New expense">
      <form className="ws-form" onSubmit={(e) => void submit(e)}>
        <div className="form-grid">
          <Field label="Date"><input {...bind('date')} type="date" /></Field>
          <Field label="Head" hint="Rent, Electricity, Salary…">
            <input {...bind('head')} list="ws-heads" />
            <datalist id="ws-heads">{heads.data?.map((h) => <option key={h} value={h} />)}</datalist>
          </Field>
          <Field label="Amount (Tk)"><input {...numBind('amount')} /></Field>
          <Field label="Paid by">
            <select {...bind('method')}>{METHODS.map((m) => <option key={m} value={m}>{m}</option>)}</select>
          </Field>
          <Field label="Details" wide><input {...bind('details')} /></Field>
        </div>
        <FormMsg error={a.error} />
        <div className="actions">
          <Button type="submit" loading={a.busy} icon="check">Save expense</Button>
          <Button variant="secondary" onClick={onDone}>Cancel</Button>
        </div>
      </form>
    </Card>
  )
}

export default function Expenses() {
  const canEdit = useCan('expenses', 'edit')
  const [range, setRange] = useState({ from: monthStart(), to: today() })
  const [adding, setAdding] = useState(false)
  const overview = useGetExpenseOverviewQuery(range)
  const list = useGetExpensesQuery({ ...range, size: 100 })

  const columns: Column<Expense>[] = [
    { label: 'Date', render: (x) => x.date },
    { label: 'Head', render: (x) => x.head, primary: true },
    { label: 'Details', render: (x) => x.details || '—' },
    { label: 'Paid by', render: (x) => x.method },
    { label: 'Amount', render: (x) => fmtMoney(x.amount), align: 'right', exportValue: (x) => x.amount },
  ]

  return (
    <>
      <PageHead title="Expenses" sub="One-time costs and regular bills." action={canEdit && !adding && <Button icon="plus" onClick={() => setAdding(true)}>New expense</Button>} />
      {adding && <AddExpense onDone={() => setAdding(false)} />}
      <div className="ws-bar" style={{ padding: 0 }}>
        <label>From <input className="in" type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
        <label>To <input className="in" type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
      </div>
      <div className="stats three">
        <Stat label="Total" value={overview.data ? fmtMoney(overview.data.total) : '…'} icon="wallet" />
        <Stat label="Due on regular bills" value={overview.data ? fmtMoney(overview.data.regularDue) : '…'} tone={overview.data?.regularDue ? 'warn' : undefined} icon="alert" />
        <Stat label="Paid in advance" value={overview.data ? fmtMoney(overview.data.regularAdvance) : '…'} icon="check" />
      </div>
      <Card title="Records">
        <QueryState query={list} loadingText="Loading expenses…">
          {(d) => <DataTable columns={columns} rows={d.items} exportName="expenses" empty="No expenses in these dates." />}
        </QueryState>
      </Card>
    </>
  )
}
