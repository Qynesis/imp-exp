import { QueryState, useCanSee, useSession } from '@/core/backend'
import { useGetDashboardQuery, useGetPayablesQuery } from '@/core/backend/endpoints/finance.api'
import { useGetReceivablesQuery } from '@/core/backend/endpoints/sales.api'
import { useGetShipmentAlertsQuery } from '@/core/backend/endpoints/trade.api'
import { useGetTransportAlertsQuery } from '@/core/backend/endpoints/logistics.api'
import { href } from '@/core/router'
import { Card, DataTable, Pill, Stat } from '@/ui'
import { PageHead } from '../parts'
import { day, money } from '../format'
import { useMay } from './access'

export default function Dashboard() {
  const { user } = useSession()
  const may = useMay()
  const seeCost = useCanSee('cost')
  const dash = useGetDashboardQuery()
  const owed = useGetReceivablesQuery(undefined, { skip: !may('dealers', 'cashbook', 'reports', 'sell') })
  const owe = useGetPayablesQuery(undefined, { skip: !may('suppliers', 'cashbook', 'reports', 'factory-orders') })
  const ship = useGetShipmentAlertsQuery(undefined, { skip: !may('imports', 'trade', 'customs') })
  const road = useGetTransportAlertsQuery(undefined, { skip: !may('transport') })

  return (
    <>
      <PageHead title={`Hello, ${user?.name.split(' ')[0] ?? ''}`} sub="Today at a glance, straight from the company server." />
      <QueryState query={dash} loadingText="Loading today's figures…">
        {(d) => (
          <>
            <div className="stats">
              <Stat label="Sales today" value={money(d.sales.today)} icon="receipt" href={may('sell') ? href('sell') : undefined} />
              <Stat label="Sales this month" value={money(d.sales.month)} sub={`${d.sales.bills} bills${d.sales.target ? ` · target ${money(d.sales.target)}` : ''}`} icon="trend" />
              <Stat label="Cash in hand now" value={money(d.cash.closing)} sub={`In ${money(d.cash.in)} · out ${money(d.cash.out)} today`} icon="wallet" href={may('cashbook') ? href('cashbook') : undefined} />
              <Stat label="Dealers owe us" value={money(d.receivable)} tone={d.receivable > 0 ? 'warn' : undefined} icon="users" href={may('dealers') ? href('dealers') : undefined} />
            </div>
            <div className="stats">
              <Stat label="Bills waiting for delivery" value={d.pendingDeliveries} tone={d.pendingDeliveries ? 'info' : undefined} icon="truck" href={may('deliveries') ? href('deliveries') : undefined} />
              <Stat label="Supplier goods to receive" value={d.toReceive} sub={d.overdueToReceive ? `${d.overdueToReceive} late` : undefined} tone={d.overdueToReceive ? 'warn' : undefined} icon="box" href={may('warehouse') ? href('warehouse') : undefined} />
              <Stat label="Products low on stock" value={d.lowStock} tone={d.lowStock ? 'warn' : undefined} icon="alert" href={may('products') ? href('products') : undefined} />
              {seeCost && <Stat label="Stock value" value={money(d.stockValue)} icon="layers" />}
            </div>
          </>
        )}
      </QueryState>

      <div className="ws-split">
        {may('dealers', 'cashbook', 'reports', 'sell') && (
          <Card title="Who owes us" icon="users" sub="Dealers with money due, biggest first">
            <QueryState query={owed}>
              {(r) => (
                <DataTable
                  rows={r.rows.slice(0, 10)} rowKey={(x, i) => x.dealer?.id ?? i} exportName="receivables" empty="No dealer owes money."
                  columns={[
                    { label: 'Dealer', render: (x) => x.dealer?.name ?? '—', primary: true },
                    { label: 'Due', render: (x) => money(x.due), align: 'right' },
                    { label: 'Status', render: (x) => (x.overdue ? <Pill tone="warn">{x.statusText}</Pill> : x.statusText) },
                  ]}
                />
              )}
            </QueryState>
          </Card>
        )}
        {may('suppliers', 'cashbook', 'reports', 'factory-orders') && (
          <Card title="What we owe" icon="store" sub="Suppliers and factories, biggest first">
            <QueryState query={owe}>
              {(p) => (
                <DataTable
                  rows={[...p.suppliers.map((s) => ({ ...s, who: 'Supplier' })), ...p.factories.map((f) => ({ ...f, who: 'Factory' }))].sort((a, b) => b.due - a.due).slice(0, 10)}
                  exportName="payables" empty="We owe nothing."
                  columns={[
                    { label: 'Name', render: (x) => x.name, primary: true },
                    { label: 'Kind', render: (x) => x.who },
                    { label: 'Due', render: (x) => money(x.due), align: 'right' },
                  ]}
                />
              )}
            </QueryState>
          </Card>
        )}
      </div>

      {(ship.data?.length || road.data?.papers.length || road.data?.services.length) ? (
        <Card title="Needs attention" icon="alert">
          <ul className="ws-pad ws-alerts">
            {ship.data?.map((a) => <li key={a.shipmentId + a.text}><Pill tone={a.level === 'urgent' ? 'warn' : 'info'}>{a.no}</Pill> {a.text}</li>)}
            {road.data?.papers.map((p) => <li key={p.vehicle.id + p.paper}><Pill tone={p.state === 'expired' ? 'warn' : 'info'}>{p.vehicle.name}</Pill> {p.paper} {p.state === 'expired' ? `expired ${day(p.date)}` : `expires ${day(p.date)}`}</li>)}
            {road.data?.services.map((s) => <li key={s.vehicle.id}><Pill tone={s.state === 'late' ? 'warn' : 'info'}>{s.vehicle.name}</Pill> servicing {s.state === 'late' ? 'is late' : 'is due soon'}{s.dueDate ? ` (${day(s.dueDate)})` : ''}</li>)}
          </ul>
        </Card>
      ) : null}
    </>
  )
}
