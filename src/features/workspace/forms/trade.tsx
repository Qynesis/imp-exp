/** Imports and exports: open a shipment, mark its steps, add costs, move it through customs. */
import { useShipmentsAddCostMutation, useShipmentsCreateMutation, useShipmentsMarkMutation, useShipmentsStageMutation } from '@/core/backend/endpoints/more.api'
import type { CostBody } from '@/core/backend/api.requests'
import type { Shipment } from '@/core/backend/business.types'
import { Field, FormSheet, Segmented, useForm, useToast } from '@/ui'
import { MethodPicker, ProductPicker, SitePicker } from './pickers'
import { num, opt, save, today } from './save'
import type { CUSTOMS_STAGES } from './stages'

export function ShipmentSheet() {
  const toast = useToast()
  const [create] = useShipmentsCreateMutation()
  const [v, set, bind, numBind] = useForm({ direction: 'import' as 'import' | 'export', party: '', country: '', productId: '', productName: '', qty: '', unit: '', lcNo: '', bank: '', usd: '', rate: '', startDate: today(), expected: '' })
  const submit = async () => {
    if (!v.party.trim()) return v.direction === 'import' ? 'Who are you buying from?' : 'Who are you selling to?'
    const q = num(v.qty)
    if (!q) return 'Enter the quantity.'
    if (!v.productId && !v.productName.trim()) return 'Choose the item or type its name.'
    return save(create({ body: {
      direction: v.direction, party: v.party.trim(), country: v.country.trim(), productId: v.productId || undefined, productName: opt(v.productName),
      qty: q, unit: opt(v.unit), lcNo: v.lcNo.trim(), bank: v.bank.trim(), usd: num(v.usd), rate: num(v.rate), startDate: v.startDate, expected: opt(v.expected),
    } }), () => toast('Shipment opened'))
  }
  return (
    <FormSheet crumb="Shipments (LC)" title="New shipment" submit="Open shipment" onSubmit={submit} wide>
      <Segmented label="Direction" value={v.direction} onChange={(x) => set('direction', x)} options={[{ value: 'import', label: 'Import' }, { value: 'export', label: 'Export' }]} />
      <div className="form-grid" style={{ marginTop: 14 }}>
        <Field label={v.direction === 'import' ? 'Supplier abroad' : 'Buyer abroad'}><input {...bind('party')} placeholder="e.g. Supplier in China" required /></Field>
        <Field label="Country"><input {...bind('country')} placeholder="e.g. China" /></Field>
        <Field label="Item"><ProductPicker value={v.productId} onChange={(x) => set('productId', x)} empty="Not in our list – type below" /></Field>
        {!v.productId && <Field label="Item name"><input {...bind('productName')} placeholder="e.g. Aerosol cans" /></Field>}
        <Field label="Quantity"><input {...numBind('qty')} required /></Field>
        {!v.productId && <Field label="Unit"><input {...bind('unit')} placeholder="e.g. pcs" /></Field>}
        <Field label={v.direction === 'import' ? 'LC number' : 'Contract number'}><input {...bind('lcNo')} placeholder="e.g. LC-2026-0471" /></Field>
        <Field label="Bank"><input {...bind('bank')} placeholder="Optional" /></Field>
        <Field label="Invoice value (USD)"><input {...numBind('usd')} placeholder="0" /></Field>
        <Field label="Exchange rate (Tk per USD)"><input {...numBind('rate')} placeholder="e.g. 122" /></Field>
        <Field label={v.direction === 'import' ? 'LC opened on' : 'Contract date'}><input type="date" {...bind('startDate')} max={today()} /></Field>
        <Field label={v.direction === 'import' ? 'Expected at port' : 'Expected shipment'}><input type="date" {...bind('expected')} /></Field>
      </div>
    </FormSheet>
  )
}

/** Mark the next step done (shipped, at port, cleared, received in warehouse…). */
export function StepDoneSheet({ shipment, step }: { shipment: Shipment; step: { key: string; label: string } }) {
  const toast = useToast()
  const [mark] = useShipmentsMarkMutation()
  const intoStock = step.key === 'warehouse'
  const [v, set, bind] = useForm({ date: today(), note: '', siteId: '' })
  const submit = () => save(mark({ id: shipment.id, key: step.key, body: { date: v.date, note: opt(v.note), siteId: intoStock ? v.siteId || undefined : undefined } }), () => toast(`${shipment.no}: ${step.label}`))
  return (
    <FormSheet crumb={shipment.no} title={step.label} submit="Mark done" onSubmit={submit} note={intoStock ? 'The goods go into stock at their landed cost.' : undefined}>
      <div className="form-grid">
        <Field label="Date"><input type="date" {...bind('date')} max={today()} /></Field>
        {intoStock && <Field label="Into warehouse"><SitePicker value={v.siteId} onChange={(x) => set('siteId', x)} /></Field>}
        <Field label="Note" wide><input {...bind('note')} placeholder="Optional" /></Field>
      </div>
    </FormSheet>
  )
}

const GROUPS: { v: NonNullable<CostBody['group']>; l: string }[] = [
  { v: 'freight', l: 'Freight and insurance' }, { v: 'bank', l: 'Bank and LC charges' }, { v: 'port', l: 'Port charges' }, { v: 'clearance', l: 'C&F agent and clearing' },
  { v: 'duty', l: 'Duty and taxes' }, { v: 'inland', l: 'Inland transport' }, { v: 'other', l: 'Other' },
]

/** A landed-cost line: it raises the cost per unit and is saved in the cashbook. */
export function ShipmentCostSheet({ shipment }: { shipment: Shipment }) {
  const toast = useToast()
  const [add] = useShipmentsAddCostMutation()
  const [v, set, bind, numBind] = useForm({ group: 'freight' as NonNullable<CostBody['group']>, type: '', amount: '', method: 'Bank', date: today(), recoverable: false, note: '' })
  const submit = async () => {
    const a = num(v.amount)
    if (!a) return 'Enter the amount.'
    if (!v.type.trim()) return 'Say what the cost is, e.g. Sea freight.'
    return save(add({ id: shipment.id, body: { group: v.group, type: v.type.trim(), amount: a, method: v.method, date: v.date, recoverable: v.recoverable, note: opt(v.note) } }), () => toast('Cost added'))
  }
  return (
    <FormSheet crumb={shipment.no} title="Add cost" submit="Save cost" onSubmit={submit} note="Added to the landed cost and saved in the cashbook.">
      <div className="form-grid">
        <Field label="Kind"><select {...bind('group')}>{GROUPS.map((g) => <option key={g.v} value={g.v}>{g.l}</option>)}</select></Field>
        <Field label="What it is"><input {...bind('type')} placeholder="e.g. Sea freight, LC margin, CD" required /></Field>
        <Field label="Amount (Tk)"><input {...numBind('amount')} required /></Field>
        <Field label="Paid by"><MethodPicker value={v.method} onChange={(x) => set('method', x)} /></Field>
        <Field label="Date"><input type="date" {...bind('date')} max={today()} /></Field>
        <label className="check" style={{ gridColumn: '1 / -1' }}>
          <input type="checkbox" checked={v.recoverable} onChange={(e) => set('recoverable', e.target.checked)} /> Recoverable (VAT, AT or AIT that comes back) – not part of the landed cost
        </label>
        <Field label="Note" wide><input {...bind('note')} placeholder="Optional" /></Field>
      </div>
    </FormSheet>
  )
}


export function CustomsStageSheet({ shipment, stage }: { shipment: Shipment; stage: (typeof CUSTOMS_STAGES)[number] }) {
  const toast = useToast()
  const [mark] = useShipmentsStageMutation()
  const [v, , bind] = useForm({ date: today(), note: '' })
  const submit = () => save(mark({ id: shipment.id, stage: stage.key, body: { date: v.date, note: opt(v.note) } }), () => toast(`${shipment.no}: ${stage.label}`))
  return (
    <FormSheet crumb={`Customs · ${shipment.no}`} title={stage.label} submit="Mark done" onSubmit={submit}>
      <div className="form-grid">
        <Field label="Date"><input type="date" {...bind('date')} max={today()} /></Field>
        <Field label="Note"><input {...bind('note')} placeholder="e.g. BoE no." /></Field>
      </div>
    </FormSheet>
  )
}
