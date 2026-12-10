import { PageHead } from '@/components/PageHead'
import { RolesCard } from '@/features/settings/cards'

/** #/roles – what each role may view or edit, and whether it sees costs and profit. Admins see, the Superadmin changes. */
export default function RolesPage() {
  return (
    <>
      <PageHead title="Roles" sub="Each role opens only the screens you allow, as view or edit, and sees costs and profit only when you say so." />
      <RolesCard />
    </>
  )
}
