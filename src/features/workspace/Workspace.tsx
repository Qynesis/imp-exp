/**
 * The signed-in app on the real backend (exin-be). Every screen here reads and writes through
 * /api/v1 – nothing is kept in the browser except the session token.
 *
 * Screens appear only when the backend has an API for them and the person's role may open them.
 * More screens join this list as their backend modules are built.
 */
import { lazy, Suspense, useEffect, type ComponentType, type LazyExoticComponent } from 'react'
import { BRAND, POWERED_BY } from '@/config/brand'
import { ConnectionBanner, useSession } from '@/core/backend'
import { useLogoutMutation } from '@/core/backend/endpoints/auth.api'
import { go, href, useRoute } from '@/core/router'
import type { Me, PageId } from '@/core/backend/types'
import { useGetCompanyQuery } from '@/core/backend/endpoints/company.api'
import { BrandMark, cls, Icon, useSidebar, type IconName } from '@/ui'
import { ErrorBoundary } from '@/app/ErrorBoundary'
import { PageLoading } from '@/app/Loading'
import './workspace.css'

interface Screen {
  id: string
  label: string
  icon: IconName
  group: string
  can: (me: Me) => boolean
  load: () => Promise<{ default: ComponentType }>
}

const canSee = (me: Me, page: keyof Me['access']) => (me.access[page] ?? 'none') !== 'none'

/** A screen that has several menu entries (Shipments) exports one component per entry. */
const named = <K extends string>(p: Promise<Record<K, ComponentType>>, k: K) => p.then((m) => ({ default: m[k] }))
const page = (id: PageId) => (m: Me) => canSee(m, id)

// menu order and groups follow the original app; each screen opens only with access to its page
const SCREENS: Screen[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'home', group: '', can: page('dashboard'), load: () => import('./areas/Dashboard') },
  { id: 'home', label: 'Home', icon: 'home', group: '', can: (m) => !canSee(m, 'dashboard'), load: () => import('./screens/Home') },
  { id: 'my-work', label: 'My work', icon: 'badge', group: '', can: (m) => !!m.employeeId, load: () => import('./areas/MyWork') },

  { id: 'factory-orders', label: 'Factory orders', icon: 'factory', group: 'Buying', can: page('factory-orders'), load: () => import('./areas/FactoryOrders') },
  { id: 'suppliers', label: 'Suppliers', icon: 'store', group: 'Buying', can: page('suppliers'), load: () => import('./areas/Suppliers') },
  { id: 'imports', label: 'Shipments (LC)', icon: 'ship', group: 'Buying', can: page('imports'), load: () => named(import('./areas/Shipments'), 'Imports') },
  { id: 'trade', label: 'Import and export', icon: 'route', group: 'Buying', can: page('trade'), load: () => named(import('./areas/Shipments'), 'Trade') },
  { id: 'customs', label: 'Customs clearance', icon: 'shield', group: 'Buying', can: page('customs'), load: () => named(import('./areas/Shipments'), 'Customs') },

  { id: 'products', label: 'Products and stock', icon: 'box', group: 'Stock', can: page('products'), load: () => import('./screens/Products') },
  { id: 'raw-materials', label: 'Raw materials', icon: 'layers', group: 'Stock', can: page('raw-materials'), load: () => import('./areas/RawMaterials') },
  { id: 'warehouse', label: 'Warehouse', icon: 'building', group: 'Stock', can: page('warehouse'), load: () => import('./areas/Warehouse') },
  { id: 'scan', label: 'Barcode scan', icon: 'scan', group: 'Stock', can: (m) => canSee(m, 'products') || canSee(m, 'warehouse') || canSee(m, 'deliveries'), load: () => import('./screens/Scan') },
  { id: 'transport', label: 'Transport', icon: 'truck', group: 'Stock', can: page('transport'), load: () => import('./areas/Transport') },

  { id: 'sell', label: 'Sell to dealer', icon: 'receipt', group: 'Selling', can: page('sell'), load: () => import('./areas/Sell') },
  { id: 'dealers', label: 'Dealers', icon: 'users', group: 'Selling', can: page('dealers'), load: () => import('./areas/Dealers') },
  { id: 'sales-analytics', label: 'Sales analytics', icon: 'trend', group: 'Selling', can: page('sales-analytics'), load: () => import('./areas/SalesAnalytics') },
  { id: 'deliveries', label: 'Delivery and returns', icon: 'check', group: 'Selling', can: page('deliveries'), load: () => import('./areas/Deliveries') },
  { id: 'courier', label: 'Courier', icon: 'parcel', group: 'Selling', can: page('courier'), load: () => import('./areas/Courier') },
  { id: 'messages', label: 'Messages', icon: 'send', group: 'Selling', can: page('messages'), load: () => import('./areas/Messages') },

  { id: 'cashbook', label: 'Cashbook and dues', icon: 'wallet', group: 'Money', can: page('cashbook'), load: () => import('./areas/Cashbook') },
  { id: 'employees', label: 'Employees and workers', icon: 'badge', group: 'Money', can: page('employees'), load: () => import('./areas/Employees') },
  { id: 'attendance', label: 'Attendance', icon: 'calendar', group: 'Money', can: page('attendance'), load: () => import('./areas/Attendance') },
  { id: 'staff-reports', label: 'Employee reports', icon: 'receipt', group: 'Money', can: page('staff-reports'), load: () => import('./areas/StaffReports') },
  { id: 'expenses', label: 'Expenses', icon: 'receipt', group: 'Money', can: page('expenses'), load: () => import('./screens/Expenses') },
  { id: 'accounts', label: 'Accounts, tax and VAT', icon: 'layers', group: 'Money', can: page('accounts'), load: () => import('./areas/Accounts') },
  { id: 'fixed-assets', label: 'Fixed assets', icon: 'building', group: 'Money', can: page('fixed-assets'), load: () => import('./areas/FixedAssets') },
  { id: 'investors', label: 'Investors', icon: 'pie', group: 'Money', can: page('investors'), load: () => import('./areas/Investors') },
  { id: 'insights', label: 'Business insights', icon: 'target', group: 'Money', can: page('insights'), load: () => import('./areas/Insights') },
  { id: 'reports', label: 'Reports', icon: 'chart', group: 'Money', can: page('reports'), load: () => import('./areas/Reports') },

  { id: 'people', label: 'People', icon: 'users', group: 'Administration', can: (m) => m.isAdmin, load: () => import('./screens/People') },
  { id: 'admins', label: 'Admins', icon: 'shield', group: 'Administration', can: (m) => m.isSuperadmin, load: () => import('./screens/Admins') },
  { id: 'roles', label: 'Roles', icon: 'badge', group: 'Administration', can: (m) => m.isAdmin, load: () => import('./screens/Roles') },
  { id: 'company', label: 'Company', icon: 'building', group: 'Administration', can: (m) => m.isAdmin, load: () => import('./screens/Company') },
  { id: 'account', label: 'My account', icon: 'settings', group: 'You', can: () => true, load: () => import('./screens/Account') },
]

const LAZY = Object.fromEntries(SCREENS.map((s) => [s.id, lazy(s.load)])) as Record<string, LazyExoticComponent<ComponentType>>

function NavList({ items, current }: { items: Screen[]; current: string }) {
  const groups = [...new Set(items.map((s) => s.group))]
  return groups.map((g) => (
    <div className="nav-group" key={g || 'main'}>
      {g && <div className="nav-title">{g}</div>}
      {items.filter((s) => s.group === g).map((s) => (
        <a key={s.id} href={href(s.id)} className={cls('nav-item', current === s.id && 'active')} aria-current={current === s.id ? 'page' : undefined}
          title={s.label} onPointerEnter={() => void s.load()} onFocus={() => void s.load()}>
          <Icon name={s.icon} size={19} className="nav-icon" />
          <span className="nav-label">{s.label}</span>
        </a>
      ))}
    </div>
  ))
}

/** Shown until the company uploads its own logo; sits on a white tile so its colours read on the dark sidebar. */
const LOGO = '/media/starbangla-logo.webp'

export default function Workspace() {
  const { user } = useSession()
  const { data: co } = useGetCompanyQuery(undefined, { skip: !user })
  const company = co?.name || 'Star Bangla Trading'
  const logo = co?.logoUrl || LOGO
  const [logout, { isLoading: leaving }] = useLogoutMutation()
  const [route] = useRoute()
  const side = useSidebar(route ?? '')
  const items = user ? SCREENS.filter((s) => s.can(user)) : []
  const current = items.find((s) => s.id === route) ?? items[0]

  useEffect(() => {
    if (current && route !== current.id) go(current.id)
  }, [current, route])

  if (!user || !current) return null
  const Screen = LAZY[current.id]
  const signOut = () => void logout()

  return (
    <div className={cls('shell ws', side.collapsed && 'side-collapsed', side.open && 'side-open')}>
      <aside className="side" id="ws-side" aria-label="Menu">
        <div className="side-head">
          <a className="brand side-brand" href={href('home')} title={company}>
            <span className="side-logo"><img src={logo} alt={company} decoding="async" /></span>
            <span className="brand-text">
              <b>{company}</b>
              <span>{user.role.name}</span>
            </span>
          </a>
          {/* wide screens: fold to icons · phones: close the drawer */}
          <button type="button" className="side-toggle on-wide" onClick={side.toggleCollapsed}
            aria-label={side.collapsed ? 'Expand the menu' : 'Collapse the menu'} aria-expanded={!side.collapsed} aria-controls="ws-side" title={side.collapsed ? 'Expand' : 'Collapse'}>
            <Icon name="sidebar" size={20} />
          </button>
          <button type="button" className="side-toggle on-phone" onClick={() => side.setOpen(false)} aria-label="Close the menu">
            <Icon name="close" size={20} />
          </button>
        </div>
        <nav aria-label="Sections"><NavList items={items} current={current.id} /></nav>
        <div className="powered" title={`${BRAND} by ${POWERED_BY}`}><BrandMark size={18} /><span><b>{BRAND}</b> · by {POWERED_BY}</span></div>
        <div className="account">
          <div className="account-who" title={`${user.name} · ${user.email || user.phone}`}>
            <b>{user.name}</b>
            <span>{user.email || user.phone}</span>
          </div>
          <button type="button" className="signout" disabled={leaving} onClick={signOut} title="Sign out" aria-label="Sign out">
            <Icon name="logout" size={18} /><span className="signout-label">Sign out</span>
          </button>
        </div>
      </aside>
      <div className="side-backdrop" onClick={() => side.setOpen(false)} aria-hidden="true" />

      <header className="topbar">
        <button type="button" className="menu-btn" onClick={() => side.setOpen(true)} aria-label="Open the menu" aria-expanded={side.open} aria-controls="ws-side">
          <Icon name="menu" size={22} />
        </button>
        <a className="brand" href={href('home')}>
          <span className="side-logo"><img src={logo} alt="" decoding="async" /></span>
          <b>{company}</b>
        </a>
        <span className="topbar-page">{current.label}</span>
      </header>

      <main className="main">
        <ConnectionBanner />
        <div className="page fade" key={current.id}>
          <ErrorBoundary screen>
            <Suspense fallback={<PageLoading />}>
              <Screen />
            </Suspense>
          </ErrorBoundary>
        </div>
      </main>
    </div>
  )
}
