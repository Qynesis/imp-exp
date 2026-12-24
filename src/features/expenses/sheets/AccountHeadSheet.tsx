import { byId } from '@shared/domain'
import { useBooks } from '@/core/store/context'
import { useState } from 'react'
import { Button, Field, FormSheet, useForm, useSheetItem, useToast, type SheetComponent } from '@/ui'

/** Add or rename an expense (or income) account head, e.g. Rent, Utilities, Bank charges. */
export const AccountHeadSheet: SheetComponent<{ headId?: string }> = ({ headId }) => {
  const { db, act, saveNow } = useBooks()
  const toast = useToast()
  const { close } = useSheetItem()
  const [archiving, setArchiving] = useState('')
  const cur = byId(db.accountHeads || [], headId)
  const nextCode = String(6500 + (db.accountHeads || []).length * 10)
  const [v, set, bind] = useForm({ name: cur?.name || '', code: cur?.code || nextCode, group: (cur?.group || 'expense') as string, note: cur?.note || '', salesCost: !!cur?.salesCost })
  return (
    <FormSheet title={cur ? `Edit ${cur.name}` : 'New account head'} crumb="Expenses" submit={cur ? 'Save' : 'Add head'}
      note="Heads group costs in the ledger, profit and loss, and the chart of accounts. Renaming one renames it on every expense too."
      onSubmit={() => {
        const why = act('saveAccountHead', { id: cur?.id, name: v.name, code: v.code.trim(), group: v.group as 'expense' | 'income', note: v.note.trim(), salesCost: v.group === 'expense' && v.salesCost ? true : undefined })
        if (why) return why
        toast(cur ? 'Head saved' : `${v.name.trim()} added`)
      }}>
      <Field label="Name"><input {...bind('name')} placeholder="e.g. Rent, Utilities, Bank charges" /></Field>
      <Field label="Account code" hint="For your accountant; any number"><input {...bind('code')} /></Field>
      <Field label="Type">
        <select {...bind('group')}><option value="expense">Expense</option><option value="income">Other income</option></select>
      </Field>
      <Field label="Note"><input {...bind('note')} placeholder="What goes here" /></Field>
      {v.group === 'expense' && (
        <label className="check wide"><input type="checkbox" checked={v.salesCost} onChange={(e) => set('salesCost', e.target.checked)} /> A sales cost: offer it on invoices under “Company costs of this sale”. Costs picked there are booked under this head and show in Expenses → Sales costs.</label>
      )}
      {cur && (
        <div className="field wide danger-zone">
          {archiving && <div className="err" role="alert">{archiving}</div>}
          <Button variant="secondary" icon={cur.archived ? 'restore' : 'archive'} size="sm" onClick={async () => {
            setArchiving('')
            const why = act('archiveAccountHead', { id: cur.id, archived: !cur.archived }) ?? (await saveNow())
            if (why) return setArchiving(why)
            toast(cur.archived ? `${cur.name} is back in use` : `${cur.name} is archived`)
            close()
          }}>{cur.archived ? 'Bring back into use' : 'Archive this head'}</Button>
          <small className="t-muted">{cur.archived ? 'Archived heads keep their history but are not offered for new entries.' : 'Its past entries stay; it is no longer offered for new ones.'}</small>
        </div>
      )}
    </FormSheet>
  )
}
