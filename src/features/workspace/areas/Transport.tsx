import { useState } from 'react'
import { useGetTransportAlertsQuery, useGetTripsQuery, useGetVehiclesQuery } from '@/core/backend/endpoints/logistics.api'
import type { Trip, TripStatus, Vehicle } from '@/core/backend/business.types'
import { useCan } from '@/core/backend'
import { Button, Card, Pill, useSheets, type Column } from '@/ui'
import { TransportCostSheet, TripSheet, TripStatusSheet, VehicleSheet } from '../forms/transport'
import { PageHead } from '../parts'
import { ServerTable, Status, Tabs } from '../kit'
import { day, LIST_SIZE, money } from '../format'

const baseTripCols: Column<Trip>[] = [
  { label: 'Trip', render: (t) => t.no, primary: true },
  { label: 'Date', render: (t) => day(t.date) },
  { label: 'Vehicle', render: (t) => (t.vehicle ? `${t.vehicle.name}${t.vehicle.regNo ? ` · ${t.vehicle.regNo}` : ''}` : t.hireTransporter ? `Hired · ${t.hireTransporter}` : '—') },
  { label: 'Route', render: (t) => [t.from, t.to].filter(Boolean).join(' → ') || '—' },
  { label: 'For', render: (t) => t.dealer?.name ?? t.invoice?.no ?? t.purpose },
  { label: 'Load', render: (t) => t.load || '—' },
  { label: 'Km', render: (t) => t.km ?? '—', align: 'right' },
  { label: 'Cost', render: (t) => money(t.cost), align: 'right', exportValue: (t) => t.cost },
  { label: 'Status', render: (t) => <Status value={t.status} /> },
]
const vehicleCols: Column<Vehicle>[] = [
  { label: 'Vehicle', render: (v) => v.name, primary: true },
  { label: 'Reg. no', render: (v) => v.regNo || '—' },
  { label: 'Type', render: (v) => v.type },
  { label: 'Capacity', render: (v) => v.capacity || '—' },
  { label: 'Ownership', render: (v) => v.ownership },
  { label: 'Driver', render: (v) => v.driver?.name ?? (v.driverName || '—') },
  { label: 'Today', render: (v) => (v.busyWith ? <Pill tone="info">{v.busyWith.status === 'on_the_way' ? 'On the road' : 'Booked'} · {v.busyWith.no}</Pill> : <Pill tone="good">Free</Pill>) },
]

type View = 'trips' | 'road' | 'vehicles'

export default function Transport() {
  const [view, setView] = useState<View>('trips')
  const canEdit = useCan('transport', 'edit')
  const sheets = useSheets()
  const tripCols: Column<Trip>[] = [
    ...baseTripCols,
    ...(canEdit ? [{ label: '', exportValue: () => '', render: (t: Trip) => (t.status === 'planned' || t.status === 'on_the_way'
      ? <Button size="sm" variant="secondary" onClick={() => sheets.open(TripStatusSheet, { trip: t })}>{t.status === 'planned' ? 'On the way' : 'Mark done'}</Button> : null) }] : []),
  ]
  const trips = useGetTripsQuery({ size: LIST_SIZE, ...(view === 'road' ? { status: 'on_the_way' satisfies TripStatus } : {}) }, { skip: view === 'vehicles' })
  const vehicles = useGetVehiclesQuery({ size: LIST_SIZE }, { skip: view !== 'vehicles' })
  const alerts = useGetTransportAlertsQuery()
  const a = alerts.data
  return (
    <>
      <PageHead title="Transport" sub="Our own and rented vehicles, trucks hired per trip, and every transport cost."
        action={canEdit && (
          <div className="ws-row-actions">
            <Button variant="secondary" icon="plus" onClick={() => sheets.open(VehicleSheet, {})}>Add vehicle</Button>
            <Button variant="secondary" icon="wallet" onClick={() => sheets.open(TransportCostSheet, {})}>Add cost</Button>
            <Button icon="truck" onClick={() => sheets.open(TripSheet, {})}>Book a trip</Button>
          </div>
        )} />
      {!!(a?.papers.length || a?.services.length) && (
        <Card title="Needs attention" icon="alert">
          <ul className="ws-pad ws-alerts">
            {a.papers.map((p) => <li key={p.vehicle.id + p.paper}><Pill tone={p.state === 'expired' ? 'warn' : 'info'}>{p.vehicle.name}</Pill> {p.paper} {p.state === 'expired' ? 'expired' : 'expires'} {day(p.date)}</li>)}
            {a.services.map((s) => <li key={s.vehicle.id}><Pill tone={s.state === 'late' ? 'warn' : 'info'}>{s.vehicle.name}</Pill> servicing {s.state === 'late' ? 'is late' : 'is due soon'}{s.dueDate ? ` (${day(s.dueDate)})` : ''}</li>)}
          </ul>
        </Card>
      )}
      <Tabs label="View" value={view} onChange={setView} options={[{ value: 'trips', label: 'All trips' }, { value: 'road', label: 'On the road' }, { value: 'vehicles', label: 'Vehicles' }]} />
      <Card>
        {view === 'vehicles'
          ? <ServerTable query={vehicles} columns={vehicleCols} exportName="vehicles" empty="No vehicles yet." />
          : <ServerTable query={trips} columns={tripCols} exportName="trips" empty={view === 'road' ? 'No vehicle is on the road.' : 'No trips yet.'} />}
      </Card>
    </>
  )
}
