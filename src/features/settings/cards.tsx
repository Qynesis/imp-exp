/**
 * The cards the administration pages are made of: People, Roles, Company and My account.
 */
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { companyLogo } from '@/config/brand'
import { BUSINESS_TYPES, byId, CUSTOM_ENTITIES, FIELD_TYPES, isDb, PAGES, roleLevel, roleName, SEE_KEYS, todayISO, type BusinessTypeId, type CustomEntity, type Role } from '@shared/domain'
import { useSession } from '@/core/backend'
import { useGetUsersQuery } from '@/core/backend/endpoints/users.api'
import { go } from '@/core/router'
import { EmployeeSheet } from '@/features/employees/sheets/EmployeeSheet'
import { isLocked, isOwnProfileRole } from './accounts'
import { ApiError, BACKEND } from '@/core/api/client'
import { useBooks } from '@/core/store/context'
import { Button, Card, cls, DataTable, Empty, Field, Icon, Logo, Pill, useConfirm, useForm, useSheets, useToast } from '@/ui'
import { downloadJson, shrinkLogo } from './logo'
import { CustomFieldSheet } from './sheets/CustomFieldSheet'
import { RoleSheet } from './sheets/RoleSheet'
import { UserSheet } from './sheets/UserSheet'

/** Every card of the administration pages (People, Roles, Company, My account). */

const accessSummary = (role: Role) => {
  if (role.system) return 'Everything, including users, roles and settings'
  const of = (lvl: 'edit' | 'view') => PAGES.filter(([p]) => roleLevel(role, p) === lvl).map(([, l]) => l)
  const edit = of('edit')
  const view = of('view')
  const special = SEE_KEYS.filter((k) => role.see?.[k.key] ?? role.id === 'accountant').map((k) => k.label.replace('See ', 'sees '))
  return [edit.length && `Edit: ${edit.join(', ')}`, view.length && `View: ${view.join(', ')}`, special.length ? `Also ${special.join(' and ')}` : 'No prices or profit'].filter(Boolean).join(' · ') || 'No access'
}

export function PeopleCard() {
  const { db } = useBooks()
  const sheets = useSheets()
  const active = db.employees.filter((e) => e.status !== 'left')
  const withLogin = active.filter((e) => db.users.some((u) => u.employeeId === e.id)).length
  return (
    <Card title="Employees" sub="Everyone who works for you: job, pay, workplace, documents and history. Give any of them a login from their profile."
      action={<Button icon="plus" size="sm" variant="secondary" onClick={() => sheets.open(EmployeeSheet, {})}>Add employee</Button>}>
      <div className="card-body pt0 kv-list">
        <div className="kv"><span>On the register</span><b>{active.length} · {withLogin} can sign in</b></div>
        <div className="btn-row"><Button size="sm" variant="ghost" icon="users" onClick={() => go('employees/people')}>Open employees</Button></div>
      </div>
    </Card>
  )
}

export function UsersCard() {
  const { db, session } = useBooks()
  const { isSuperadmin } = useSession()
  const sheets = useSheets()
  // status, phone and last sign-in come from the accounts API; the books only carry name, email and role
  const { data, isFetching } = useGetUsersQuery({ size: 200 })
  const info = new Map((data?.items ?? []).map((u) => [u.id, u]))
  // everyone but the Superadmin has My work; without a linked employee it is empty
  const superRole = db.roles.find((r) => r.system && /super/i.test(r.name))?.id
  const stuck = db.users.filter((u) => u.roleId !== superRole && !u.employeeId)
  const blind = (u: (typeof db.users)[number]) => { const r = db.roles.find((x) => x.id === u.roleId); return !!r && isOwnProfileRole(r) }
  return (
    <Card title="Users" sub={isFetching ? 'Refreshing…' : `${db.users.length} account${db.users.length === 1 ? '' : 's'}. Pick one to change its role, password, hold or employee.`}
      action={isSuperadmin && <Button icon="plus" size="sm" onClick={() => sheets.open(UserSheet, {})}>Add user</Button>}>
      {stuck.length > 0 && (
        <div className="card-body pt0"><div className="note warn" role="note">
          {stuck.map((u) => u.name).join(', ')} {stuck.length === 1 ? 'is' : 'are'} not linked to an employee, so their My work is empty{stuck.some(blind) ? ` – and ${stuck.filter(blind).map((u) => u.name).join(', ')} can open nothing else` : ''}. {isSuperadmin ? 'Open each login and pick the employee.' : 'Only the Superadmin links logins.'}
        </div></div>
      )}
      <DataTable
        rows={db.users}
        onRow={(r) => sheets.open(UserSheet, { userId: r.id })}
        columns={[
          { label: 'User', primary: true, render: (r) => <span className="two-line"><b>{r.name}{r.id === session.userId ? ' (you)' : ''}</b><small>{[r.email, info.get(r.id)?.phone].filter(Boolean).join(' · ')}</small></span> },
          { label: 'Role', render: (r) => roleName(db, r.roleId) },
          { label: 'Employee', render: (r) => byId(db.employees, r.employeeId ?? undefined)?.name ?? (stuck.includes(r) ? <Pill tone="warn">Not linked</Pill> : <span className="t-muted">—</span>) },
          { label: 'Status', render: (r) => { const u = info.get(r.id); if (!u) return ''; const locked = isLocked(u.lockedUntil); return <>{u.status === 'on_hold' ? <Pill tone="warn">On hold</Pill> : <Pill tone="good">Active</Pill>}{locked && <> <Pill tone="warn">Locked</Pill></>}</> } },
          { label: 'Last sign-in', align: 'right', render: (r) => { const t = info.get(r.id)?.lastLoginAt; return t ? new Date(t).toLocaleDateString() : <span className="t-muted">Never</span> } },
        ]}
      />
    </Card>
  )
}

export function RolesCard() {
  const { db, act } = useBooks()
  const { isSuperadmin } = useSession()
  const sheets = useSheets()
  const toast = useToast()
  const confirm = useConfirm()
  const remove = async (r: Role) => {
    if (db.users.some((u) => u.roleId === r.id)) return toast('Move its users to another role first')
    if (await confirm({ title: `Delete the ${r.name} role?`, confirmLabel: 'Delete', destructive: true })) act('removeRole', r.id)
  }
  return (
    <Card title="Roles and permissions" sub="Pick a role to change which screens it can view or edit, and whether it sees costs and profit." action={isSuperadmin && <Button icon="plus" size="sm" variant="secondary" onClick={() => sheets.open(RoleSheet)}>Add role</Button>}>
      <DataTable
        rows={db.roles}
        onRow={(r) => (r.system ? toast(`${r.name} always has full access to every screen`) : isSuperadmin ? sheets.open(RoleSheet, { roleId: r.id }) : toast('Only the Superadmin changes roles'))}
        columns={[
          { label: 'Role', primary: true, render: (r) => r.name },
          { label: 'Users', align: 'right', render: (r) => db.users.filter((u) => u.roleId === r.id).length },
          { label: 'Access', render: (r) => <span className="t-muted">{accessSummary(r)}</span> },
          { label: '', align: 'right', render: (r) => (r.system || !isSuperadmin ? '' : (
            <button type="button" className="icon-btn" aria-label={`Delete ${r.name} role`} onClick={(e) => { e.stopPropagation(); void remove(r) }}><Icon name="trash" size={18} /></button>
          )) },
        ]}
      />
    </Card>
  )
}

export function TradeCard() {
  const { db, act } = useBooks()
  const sheets = useSheets()
  const confirm = useConfirm()
  const toggle = (t: BusinessTypeId) => act('setBusinessTypes', db.businessTypes.includes(t) ? db.businessTypes.filter((x) => x !== t) : [...db.businessTypes, t])
  return (
    <Card title="Type of trade and custom fields" sub="Turning on a type adds its extra fields and its customs documents. Add your own fields for anything else.">
      <div className="card-body pt0">
        <div className="chips">
          {(Object.keys(BUSINESS_TYPES) as BusinessTypeId[]).map((k) => (
            <button key={k} type="button" className={cls('chip', db.businessTypes.includes(k) && 'on')} aria-pressed={db.businessTypes.includes(k)} onClick={() => toggle(k)}>{BUSINESS_TYPES[k].label}</button>
          ))}
        </div>
      </div>
      {(Object.keys(CUSTOM_ENTITIES) as CustomEntity[]).map((entity) => {
        const defs = db.fieldDefs.filter((f) => f.entity === entity)
        if (!defs.length) return null
        return (
          <div key={entity} className="field-group">
            <h3 className="sub-h">{CUSTOM_ENTITIES[entity]}</h3>
            <div className="tags">
              {defs.map((f) => (
                <span key={f.id} className="tag">
                  {f.label} <small>{FIELD_TYPES[f.type]}</small>
                  <button type="button" aria-label={`Remove field ${f.label}`} onClick={async () => { if (await confirm({ title: `Delete the field “${f.label}”?`, message: 'It is taken off the forms. Values already saved in it are no longer shown.', confirmLabel: 'Delete', destructive: true })) act('removeField', f.id) }}><Icon name="close" size={14} /></button>
                </span>
              ))}
            </div>
          </div>
        )
      })}
      {!db.fieldDefs.length && <Empty>No extra fields yet.</Empty>}
      <div className="card-body">
        <Button icon="plus" variant="dashed" size="sm" onClick={() => sheets.open(CustomFieldSheet)}>Add custom field</Button>
      </div>
    </Card>
  )
}

export function LogoCard() {
  const { db, act } = useBooks()
  const toast = useToast()
  const confirm = useConfirm()
  const input = useRef<HTMLInputElement>(null)
  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      act('saveCompany', { logo: await shrinkLogo(file) })
      toast('Logo saved')
    } catch (ex) {
      toast((ex as Error).message)
    }
  }
  return (
    <Card title="Company logo" sub="Shown in the menu and printed at the top of every invoice.">
      <div className="card-body pt0">
        <div className="logo-pick">
          <div className={'logo-preview'}>
            <Logo height={72} src={companyLogo(db.company)} />
            {!db.company.logo && <small className="t-muted">The Starbangla logo is used. Upload another to replace it.</small>}
          </div>
          <div className="btn-row">
            <Button variant="secondary" onClick={() => input.current?.click()}>{db.company.logo ? 'Change logo' : 'Upload logo'}</Button>
            {db.company.logo && <Button variant="ghost" onClick={async () => { if (await confirm({ title: 'Delete the company logo?', message: 'Bills and the menu show the company name without a logo.', confirmLabel: 'Delete', destructive: true })) act('saveCompany', { logo: '' }) }}>Remove</Button>}
            <input ref={input} type="file" accept="image/*" hidden onChange={(e) => void pick(e)} />
          </div>
        </div>
      </div>
    </Card>
  )
}

export function CompanyCard() {
  const { db, act } = useBooks()
  const toast = useToast()
  const { name, tagline, phone, address, invoicePrefix, invoiceNote } = db.company
  const [v, , bind] = useForm({ name, tagline, phone, address, invoicePrefix, invoiceNote })
  return (
    <Card title="Company details">
      <form className="card-body pt0" noValidate onSubmit={(e) => {
        e.preventDefault()
        act('saveCompany', v)
        toast('Company details saved')
      }}>
        <div className="form-grid one">
          <Field label="Company name"><input {...bind('name')} placeholder="Your company" /></Field>
          <Field label="Line under the name"><input {...bind('tagline')} placeholder="Import and trading" /></Field>
          <Field label="Phone"><input {...bind('phone')} inputMode="tel" placeholder="01XXX-XXXXXX" /></Field>
          <Field label="Address"><input {...bind('address')} placeholder="Office address" /></Field>
          <Field label="Invoice number starts with"><input {...bind('invoicePrefix')} placeholder="INV-" /></Field>
          <Field label="Note at the bottom of invoices"><input {...bind('invoiceNote')} placeholder="e.g. Goods once sold are not returned" /></Field>
        </div>
        <Button type="submit" block className="mt">Save details</Button>
      </form>
    </Card>
  )
}

interface LastRestore { saved: boolean; savedAt?: string; records?: number }
const count = (v: unknown) => (typeof v === 'number' ? v.toLocaleString() : '?')

export function BackupCard() {
  const { db, call } = useBooks()
  const toast = useToast()
  const confirm = useConfirm()
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<'' | 'restore' | 'undo'>('')
  // the copy of the books the server kept before the last restore (Superadmin; older servers have none)
  const [last, setLast] = useState<LastRestore | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const checkLast = useCallback(() => {
    call<LastRestore>('GET', 'books/restore/last').then(setLast, () => setLast(null))
  }, [call])
  useEffect(checkLast, [checkLast])

  /** The server checks the file against itself (counts, stock, dues, cash, P&L) in one transaction; wait for its verdict. */
  const send = async (next: unknown) => {
    try {
      await call('POST', 'books/restore?dryRun=false', next)
      return true
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'CONFIRM_REQUIRED') throw e
      // the backup would empty or shrink the books a lot: the server wants a person to say so
      const ok = await confirm({
        title: 'This removes most of your records',
        message: `${e.message} Records now: ${count(e.detail?.books)}. In the backup: ${count(e.detail?.backup)}. A copy of the current books is kept, so you can undo this.`,
        confirmLabel: 'Yes, replace everything', destructive: true,
      })
      if (!ok) return false
      await call('POST', 'books/restore?dryRun=false&confirm=replace', next)
      return true
    }
  }
  const restore = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    let next: unknown
    try {
      next = JSON.parse(await file.text())
      if (!isDb(next)) throw new Error('bad file')
    } catch {
      setErr('That file is not a backup from this software.')
      return
    }
    const ok = await confirm({ title: 'Restore this backup?', message: 'Everything now in the books will be replaced by the backup file. Users and roles stay as they are.', confirmLabel: 'Replace', destructive: true })
    if (!ok) return
    setErr('')
    setBusy('restore')
    try {
      if (await send(next)) toast('Backup restored')
    } catch (x) {
      setErr(x instanceof Error ? x.message : 'The backup could not be restored.')
    } finally {
      setBusy('')
      checkLast()
    }
  }
  const undo = async () => {
    const when = last?.savedAt ? new Date(last.savedAt).toLocaleString() : 'before the last restore'
    if (!(await confirm({ title: 'Undo the last restore?', message: `The books go back to the copy kept ${when} (${count(last?.records)} records). What is in the books now is kept too, so this can be undone as well.`, confirmLabel: 'Undo restore', destructive: true }))) return
    setErr('')
    setBusy('undo')
    try {
      await call('POST', 'books/restore/undo')
      toast('The books are back as they were before the restore')
    } catch (x) {
      setErr(x instanceof Error ? x.message : 'The restore could not be undone.')
    } finally {
      setBusy('')
      checkLast()
    }
  }
  return (
    <Card title="Backup" sub={BACKEND === 'local' ? 'Your books are kept in this browser only. Download a backup regularly.' : 'Your books are saved on the server. A downloaded copy is still worth keeping.'}>
      <div className="card-body pt0">
        {err && <div className="err" role="alert">{err}</div>}
        <div className="btn-row">
          <Button icon="download" variant="secondary" onClick={() => downloadJson(db, `books-backup-${todayISO()}.json`)}>Download backup</Button>
          <Button icon="restore" variant="secondary" loading={busy === 'restore'} disabled={!!busy} onClick={() => input.current?.click()}>{busy === 'restore' ? 'Checking and restoring…' : 'Restore from backup'}</Button>
          {last?.saved && <Button icon="undo" variant="ghost" loading={busy === 'undo'} disabled={!!busy} onClick={() => void undo()}>{busy === 'undo' ? 'Undoing…' : 'Undo last restore'}</Button>}
          <input ref={input} type="file" accept="application/json,.json" hidden onChange={(e) => void restore(e)} />
        </div>
      </div>
    </Card>
  )
}
