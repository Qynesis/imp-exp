/**
 * Dropdowns filled from the server: dealers, products, suppliers, factories, vehicles, warehouses,
 * employees, payment methods. Each loads once and is shared through the cache.
 */
import type { ReactNode } from 'react'
import { useGetFactoriesQuery } from '@/core/backend/endpoints/factory.api'
import { useGetVehiclesQuery } from '@/core/backend/endpoints/logistics.api'
import { useGetEmployeesQuery } from '@/core/backend/endpoints/people.api'
import { useGetProductsQuery } from '@/core/backend/endpoints/products.api'
import { useGetSuppliersQuery, useGetWarehousesQuery } from '@/core/backend/endpoints/purchasing.api'
import { useGetDealersQuery } from '@/core/backend/endpoints/sales.api'
import type { ProductKind } from '@/core/backend/types'
import { METHODS } from './save'

type P = { value: string; onChange: (v: string) => void; empty?: string; required?: boolean; 'aria-label'?: string }

function Select({ value, onChange, empty, required, loading, children, ...rest }: P & { loading: boolean; children: ReactNode }) {
  return (
    <select className="in" value={value} required={required} onChange={(e) => onChange(e.target.value)} aria-label={rest['aria-label']}>
      {(empty !== undefined || loading) && <option value="">{loading ? 'Loading…' : empty}</option>}
      {children}
    </select>
  )
}

export function DealerPicker(p: P) {
  const q = useGetDealersQuery({ size: 200 })
  return <Select {...p} loading={q.isLoading} empty={p.empty ?? 'Choose a dealer'}>{q.data?.items.map((d) => <option key={d.id} value={d.id}>{d.name}{d.area ? ` · ${d.area}` : ''}</option>)}</Select>
}

export function ProductPicker({ kind, ...p }: P & { kind?: ProductKind }) {
  const q = useGetProductsQuery({ size: 200, ...(kind ? { kind } : {}) })
  return <Select {...p} loading={q.isLoading} empty={p.empty ?? 'Choose an item'}>{q.data?.items.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.unit})</option>)}</Select>
}

export function SupplierPicker(p: P) {
  const q = useGetSuppliersQuery({ size: 200 })
  return <Select {...p} loading={q.isLoading} empty={p.empty ?? 'Choose a supplier'}>{q.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
}

export function FactoryPicker(p: P) {
  const q = useGetFactoriesQuery({ size: 200 })
  return <Select {...p} loading={q.isLoading} empty={p.empty ?? 'Choose a factory'}>{q.data?.items.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select>
}

export function VehiclePicker(p: P) {
  const q = useGetVehiclesQuery({ size: 200 })
  return <Select {...p} loading={q.isLoading} empty={p.empty ?? 'Choose a vehicle'}>{q.data?.items.map((v) => <option key={v.id} value={v.id}>{v.name}{v.regNo ? ` · ${v.regNo}` : ''}</option>)}</Select>
}

export function SitePicker(p: P) {
  const q = useGetWarehousesQuery()
  return <Select {...p} loading={q.isLoading} empty={p.empty ?? 'Main warehouse'}>{q.data?.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}</Select>
}

export function EmployeePicker(p: P) {
  const q = useGetEmployeesQuery({ size: 200, active: true })
  return <Select {...p} loading={q.isLoading} empty={p.empty ?? 'No one'}>{q.data?.items.map((e) => <option key={e.id} value={e.id}>{e.name}{e.jobTitle ? ` · ${e.jobTitle}` : ''}</option>)}</Select>
}

export function MethodPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select className="in" value={value} onChange={(e) => onChange(e.target.value)}>
      {METHODS.map((m) => <option key={m} value={m}>{m === 'Bank' ? 'Bank transfer' : m}</option>)}
    </select>
  )
}
