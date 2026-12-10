import { useState } from 'react'
import { useAccess } from '@/app/useAccess'
import { errorMessage, useSession } from '@/core/backend'
import { accessGuard, useBooks } from '@/core/store/context'
import { UserSheet } from '@/features/settings/sheets/UserSheet'
import { Button, Sheet, useConfirm, useSheets, useToast, type SheetComponent } from '@/ui'
import { EmployeeProfileView } from '../EmployeeProfileView'
import { EmployeeSheet } from './EmployeeSheet'
import { JobEventSheet, PayContractSheet, StatusSheet } from './PeopleSheets'
import { LeaveRequestSheet } from './LeaveSheets'
import { StaffTransferSheet } from './PlaceSheets'

/** One employee or worker, as the admin sees them: the profile, and everything that can be done to it. */
export const EmployeeProfileSheet: SheetComponent<{ employeeId: string }> = ({ employeeId }) => {
  const { db, act } = useBooks()
  const sheets = useSheets()
  const confirm = useConfirm()
  const toast = useToast()
  const { level } = useAccess()
  const e = db.employees.find((x) => x.id === employeeId)
  if (!e) return null
  const canEdit = !accessGuard.readonly
  const admin = level('settings') === 'edit'
  const login = db.users.find((u) => u.employeeId === e.id)
  const owed = e.payType === 'contract' && (e.contract?.amount || 0) > 0
  return (
    <Sheet title={e.name} crumb={e.kind === 'worker' ? 'Worker' : 'Employee'} wide
      footer={canEdit ? (
        <>
          <Button variant="secondary" onClick={() => sheets.open(StatusSheet, { employeeId: e.id })}>{e.status === 'left' ? 'Back at work' : 'Mark as left'}</Button>
          <Button variant="secondary" icon="plus" onClick={() => sheets.open(JobEventSheet, { employeeId: e.id })}>History note</Button>
          {e.status !== 'left' && <Button variant="secondary" icon="calendar" onClick={() => sheets.open(LeaveRequestSheet, { employeeId: e.id })}>Record leave</Button>}
          {e.status !== 'left' && (db.workplaces || []).length > 0 && <Button variant="secondary" icon="route" onClick={() => sheets.open(StaffTransferSheet, { employeeId: e.id })}>Transfer</Button>}
          {admin && <Button variant="secondary" icon="users" onClick={() => sheets.open(UserSheet, login ? { userId: login.id } : { employeeId: e.id })}>{login ? 'Login' : 'Create login'}</Button>}
          {owed && <Button variant="secondary" icon="wallet" onClick={() => sheets.open(PayContractSheet, { employeeId: e.id })}>Pay contract</Button>}
          <Button icon="edit" onClick={() => sheets.open(EmployeeSheet, { employeeId: e.id })}>Edit</Button>
        </>
      ) : undefined}>
      {admin && e.status !== 'left' && <LoginLink employeeId={e.id} />}
      <EmployeeProfileView employeeId={e.id} onRemoveEvent={canEdit ? async (id) => {
        if (await confirm({ title: 'Remove this from the job history?', confirmLabel: 'Remove', destructive: true })) {
          if (!act('removeJobEvent', { employeeId: e.id, eventId: id })) toast('Removed')
        }
      } : undefined} />
    </Sheet>
  )
}
EmployeeProfileSheet.readOnlySafe = true

/**
 * Which login is this person's. A linked login gets My work (their own sales, attendance, leave,
 * pay, reports and job history) on top of whatever its role opens. Only the Superadmin links an
 * existing login (PATCH /users/:id { employeeId }); admins see the state.
 */
function LoginLink({ employeeId }: { employeeId: string }) {
  const { db, call } = useBooks()
  const { isSuperadmin } = useSession()
  const toast = useToast()
  const login = db.users.find((u) => u.employeeId === employeeId)
  // the Superadmin's own account is not changed through /users (the server refuses it)
  const superRole = db.roles.find((r) => r.system && /super/i.test(r.name))?.id
  const free = db.users.filter((u) => !u.employeeId && u.roleId !== superRole)
  const [pick, setPick] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  if (login) return <div className="note login-note">Signs in as <b>{login.name}</b>{login.email ? ` (${login.email})` : ''}. Their My work shows their own sales, attendance, leave, pay, reports and job history.</div>
  const link = async () => {
    const u = free.find((x) => x.id === pick)
    if (!u) return setErr('Pick the login to link.')
    setBusy(true)
    setErr('')
    try {
      await call('PATCH', `users/${u.id}`, { employeeId })
      toast(`${u.name} now opens My work as this employee`)
    } catch (x) {
      setErr(errorMessage(x, 'The login could not be linked. Try again.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="note warn login-note">
      <div>No login is linked to this person, so their My work is empty.{!isSuperadmin && ' Only the Superadmin links logins (admins’ too): ask them.'}</div>
      {isSuperadmin && free.length > 0 && (
        <div className="login-link-row">
          <select className="in" value={pick} onChange={(x) => setPick(x.target.value)} aria-label="Login to link">
            <option value="">Link an existing login…</option>
            {free.map((u) => <option key={u.id} value={u.id}>{u.name}{u.email ? ` · ${u.email}` : ''}</option>)}
          </select>
          <Button size="sm" loading={busy} disabled={!pick || busy} onClick={() => void link()}>{busy ? 'Linking…' : 'Link login'}</Button>
        </div>
      )}
      {err && <div className="err" role="alert">{err}</div>}
    </div>
  )
}
