/** The admin registry: only the Superadmin sees it, and only the Superadmin adds admins. */
import { useState } from 'react'
import { QueryState } from '@/core/backend'
import { useCreateAdminMutation, useGetAdminsQuery } from '@/core/backend/endpoints/users.api'
import type { User } from '@/core/backend/types'
import { Button, Card, DataTable, type Column } from '@/ui'
import { PageHead } from '../parts'
import { fmtDate } from '../helpers'
import { AccountActions, EditAccountForm, NewAccountForm, StatusPill } from './People'

export default function Admins() {
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<User | null>(null)
  const list = useGetAdminsQuery({ size: 100 })
  const [create] = useCreateAdminMutation()

  const columns: Column<User>[] = [
    { label: 'Name', render: (u) => u.name, primary: true },
    { label: 'Sign-in', render: (u) => [u.email, u.phone].filter(Boolean).join(' · ') },
    { label: 'Status', render: (u) => <StatusPill u={u} /> },
    { label: 'Added', render: (u) => fmtDate(u.createdAt) },
    { label: 'Last sign-in', render: (u) => fmtDate(u.lastLoginAt) },
    { label: '', render: (u) => <AccountActions u={u} onEdit={(x) => { setAdding(false); setEditing(x) }} /> },
  ]

  return (
    <>
      <PageHead title="Admins" sub="Admins use every screen and look after staff passwords and holds. Only you (the Superadmin) add, change, hold or delete admins, and create people and roles." action={!adding && !editing && <Button icon="plus" onClick={() => setAdding(true)}>New admin</Button>} />
      {adding && (
        <NewAccountForm title="New admin" withRole={false} onDone={() => setAdding(false)}
          onSave={({ name, email, phone, password }) => create({ name, email, phone, password }).unwrap()} />
      )}
      {editing && <EditAccountForm key={editing.id} u={editing} withRole={false} onDone={() => setEditing(null)} />}
      <Card>
        <QueryState query={list} loadingText="Loading admins…">
          {(d) => <DataTable columns={columns} rows={d.items} exportName="admins" empty="No admins yet." />}
        </QueryState>
      </Card>
    </>
  )
}
