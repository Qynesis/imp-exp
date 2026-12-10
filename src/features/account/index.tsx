import { PageHead } from '@/components/PageHead'
import { AccountPanel } from '@/features/settings/sheets/AccountSheet'

/** #/account – everyone: their details, password and signed-in devices. */
export default function AccountPage() {
  return (
    <>
      <PageHead title="My account" sub="Your details, your password, and every device you are signed in on." />
      <div className="narrow-page"><AccountPanel /></div>
    </>
  )
}
