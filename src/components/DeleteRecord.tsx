/**
 * "Delete this …" at the foot of an edit sheet. Asks first, sends the DELETE through the books
 * bridge (so every screen updates), and shows the server's answer – e.g. a dealer with bills
 * cannot be deleted, only kept – right here, without closing the sheet.
 */
import { useState } from 'react'
import { useBooks } from '@/core/store/context'
import { Button, useConfirm, useSheetItem, useToast } from '@/ui'

export function DeleteRecord({ what, name, path, note }: {
  /** "dealer", "supplier", "draft bill" */
  what: string
  name: string
  /** the API path, e.g. `dealers/<uuid>` */
  path: string
  /** when it is allowed, in one line */
  note: string
}) {
  const { call } = useBooks()
  const confirm = useConfirm()
  const toast = useToast()
  const { close } = useSheetItem()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const remove = async () => {
    if (!(await confirm({ title: `Delete ${name}?`, message: `${note} This cannot be undone.`, confirmLabel: `Delete ${what}`, destructive: true }))) return
    setErr('')
    setBusy(true)
    try {
      await call('DELETE', path)
      toast(`${name} deleted`)
      close()
    } catch (e) {
      setErr(e instanceof Error ? e.message : `The ${what} could not be deleted.`)
      setBusy(false)
    }
  }
  return (
    <div className="field wide danger-zone">
      {err && <div className="err" role="alert">{err}</div>}
      <Button variant="danger" icon="trash" size="sm" loading={busy} disabled={busy} onClick={() => void remove()}>{busy ? 'Deleting…' : `Delete ${what}`}</Button>
      <small className="t-muted">{note}</small>
    </div>
  )
}
