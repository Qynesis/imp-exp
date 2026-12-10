import { PageHead } from '@/components/PageHead'
import { PeopleCard, UsersCard } from '@/features/settings/cards'

/** #/people – who can sign in (users) and the employee register behind them. Admins. */
export default function PeoplePage() {
  return (
    <>
      <PageHead title="People" sub="Everyone who can sign in: their role, status, linked employee and password. Employees get a login from their profile." />
      <div className="stack">
        <UsersCard />
        <PeopleCard />
      </div>
    </>
  )
}
