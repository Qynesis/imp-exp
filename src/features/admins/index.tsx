/**
 * #/admins – the admin registry. Only the Superadmin sees it and adds admins (POST /admins).
 * Admins open every screen and look after staff passwords and holds; opening one manages it
 * like any user (details, password, hold, unlock, remove).
 */
import { useState } from 'react'
import { PageHead } from '@/components/PageHead'
import { errorMessage, QueryState } from '@/core/backend'
import { useGetAdminsQuery } from '@/core/backend/endpoints/users.api'
import { useBooks } from '@/core/store/context'
import { isLocked, when } from '@/features/settings/accounts'
import { UserSheet } from '@/features/settings/sheets/UserSheet'
import { Button, Card, DataTable, Field, FormSheet, Pill, useSheets, useToast } from '@/ui'

export default function AdminsPage() {
  const sheets = useSheets()
  const list = useGetAdminsQuery({ size: 200 })
  const rows = list.data?.items ?? []
  return (
    <>
      <PageHead title="Admins" sub="Admins use every screen and look after staff passwords and holds. Only you, the Superadmin, add, change, hold or remove admins."
        actions={<Button icon="plus" onClick={() => sheets.open(NewAdminSheet, {})}>New admin</Button>} />
      <Card title="Admins" sub={list.isFetching ? 'Refreshing…' : `${rows.length} admin${rows.length === 1 ? '' : 's'}`}>
        <QueryState query={list}>
          {() => <DataTable rows={rows} rowKey={(u) => u.id} onRow={(u) => sheets.open(UserSheet, { userId: u.id })}
            empty="No admins yet. Add one with New admin."
            columns={[
              { label: 'Admin', primary: true, render: (u) => <span className="two-line"><b>{u.name}</b><small>{[u.email, u.phone].filter(Boolean).join(' · ')}</small></span> },
              { label: 'Status', render: (u) => <>{u.status === 'on_hold' ? <Pill tone="warn">On hold</Pill> : <Pill tone="good">Active</Pill>}{isLocked(u.lockedUntil) && <> <Pill tone="warn">Locked</Pill></>}</> },
              { label: 'Added', render: (u) => when(u.createdAt, '—') },
              { label: 'Last sign-in', align: 'right', render: (u) => when(u.lastLoginAt) },
            ]} />}
        </QueryState>
      </Card>
    </>
  )
}

function NewAdminSheet() {
  const { call } = useBooks()
  const toast = useToast()
  const [v, setV] = useState({ name: '', email: '', phone: '', password: '' })
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value })
  return (
    <FormSheet title="New admin" crumb="Admins" submit="Add admin" busyLabel="Adding…"
      note="They can open every screen. Give them the password yourself; they can change it under My account."
      onSubmit={async () => {
        if (!v.name.trim()) return 'Enter the name.'
        if (!v.email.trim() && !v.phone.trim()) return 'Enter an email or a phone number to sign in with.'
        if (v.password.length < 8) return 'The password needs at least 8 characters.'
        try {
          // through the books bridge, so the new account shows in People at once
          await call('POST', 'admins', { name: v.name.trim(), email: v.email.trim() || undefined, phone: v.phone.trim() || undefined, password: v.password })
        } catch (e) {
          return errorMessage(e, 'The admin could not be added.')
        }
        toast(`${v.name.trim()} is now an admin`)
      }}>
      <Field label="Name"><input className="in" value={v.name} onChange={set('name')} placeholder="Full name" required /></Field>
      <Field label="Email (to sign in)"><input className="in" type="email" value={v.email} onChange={set('email')} placeholder="name@company.com" /></Field>
      <Field label="Phone (to sign in)" hint="An email or a phone number is needed"><input className="in" type="tel" value={v.phone} onChange={set('phone')} placeholder="01XXXXXXXXX" /></Field>
      <Field label="Password" hint="At least 8 characters"><input className="in" type="password" autoComplete="new-password" value={v.password} onChange={set('password')} required /></Field>
    </FormSheet>
  )
}
