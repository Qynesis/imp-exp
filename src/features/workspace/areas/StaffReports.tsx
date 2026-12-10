import { useGetWorkReportsQuery } from '@/core/backend/endpoints/people.api'
import type { WorkReport } from '@/core/backend/business.types'
import { Card, type Column } from '@/ui'
import { PageHead } from '../parts'
import { ServerTable, Status } from '../kit'
import { day, LIST_SIZE } from '../format'

const cols: Column<WorkReport>[] = [
  { label: 'No', render: (r) => r.number, primary: true },
  { label: 'Title', render: (r) => r.title },
  { label: 'Kind', render: (r) => r.kind },
  { label: 'Period', render: (r) => (r.fromDate === r.toDate ? day(r.fromDate) : `${day(r.fromDate)} – ${day(r.toDate)}`) },
  { label: 'Sent', render: (r) => new Date(r.submittedAt).toLocaleDateString() },
  { label: 'Replies', render: (r) => r._count.replies, align: 'right' },
  { label: 'Status', render: (r) => <Status value={r.status} /> },
]

export default function StaffReports() {
  const list = useGetWorkReportsQuery({ size: LIST_SIZE })
  return (
    <>
      <PageHead title="Employee reports" sub="Daily, weekly and incident reports written by staff." />
      <Card><ServerTable query={list} columns={cols} exportName="employee-reports" empty="No reports yet." /></Card>
    </>
  )
}
