import { QueryState } from '@/core/backend'
import { useGetMyWorkQuery } from '@/core/backend/endpoints/people.api'
import { Card, DataTable } from '@/ui'
import { PageHead } from '../parts'
import { Figures, Status } from '../kit'
import { day, money } from '../format'

export default function MyWork() {
  const q = useGetMyWorkQuery()
  return (
    <>
      <PageHead title="My work" sub="Your attendance, sales, leave and reports." />
      <QueryState query={q}>
        {(w) => (
          <>
            <Figures items={[
              { label: 'Today', value: w.today ? `${w.today.status}${w.today.inAt ? ` · in ${w.today.inAt}` : ''}` : 'Not marked' },
              { label: 'Days at work this month', value: w.month.days.filter((x) => x.status === 'present' || x.status === 'half').length },
              { label: 'My sales this month', value: `${money(w.month.sales)} · ${w.month.bills} bills` },
              ...(w.month.target ? [{ label: 'Target', value: money(w.month.target) }] : []),
            ]} />
            <div className="ws-split">
              <Card title="Leave" icon="calendar">
                <DataTable rows={w.leave} exportName={false} empty="No leave asked." pageSize={10}
                  columns={[{ label: 'From', render: (l) => day(l.fromDate), primary: true }, { label: 'To', render: (l) => day(l.toDate) }, { label: 'Status', render: (l) => <Status value={l.status} /> }]} />
              </Card>
              <Card title="My reports" icon="receipt">
                <DataTable rows={w.reports} exportName={false} empty="No reports written." pageSize={10}
                  columns={[{ label: 'Title', render: (r) => r.title, primary: true }, { label: 'From', render: (r) => day(r.fromDate) }, { label: 'Status', render: (r) => <Status value={r.status} /> }]} />
              </Card>
            </div>
          </>
        )}
      </QueryState>
    </>
  )
}
