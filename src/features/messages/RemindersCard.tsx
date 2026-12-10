/**
 * Due reminders, run by the server (POST /messages/reminders): first a preview of who would get one
 * and the exact text (dryRun=true, Messages: view), then "Send now" (dryRun=false, Messages: edit).
 * The server applies the company's reminder rules (days overdue, channels, test mode) and logs every message.
 */
import { useState } from 'react'
import { tk } from '@shared/domain'
import { ApiError } from '@/core/api/client'
import { accessGuard, useBooks } from '@/core/store/context'
import { Button, Card, DataTable, Pill, useConfirm, useToast } from '@/ui'

interface Item { dealerId: string; name: string; phone: string; due: number; status: string; text: string }
interface Answer { dryRun: boolean; channels: string[]; reminderDays?: number; lastRun: string | null; items: Item[]; sent: number; failed: number }

export function RemindersCard() {
  const { call } = useBooks()
  const toast = useToast()
  const confirm = useConfirm()
  const [preview, setPreview] = useState<Answer | null>(null)
  const [busy, setBusy] = useState<'' | 'check' | 'send'>('')
  const [err, setErr] = useState('')
  const run = async (dryRun: boolean) => {
    setErr('')
    setBusy(dryRun ? 'check' : 'send')
    try {
      const r = await call<Answer>('POST', `messages/reminders?dryRun=${dryRun}`)
      if (dryRun) setPreview(r)
      else {
        toast(`${r.sent} reminder${r.sent === 1 ? '' : 's'} sent${r.failed ? `, ${r.failed} failed` : ''}`)
        setPreview(null)
      }
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'The reminders could not be checked.')
    } finally {
      setBusy('')
    }
  }
  const send = async () => {
    const n = preview?.items.length ?? 0
    if (!(await confirm({ title: `Send ${n} due reminder${n === 1 ? '' : 's'}?`, message: `Each dealer below gets the text shown, on ${preview?.channels.join(' and ') || 'the set channel'}.`, confirmLabel: 'Send now' }))) return
    await run(false)
  }
  return (
    <Card icon="bell" title="Due reminders" sub="Dealers past their payment days get a polite reminder with what they owe. Check the list first, then send."
      action={<Button size="sm" variant="secondary" icon="search" loading={busy === 'check'} disabled={!!busy} onClick={() => void run(true)}>{busy === 'check' ? 'Checking…' : preview ? 'Check again' : 'Check who is due'}</Button>}>
      <div className="card-body pt0">
        {err && <div className="err" role="alert">{err}</div>}
        {preview && (
          <>
            <p className="t-muted">{preview.items.length ? `${preview.items.length} dealer${preview.items.length === 1 ? '' : 's'} would get a reminder` : 'Nobody is overdue right now.'}{preview.lastRun ? ` · last sent ${new Date(preview.lastRun).toLocaleString()}` : ''}</p>
            {preview.items.length > 0 && (
              <>
                <DataTable rows={preview.items} rowKey={(x) => x.dealerId} columns={[
                  { label: 'Dealer', primary: true, render: (x) => <span className="two-line"><b>{x.name}</b><small>{x.phone || 'No phone'}</small></span> },
                  { label: 'Due', align: 'right', render: (x) => tk(x.due) },
                  { label: 'Status', render: (x) => <Pill tone="warn">{x.status}</Pill> },
                  { label: 'Message', render: (x) => <small className="t-muted">{x.text}</small> },
                ]} />
                {!accessGuard.readonly && <div className="btn-row"><Button icon="send" loading={busy === 'send'} disabled={!!busy} onClick={() => void send()}>{busy === 'send' ? 'Sending…' : `Send ${preview.items.length} now`}</Button></div>}
              </>
            )}
          </>
        )}
      </div>
    </Card>
  )
}
