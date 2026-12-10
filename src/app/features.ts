/**
 * Every screen of the app, in menu order. Adding a feature means: make a folder under src/features
 * whose index.tsx default-exports the screen, then add one entry here (and its PageId in
 * shared/domain/types.ts and permissions.ts so roles can be given access to it).
 *
 * Each screen is its own chunk: it is downloaded the first time it is opened, or earlier while the
 * browser is idle.
 */
import type { ComponentType } from 'react'
import type { PageId } from '@shared/domain'
import type { IconName } from '@/ui'

export interface FeatureRouteProps {
  /** Path segments after the feature id, e.g. ['FO-1042'] for #/factory-orders/FO-1042. */
  params: string[]
}

export type NavGroup = 'Buying' | 'Stock' | 'Selling' | 'Money' | 'Administration' | 'You'

/** Screens that are not a role page: who opens them is fixed (`access`), not set per role. */
export type AppScreenId = 'people' | 'admins' | 'roles' | 'account' | 'corrections'
export type ScreenId = PageId | AppScreenId

export interface FeatureDef {
  id: ScreenId
  /** For screens outside the role pages: admins (Settings: edit), the Superadmin only, or anyone signed in. */
  access?: 'admin' | 'superadmin' | 'anyone' | 'records'
  label: string
  /** Shown beside the label in the menu. */
  icon: IconName
  group?: NavGroup
  /** Shown in the phone tab bar when the role can open it. */
  tab?: { label: string }
  /** Opening a sub-page slides in from the side instead of fading. */
  hasDetail?: boolean
  load: () => Promise<{ default: ComponentType<FeatureRouteProps> }>
}

export const FEATURES: FeatureDef[] = [
  { id: 'dashboard', icon: 'home', label: 'Dashboard', tab: { label: 'Home' }, load: () => import('@/features/dashboard') },
  // every person with a login linked to an employee: their own profile, read-only
  { id: 'my-work', icon: 'badge', label: 'My work', tab: { label: 'Me' }, load: () => import('@/features/my-work') },
  { id: 'factory-orders', icon: 'factory', label: 'Factory orders', group: 'Buying', tab: { label: 'Orders' }, hasDetail: true, load: () => import('@/features/factory-orders') },
  { id: 'suppliers', icon: 'store', label: 'Suppliers', group: 'Buying', tab: { label: 'Suppliers' }, load: () => import('@/features/suppliers') },
  { id: 'imports', icon: 'ship', label: 'Shipments (LC)', group: 'Buying', tab: { label: 'Shipments' }, load: () => import('@/features/shipments') },
  { id: 'trade', icon: 'route', label: 'Import and export', group: 'Buying', tab: { label: 'Trade' }, hasDetail: true, load: () => import('@/features/trade') },
  { id: 'customs', icon: 'shield', label: 'Customs clearance', group: 'Buying', tab: { label: 'Customs' }, load: () => import('@/features/customs') },
  { id: 'products', icon: 'box', label: 'Products and stock', group: 'Stock', tab: { label: 'Stock' }, load: () => import('@/features/products') },
  { id: 'raw-materials', icon: 'layers', label: 'Raw materials', group: 'Stock', load: () => import('@/features/raw-materials') },
  { id: 'warehouse', icon: 'building', label: 'Warehouse', group: 'Stock', load: () => import('@/features/warehouse') },
  { id: 'transport', icon: 'truck', label: 'Transport', group: 'Stock', load: () => import('@/features/transport') },
  { id: 'sell', icon: 'receipt', label: 'Sell to dealer', group: 'Selling', tab: { label: 'Sell' }, hasDetail: true, load: () => import('@/features/sales') },
  { id: 'dealers', icon: 'users', label: 'Dealers', group: 'Selling', tab: { label: 'Dealers' }, load: () => import('@/features/dealers') },
  { id: 'sales-analytics', icon: 'trend', label: 'Sales analytics', group: 'Selling', load: () => import('@/features/sales-analytics') },
  { id: 'deliveries', icon: 'check', label: 'Delivery and returns', group: 'Selling', load: () => import('@/features/deliveries') },
  { id: 'courier', icon: 'parcel', label: 'Courier', group: 'Selling', load: () => import('@/features/courier') },
  { id: 'messages', icon: 'send', label: 'Messages', group: 'Selling', load: () => import('@/features/messages') },
  { id: 'cashbook', icon: 'wallet', label: 'Cashbook and dues', group: 'Money', tab: { label: 'Cash' }, load: () => import('@/features/cashbook') },
  { id: 'employees', icon: 'badge', label: 'Employees and workers', group: 'Money', load: () => import('@/features/employees') },
  { id: 'attendance', icon: 'calendar', label: 'Attendance', group: 'Money', load: () => import('@/features/attendance') },
  { id: 'staff-reports', icon: 'receipt', label: 'Employee reports', group: 'Money', load: () => import('@/features/staff-reports') },
  { id: 'expenses', icon: 'receipt', label: 'Expenses', group: 'Money', load: () => import('@/features/expenses') },
  { id: 'accounts', icon: 'layers', label: 'Accounts, tax and VAT', group: 'Money', load: () => import('@/features/accounts') },
  { id: 'fixed-assets', icon: 'building', label: 'Fixed assets', group: 'Money', load: () => import('@/features/fixed-assets') },
  { id: 'investors', icon: 'pie', label: 'Investors', group: 'Money', load: () => import('@/features/investors') },
  { id: 'insights', icon: 'target', label: 'Business insights', group: 'Money', load: () => import('@/features/insights') },
  { id: 'reports', icon: 'chart', label: 'Reports', group: 'Money', load: () => import('@/features/reports') },
  // administration: admins see it all; only the Superadmin sees Admins (the server enforces the same)
  { id: 'people', icon: 'users', label: 'People', group: 'Administration', access: 'admin', load: () => import('@/features/people') },
  { id: 'admins', icon: 'shield', label: 'Admins', group: 'Administration', access: 'superadmin', load: () => import('@/features/admins') },
  { id: 'roles', icon: 'badge', label: 'Roles', group: 'Administration', access: 'admin', load: () => import('@/features/roles') },
  { id: 'corrections', icon: 'edit', label: 'Correct records', group: 'Administration', access: 'records', load: () => import('@/features/corrections') },
  { id: 'settings', icon: 'building', label: 'Company', group: 'Administration', load: () => import('@/features/settings') },
  { id: 'account', icon: 'settings', label: 'My account', group: 'You', access: 'anyone', load: () => import('@/features/account') },
]

/** Which screens get a phone tab first, when the role can open them. Four tabs plus "More". */
export const TAB_PRIORITY: PageId[] = ['dashboard', 'my-work', 'factory-orders', 'sell', 'cashbook', 'products', 'dealers', 'suppliers', 'imports', 'customs']
export const TAB_COUNT = 4

export const featureById = (id: string): FeatureDef | undefined => FEATURES.find((f) => f.id === id)
