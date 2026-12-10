/**
 * My account – for everyone signed in: who I am, my password, and the devices I am signed in on.
 *
 *   profile    name, email, phone. Only the Superadmin changes their own (PATCH /me); everyone else
 *              is managed by whoever manages them, so they see it read-only.
 *   password   POST /me/password (current + new). The server signs out every other device.
 *   devices    GET /me/sessions; "Sign out" one (DELETE /me/sessions/:id) or all others (POST /logout-others).
 */
import { useState, type FormEvent } from 'react'
import { errorMessage, fieldErrors, useSession } from '@/core/backend'
import { useChangeOwnPasswordMutation, useLogoutOthersMutation, useUpdateOwnProfileMutation } from '@/core/backend/endpoints/auth.api'
import { useMeEndSessionMutation, useMeSessionsQuery } from '@/core/backend/endpoints/more.api'
import { BrandLoader } from '@/ui/BrandLoader'
import { Button, Field, Pill, Sheet, useConfirm, useToast, type SheetComponent } from '@/ui'
import { deviceName, initials, when } from '../accounts'

interface Device { id: string; createdAt: string; lastSeenAt: string | null; expiresAt: string; ip: string | null; userAgent: string | null; current: boolean }

export const AccountSheet: SheetComponent<object> = () => (
  <Sheet title="My account" crumb="Account">
    <AccountPanel />
  </Sheet>
)
AccountSheet.readOnlySafe = true

/** The whole of My account; the sheet and the #/account page both show it. */
export function AccountPanel() {
  const { isSuperadmin } = useSession()
  return (
    <div className="stack">
      <ProfileHead />
      {isSuperadmin ? <ProfileForm /> : <ProfileDetails />}
      <PasswordForm />
      <Devices />
    </div>
  )
}

/** Avatar, name and role, the same as the profile card next to the bell. */
function ProfileHead() {
  const { user, isSuperadmin, isAdmin } = useSession()
  if (!user) return null
  const kind = isSuperadmin ? 'Superadmin' : isAdmin ? 'Admin' : user.role?.name
  return (
    <section className="card account-card account-head">
      <span className="avatar xl">{initials(user.name)}</span>
      <div className="account-head-text">
        <h2>{user.name}</h2>
        <div className="account-head-meta">
          <Pill tone={isSuperadmin || isAdmin ? 'good' : 'info'}>{kind}</Pill>
          <span>{[user.email, user.phone].filter(Boolean).join(' · ') || 'No email or phone yet'}</span>
        </div>
      </div>
    </section>
  )
}

function ProfileDetails() {
  const { user } = useSession()
  return (
    <section className="card account-card">
      <h3 className="sheet-h">Your details</h3>
      <div className="kv-list boxed">
        <div className="kv"><span>Name</span><b>{user?.name}</b></div>
        <div className="kv"><span>Email</span><b>{user?.email || '—'}</b></div>
        <div className="kv"><span>Phone</span><b>{user?.phone || '—'}</b></div>
        <div className="kv"><span>Role</span><b>{user?.role?.name}</b></div>
        <div className="kv"><span>Last sign-in</span><b>{when(user?.lastLoginAt, '—')}</b></div>
      </div>
      <p className="t-muted account-note">To change your name, email or phone, ask your admin.</p>
    </section>
  )
}

function ProfileForm() {
  const { user } = useSession()
  const toast = useToast()
  const [save, { isLoading }] = useUpdateOwnProfileMutation()
  const [v, setV] = useState({ name: user?.name ?? '', email: user?.email ?? '', phone: user?.phone ?? '' })
  const [err, setErr] = useState('')
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({})
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setErr('')
    setFieldErr({})
    try {
      await save({ name: v.name.trim(), email: v.email.trim() || null, phone: v.phone.trim() || null }).unwrap()
      toast('Your details are saved')
    } catch (x) {
      const f = fieldErrors(x)
      setFieldErr(f)
      // a field's reason shows next to it; anything else above the form
      if (!Object.keys(f).some((k) => k in v)) setErr(errorMessage(x, 'Your details could not be saved.'))
    }
  }
  return (
    <form className="card account-card" onSubmit={(e) => void submit(e)}>
      <h3 className="sheet-h">Your details</h3>
      {err && <div className="err" role="alert">{err}</div>}
      <div className="form-grid">
        <Field label="Name" error={fieldErr.name}><input className="in" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required /></Field>
        <Field label="Email" hint="You can sign in with it" error={fieldErr.email}><input className="in" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></Field>
        <Field label="Phone" hint="You can sign in with it too" error={fieldErr.phone}><input className="in" type="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
        <Field label="Role"><input className="in" value={user?.role?.name ?? ''} disabled /></Field>
      </div>
      <div className="btn-row"><Button type="submit" loading={isLoading}>{isLoading ? 'Saving…' : 'Save details'}</Button></div>
    </form>
  )
}

function PasswordForm() {
  const toast = useToast()
  const [change, { isLoading }] = useChangeOwnPasswordMutation()
  const [v, setV] = useState({ current: '', next: '', again: '' })
  const [err, setErr] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setErr('')
    if (v.next.length < 8) return setErr('The new password needs at least 8 characters.')
    if (v.next !== v.again) return setErr('The two new passwords are not the same.')
    try {
      await change({ current: v.current, next: v.next }).unwrap()
      setV({ current: '', next: '', again: '' })
      toast('Password changed. Your other devices were signed out.')
    } catch (x) {
      setErr(errorMessage(x, 'The password could not be changed.'))
    }
  }
  return (
    <form className="card account-card" onSubmit={(e) => void submit(e)}>
      <h3 className="sheet-h">Change password</h3>
      {err && <div className="err" role="alert">{err}</div>}
      <div className="form-grid">
        <Field label="Current password" wide><input className="in" type="password" autoComplete="current-password" value={v.current} onChange={(e) => setV({ ...v, current: e.target.value })} required /></Field>
        <Field label="New password" hint="At least 8 characters"><input className="in" type="password" autoComplete="new-password" value={v.next} onChange={(e) => setV({ ...v, next: e.target.value })} required /></Field>
        <Field label="New password again"><input className="in" type="password" autoComplete="new-password" value={v.again} onChange={(e) => setV({ ...v, again: e.target.value })} required /></Field>
      </div>
      <div className="btn-row"><Button type="submit" loading={isLoading}>{isLoading ? 'Changing…' : 'Change password'}</Button></div>
    </form>
  )
}

function Devices() {
  const toast = useToast()
  const confirm = useConfirm()
  const { data, isLoading, isFetching, error, refetch } = useMeSessionsQuery()
  const [end, ending] = useMeEndSessionMutation()
  const [endOthers, endingOthers] = useLogoutOthersMutation()
  const list = ((data as { items?: Device[] } | undefined)?.items ?? [])
  const others = list.filter((d) => !d.current)
  const signOutOne = async (d: Device) => {
    try {
      await end({ id: d.id }).unwrap()
      toast(`${deviceName(d.userAgent)} signed out`)
      void refetch()
    } catch (x) {
      toast(errorMessage(x, 'That device could not be signed out.'))
    }
  }
  const signOutOthers = async () => {
    if (!(await confirm({ title: 'Sign out every other device?', message: 'This device stays signed in.', confirmLabel: 'Sign out others', destructive: true }))) return
    try {
      const r = await endOthers().unwrap()
      toast(`${r.ended} other device${r.ended === 1 ? '' : 's'} signed out`)
      void refetch()
    } catch (x) {
      toast(errorMessage(x, 'The other devices could not be signed out.'))
    }
  }
  return (
    <section className="card account-card">
      <h3 className="sheet-h">Where you are signed in</h3>
      {isLoading ? <BrandLoader size="sm" label="Loading your devices…" /> : error ? (
        <div className="err" role="alert">{errorMessage(error, 'Your devices could not be loaded.')} <button type="button" className="link" onClick={() => void refetch()}>Try again</button></div>
      ) : (
        <div className="rows">
          {list.map((d) => (
            <div key={d.id} className="row">
              <span className="name">{deviceName(d.userAgent)} {d.current && <Pill tone="good">This device</Pill>}</span>
              <span className="meta">{d.ip || 'Unknown address'} · last used {when(d.lastSeenAt ?? d.createdAt)} · signed in {when(d.createdAt)}</span>
              <span className="amt">{!d.current && <Button size="sm" variant="secondary" icon="logout" loading={ending.isLoading && ending.originalArgs?.id === d.id} onClick={() => void signOutOne(d)}>Sign out</Button>}</span>
            </div>
          ))}
        </div>
      )}
      {others.length > 0 && (
        <div className="btn-row"><Button variant="danger" icon="logout" loading={endingOthers.isLoading} disabled={isFetching} onClick={() => void signOutOthers()}>{endingOthers.isLoading ? 'Signing out…' : 'Sign out all other devices'}</Button></div>
      )}
    </section>
  )
}
