import { useState, type FormEvent } from 'react'
import { byId } from '@shared/domain'
import { useSession } from '@/core/backend'
import { useGetUserQuery } from '@/core/backend/endpoints/users.api'
import { useBooks } from '@/core/store/context'
import { Button, Field, Pill, Sheet, useConfirm, useForm, useSheetItem, useToast } from '@/ui'
import { isLocked, isOwnProfileRole, when } from '../accounts'


/**
 * Add a sign-in for someone, or manage one: details, role, linked employee, a new password,
 * putting the account on hold (and back), and unlocking it after too many wrong passwords.
 * Opened from an employee's profile with `employeeId`, it makes that person's own login.
 *
 * Who may do what is the server's rule: the Superadmin adds, edits and removes accounts;
 * admins set passwords, hold, release and unlock the accounts they manage.
 */
export function UserSheet({ userId, employeeId }: { userId?: string; employeeId?: string }) {
  const { db, call } = useBooks()
  const { user: me, isSuperadmin } = useSession()
  const toast = useToast()
  const confirm = useConfirm()
  const { close } = useSheetItem()
  const cur = byId(db.users, userId)
  // the full account (status, phone, last sign-in, lock) comes from GET /users/:id
  const { data: full, refetch } = useGetUserQuery(userId ?? '', { skip: !userId })
  const emp = byId(db.employees, employeeId)
  const staffRole = db.roles.find((r) => r.id === 'staff')?.id ?? db.roles.find((r) => /own profile/i.test(r.name))?.id
  const roles = db.roles.filter((r) => isSuperadmin || r.name !== 'Superadmin')
  const [v, , bind] = useForm({
    name: cur?.name || emp?.name || '', email: cur?.email || '', password: '',
    roleId: cur?.roleId || (emp && staffRole) || db.roles.find((r) => !r.system)?.id || '',
    employeeId: cur ? cur.employeeId || '' : emp?.id || '',
  })
  const [phone, setPhone] = useState<string | null>(null)
  const phoneValue = phone ?? full?.phone ?? ''
  // each employee has at most one login
  const free = db.employees.filter((e) => e.status !== 'left' && !db.users.some((u) => u.employeeId === e.id && u.id !== cur?.id))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const self = !!cur && cur.id === me?.id
  const pickedRole = db.roles.find((r) => r.id === v.roleId)
  // a login whose role opens no screen works only through My work, which needs an employee
  const seesNothing = !!pickedRole && isOwnProfileRole(pickedRole) && !v.employeeId
  const held = full?.status === 'on_hold'
  const locked = isLocked(full?.lockedUntil)

  const run = async (what: string, fn: () => Promise<unknown>, done: string, closeAfter = false) => {
    setErr('')
    setBusy(what)
    try {
      await fn()
      toast(done)
      if (closeAfter) close()
      else void refetch()
    } catch (ex) {
      setErr((ex as Error).message)
    } finally {
      setBusy('')
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (v.password && v.password.length < 8) return setErr('The password needs at least 8 characters.')
    if (seesNothing) return setErr('Pick the employee this login belongs to. With this role and no linked employee, the person could open nothing – not even My work.')
    if (!cur) {
      if (!v.email.trim() && !phoneValue.trim()) return setErr('Enter an email or a phone number to sign in with.')
      return void run('save', () => call('POST', 'users', {
        name: v.name.trim(), email: v.email.trim() || undefined, phone: phoneValue.trim() || undefined, password: v.password, roleId: v.roleId, employeeId: v.employeeId || undefined,
      }), 'User added', true)
    }
    void run('save', async () => {
      const body: Record<string, unknown> = {}
      if (isSuperadmin) {
        if (v.name.trim() !== cur.name) body.name = v.name.trim()
        if ((v.email.trim() || null) !== (cur.email || null)) body.email = v.email.trim() || null
        if ((phoneValue.trim() || null) !== (full?.phone || null)) body.phone = phoneValue.trim() || null
        if (!self && v.roleId !== cur.roleId) body.roleId = v.roleId
        if ((v.employeeId || null) !== (cur.employeeId || null)) body.employeeId = v.employeeId || null
        if (Object.keys(body).length) await call('PATCH', `users/${cur.id}`, body)
      }
      if (v.password) await call('POST', `users/${cur.id}/password`, { password: v.password })
    }, v.password ? 'User saved. They were signed out and must use the new password.' : 'User saved', true)
  }

  const [holding, setHolding] = useState(false)
  const [reason, setReason] = useState('')
  const hold = async () => {
    if (!reason.trim()) return setErr('Write a reason for the hold. They see it when they try to sign in.')
    await run('hold', () => call('POST', `users/${cur!.id}/hold`, { reason: reason.trim() }), `${cur!.name} is on hold and signed out`)
    setHolding(false)
    setReason('')
  }
  const release = () => run('release', () => call('POST', `users/${cur!.id}/release`), `${cur!.name} can sign in again`)
  const unlock = () => run('unlock', () => call('POST', `users/${cur!.id}/unlock`), `${cur!.name} is unlocked`)
  const remove = async () => {
    if (!(await confirm({ title: `Remove ${cur!.name}?`, message: 'They are signed out and can no longer use the software. Their past work stays in the books.', confirmLabel: 'Remove', destructive: true }))) return
    await run('remove', () => call('DELETE', `users/${cur!.id}`), 'User removed', true)
  }

  const canEdit = isSuperadmin || !cur
  return (
    <Sheet title={cur ? `${self ? 'Your account' : 'User'} · ${cur.name}` : emp ? `Login for ${emp.name}` : 'Add user'} crumb="Users, roles and settings" onSubmit={submit}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={!!busy}>Cancel</Button>
          <Button type="submit" loading={busy === 'save'} disabled={!!busy}>{busy === 'save' ? 'Saving…' : cur ? 'Save user' : 'Add user'}</Button>
        </>
      }>
      {err && <div className="err" role="alert">{err}</div>}
      {cur && full && (
        <div className="kv-list boxed">
          <div className="kv"><span>Status</span><b>{held ? <Pill tone="warn">On hold</Pill> : <Pill tone="good">Active</Pill>}{locked && <> <Pill tone="warn">Locked until {when(full.lockedUntil)}</Pill></>}</b></div>
          {held && full.holdReason && <div className="kv"><span>Hold reason</span><b>{full.holdReason}{full.heldAt ? ` · since ${when(full.heldAt)}` : ''}</b></div>}
          <div className="kv"><span>Last sign-in</span><b>{when(full.lastLoginAt)}</b></div>
          <div className="kv"><span>Password changed</span><b>{when(full.passwordChangedAt)}</b></div>
          <div className="kv"><span>Account made</span><b>{when(full.createdAt)}</b></div>
        </div>
      )}
      <div className="form-grid">
        <Field label="Name"><input {...bind('name')} placeholder="Full name" disabled={!canEdit} required /></Field>
        <Field label="Email (to sign in)"><input {...bind('email')} type="email" placeholder="name@company.com" disabled={!canEdit} /></Field>
        <Field label="Phone (to sign in)" hint="An email or a phone number is needed"><input className="in" type="tel" value={phoneValue} onChange={(e) => setPhone(e.target.value)} placeholder="01XXXXXXXXX" disabled={!canEdit} /></Field>
        <Field label="Role" hint={self ? 'You cannot change your own role' : undefined}>
          <select {...bind('roleId')} disabled={!canEdit || self}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
        </Field>
        <Field label={cur ? 'New password (leave empty to keep)' : 'Password'} hint="At least 8 characters. Give it to the user yourself.">
          <input {...bind('password')} type="password" autoComplete="new-password" required={!cur} />
        </Field>
        <Field label="Linked employee" hint={seesNothing ? 'Needed for this role: without it the person sees nothing.' : 'Linked people see My work: their own sales, attendance, leave, pay, reports and job history.'}>
          <select {...bind('employeeId')} disabled={!canEdit}>
            <option value="">None</option>
            {free.map((e) => <option key={e.id} value={e.id}>{e.name}{e.role ? ` · ${e.role}` : ''}</option>)}
          </select>
        </Field>
      </div>
      {seesNothing && canEdit && (
        <div className="note warn" role="note">{free.length ? `${v.name || 'This person'} has the “${pickedRole?.name}” role, which opens only My work. Pick their employee under Linked employee.` : 'Add this person under Employees first, then link the login to them here.'}</div>
      )}
      {isSuperadmin && full?.role?.key === 'admin' && (
        <GrantsBox userId={full.id} name={full.name} grants={full.grants ?? []} onDone={() => void refetch()} />
      )}
      {cur && !self && holding && !held && (
        <div className="form-grid">
          <Field label="Reason for the hold" hint="They are signed out at once and see this reason when they try to sign in." wide>
            <input className="in" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. On leave until 10 December" autoFocus />
          </Field>
          <div className="field wide btn-row">
            <Button variant="danger" icon="alert" loading={busy === 'hold'} disabled={!!busy} onClick={() => void hold()}>Put on hold now</Button>
            <Button variant="secondary" disabled={!!busy} onClick={() => { setHolding(false); setReason('') }}>Keep active</Button>
          </div>
        </div>
      )}
      {cur && !self && (
        <div className="btn-row">
          {held
            ? <Button variant="secondary" icon="check" loading={busy === 'release'} disabled={!!busy} onClick={() => void release()}>Release hold</Button>
            : !holding && <Button variant="secondary" icon="alert" disabled={!!busy} onClick={() => setHolding(true)}>Put on hold</Button>}
          {locked && <Button variant="secondary" icon="undo" loading={busy === 'unlock'} disabled={!!busy} onClick={() => void unlock()}>Unlock</Button>}
          {isSuperadmin && !holding && <Button variant="danger" icon="trash" loading={busy === 'remove'} disabled={!!busy} onClick={() => void remove()}>Remove user</Button>}
        </div>
      )}
    </Sheet>
  )
}

/**
 * The Superadmin decides whether this admin may change and/or remove SAVED records (payments,
 * expenses, returns…): PUT /admins/:id/grants. The list replaces the old one; none = no rights.
 */
function GrantsBox({ userId, name, grants, onDone }: { userId: string; name: string; grants: string[]; onDone: () => void }) {
  const { call } = useBooks()
  const toast = useToast()
  const [review, setReview] = useState(grants.includes('subInvoices.approve'))
  const [edit, setEdit] = useState(grants.includes('records.edit'))
  const [del, setDel] = useState(grants.includes('records.delete'))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const dirty = review !== grants.includes('subInvoices.approve') || edit !== grants.includes('records.edit') || del !== grants.includes('records.delete')
  const save = async () => {
    setErr('')
    setBusy(true)
    try {
      await call('PUT', `admins/${encodeURIComponent(userId)}/grants`, { grants: [
        ...grants.filter((g) => !['records.edit', 'records.delete', 'subInvoices.approve'].includes(g)),
        edit && 'records.edit', del && 'records.delete', review && 'subInvoices.approve',
      ].filter(Boolean) })
      toast(`${name}'s rights are saved. They apply from their next action.`)
      onDone()
    } catch (e) {
      setErr((e as Error).message || 'The rights could not be saved.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="kv-list boxed">
      <b>Dealer sub-invoices</b>
      <label className="check"><input type="checkbox" checked={review} onChange={(e) => setReview(e.target.checked)} /> <span>May approve or decline individual sub-invoices for dispatch</span></label>
      <b>Correcting saved records</b>
      <small className="t-muted">Payments, expenses, advances, salary payments, transfers, tax payments, factory bills, returns, stock adjustments and final bills. Every change needs a reason and is kept in the audit log.</small>
      {err && <div className="err" role="alert">{err}</div>}
      <label className="check"><input type="checkbox" checked={edit} onChange={(e) => setEdit(e.target.checked)} /> <span>May change a saved record</span></label>
      <label className="check"><input type="checkbox" checked={del} onChange={(e) => setDel(e.target.checked)} /> <span>May remove a saved record</span></label>
      <div className="btn-row"><Button size="sm" variant="secondary" loading={busy} disabled={!dirty || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save rights'}</Button></div>
    </div>
  )
}
