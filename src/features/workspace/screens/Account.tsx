import type { FormEvent } from 'react'
import { useSession } from '@/core/backend'
import { useChangeOwnPasswordMutation, useLogoutOthersMutation } from '@/core/backend/endpoints/auth.api'
import { Button, Card, Field, useForm } from '@/ui'
import { FormMsg, PageHead } from '../parts'
import { fmtDate, useAction } from '../helpers'

export default function Account() {
  const { user } = useSession()
  const [v, set, bind] = useForm({ current: '', next: '', again: '' })
  const [change] = useChangeOwnPasswordMutation()
  const [others] = useLogoutOthersMutation()
  const pw = useAction()
  const out = useAction()
  if (!user) return null

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (v.next.length < 8) return pw.setError('The new password needs at least 8 characters.')
    if (v.next !== v.again) return pw.setError('The two new passwords are not the same.')
    const ok = await pw.run(() => change({ current: v.current, next: v.next }).unwrap(), 'Password changed. Your other devices were signed out.')
    if (ok) for (const k of ['current', 'next', 'again'] as const) set(k, '')
  }

  return (
    <>
      <PageHead title="My account" sub={`${user.name} · ${user.role.name}`} />
      <Card title="Sign-in details">
        <div className="ws-pad">
          <p>Email: <b>{user.email || '—'}</b></p>
          <p>Phone: <b>{user.phone || '—'}</b></p>
          <p>Last sign-in: {fmtDate(user.lastLoginAt)}</p>
        </div>
      </Card>
      <Card title="Change password">
        <form className="ws-form" onSubmit={(e) => void submit(e)}>
          <div className="form-grid">
            <Field label="Current password" wide><input {...bind('current')} type="password" autoComplete="current-password" /></Field>
            <Field label="New password" hint="At least 8 characters"><input {...bind('next')} type="password" autoComplete="new-password" /></Field>
            <Field label="New password again"><input {...bind('again')} type="password" autoComplete="new-password" /></Field>
          </div>
          <FormMsg error={pw.error} done={pw.done} />
          <div className="actions"><Button type="submit" loading={pw.busy} icon="check">Change password</Button></div>
        </form>
      </Card>
      <Card title="Other devices" sub="Signed in on a computer you no longer use? End every session except this one.">
        <div className="ws-form">
          <FormMsg error={out.error} done={out.done} />
          <div className="actions">
            <Button variant="secondary" loading={out.busy} onClick={() => void out.run(async () => {
              const r = await others().unwrap()
              return r
            }, 'Other devices were signed out.')}>Sign out other devices</Button>
          </div>
        </div>
      </Card>
    </>
  )
}
