/**
 * Company → Email (admins): the emails the server sends (password codes, statements…), their status,
 * "Retry" on a failed one (POST /emails/:id/retry), and a test email to check the mail settings
 * (POST /emails/test, to yourself unless you give an address).
 */
import { useState } from 'react'
import { errorMessage, useSession } from '@/core/backend'
import { useGetEmailsQuery, useRetryEmailMutation, useSendTestEmailMutation } from '@/core/backend/endpoints/system.api'
import { Button, Card, DataTable, Field, Pill, useToast } from '@/ui'
import { when } from './accounts'

const TONE = { sent: 'good', queued: 'info', sending: 'info', failed: 'warn' } as const

export function EmailCard() {
  const { isAdmin, user } = useSession()
  const toast = useToast()
  const list = useGetEmailsQuery({ size: 20 }, { skip: !isAdmin })
  const [retry, retrying] = useRetryEmailMutation()
  const [test, testing] = useSendTestEmailMutation()
  const [to, setTo] = useState('')
  const [err, setErr] = useState('')
  if (!isAdmin) return null
  const sendTest = async () => {
    setErr('')
    try {
      await test(to.trim() ? { to: to.trim() } : undefined).unwrap()
      toast(`Test email sent to ${to.trim() || user?.email || 'you'}`)
    } catch (e) {
      setErr(errorMessage(e, 'The test email could not be sent. Check the mail settings on the server.'))
    }
  }
  const rows = list.data?.items ?? []
  return (
    <Card title="Email" sub="Password codes and other emails the software sends. A failed one can be sent again.">
      <div className="card-body pt0">
        {err && <div className="err" role="alert">{err}</div>}
        <div className="form-grid">
          <Field label="Send a test email to" hint="Leave empty to send it to yourself"><input className="in" type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder={user?.email ?? 'name@company.com'} /></Field>
          <div className="field"><span className="field-label">&nbsp;</span><Button variant="secondary" icon="send" loading={testing.isLoading} onClick={() => void sendTest()}>{testing.isLoading ? 'Sending…' : 'Send test email'}</Button></div>
        </div>
        {list.error ? <div className="err" role="alert">{errorMessage(list.error, 'The email log could not be loaded.')}</div> : (
          <DataTable rows={rows} rowKey={(m) => m.id} empty={list.isLoading ? 'Loading…' : 'No emails yet.'} columns={[
            { label: 'Email', primary: true, render: (m) => <span className="two-line"><b>{m.subject}</b><small>{m.toName ? `${m.toName} · ` : ''}{m.to}</small></span> },
            { label: 'Status', render: (m) => <span className="two-line"><Pill tone={TONE[m.status]}>{m.status === 'failed' ? `Failed after ${m.attempts}` : m.status}</Pill>{m.lastError && m.status === 'failed' && <small className="t-muted">{m.lastError}</small>}</span> },
            { label: 'When', render: (m) => when(m.sentAt ?? m.createdAt, '—') },
            { label: '', align: 'right', render: (m) => (m.status === 'failed' ? (
              <Button size="sm" variant="secondary" icon="restore" loading={retrying.isLoading && retrying.originalArgs === m.id} onClick={async () => {
                try { await retry(m.id).unwrap(); toast('Queued to send again') } catch (e) { setErr(errorMessage(e, 'Could not retry that email.')) }
              }}>Retry</Button>
            ) : '') },
          ]} />
        )}
      </div>
    </Card>
  )
}
