/** Vehicles, trips (our vehicle or hired) and transport costs – all costs go to the cashbook. */
import { useTransportAddCostMutation, useTripsCreateTripMutation, useTripsTripStatusMutation, useVehiclesCreateVehicleMutation } from '@/core/backend/endpoints/more.api'
import type { TransportCostBody, TripBody, VehicleBody } from '@/core/backend/api.requests'
import type { Trip } from '@/core/backend/business.types'
import { Field, FormSheet, Segmented, useForm, useToast } from '@/ui'
import { DealerPicker, EmployeePicker, MethodPicker, VehiclePicker } from './pickers'
import { num, opt, save, today } from './save'

type CostKind = TransportCostBody['kind']
const COSTS: CostKind[] = ['Fuel', 'Hire charge', 'Freight to warehouse', 'Vehicle rent', 'Driver allowance', 'Loading and unloading', 'Toll and parking', 'Repair', 'Servicing', 'Tyres and parts', 'Papers and tax', 'Insurance', 'Other']
const TYPES: { v: NonNullable<VehicleBody['type']>; l: string }[] = [
  { v: 'truck', l: 'Truck' }, { v: 'covered_van', l: 'Covered van' }, { v: 'pickup', l: 'Pickup' }, { v: 'van', l: 'Van' }, { v: 'motorcycle', l: 'Motorcycle' }, { v: 'boat', l: 'Boat' }, { v: 'other', l: 'Other' },
]

export function VehicleSheet() {
  const toast = useToast()
  const [create] = useVehiclesCreateVehicleMutation()
  const [v, set, bind, numBind] = useForm({
    ownership: 'own' as 'own' | 'rented', name: '', regNo: '', type: 'truck' as NonNullable<VehicleBody['type']>, capacity: '', owner: '', monthlyRent: '',
    driverId: '', driverName: '', driverPhone: '', phone: '', serviceKm: '', serviceDays: '', fitness: '', taxToken: '', insurance: '', routePermit: '',
  })
  const submit = async () => {
    if (!v.name.trim()) return 'Name the vehicle, e.g. Truck 1.'
    const papers = Object.fromEntries((['fitness', 'taxToken', 'insurance', 'routePermit'] as const).filter((k) => v[k]).map((k) => [k, v[k]]))
    return save(create({ body: {
      name: v.name.trim(), regNo: v.regNo.trim(), type: v.type, capacity: v.capacity.trim(), ownership: v.ownership,
      ...(v.ownership === 'rented' ? { owner: v.owner.trim(), monthlyRent: num(v.monthlyRent) ?? 0 } : {}),
      ...(v.driverId ? { driverId: v.driverId } : { driverName: v.driverName.trim(), driverPhone: v.driverPhone.trim() }),
      phone: v.phone.trim(), serviceKm: num(v.serviceKm) ?? null, serviceDays: num(v.serviceDays) ?? null, papers,
    } }), () => toast(`${v.name} added`))
  }
  return (
    <FormSheet crumb="Transport" title="Add vehicle" submit="Save vehicle" onSubmit={submit}
      note={v.ownership === 'rented' ? 'A vehicle hired by the month. Pay its rent as a transport cost. For a truck hired for a single trip, just book the trip.' : undefined}>
      <Segmented label="Ownership" value={v.ownership} onChange={(x) => set('ownership', x)} options={[{ value: 'own', label: 'Our own vehicle' }, { value: 'rented', label: 'Rented by the month' }]} />
      <div className="form-grid" style={{ marginTop: 14 }}>
        <Field label="Name"><input {...bind('name')} placeholder="e.g. Truck 1" required /></Field>
        <Field label="Registration number"><input {...bind('regNo')} placeholder="e.g. Chatta Metro-Ta 11-2345" /></Field>
        <Field label="Type"><select {...bind('type')}>{TYPES.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}</select></Field>
        <Field label="Capacity"><input {...bind('capacity')} placeholder="e.g. 5 ton or 400 cartons" /></Field>
        {v.ownership === 'rented' && <>
          <Field label="Rented from"><input {...bind('owner')} placeholder="Owner or agency" /></Field>
          <Field label="Rent per month (Tk)"><input {...numBind('monthlyRent')} placeholder="0" /></Field>
        </>}
        <Field label="Driver"><EmployeePicker value={v.driverId} onChange={(x) => set('driverId', x)} empty="Outside driver (type the name)" /></Field>
        {!v.driverId && <>
          <Field label="Driver name"><input {...bind('driverName')} placeholder="Name" /></Field>
          <Field label="Driver phone"><input {...bind('driverPhone')} inputMode="tel" placeholder="01XXXXXXXXX" /></Field>
        </>}
        <Field label="Vehicle phone" hint="SIM kept in the cab, or the GPS tracker number"><input {...bind('phone')} inputMode="tel" placeholder="01XXXXXXXXX" /></Field>
        <Field label="Service every (km)" hint="Counted from the last Servicing cost"><input {...numBind('serviceKm')} placeholder="e.g. 5000" /></Field>
        <Field label="Service every (days)"><input {...numBind('serviceDays')} placeholder="e.g. 90" /></Field>
        <p className="form-sub">Papers: expiry dates · you are warned 30 days before each runs out</p>
        <Field label="Fitness certificate"><input type="date" {...bind('fitness')} /></Field>
        <Field label="Tax token"><input type="date" {...bind('taxToken')} /></Field>
        <Field label="Insurance"><input type="date" {...bind('insurance')} /></Field>
        <Field label="Route permit"><input type="date" {...bind('routePermit')} /></Field>
      </div>
    </FormSheet>
  )
}

export function TransportCostSheet() {
  const toast = useToast()
  const [add] = useTransportAddCostMutation()
  const [v, set, bind, numBind] = useForm({ kind: 'Fuel' as CostKind, amount: '', vehicleId: '', date: today(), method: 'Cash', details: '', odometer: '' })
  const submit = async () => {
    const a = num(v.amount)
    if (!a || a <= 0) return 'Enter the amount.'
    return save(add({ body: { kind: v.kind, amount: a, vehicleId: v.vehicleId || undefined, date: v.date, method: v.method, details: v.details.trim(), odometer: num(v.odometer) } }), () => toast('Transport cost saved'))
  }
  return (
    <FormSheet crumb="Transport" title="Add transport cost" note="Saved in the cashbook as a Transport expense on the date you pick." submit="Save cost" onSubmit={submit}>
      <div className="form-grid">
        <Field label="Cost"><select {...bind('kind')}>{COSTS.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Amount (Tk)"><input {...numBind('amount')} placeholder="0" required /></Field>
        <Field label="Vehicle"><VehiclePicker value={v.vehicleId} onChange={(x) => set('vehicleId', x)} empty="Not for one vehicle" /></Field>
        <Field label="Date"><input type="date" {...bind('date')} max={today()} /></Field>
        <Field label="Paid by"><MethodPicker value={v.method} onChange={(x) => set('method', x)} /></Field>
        {(v.kind === 'Fuel' || v.kind === 'Servicing') && <Field label="Odometer (km)"><input {...numBind('odometer')} placeholder="Optional" /></Field>}
        <Field label="Details" wide><input {...bind('details')} placeholder="Optional" /></Field>
      </div>
    </FormSheet>
  )
}

const PURPOSES: { v: NonNullable<TripBody['purpose']>; l: string }[] = [
  { v: 'delivery', l: 'Delivery to dealer' }, { v: 'pickup', l: 'Pickup (factory, port, supplier)' }, { v: 'transfer', l: 'Transfer between warehouses' }, { v: 'other', l: 'Other' },
]

export function TripSheet() {
  const toast = useToast()
  const [create] = useTripsCreateTripMutation()
  const [v, set, bind, numBind] = useForm({
    mode: 'own' as 'own' | 'hire', purpose: 'delivery' as NonNullable<TripBody['purpose']>, date: today(), vehicleId: '',
    transporter: '', fare: '', vehicleNo: '', driver: '', phone: '', dealerId: '', from: 'Our warehouse', to: '', load: '', note: '',
    hirePaid: '', loading: '', method: 'Cash',
  })
  const submit = async () => {
    if (v.mode === 'own' && !v.vehicleId) return 'Choose the vehicle, or pick "Hire for this trip".'
    if (v.mode === 'hire' && !v.transporter.trim()) return 'Who is it hired from?'
    const costs: NonNullable<TripBody['costs']> = []
    if (num(v.hirePaid)) costs.push({ kind: 'Hire charge', amount: num(v.hirePaid)!, method: v.method })
    if (num(v.loading)) costs.push({ kind: 'Loading and unloading', amount: num(v.loading)!, method: v.method })
    return save(create({ body: {
      date: v.date, purpose: v.purpose, from: v.from.trim(), to: v.to.trim(), load: v.load.trim(), note: v.note.trim(),
      dealerId: v.dealerId || undefined,
      ...(v.mode === 'own' ? { vehicleId: v.vehicleId } : { hire: { transporter: v.transporter.trim(), fare: num(v.fare), vehicleNo: opt(v.vehicleNo), driver: opt(v.driver), phone: opt(v.phone) } }),
      costs,
    } }), () => toast('Trip booked'))
  }
  return (
    <FormSheet crumb="Transport" title="Book a trip" submit="Book trip" onSubmit={submit} wide>
      <Segmented label="Vehicle" value={v.mode} onChange={(x) => set('mode', x)} options={[{ value: 'own', label: 'Our vehicle' }, { value: 'hire', label: 'Hire for this trip' }]} />
      <div className="form-grid" style={{ marginTop: 14 }}>
        <Field label="Purpose"><select {...bind('purpose')}>{PURPOSES.map((p) => <option key={p.v} value={p.v}>{p.l}</option>)}</select></Field>
        <Field label="Date"><input type="date" {...bind('date')} /></Field>
        {v.mode === 'own'
          ? <Field label="Vehicle"><VehiclePicker value={v.vehicleId} onChange={(x) => set('vehicleId', x)} required /></Field>
          : <>
              <Field label="Hired from" hint="Transport agency, truck stand or owner"><input {...bind('transporter')} placeholder="e.g. Chattogram Transport Agency" /></Field>
              <Field label="Hire charge (Tk)"><input {...numBind('fare')} placeholder="0" /></Field>
              <Field label="Vehicle number"><input {...bind('vehicleNo')} placeholder="e.g. Chatta Metro-Ta 14-1180" /></Field>
              <Field label="Driver"><input {...bind('driver')} placeholder="Name" /></Field>
              <Field label="Driver phone"><input {...bind('phone')} inputMode="tel" placeholder="01XXXXXXXXX" /></Field>
            </>}
        {v.purpose === 'delivery' && <Field label="Dealer"><DealerPicker value={v.dealerId} onChange={(x) => set('dealerId', x)} empty="Not for one dealer" /></Field>}
        <Field label="From"><input {...bind('from')} /></Field>
        <Field label="To"><input {...bind('to')} placeholder="e.g. Rahman Traders, Agrabad" /></Field>
        <Field label="Load" wide><input {...bind('load')} placeholder="e.g. 40 cartons coil, 60 jars" /></Field>
        <p className="form-sub">Paid now · each one is saved in the cashbook as a Transport expense</p>
        {v.mode === 'hire' && <Field label="Hire paid now (Tk)"><input {...numBind('hirePaid')} placeholder="0" /></Field>}
        <Field label="Loading and unloading (Tk)"><input {...numBind('loading')} placeholder="0" /></Field>
        <Field label="Paid by"><MethodPicker value={v.method} onChange={(x) => set('method', x)} /></Field>
        <Field label="Note" wide><input {...bind('note')} placeholder="Optional" /></Field>
      </div>
    </FormSheet>
  )
}

/** Move a trip along: planned → on the way → done (or cancelled). */
export function TripStatusSheet({ trip }: { trip: Trip }) {
  const toast = useToast()
  const [setStatus] = useTripsTripStatusMutation()
  const next = trip.status === 'planned' ? 'on_the_way' : 'done'
  const [v, , bind] = useForm({ status: next as 'on_the_way' | 'done' | 'cancelled', date: today(), receivedBy: '', deliveryNote: '' })
  const submit = () => save(setStatus({ id: trip.id, body: { status: v.status, date: v.date, receivedBy: opt(v.receivedBy), deliveryNote: opt(v.deliveryNote) } }),
    () => toast(`${trip.no}: ${v.status === 'done' ? 'done' : v.status === 'cancelled' ? 'cancelled' : 'on the way'}`))
  return (
    <FormSheet crumb={trip.no} title="Update trip" submit="Save" onSubmit={submit}>
      <div className="form-grid">
        <Field label="Status"><select {...bind('status')}><option value="on_the_way">On the way</option><option value="done">Done</option><option value="cancelled">Cancelled</option></select></Field>
        <Field label="Date"><input type="date" {...bind('date')} /></Field>
        {v.status === 'done' && <>
          <Field label="Received by"><input {...bind('receivedBy')} placeholder="Name at the other end" /></Field>
          <Field label="Delivery note" wide><input {...bind('deliveryNote')} placeholder="Optional" /></Field>
        </>}
      </div>
    </FormSheet>
  )
}
