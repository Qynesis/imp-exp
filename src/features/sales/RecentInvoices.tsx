import { useEffect, useMemo, useState } from 'react'
import { invoiceTracking, isWarehouseInvoice, byId, fdate, fmt, invoiceDue, invTotal, siteLabel, tk, type Invoice } from '@shared/domain'
import { useBooks } from '@/core/store/context'
import { Button, Card, DataTable, SearchBox, useSheets } from '@/ui'
import { InvoiceStatus } from './InvoiceStatus'
import { ViewInvoiceSheet } from './sheets/ViewInvoiceSheet'
import { invoiceFields, matchesInvoice } from './invoiceSearch'

export function RecentInvoices({ warehouse = false }: { warehouse?: boolean }) {
  const { db } = useBooks()
  const sheets = useSheets()
  const [site, setSite] = useState('')
  const [stage, setStage] = useState('')
  const [query, setQuery] = useState('')
  const [date, setDate] = useState('')
  const [regex, setRegex] = useState(false)
  const q = query.trim()
  const pattern = regex ? q : ''
  const dealers = useMemo(() => new Map(db.dealers.map((d) => [d.id, d])), [db.dealers])
  const tracking = useMemo(() => invoiceTracking(db), [db])
  const candidates = useMemo(() => tracking.filter(({ inv, stages, complete }) => {
    if (warehouse && !isWarehouseInvoice(inv)) return false
    if (date && inv.date !== date) return false
    if (site && site !== inv.warehouseId) return false
    if (!stage) return true
    if (!isWarehouseInvoice(inv)) return false
    if (stage === 'active') return !complete
    if (stage === 'complete') return complete
    return stages.some((key) => key === stage)
  }), [tracking, warehouse, date, site, stage])
  const fields = useMemo(() => candidates.map((row) => [
    ...invoiceFields(row.inv, dealers.get(row.inv.dealerId)), row.site, row.sender,
    ...row.references.flatMap((id) => [id, `${row.inv.id}/${id}`]),
  ]), [candidates, dealers])
  const [result, setResult] = useState<{ pattern: string; fields: string[][]; matches?: number[]; error?: string }>()
  useEffect(() => {
    if (!pattern) return
    const worker = new Worker(new URL('./invoiceSearch.worker.ts', import.meta.url), { type: 'module' })
    const start = setTimeout(() => worker.postMessage({ pattern, fields }), 180)
    const timeout = setTimeout(() => finish({ error: 'Search took too long. Try a simpler expression.' }), 2000)
    function stop() {
      clearTimeout(start)
      clearTimeout(timeout)
      worker.terminate()
    }
    function finish(data: { matches?: number[]; error?: string }) {
      stop()
      setResult({ pattern, fields, ...data })
    }
    worker.onmessage = (event) => finish(event.data)
    worker.onerror = () => finish({ error: 'Regex search is unavailable. Try plain text.' })
    return stop
  }, [pattern, fields])
  const current = result?.pattern === pattern && result.fields === fields ? result : undefined
  const rows = pattern ? (current?.matches || []).map((i) => candidates[i])
    : q ? candidates.filter((_, i) => matchesInvoice(fields[i], q))
      : candidates
  const status = pattern && !current ? 'Searching…' : current?.error
  const open = (inv: Invoice) => sheets.open(ViewInvoiceSheet, { invoiceId: inv.id })
  return (
    <Card title={warehouse ? `Warehouse invoices (${rows.length})` : date || q || site || stage ? `Matching invoices (${rows.length})` : 'Recent invoices'}
      sub={warehouse ? 'Invoices sent by an Admin or Superadmin. Open an invoice to see submissions, decisions and dispatches.' : 'Most recent activity first. Search by invoice, sub-invoice, warehouse, sender, dealer or phone.'}>
      <div className="invoice-filters">
        <SearchBox value={query} onChange={setQuery} placeholder={regex ? 'Example  ^INV-12|Rahman' : 'Invoice, dealer, owner or phone'} label="Search invoices" />
        <label>Invoice date <input type="date" className="in" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <select className="in" aria-label="Filter by warehouse" value={site} onChange={(e) => setSite(e.target.value)}>
          <option value="">All warehouses</option>
          {db.warehouses?.map((w) => <option key={w.id} value={w.id}>{siteLabel(w)}</option>)}
        </select>
        <select className="in" aria-label="Warehouse progress" value={stage} onChange={(e) => setStage(e.target.value)}>
          <option value="">All stages</option>
          <option value="active">Still to dispatch</option>
          <option value="pending">Sent for admin review</option>
          <option value="approved">Approved to dispatch</option>
          <option value="declined">Declined by admin</option>
          <option value="complete">Delivered or closed</option>
        </select>
        <label className="check"><input type="checkbox" checked={regex} onChange={(e) => setRegex(e.target.checked)} /> Regex</label>
        <Button size="sm" variant="secondary" disabled={!query && !date && !regex && !site && !stage} onClick={() => { setQuery(''); setDate(''); setRegex(false); setStage(''); setSite('') }}>Clear</Button>
      </div>
      {status ? <p className="note" role="status">{status}</p> : <DataTable pageSize={warehouse ? 20 : 10} rows={rows} rowKey={({ inv }) => inv.id} onRow={({ inv }) => open(inv)}
        empty={date || q || site || stage ? 'No matching invoices.' : warehouse ? 'No invoices have been sent to a warehouse yet.' : 'No invoices yet.'} columns={[
          { label: 'Invoice', primary: true, render: ({ inv }) => <span className="two-line"><b>{inv.status === 'final' ? inv.id : inv.status === 'draft' ? 'Draft' : inv.status === 'pending' ? 'Not numbered yet' : 'Declined'}{inv.sample && <span className="test-tag">sample</span>}</b><small>{fdate(inv.date)}</small></span> },
          { label: 'Dealer', render: ({ inv }) => <span className="two-line"><b>{dealers.get(inv.dealerId)?.name || inv.dealerId}</b><small>{dealers.get(inv.dealerId)?.phone}</small></span> },
          { label: 'Warehouse', render: (r) => r.inv.warehouseId === null ? 'Awaiting assignment' : r.site ? <span className="two-line"><b>{r.site}</b><small>{r.sentInfo}</small></span> : '—' },
          { label: 'Progress', render: (r) => r.site ? <span className="two-line"><b>{r.progress}</b><small>{r.status}</small></span> : '—' },
          { label: 'Last activity', render: (r) => fdate(r.latest) },
          ...(warehouse ? [{ label: 'Remaining', render: (r: typeof rows[number]) => fmt(r.remaining) }] : [
            { label: 'Sold by', render: ({ inv }: typeof rows[number]) => byId(db.employees, inv.soldBy)?.name || 'Office sale' },
            { label: 'Total', align: 'right' as const, render: ({ inv }: typeof rows[number]) => tk(invTotal(inv)) },
            { label: 'Payment', render: ({ inv }: typeof rows[number]) => <InvoiceStatus inv={inv} due={invoiceDue(db, inv)} /> },
          ]),
        ]} />}
    </Card>
  )
}
