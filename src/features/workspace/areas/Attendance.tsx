import { useState } from 'react'
import { QueryState } from '@/core/backend'
import { useGetAttendanceQuery, useGetLeaveQuery } from '@/core/backend/endpoints/people.api'
import type { Attendance as AttendanceData, LeaveRequest } from '@/core/backend/business.types'
import { todayISO } from '@shared/domain/format'
import { Card, DataTable, Pill, type Column } from '@/ui'
import { PageHead } from '../parts'
import { Figures, ServerTable, Status, Tabs } from '../kit'
import { day, LIST_SIZE } from '../format'

type BoardRow = NonNullable<AttendanceData['board']>[number]
const time = (s: string | null) => (s ? s.slice(0, 5) : '—')
const boardCols: Column<BoardRow>[] = [
  { label: 'Name', render: (r) => r.employee.name, primary: true },
  { label: 'Status', render: (r) => (r.status ? <Status value={r.status} /> : <Pill tone="muted">Not marked</Pill>) },
  { label: 'In', render: (r) => (r.late ? <Pill tone="warn">{time(r.inAt)} late</Pill> : time(r.inAt)) },
  { label: 'Out', render: (r) => time(r.outAt) },
  { label: 'Place', render: (r) => (r.away ? <Pill tone="warn">Away from site</Pill> : '—') },
]
const leaveCols: Column<LeaveRequest>[] = [
  { label: 'Name', render: (l) => l.employeeName, primary: true },
  { label: 'From', render: (l) => day(l.fromDate) },
  { label: 'To', render: (l) => day(l.toDate) },
  { label: 'Days', render: (l) => l.days, align: 'right' },
  { label: 'Kind', render: (l) => l.kind ?? '—' },
  { label: 'Reason', render: (l) => l.reason || '—' },
  { label: 'Status', render: (l) => <Status value={l.status} /> },
]

type View = 'day' | 'leave'

export default function Attendance() {
  const [view, setView] = useState<View>('day')
  const [date, setDate] = useState(todayISO())
  const board = useGetAttendanceQuery({ date }, { skip: view !== 'day' })
  const leave = useGetLeaveQuery({ size: LIST_SIZE }, { skip: view !== 'leave' })
  return (
    <>
      <PageHead title="Attendance" sub="Who is at work, who is late, and leave requests." />
      <div className="ws-tabs">
        <Tabs label="View" value={view} onChange={setView} options={[{ value: 'day', label: 'Day board' }, { value: 'leave', label: 'Leave' }]} />
        {view === 'day' && <input className="in" type="date" aria-label="Day" value={date} max={todayISO()} onChange={(e) => e.target.value && setDate(e.target.value)} />}
      </div>
      <Card>
        {view === 'day' ? (
          <QueryState query={board}>
            {(d) => {
              const rows = d.board ?? []
              return (
                <>
                  <Figures items={[
                    { label: 'At work', value: rows.filter((r) => r.status === 'present' || r.status === 'half').length, tone: 'good' },
                    { label: 'Late', value: rows.filter((r) => r.late).length, tone: 'warn' },
                    { label: 'Absent or on leave', value: rows.filter((r) => r.status === 'absent' || r.status === 'leave').length },
                    { label: 'Not marked', value: rows.filter((r) => !r.status).length },
                  ]} />
                  <DataTable columns={boardCols} rows={rows} rowKey={(r) => r.employee.id} exportName={`attendance-${date}`} empty="No active employees." />
                </>
              )
            }}
          </QueryState>
        ) : (
          <ServerTable query={leave} columns={leaveCols} exportName="leave" empty="No leave requests." />
        )}
      </Card>
    </>
  )
}
