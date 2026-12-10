import { PageHead } from '@/components/PageHead'
import { EmailCard } from './EmailCard'
import { JobsCard } from './JobsCard'
import { BackupCard, CompanyCard, LogoCard, TradeCard } from './cards'

/** #/settings – Company: name, logo, contact details, type of trade and custom fields, backup. Admins. */
export default function CompanyPage() {
  return (
    <>
      <PageHead title="Company" sub="Your company's name, logo and details on bills, the type of trade and its custom fields, and backups." />
      <div className="grid-side">
        <div className="stack">
          <CompanyCard />
          <TradeCard />
        </div>
        <div className="stack">
          <LogoCard />
          <BackupCard />
          <EmailCard />
          <JobsCard />
        </div>
      </div>
    </>
  )
}
