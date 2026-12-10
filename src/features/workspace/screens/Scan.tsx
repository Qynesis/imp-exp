import { useRef, useState, type FormEvent } from 'react'
import { errorMessage, QueryState } from '@/core/backend'
import { useGetScansQuery, useScanMutation } from '@/core/backend/endpoints/barcode.api'
import type { ScanLogEntry, ScanResult } from '@/core/backend/types'
import { Button, Card, DataTable, Pill, type Column } from '@/ui'
import { PageHead } from '../parts'
import { fmtDate } from '../helpers'

/** A barcode scanner types like a keyboard and presses Enter, so the input just needs focus. */
export default function Scan() {
  const [text, setText] = useState('')
  const [last, setLast] = useState<ScanResult | null>(null)
  const [err, setErr] = useState('')
  const [scan, { isLoading }] = useScanMutation()
  const recent = useGetScansQuery({ size: 20 })
  const input = useRef<HTMLInputElement>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const t = text.trim()
    if (!t) return
    setErr('')
    try {
      setLast(await scan({ mode: 'lookup', text: t }).unwrap())
      setText('')
    } catch (ex) {
      setErr(errorMessage(ex))
    }
    input.current?.focus()
  }

  const columns: Column<ScanLogEntry>[] = [
    { label: 'When', render: (s) => fmtDate(s.at) },
    { label: 'Scanned', render: (s) => s.text, primary: true },
    { label: 'Result', render: (s) => <Pill tone={s.ok ? 'good' : 'warn'}>{s.message}</Pill> },
    { label: 'Qty', render: (s) => s.qty, align: 'right' },
  ]

  return (
    <>
      <PageHead title="Barcode scan" sub="Scan a product or carton barcode to look it up." />
      <Card>
        <form className="ws-form" style={{ paddingTop: 16 }} onSubmit={(e) => void submit(e)}>
          <div className="ws-bar" style={{ padding: 0 }}>
            <input ref={input} className="in" autoFocus placeholder="Scan or type a barcode" value={text} onChange={(e) => setText(e.target.value)} />
            <Button type="submit" icon="scan" loading={isLoading}>Look up</Button>
          </div>
          {err && <p className="ws-msg err" role="alert">{err}</p>}
          {last && (
            <div className={`ws-scan-result ${last.ok ? 'good' : 'bad'}`} role="status">
              <b>{last.product ? `${last.product.name} (${last.product.code})` : 'Not found'}</b>
              <div>{last.message}{last.carton ? ` · carton of ${last.qty}` : ''}</div>
            </div>
          )}
        </form>
      </Card>
      <Card title="Recent scans">
        <QueryState query={recent}>
          {(d) => <DataTable columns={columns} rows={d.items} exportName={false} empty="No scans yet." />}
        </QueryState>
      </Card>
    </>
  )
}
