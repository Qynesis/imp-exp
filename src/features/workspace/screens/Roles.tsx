/** Roles: what each kind of account may see and change, per screen. */
import { useState, type FormEvent } from 'react'
import { QueryState, useSession } from '@/core/backend'
import { useCreateRoleMutation, useDeleteRoleMutation, useGetRolePagesQuery, useGetRolesQuery, useUpdateRoleMutation } from '@/core/backend/endpoints/roles.api'
import type { AccessLevel, Permissions, Role, RolePageId, See } from '@/core/backend/types'
import { Button, Card, Field, Pill, useConfirm, useToast } from '@/ui'
import { FormMsg, PageHead } from '../parts'
import { useAction } from '../helpers'

const LEVELS: AccessLevel[] = ['none', 'view', 'edit']

function RoleEditor({ role, onDone }: { role: Role | null; onDone: () => void }) {
  const pages = useGetRolePagesQuery()
  const [name, setName] = useState(role?.name ?? '')
  const [perms, setPerms] = useState<Permissions>(role?.perms ?? {})
  const [see, setSee] = useState<See>(role?.see ?? {})
  const [create] = useCreateRoleMutation()
  const [update] = useUpdateRoleMutation()
  const a = useAction()
  const { isSuperadmin } = useSession()
  // built-in roles are fixed; other roles only the Superadmin may change
  const system = !!role?.system || !isSuperadmin

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return a.setError('Name the role, e.g. Warehouse.')
    const body = { name: name.trim(), perms, see }
    const ok = await a.run(() => (role ? update({ id: role.id, body }).unwrap() : create(body).unwrap()))
    if (ok) onDone()
  }

  return (
    <Card title={role ? `Edit ${role.name}` : 'New role'}>
      <form className="ws-form" onSubmit={(e) => void submit(e)}>
        <Field label="Name"><input className="in" value={name} disabled={system} onChange={(e) => setName(e.target.value)} /></Field>
        <QueryState query={pages}>
          {(list) => (
            <table className="ws-perms">
              <tbody>
                {list.map((p) => (
                  <tr key={p.id}>
                    <td>{p.label}</td>
                    <td style={{ textAlign: 'right' }}>
                      <select className="in" value={perms[p.id] ?? 'none'} disabled={system}
                        onChange={(e) => setPerms({ ...perms, [p.id as RolePageId]: e.target.value as AccessLevel })}>
                        {LEVELS.map((l) => <option key={l} value={l}>{l === 'none' ? 'No access' : l === 'view' ? 'View' : 'View and edit'}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </QueryState>
        <label><input type="checkbox" checked={!!see.cost} disabled={system} onChange={(e) => setSee({ ...see, cost: e.target.checked })} /> May see buying costs</label>
        <label><input type="checkbox" checked={!!see.profit} disabled={system} onChange={(e) => setSee({ ...see, profit: e.target.checked })} /> May see profit</label>
        {system && <p className="ws-msg ok">{role?.system ? 'This is a built-in role. Its access is fixed.' : 'Only the Superadmin can change roles.'}</p>}
        <FormMsg error={a.error} />
        <div className="actions">
          {!system && <Button type="submit" loading={a.busy} icon="check">Save role</Button>}
          <Button variant="secondary" onClick={onDone}>{system ? 'Close' : 'Cancel'}</Button>
        </div>
      </form>
    </Card>
  )
}

export default function Roles() {
  const { isSuperadmin } = useSession()
  const roles = useGetRolesQuery()
  const [editing, setEditing] = useState<Role | null | 'new'>(null)
  const [remove] = useDeleteRoleMutation()
  const confirm = useConfirm()
  const toast = useToast()
  const a = useAction()

  const del = async (r: Role) => {
    if (!(await confirm({ title: `Delete the ${r.name} role?`, message: 'Only roles nobody uses can be deleted.', confirmLabel: 'Delete', destructive: true }))) return
    if (await a.run(() => remove(r.id).unwrap())) toast(`${r.name} deleted.`)
  }

  return (
    <>
      <PageHead title="Roles" sub={`Each account has one role. A role decides which screens it may view or edit.${isSuperadmin ? '' : ' Only the Superadmin creates and changes roles.'}`} action={isSuperadmin && !editing && <Button icon="plus" onClick={() => setEditing('new')}>New role</Button>} />
      {editing && <RoleEditor key={editing === 'new' ? 'new' : editing.id} role={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}
      <FormMsg error={a.error} />
      <Card>
        <QueryState query={roles} loadingText="Loading roles…">
          {(list) => (
            <div>
              {list.map((r) => (
                <div className="row-wrap" key={r.id}>
                  <div className="row">
                    <span className="name">{r.name} {r.system && <Pill tone="muted">built-in</Pill>}</span>
                    <span className="px-muted"> · {r.users} account{r.users === 1 ? '' : 's'}</span>
                  </div>
                  <div className="ws-row-actions">
                    <Button size="sm" variant="secondary" onClick={() => setEditing(r)}>{r.system || !isSuperadmin ? 'View' : 'Edit'}</Button>
                    {isSuperadmin && !r.system && <Button size="sm" variant="ghost" disabled={r.users > 0 || a.busy} onClick={() => void del(r)}>Delete</Button>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </QueryState>
      </Card>
    </>
  )
}
