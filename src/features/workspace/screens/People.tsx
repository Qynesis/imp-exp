/**
 * Accounts. Who may do what (the server enforces the same rules):
 *
 *   Superadmin  create, edit (name, sign-in, role) and delete any account except their own
 *   Admin       see every account; set passwords, hold, release and unlock staff accounts –
 *               never another admin's or the Superadmin's
 */
import { useState, type FormEvent } from 'react'
import { QueryState, useDebouncedValue, useSession } from '@/core/backend'
import { useGetRolesQuery } from '@/core/backend/endpoints/roles.api'
import {
  useCreateUserMutation, useDeleteUserMutation, useGetUsersQuery, useHoldUserMutation, useReleaseUserMutation, useSetUserPasswordMutation,
  useUnlockUserMutation, useUpdateUserMutation,
} from '@/core/backend/endpoints/users.api'
import type { User } from '@/core/backend/types'
import { Button, Card, DataTable, Field, Pill, useConfirm, useForm, useToast, type Column } from '@/ui'
import { FormMsg, PageHead } from '../parts'
import { canManage, fmtDate, useAction } from '../helpers'

export function NewAccountForm({ title, withRole, onSave, onDone }: {
  title: string
  withRole: boolean
  onSave: (body: { name: string; email?: string; phone?: string; password: string; roleId: string }) => Promise<unknown>
  onDone: () => void
}) {
  const roles = useGetRolesQuery(undefined, { skip: !withRole })
  const [v, , bind] = useForm({ name: '', email: '', phone: '', password: '', roleId: '' })
  const a = useAction()
  const choosable = (roles.data ?? []).filter((r) => r.key !== 'superadmin' && r.key !== 'admin')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!v.name.trim()) return a.setError('Enter the person’s name.')
    if (!v.email.trim() && !v.phone.trim()) return a.setError('Enter an email, a phone number, or both. They sign in with either.')
    if (v.password.length < 8) return a.setError('The password needs at least 8 characters.')
    if (withRole && !v.roleId) return a.setError('Choose a role.')
    const ok = await a.run(() => onSave({ name: v.name.trim(), email: v.email.trim() || undefined, phone: v.phone.trim() || undefined, password: v.password, roleId: v.roleId }))
    if (ok) onDone()
  }
  return (
    <Card title={title} sub="Give the person their sign-in (email or phone) and this password. They can change it later.">
      <form className="ws-form" onSubmit={(e) => void submit(e)}>
        <div className="form-grid">
          <Field label="Name"><input {...bind('name')} autoComplete="off" /></Field>
          {withRole && (
            <Field label="Role">
              <select {...bind('roleId')}>
                <option value="">Choose…</option>
                {choosable.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Email"><input {...bind('email')} type="email" autoComplete="off" /></Field>
          <Field label="Phone"><input {...bind('phone')} type="tel" autoComplete="off" placeholder="01XXXXXXXXX" /></Field>
          <Field label="Password" hint="At least 8 characters"><input {...bind('password')} type="text" autoComplete="new-password" /></Field>
        </div>
        <FormMsg error={a.error} />
        <div className="actions">
          <Button type="submit" loading={a.busy} icon="check">Create account</Button>
          <Button variant="secondary" onClick={onDone}>Cancel</Button>
        </div>
      </form>
    </Card>
  )
}

/** Superadmin only: change an account's name, sign-in and role. Clearing email or phone removes it. */
export function EditAccountForm({ u, withRole, onDone }: { u: User; withRole: boolean; onDone: () => void }) {
  const roles = useGetRolesQuery(undefined, { skip: !withRole })
  const [update] = useUpdateUserMutation()
  const [v, , bind] = useForm({ name: u.name, email: u.email ?? '', phone: u.phone ?? '', roleId: u.role.id })
  const a = useAction()
  const choosable = (roles.data ?? []).filter((r) => r.key !== 'superadmin')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!v.name.trim()) return a.setError('Enter the person’s name.')
    if (!v.email.trim() && !v.phone.trim()) return a.setError('Keep an email, a phone number, or both. They sign in with either.')
    const body = {
      name: v.name.trim(),
      email: v.email.trim() || null,
      phone: v.phone.trim() || null,
      ...(withRole && v.roleId !== u.role.id ? { roleId: v.roleId } : {}),
    }
    if (await a.run(() => update({ id: u.id, body }).unwrap())) onDone()
  }
  return (
    <Card title={`Edit ${u.name}`} sub="Changing the role takes effect on their next screen; they stay signed in.">
      <form className="ws-form" onSubmit={(e) => void submit(e)}>
        <div className="form-grid">
          <Field label="Name"><input {...bind('name')} autoComplete="off" /></Field>
          {withRole && (
            <Field label="Role">
              <select {...bind('roleId')} disabled={!roles.data}>
                {/* until the list arrives, show the current role rather than an empty box */}
                {roles.data ? choosable.map((r) => <option key={r.id} value={r.id}>{r.name}</option>) : <option value={u.role.id}>{u.role.name}</option>}
              </select>
            </Field>
          )}
          <Field label="Email"><input {...bind('email')} type="email" autoComplete="off" /></Field>
          <Field label="Phone"><input {...bind('phone')} type="tel" autoComplete="off" placeholder="01XXXXXXXXX" /></Field>
        </div>
        <FormMsg error={a.error} />
        <div className="actions">
          <Button type="submit" loading={a.busy} icon="check">Save changes</Button>
          <Button variant="secondary" onClick={onDone}>Cancel</Button>
        </div>
      </form>
    </Card>
  )
}

export function AccountActions({ u, onEdit }: { u: User; onEdit?: (u: User) => void }) {
  const { user: me } = useSession()
  const confirm = useConfirm()
  const toast = useToast()
  const [hold] = useHoldUserMutation()
  const [release] = useReleaseUserMutation()
  const [unlock] = useUnlockUserMutation()
  const [setPassword] = useSetUserPasswordMutation()
  const [remove] = useDeleteUserMutation()
  const a = useAction()
  if (!canManage(me, u)) return null
  const superadmin = !!me?.isSuperadmin

  const doHold = async () => {
    const reason = window.prompt(`Why put ${u.name} on hold? They are signed out everywhere at once.`)
    if (!reason?.trim()) return
    if (await a.run(() => hold({ id: u.id, reason: reason.trim() }).unwrap())) toast(`${u.name} is on hold.`)
  }
  const doRelease = async () => {
    if (!(await confirm({ title: `Let ${u.name} sign in again?`, confirmLabel: 'Release' }))) return
    if (await a.run(() => release(u.id).unwrap())) toast(`${u.name} can sign in again.`)
  }
  const doPassword = async () => {
    const pw = window.prompt(`New password for ${u.name} (at least 8 characters). Their other sessions end.`)
    if (!pw) return
    if (pw.length < 8) return toast('The password needs at least 8 characters.')
    if (await a.run(() => setPassword({ id: u.id, password: pw }).unwrap())) toast(`Password set for ${u.name}. Tell them the new one.`)
  }
  const doDelete = async () => {
    const ok = await confirm({
      title: `Delete ${u.name}’s account?`,
      message: 'They are signed out at once and can never sign in with it again. Records they made stay. To block someone for now, use Hold instead.',
      confirmLabel: 'Delete account',
      destructive: true,
    })
    if (ok && (await a.run(() => remove(u.id).unwrap()))) toast(`${u.name}’s account was deleted.`)
  }
  const locked = !!u.lockedUntil && new Date(u.lockedUntil) > new Date()
  return (
    <div className="ws-row-actions">
      <Button size="sm" variant="secondary" disabled={a.busy} onClick={() => void doPassword()}>Set password</Button>
      {u.status === 'on_hold'
        ? <Button size="sm" variant="secondary" disabled={a.busy} onClick={() => void doRelease()}>Release</Button>
        : <Button size="sm" variant="danger" disabled={a.busy} onClick={() => void doHold()}>Hold</Button>}
      {locked && <Button size="sm" variant="ghost" disabled={a.busy} onClick={() => void a.run(() => unlock(u.id).unwrap(), 'Unlocked')}>Unlock</Button>}
      {superadmin && onEdit && <Button size="sm" variant="secondary" disabled={a.busy} onClick={() => onEdit(u)}>Edit</Button>}
      {superadmin && <Button size="sm" variant="ghost" disabled={a.busy} onClick={() => void doDelete()}>Delete</Button>}
      {a.error && <small className="ws-msg err">{a.error}</small>}
    </div>
  )
}

export const StatusPill = ({ u }: { u: User }) =>
  u.status === 'on_hold' ? <Pill tone="warn">On hold{u.holdReason ? `: ${u.holdReason}` : ''}</Pill>
    : u.lockedUntil && new Date(u.lockedUntil) > new Date() ? <Pill tone="warn">Locked (wrong passwords)</Pill>
      : <Pill tone="good">Active</Pill>

export default function People() {
  // only the Superadmin creates people; admins look after existing accounts
  const { isSuperadmin } = useSession()
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<User | null>(null)
  const search = useDebouncedValue(q, 300)
  const list = useGetUsersQuery({ q: search || undefined, size: 100 })
  const [create] = useCreateUserMutation()

  const columns: Column<User>[] = [
    { label: 'Name', render: (u) => u.name, primary: true },
    { label: 'Sign-in', render: (u) => [u.email, u.phone].filter(Boolean).join(' · ') },
    { label: 'Role', render: (u) => u.role.name },
    { label: 'Status', render: (u) => <StatusPill u={u} /> },
    { label: 'Last sign-in', render: (u) => fmtDate(u.lastLoginAt) },
    { label: '', render: (u) => <AccountActions u={u} onEdit={(x) => { setAdding(false); setEditing(x) }} /> },
  ]

  return (
    <>
      <PageHead title="People" sub={isSuperadmin ? 'Everyone who can sign in, their role, and whether they are on hold.' : 'Everyone who can sign in. You can set passwords and put staff accounts on hold; only the Superadmin adds, changes or deletes people.'}
        action={isSuperadmin && !adding && !editing && <Button icon="plus" onClick={() => setAdding(true)}>New account</Button>} />
      {isSuperadmin && adding && <NewAccountForm title="New account" withRole onDone={() => setAdding(false)} onSave={(b) => create(b).unwrap()} />}
      {isSuperadmin && editing && <EditAccountForm key={editing.id} u={editing} withRole onDone={() => setEditing(null)} />}
      <Card>
        <div className="ws-bar" style={{ paddingTop: 16 }}>
          <input className="in" placeholder="Search name, email or phone" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <QueryState query={list} loadingText="Loading accounts…">
          {(d) => <DataTable columns={columns} rows={d.items} exportName="people" empty="No accounts match." />}
        </QueryState>
      </Card>
    </>
  )
}
