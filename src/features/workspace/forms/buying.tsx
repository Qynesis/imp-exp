/** Suppliers, supplier bills, warehouses, factories and factory orders. */
import {
  useFactoriesCreateFactoryMutation, useFactoryOrdersPayMutation, useFactoryOrdersPlaceMutation, useFactoryOrdersReceiveMutation,
  usePurchasesCreateMutation, usePurchasesReceiveMutation, useSupplierPaymentsPayMutation, useSuppliersCreateMutation,
  useSuppliersUpdateMutation, useWarehousesCreateMutation,
} from '@/core/backend/endpoints/more.api'
import { useCanSee } from '@/core/backend'
import type { FactoryOrder, Purchase, Supplier } from '@/core/backend/business.types'
import { Field, FormSheet, useForm, useToast } from '@/ui'
import { FactoryPicker, MethodPicker, ProductPicker, SitePicker, SupplierPicker } from './pickers'
import { num, opt, save, today } from './save'

/** Add or edit a supplier: who they are, what they send, cash or credit. */
export function SupplierSheet({ supplier }: { supplier?: Supplier }) {
  const toast = useToast()
  const [create] = useSuppliersCreateMutation()
  const [update] = useSuppliersUpdateMutation()
  const s = supplier
  const [v, , bind, numBind] = useForm({
    name: s?.name ?? '', contact: s?.contact ?? '', phone: s?.phone ?? '', address: s?.address ?? '', goods: s?.goods ?? '',
    terms: (s?.terms === 'cash' ? 'cash' : 'credit') as 'cash' | 'credit', days: s ? String(s.days) : '30', opening: s ? String(s.opening) : '',
  })
  const submit = async () => {
    if (!v.name.trim()) return 'Enter the supplier name.'
    const body = { name: v.name.trim(), contact: v.contact.trim(), phone: v.phone.trim(), address: v.address.trim(), goods: v.goods.trim(), terms: v.terms, days: v.terms === 'credit' ? num(v.days) ?? 0 : 0, opening: num(v.opening) ?? 0 }
    return s ? save(update({ id: s.id, body }), () => toast('Supplier saved')) : save(create({ body }), () => toast(`${body.name} added`))
  }
  return (
    <FormSheet crumb="Suppliers" title={s ? `Edit ${s.name}` : 'Add supplier'} submit="Save supplier" onSubmit={submit}>
      <div className="form-grid">
        <Field label="Supplier name"><input {...bind('name')} placeholder="e.g. Eastern Chem Supply" required /></Field>
        <Field label="Contact person"><input {...bind('contact')} placeholder="Full name" /></Field>
        <Field label="Phone"><input {...bind('phone')} inputMode="tel" placeholder="01XXX-XXXXXX" /></Field>
        <Field label="What they supply"><input {...bind('goods')} placeholder="e.g. Coil powder mix, chemicals" /></Field>
        <Field label="Address" wide><input {...bind('address')} placeholder="House, road, area" /></Field>
        <Field label="Terms"><select {...bind('terms')}><option value="credit">Credit</option><option value="cash">Cash</option></select></Field>
        {v.terms === 'credit' && <Field label="Credit days"><input {...numBind('days')} placeholder="30" /></Field>}
        <Field label="Opening due (Tk)" hint="What we already owe them"><input {...numBind('opening')} placeholder="0" /></Field>
      </div>
    </FormSheet>
  )
}

/** A supplier bill. Ticked: the goods are counted into stock now; unticked: they wait under To receive. */
export function PurchaseSheet({ supplierId = '' }: { supplierId?: string }) {
  const toast = useToast()
  const seeCost = useCanSee('cost')
  const [create] = usePurchasesCreateMutation()
  const [v, set, bind, numBind] = useForm({
    supplierId, billNo: '', date: today(), receiveNow: true, expected: '', productId: '', qty: '', rate: '', tax: '',
    terms: 'credit' as 'credit' | 'cash', paid: '', method: 'Cash', siteId: '',
  })
  const submit = async () => {
    if (!v.supplierId) return 'Choose the supplier.'
    if (!v.productId) return 'Choose the item.'
    const q = num(v.qty)
    if (!q || q <= 0) return 'Enter the quantity.'
    return save(create({ body: {
      supplierId: v.supplierId, billNo: v.billNo.trim(), date: v.date, productId: v.productId, qty: q,
      rate: num(v.rate) ?? 0, tax: num(v.tax), terms: v.terms, paid: num(v.paid) ?? 0, method: v.method,
      pending: !v.receiveNow, ...(v.receiveNow ? {} : { expected: opt(v.expected) }), siteId: v.siteId || undefined,
    } }), () => toast(v.receiveNow ? 'Purchase saved and goods received' : 'Purchase saved – waiting under To receive'))
  }
  return (
    <FormSheet crumb="Suppliers" title="New purchase" submit={v.receiveNow ? 'Save and receive' : 'Save purchase'} onSubmit={submit}
      note="On credit, the unpaid part is added to what we owe this supplier.">
      <div className="form-grid">
        <Field label="Supplier"><SupplierPicker value={v.supplierId} onChange={(x) => set('supplierId', x)} required /></Field>
        <Field label="Bill number"><input {...bind('billNo')} placeholder="e.g. PB-222" /></Field>
        <Field label="Date"><input type="date" {...bind('date')} max={today()} /></Field>
        <Field label="Into warehouse"><SitePicker value={v.siteId} onChange={(x) => set('siteId', x)} /></Field>
        <label className="check wide" style={{ gridColumn: '1 / -1' }}>
          <input type="checkbox" checked={v.receiveNow} onChange={(e) => set('receiveNow', e.target.checked)} /> The goods are here and counted — receive them into stock now
          <small> (leave unticked to confirm later from To receive)</small>
        </label>
        {!v.receiveNow && <Field label="Expected on"><input type="date" {...bind('expected')} min={today()} /></Field>}
        <Field label="Item"><ProductPicker value={v.productId} onChange={(x) => set('productId', x)} required /></Field>
        <Field label="Quantity"><input {...numBind('qty')} placeholder="e.g. 500" required /></Field>
        {seeCost && <Field label="Rate per unit (Tk)"><input {...numBind('rate')} placeholder="0" /></Field>}
        {seeCost && <Field label="VAT on the bill (Tk)" hint="Leave 0 if the supplier charged none"><input {...numBind('tax')} placeholder="0" /></Field>}
        <Field label="Terms"><select {...bind('terms')}><option value="credit">Credit</option><option value="cash">Cash</option></select></Field>
        <Field label="Paid now (Tk)"><input {...numBind('paid')} placeholder="0" /></Field>
        {(num(v.paid) ?? 0) > 0 && <Field label="Paid by"><MethodPicker value={v.method} onChange={(x) => set('method', x)} /></Field>}
      </div>
    </FormSheet>
  )
}

/** Goods of a waiting supplier bill arrived: count them in. */
export function ReceivePurchaseSheet({ purchase }: { purchase: Purchase }) {
  const toast = useToast()
  const [receive] = usePurchasesReceiveMutation()
  const [v, set, bind, numBind] = useForm({ date: today(), short: '', note: '', siteId: '' })
  const submit = () => save(receive({ id: purchase.id, body: { date: v.date, short: num(v.short), note: opt(v.note), siteId: v.siteId || undefined } }),
    () => toast(`${purchase.product.name} received`))
  return (
    <FormSheet crumb={`Bill ${purchase.billNo || '—'} · ${purchase.supplier.name}`} title="Confirm goods received" submit="Confirm received" onSubmit={submit}
      note={`Billed: ${purchase.qty} ${purchase.product.unit} of ${purchase.product.name}. Enter any shortfall; the rest goes into stock.`}>
      <div className="form-grid">
        <Field label="Date received"><input type="date" {...bind('date')} max={today()} /></Field>
        <Field label="Into warehouse"><SitePicker value={v.siteId} onChange={(x) => set('siteId', x)} /></Field>
        <Field label={`Short (${purchase.product.unit})`} hint="Billed but not delivered"><input {...numBind('short')} placeholder="0" /></Field>
        <Field label="Note"><input {...bind('note')} placeholder="Optional" /></Field>
      </div>
    </FormSheet>
  )
}

/** Pay a supplier, against one bill or the oldest first. */
export function PaySupplierSheet({ supplier }: { supplier?: Supplier }) {
  const toast = useToast()
  const [pay] = useSupplierPaymentsPayMutation()
  const [v, set, bind, numBind] = useForm({ supplierId: supplier?.id ?? '', amount: supplier?.due && supplier.due > 0 ? String(supplier.due) : '', method: 'Cash', date: today(), note: '' })
  const submit = async () => {
    if (!v.supplierId) return 'Choose the supplier.'
    const a = num(v.amount)
    if (!a || a <= 0) return 'Enter the amount paid.'
    return save(pay({ body: { supplierId: v.supplierId, amount: a, method: v.method, date: v.date, note: opt(v.note) } }), () => toast('Payment saved'))
  }
  return (
    <FormSheet crumb="Suppliers" title="Pay supplier" submit="Save payment" onSubmit={submit} note="Paid against the oldest bills first. It is saved in the cashbook.">
      <div className="form-grid">
        <Field label="Supplier"><SupplierPicker value={v.supplierId} onChange={(x) => set('supplierId', x)} required /></Field>
        <Field label="Amount (Tk)"><input {...numBind('amount')} required /></Field>
        <Field label="Paid by"><MethodPicker value={v.method} onChange={(x) => set('method', x)} /></Field>
        <Field label="Date"><input type="date" {...bind('date')} max={today()} /></Field>
        <Field label="Note" wide><input {...bind('note')} placeholder="e.g. Part payment PB-221" /></Field>
      </div>
    </FormSheet>
  )
}

/** A godown: its code is printed on challans and labels. */
export function WarehouseSheet() {
  const toast = useToast()
  const [create] = useWarehousesCreateMutation()
  const [v, set, bind] = useForm({ code: '', name: '', capacity: '', address: '', area: '', city: '', manager: '', phone: '', note: '', main: false })
  const submit = async () => {
    if (!v.name.trim()) return 'Name the warehouse.'
    return save(create({ body: { code: opt(v.code), name: v.name.trim(), capacity: v.capacity.trim(), address: v.address.trim(), area: v.area.trim(), city: v.city.trim(), manager: v.manager.trim(), phone: v.phone.trim(), note: v.note.trim(), main: v.main } }),
      () => toast(`${v.name} added`))
  }
  return (
    <FormSheet crumb="Warehouse" title="Add warehouse" submit="Save warehouse" onSubmit={submit}>
      <div className="form-grid">
        <Field label="Warehouse code" hint="2–12 letters, digits or dashes. Unique; printed on challans and labels."><input {...bind('code')} placeholder="e.g. TNG-01" /></Field>
        <Field label="Name"><input {...bind('name')} placeholder="e.g. Main godown, Chattogram" required /></Field>
        <Field label="Holds about"><input {...bind('capacity')} placeholder="e.g. 8,000 cartons or 12,000 sq ft" /></Field>
        <Field label="Address" wide><input {...bind('address')} placeholder="House, road, holding" /></Field>
        <Field label="Area / thana"><input {...bind('area')} placeholder="e.g. Tongi" /></Field>
        <Field label="City / district"><input {...bind('city')} placeholder="e.g. Gazipur" /></Field>
        <Field label="In charge"><input {...bind('manager')} placeholder="Store keeper or manager" /></Field>
        <Field label="Phone"><input {...bind('phone')} inputMode="tel" placeholder="01XXX-XXXXXX" /></Field>
        <Field label="Note" wide><input {...bind('note')} placeholder="Opening hours, truck access, rent…" /></Field>
        <label className="check" style={{ gridColumn: '1 / -1' }}>
          <input type="checkbox" checked={v.main} onChange={(e) => set('main', e.target.checked)} /> Main warehouse <small>— shown first; goods are received here unless you say otherwise</small>
        </label>
      </div>
    </FormSheet>
  )
}

export function FactorySheet() {
  const toast = useToast()
  const [create] = useFactoriesCreateFactoryMutation()
  const [v, , bind] = useForm({ name: '', makes: '', contact: '', phone: '', address: '' })
  const submit = async () => {
    if (!v.name.trim()) return 'Enter the factory name.'
    return save(create({ body: { name: v.name.trim(), makes: v.makes.trim(), contact: v.contact.trim(), phone: v.phone.trim(), address: v.address.trim() } }), () => toast(`${v.name} added`))
  }
  return (
    <FormSheet crumb="Factory orders" title="Add factory" submit="Save factory" onSubmit={submit}>
      <div className="form-grid">
        <Field label="Factory name"><input {...bind('name')} placeholder="e.g. Halda Oil Refinery" required /></Field>
        <Field label="What it makes for us"><input {...bind('makes')} placeholder="e.g. Soyabean oil jars" /></Field>
        <Field label="Contact person"><input {...bind('contact')} /></Field>
        <Field label="Phone"><input {...bind('phone')} inputMode="tel" /></Field>
        <Field label="Address" wide><input {...bind('address')} /></Field>
      </div>
    </FormSheet>
  )
}

/** Type 1: we hand over raw materials, the factory bills its making charge. Type 2: direct order at the full price. */
export function FactoryOrderSheet() {
  const toast = useToast()
  const [place] = useFactoryOrdersPlaceMutation()
  const [v, set, bind, numBind] = useForm({ factoryId: '', type: 'direct' as 'direct' | 'material_supplied', productId: '', qty: '', rate: '', placed: today(), expected: '', advance: '', method: 'Cash', materialId: '', given: '' })
  const submit = async () => {
    if (!v.factoryId) return 'Choose the factory.'
    if (!v.productId) return 'Choose what they make.'
    const q = num(v.qty)
    if (!q) return 'Enter the quantity.'
    const materials = v.type === 'material_supplied' && v.materialId && num(v.given) ? [{ productId: v.materialId, given: num(v.given)! }] : []
    return save(place({ body: { factoryId: v.factoryId, type: v.type, productId: v.productId, qty: q, rate: num(v.rate) ?? 0, placed: v.placed, expected: opt(v.expected), advance: num(v.advance), method: v.method, materials } }),
      () => toast('Factory order placed'))
  }
  return (
    <FormSheet crumb="Factory orders" title="New factory order" submit="Place order" onSubmit={submit} wide>
      <div className="form-grid">
        <Field label="Factory"><FactoryPicker value={v.factoryId} onChange={(x) => set('factoryId', x)} required /></Field>
        <Field label="Order type">
          <select {...bind('type')}><option value="direct">Direct order – the factory uses its own materials</option><option value="material_supplied">Raw material supplied – we give the materials</option></select>
        </Field>
        <Field label="Product"><ProductPicker kind="finished" value={v.productId} onChange={(x) => set('productId', x)} required /></Field>
        <Field label="Quantity"><input {...numBind('qty')} required /></Field>
        <Field label={v.type === 'direct' ? 'Price per unit (Tk)' : 'Making charge per unit (Tk)'}><input {...numBind('rate')} placeholder="0" /></Field>
        <Field label="Placed on"><input type="date" {...bind('placed')} max={today()} /></Field>
        <Field label="Expected by"><input type="date" {...bind('expected')} /></Field>
        <Field label="Advance paid (Tk)"><input {...numBind('advance')} placeholder="0" /></Field>
        {(num(v.advance) ?? 0) > 0 && <Field label="Paid by"><MethodPicker value={v.method} onChange={(x) => set('method', x)} /></Field>}
        {v.type === 'material_supplied' && <>
          <Field label="Material handed over"><ProductPicker kind="raw" empty="None yet" value={v.materialId} onChange={(x) => set('materialId', x)} /></Field>
          <Field label="Quantity given"><input {...numBind('given')} placeholder="0" /></Field>
        </>}
      </div>
    </FormSheet>
  )
}

/** Goods arrived from a factory order: good quantity in, damaged on the challan only, optional freight. */
export function ReceiveFactorySheet({ order }: { order: FactoryOrder }) {
  const toast = useToast()
  const [receive] = useFactoryOrdersReceiveMutation()
  const due = order.calc.pending
  const [v, set, bind, numBind] = useForm({ date: today(), challan: '', qty: '', damaged: '', freight: 'none' as 'none' | 'cost' | 'expense', freightAmount: '', method: 'Cash', note: '', siteId: '' })
  const submit = async () => {
    const q = num(v.qty)
    if (!q || q <= 0) return 'Enter the good quantity received.'
    if (q > due) return `Only ${due} ${order.product.unit} is still due on this order.`
    const freight = v.freight === 'none' ? undefined : num(v.freightAmount)
    return save(receive({ id: order.id, body: { date: v.date, challan: opt(v.challan), qty: q, damaged: num(v.damaged), note: opt(v.note), siteId: v.siteId || undefined,
      ...(freight ? { freight, freightInCost: v.freight === 'cost', method: v.method } : {}) } }), () => toast(`${q} ${order.product.unit} received on ${order.no}`))
  }
  return (
    <FormSheet crumb="Factory order" title={`Confirm: goods received · ${order.no}`} submit="Confirm received" onSubmit={submit}
      note={`Still due from ${order.factory.name}: ${due} of ${order.qty} ${order.product.unit}. Whatever is not received now stays pending on this order. Payment is recorded separately.`}>
      <div className="form-grid">
        <Field label="Date received"><input type="date" {...bind('date')} max={today()} /></Field>
        <Field label="Challan number"><input {...bind('challan')} placeholder="e.g. CH-320" /></Field>
        <Field label={`Good quantity received (${order.product.unit})`}><input {...numBind('qty')} placeholder={`Up to ${due}`} required /></Field>
        <Field label="Damaged or rejected" hint="Recorded on the challan, not added to stock."><input {...numBind('damaged')} placeholder="0" /></Field>
        <Field label="Into warehouse"><SitePicker value={v.siteId} onChange={(x) => set('siteId', x)} /></Field>
        <Field label="Freight from factory to warehouse">
          <select {...bind('freight')}><option value="none">No freight</option><option value="cost">Include in product cost</option><option value="expense">Exclude (expense only)</option></select>
        </Field>
        {v.freight !== 'none' && <>
          <Field label="Freight (Tk)"><input {...numBind('freightAmount')} placeholder="0" /></Field>
          <Field label="Paid by"><MethodPicker value={v.method} onChange={(x) => set('method', x)} /></Field>
        </>}
        <Field label="Note" wide><input {...bind('note')} placeholder="Optional" /></Field>
      </div>
    </FormSheet>
  )
}

/** Pay a factory against an order. */
export function PayFactorySheet({ order }: { order: FactoryOrder }) {
  const toast = useToast()
  const [pay] = useFactoryOrdersPayMutation()
  const [v, set, bind, numBind] = useForm({ amount: '', method: 'Cash', date: today(), note: '' })
  const submit = async () => {
    const a = num(v.amount)
    if (!a) return 'Enter the amount.'
    return save(pay({ id: order.id, body: { amount: a, method: v.method, date: v.date, note: opt(v.note) } }), () => toast('Payment saved'))
  }
  return (
    <FormSheet crumb={`${order.no} · ${order.factory.name}`} title="Pay factory" submit="Save payment" onSubmit={submit}>
      <div className="form-grid">
        <Field label="Amount (Tk)"><input {...numBind('amount')} required /></Field>
        <Field label="Paid by"><MethodPicker value={v.method} onChange={(x) => set('method', x)} /></Field>
        <Field label="Date"><input type="date" {...bind('date')} max={today()} /></Field>
        <Field label="Note"><input {...bind('note')} placeholder="Optional" /></Field>
      </div>
    </FormSheet>
  )
}
