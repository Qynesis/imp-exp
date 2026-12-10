import { useSession } from '@/core/backend'
import { useGetProductsQuery } from '@/core/backend/endpoints/products.api'
import { useGetExpenseOverviewQuery } from '@/core/backend/endpoints/expenses.api'
import { href } from '@/core/router'
import { Card, Stat } from '@/ui'
import { PageHead } from '../parts'
import { fmtDate, fmtMoney, monthStart, today } from '../helpers'

export default function Home() {
  const { user } = useSession()
  const seeProducts = !!user && (user.access.products ?? 'none') !== 'none'
  const seeExpenses = !!user && (user.access.expenses ?? 'none') !== 'none'
  const products = useGetProductsQuery({ size: 1 }, { skip: !seeProducts })
  const low = useGetProductsQuery({ size: 1, lowStock: true }, { skip: !seeProducts })
  const month = useGetExpenseOverviewQuery({ from: monthStart(), to: today() }, { skip: !seeExpenses })
  if (!user) return null

  return (
    <>
      <PageHead title={`Hello, ${user.name.split(' ')[0]}`} sub={`${user.role.name}${user.isSuperadmin ? ' · full access' : ''} · last sign-in ${fmtDate(user.lastLoginAt)}`} />
      <div className="stats three">
        {seeProducts && <Stat label="Products" value={products.data?.total ?? '…'} icon="box" href={href('products')} />}
        {seeProducts && <Stat label="Low on stock" value={low.data?.total ?? '…'} tone={low.data?.total ? 'warn' : undefined} icon="alert" href={href('products')} />}
        {seeExpenses && <Stat label="Expenses this month" value={month.data ? fmtMoney(month.data.total) : '…'} sub={month.data?.regularDue ? `Due on regular bills: ${fmtMoney(month.data.regularDue)}` : undefined} icon="wallet" href={href('expenses')} />}
      </div>
      <Card title="Signed in to the company server" icon="shield" sub="Everything you see here is saved on the server and shared with your team.">
        <div className="ws-pad">
          <p>Signed in as <b>{user.email || user.phone}</b>. {user.isSuperadmin
            ? 'You can create accounts and roles, set passwords and put accounts on hold under Administration.'
            : user.isAdmin
              ? 'You can use every screen, set passwords and put accounts on hold. Only the Superadmin creates or changes accounts and roles.'
              : 'Ask an admin if you need access to more screens.'}</p>
        </div>
      </Card>
    </>
  )
}
