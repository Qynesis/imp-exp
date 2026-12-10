import { useState } from 'react'
import { useGetEmployeesQuery } from '@/core/backend/endpoints/people.api'
import type { Employee } from '@/core/backend/business.types'
import { Card, type Column } from '@/ui'
import { PageHead } from '../parts'
import { SearchBar, ServerTable, Status, Tabs } from '../kit'
import { day, LIST_SIZE, money, useSearch } from '../format'

const PAY: Record<Employee['payType'], string> = { salary: 'Monthly salary', sales: 'Salary + commission', daily: 'Daily wage', contract: 'Contract' }
const cols: Column<Employee>[] = [
  { label: 'Name', render: (e) => e.name, primary: true },
  { label: 'Job', render: (e) => e.jobTitle || '—' },
  { label: 'Department', render: (e) => e.department || '—' },
  { label: 'Phone', render: (e) => e.phone || '—' },
  { label: 'Joined', render: (e) => day(e.joined) },
  { label: 'Pay', render: (e) => PAY[e.payType] },
  { label: 'Salary / rate', render: (e) => (e.payType === 'daily' ? money(e.dailyRate ?? undefined) : money(e.salary)), align: 'right' },
  { label: 'Status', render: (e) => (e.active ? <Status value="active" /> : <>Left {day(e.leftOn)}</>) },
]

type View = 'staff' | 'worker' | 'left'

export default function Employees() {
  const [view, setView] = useState<View>('staff')
  const s = useSearch()
  const list = useGetEmployeesQuery({ q: s.q, size: LIST_SIZE, ...(view === 'left' ? { active: false } : { active: true, kind: view }) })
  return (
    <>
      <PageHead title="Employees and workers" sub="Office staff, factory workers and people who have left." />
      <Tabs label="Who" value={view} onChange={setView} options={[{ value: 'staff', label: 'Staff' }, { value: 'worker', label: 'Workers' }, { value: 'left', label: 'Left' }]} />
      <Card>
        <SearchBar value={s.text} onChange={s.setText} placeholder="Search name, phone or job" />
        <ServerTable query={list} columns={cols} exportName={`employees-${view}`} empty="Nobody here yet." searching={!!s.q} />
      </Card>
    </>
  )
}
