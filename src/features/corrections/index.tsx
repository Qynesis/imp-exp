/**
 * #/corrections – change or remove a SAVED record: payments in and out, expenses, advances, salary
 * payments, factory bills, transfers, tax payments, dealer returns, stock adjustments, workshop runs
 * and final bills. Only the Superadmin, or an admin the Superadmin allowed (GET /me → records).
 *
 * Every change sends only the fields that changed plus a reason (3–500 characters); a removal sends
 * the reason as ?reason=. The server checks the right, the reason and what hangs on the record, and
 * writes the before/after to the audit log; its message is shown as it is (400 / 403 / 404 / 409).
 */
import { useMemo, useState } from 'react'
import { byId, fdate, tk, type Db } from '@shared/domain'
import { PageHead } from '@/components/PageHead'
import { ApiError } from '@/core/api/client'
import { useSession } from '@/core/backend'
import { useBooks } from '@/core/store/context'
import { Button, Card, DataTable, Field, FormSheet, Pill, SearchBox, useConfirm, useSheetItem, useSheets, useToast, type SheetComponent } from '@/ui'

type FieldKind = 'date' | 'money' | 'text' | 'method' | 'month' | 'taxKind'
interface FieldDef { key: string; label: string; kind: FieldKind }
interface Row { id: string; path: string; date: string; title: string; sub: string; amount?: number; values: Record<string, string | number> }
interface Kind {
  label: string
  /** API collection path, e.g. 'collections' */
  path: string
  edit?: FieldDef[]
  remove: boolean
  /** what removing does, for the confirm */
  removeNote: string
  rows: (db: Db) => Row[]
}

const D: FieldDef = { key: 'date', label: 'Date', kind: 'date' }
const A: FieldDef = { key: 'amount', label: 'Amount', kind: 'money' }
const M: FieldDef = { key: 'method', label: 'Paid by', kind: 'method' }
const N: FieldDef = { key: 'note', label: 'Note', kind: 'text' }
const TAX_KINDS = ['vat', 'gst', 'sales', 'sd', 'withholding', 'income', 'other']
/** the numbered records carry their database id as uuid */
const uid = (r: { id: string; uuid?: string }) => r.uuid ?? r.id
const nameOf = (list: { id: string; name: string }[] | undefined, id?: string) => byId(list ?? [], id ?? '')?.name ?? ''

const KINDS: Record<string, Kind> = {
  collection: {
    label: 'Payments received', path: 'collections', edit: [D, A, M], remove: true, removeNote: 'The dealer owes this amount again and it leaves the cashbook.',
    rows: (db) => db.collections.map((c) => ({ id: c.id, path: c.id, date: c.date, title: nameOf(db.dealers, c.dealerId) || 'Dealer', sub: [c.method, c.invoiceId && `bill ${c.invoiceId}`].filter(Boolean).join(' · '), amount: c.amount, values: { date: c.date, amount: c.amount, method: c.method } })),
  },
  supplierPayment: {
    label: 'Supplier payments', path: 'supplier-payments', edit: [D, A, M, N], remove: true, removeNote: 'The supplier is owed this amount again and it leaves the cashbook.',
    rows: (db) => db.supplierPayments.map((p) => ({ id: p.id, path: p.id, date: p.date, title: nameOf(db.suppliers, p.supplierId) || 'Supplier', sub: [p.method, p.note].filter(Boolean).join(' · '), amount: p.amount, values: { date: p.date, amount: p.amount, method: p.method, note: p.note ?? '' } })),
  },
  factoryPayment: {
    label: 'Factory payments', path: 'factory-payments', edit: [D, A, M, N], remove: true, removeNote: 'The factory is owed this amount again and it leaves the cashbook.',
    rows: (db) => db.factoryOrders.flatMap((o) => (o.payments ?? []).map((p) => ({ id: p.id, path: p.id, date: p.date, title: `${o.id} · ${nameOf(db.factories, o.factoryId)}`, sub: [p.method, p.note].filter(Boolean).join(' · '), amount: p.amount, values: { date: p.date, amount: p.amount, method: p.method, note: p.note ?? '' } }))),
  },
  factoryBill: {
    label: 'Factory bills', path: 'factory-bills', edit: [D, { key: 'billNo', label: 'Bill no.', kind: 'text' }, A], remove: true, removeNote: 'The bill no longer counts in what we owe the factory.',
    rows: (db) => db.factoryOrders.flatMap((o) => (o.bills ?? []).map((b) => ({ id: b.id, path: b.id, date: b.date, title: `${o.id} · ${nameOf(db.factories, o.factoryId)}`, sub: b.billNo ? `Bill ${b.billNo}` : '', amount: b.amount, values: { date: b.date, billNo: b.billNo ?? '', amount: b.amount } }))),
  },
  expense: {
    label: 'Expenses', path: 'expenses', edit: [D, { key: 'head', label: 'Head', kind: 'text' }, { key: 'details', label: 'Details', kind: 'text' }, A, M], remove: true, removeNote: 'The expense leaves the cashbook and profit and loss.',
    rows: (db) => db.expenses.map((x) => ({ id: x.id, path: x.id, date: x.date, title: x.head, sub: [x.details, x.method].filter(Boolean).join(' · '), amount: x.amount, values: { date: x.date, head: x.head, details: x.details ?? '', amount: x.amount, method: x.method } })),
  },
  advance: {
    label: 'Staff advances', path: 'advances', edit: [D, A, M], remove: true, removeNote: 'The advance leaves the cashbook and is no longer taken off their pay.',
    rows: (db) => db.advances.map((x) => ({ id: x.id, path: x.id, date: x.date, title: nameOf(db.employees, x.employeeId) || 'Employee', sub: x.method, amount: x.amount, values: { date: x.date, amount: x.amount, method: x.method } })),
  },
  payrollRun: {
    label: 'Salary payments', path: 'payroll/runs', edit: [D, M], remove: true, removeNote: 'The whole salary payment, with every line, is removed; pay again to change amounts.',
    rows: (db) => db.payroll.map((x) => ({ id: x.id, path: x.id, date: x.date, title: `Salaries for ${x.month}`, sub: `${x.lines.length} people · ${x.method}`, amount: x.lines.reduce((s, l) => s + l.amount, 0), values: { date: x.date, method: x.method } })),
  },
  transfer: {
    label: 'Transfers', path: 'account-transfers', edit: [D, { key: 'from', label: 'From', kind: 'method' }, { key: 'to', label: 'To', kind: 'method' }, A, N], remove: false, removeNote: '',
    rows: (db) => (db.transfers ?? []).map((x) => ({ id: x.id, path: x.id, date: x.date, title: `${x.from} → ${x.to}`, sub: x.note ?? '', amount: x.amount, values: { date: x.date, from: x.from, to: x.to, amount: x.amount, note: x.note ?? '' } })),
  },
  taxPayment: {
    label: 'Tax payments', path: 'tax/payments', edit: [D, { key: 'kind', label: 'Tax', kind: 'taxKind' }, { key: 'period', label: 'For month', kind: 'month' }, A, M, { key: 'ref', label: 'Reference', kind: 'text' }, N], remove: false, removeNote: '',
    rows: (db) => (db.taxPayments ?? []).map((x) => ({ id: x.id, path: x.id, date: x.date, title: `${String(x.kind).toUpperCase()} for ${x.period}`, sub: [x.method, x.ref].filter(Boolean).join(' · '), amount: x.amount, values: { date: x.date, kind: x.kind, period: x.period, amount: x.amount, method: x.method, ref: x.ref ?? '', note: x.note ?? '' } })),
  },
  return: {
    label: 'Dealer returns', path: 'returns', remove: true, removeNote: 'Restocked goods leave stock again and the credit comes off the dealer. Refused if the goods were sold again.',
    rows: (db) => (db.returns ?? []).filter((r) => !r.sample).map((r) => ({ id: r.id, path: uid(r), date: r.date, title: `${r.id} · ${nameOf(db.dealers, r.dealerId)}`, sub: `bill ${r.invoiceId} · ${r.reason ?? ''}`, amount: r.credit, values: {} })),
  },
  adjustment: {
    label: 'Stock adjustments', path: 'stock/adjustments', remove: true, removeNote: 'The adjustment is reversed in stock. Refused if stock would go below zero.',
    rows: (db) => (db.adjustments ?? []).map((a) => ({ id: a.id, path: a.id, date: a.date, title: `${nameOf(db.products, a.productId)} ${a.qty > 0 ? '+' : ''}${a.qty}`, sub: [a.reason, a.note].filter(Boolean).join(' · '), values: {} })),
  },
  production: {
    label: 'Workshop runs', path: 'productions', remove: true, removeNote: 'The goods made leave stock and the materials come back. The cost per unit stays as it is.',
    rows: (db) => (db.productions ?? []).map((p) => ({ id: p.id, path: p.id, date: p.date, title: `${nameOf(db.products, p.productId)} × ${p.qty}`, sub: p.note ?? '', values: {} })),
  },
  invoice: {
    label: 'Final bills', path: 'invoices', remove: true, removeNote: 'Only while nothing hangs on the bill (no delivery, return, payment, parcel or trip). Its number is not reused.',
    rows: (db) => db.invoices.filter((i) => i.status === 'final' && !i.sample).map((i) => ({ id: i.id, path: uid(i), date: i.date, title: `${i.id} · ${nameOf(db.dealers, i.dealerId)}`, sub: `${i.lines.length} item${i.lines.length === 1 ? '' : 's'}`, values: {} })),
  },
}

export default function CorrectionsPage() {
  const { db } = useBooks()
  const { records } = useSession()
  const sheets = useSheets()
  const [kind, setKind] = useState<string>('collection')
  const [q, setQ] = useState('')
  const k = KINDS[kind]
  const rows = useMemo(() => {
    let list: Row[]
    try {
      list = k.rows(db)
    } catch {
      list = []
    }
    const n = q.trim().toLowerCase()
    return list.filter((r) => !n || `${r.title} ${r.sub} ${r.date}`.toLowerCase().includes(n)).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 300)
  }, [db, k, q])
  const kinds = Object.entries(KINDS).filter(([, x]) => (x.edit && records.edit) || (x.remove && records.delete))
  return (
    <>
      <PageHead title="Correct saved records" sub="Change or remove a payment, expense, bill or stock record that was saved by mistake. Every change needs a reason and goes to the audit log." />
      {!records.edit && !records.delete ? (
        <Card title="Not allowed"><p className="card-body pt0 t-muted">Only the Superadmin, or an admin the Superadmin allows, can correct saved records.</p></Card>
      ) : (
        <Card title={k.label} sub={`${rows.length} shown, newest first`}
          action={<SearchBox value={q} onChange={setQ} placeholder="Name, note or date" label="Search records" />}>
          <div className="card-body pt0">
            <div className="tools-row">
              <select className="in narrow-select" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind of record">
                {kinds.map(([id, x]) => <option key={id} value={id}>{x.label}</option>)}
              </select>
              <small className="t-muted">You may {[records.edit && 'change', records.delete && 'remove'].filter(Boolean).join(' and ')} saved records.</small>
            </div>
            <DataTable rows={rows} rowKey={(r) => r.id} empty="Nothing of this kind yet." onRow={(r) => sheets.open(CorrectSheet, { kind, rowId: r.id })}
              columns={[
                { label: 'Record', primary: true, render: (r) => <span className="two-line"><b>{r.title}</b><small>{r.sub}</small></span> },
                { label: 'Date', render: (r) => fdate(r.date) },
                { label: 'Amount', align: 'right', render: (r) => (r.amount !== undefined ? tk(r.amount) : '') },
                { label: '', align: 'right', render: () => <Pill tone="info">{k.edit && records.edit ? 'Edit' : 'Remove'}</Pill> },
              ]} />
          </div>
        </Card>
      )}
    </>
  )
}

/** Edit (only the changed fields + reason) or remove (reason) one saved record. */
const CorrectSheet: SheetComponent<{ kind: string; rowId: string }> = ({ kind, rowId }) => {
  const { db, call } = useBooks()
  const { records } = useSession()
  const confirm = useConfirm()
  const toast = useToast()
  const { close } = useSheetItem()
  const k = KINDS[kind]
  const row = k.rows(db).find((r) => r.id === rowId)
  const [v, setV] = useState<Record<string, string | number>>(() => ({ ...(row?.values ?? {}) }))
  const [reason, setReason] = useState('')
  const methods = useMemo(() => [...new Set(['Cash', 'Bank', 'bKash', 'Nagad', 'Rocket', ...db.collections.map((c) => c.method), ...db.expenses.map((x) => x.method)].filter(Boolean))], [db])
  if (!row) return <FormSheet title="Record not found" submit="Close" onSubmit={() => undefined}><p className="t-muted">It was removed or changed meanwhile.</p></FormSheet>
  const canEdit = !!k.edit && records.edit
  const changed = () => {
    const out: Record<string, unknown> = {}
    for (const f of k.edit ?? []) {
      const before = row.values[f.key]
      const now = f.kind === 'money' ? Number(v[f.key]) : String(v[f.key] ?? '').trim()
      if (String(now) !== String(before ?? '')) out[f.key] = now
    }
    return out
  }
  const reasonProblem = () => (reason.trim().length < 3 ? 'Write why (at least 3 characters). It goes to the audit log.' : '')
  const remove = async () => {
    const why = reasonProblem()
    if (why) return toast(why)
    if (!(await confirm({ title: `Remove this record?`, message: `${row.title} – ${k.removeNote}`, confirmLabel: 'Remove', destructive: true }))) return
    try {
      await call('DELETE', `${k.path}/${encodeURIComponent(row.path)}?reason=${encodeURIComponent(reason.trim())}`)
      toast('Removed')
      close()
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'It could not be removed.')
    }
  }
  return (
    <FormSheet title={row.title} crumb={k.label} submit={canEdit ? 'Save the correction' : 'Close'} busyLabel="Saving…"
      note={canEdit ? 'Change only what is wrong. Only changed fields are sent, with your reason.' : k.removeNote}
      onSubmit={async () => {
        if (!canEdit) return
        const body = changed()
        if (!Object.keys(body).length) return 'Nothing changed yet.'
        if (body.amount !== undefined && !(Number(body.amount) > 0)) return 'Enter an amount above zero.'
        const why = reasonProblem()
        if (why) return why
        try {
          await call('PATCH', `${k.path}/${encodeURIComponent(row.path)}`, { ...body, reason: reason.trim() })
        } catch (e) {
          return e instanceof ApiError ? e.message : 'The correction could not be saved.'
        }
        toast('Corrected')
      }}>
      {canEdit && (k.edit ?? []).map((f) => (
        <Field key={f.key} label={f.label}>
          {f.kind === 'taxKind' ? (
            <select className="in" value={String(v[f.key] ?? '')} onChange={(e) => setV({ ...v, [f.key]: e.target.value })}>{TAX_KINDS.map((t) => <option key={t} value={t}>{t.toUpperCase()}</option>)}</select>
          ) : (
            <input className="in" list={f.kind === 'method' ? 'correct-methods' : undefined}
              type={f.kind === 'date' ? 'date' : f.kind === 'month' ? 'month' : f.kind === 'money' ? 'number' : 'text'} step={f.kind === 'money' ? '0.01' : undefined}
              value={String(v[f.key] ?? '')} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
          )}
        </Field>
      ))}
      <datalist id="correct-methods">{methods.map((m) => <option key={m} value={m} />)}</datalist>
      <Field label="Why?" hint="Required – at least 3 characters. Kept in the audit log with the before and after." wide>
        <input className="in" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Typed 45,000 instead of 4,500" maxLength={500} />
      </Field>
      {k.remove && records.delete && (
        <div className="field wide danger-zone">
          <Button variant="danger" icon="trash" size="sm" onClick={() => void remove()}>Remove this record</Button>
          <small className="t-muted">{k.removeNote}</small>
        </div>
      )}
    </FormSheet>
  )
}
