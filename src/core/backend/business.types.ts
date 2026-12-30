/**
 * Response shapes of exin-be's business areas (sales, buying, factory, trade, transport, people,
 * money). Taken from exin-be's services: money and quantities are numbers, business days are
 * 'YYYY-MM-DD', moments are ISO timestamps.
 *
 * Fields marked "cost" or "profit" are left out by the server for roles that may not see them –
 * they are optional here for that reason, so screens show "—" when they are missing.
 */
import type { ISODate, Page } from './types'

export type Named = { name: string }
export type Paged<T, Extra = object> = Page<T> & Extra
/** Every list takes these; `q` is a free-text search where the route supports it. */
export interface ListParams {
  page?: number
  size?: number
  q?: string
  from?: ISODate
  to?: ISODate
}

// ------------------------------------------------------------------------------------ dashboard
export interface Dashboard {
  date: ISODate
  sales: { today: number; month: number; bills: number; target: number | null }
  cash: { opening: number; in: number; out: number; closing: number }
  receivable: number
  lowStock: number
  pendingDeliveries: number
  toReceive: number
  overdueToReceive: number
  /** cost */
  stockValue?: number
}

// ------------------------------------------------------------------------------------ sales
export type DealerTerms = 'credit' | 'cod'
export interface Dealer {
  id: string
  name: string
  owner: string
  phone: string
  area: string
  address: string
  opening: number
  terms: DealerTerms
  creditLimit: number
  days: number
  salesId: string | null
  salesPerson?: Named | null
  courier: boolean
  sample: boolean
  /** with ?withDue or ?owing */
  due?: number
  overLimit?: boolean
}
export interface DealerListParams extends ListParams { withDue?: boolean; owing?: boolean; area?: string; salesId?: string }

export interface Receivable {
  dealer?: { id: string; name: string; phone: string; area: string; creditLimit: number }
  due: number
  days: number | null
  overdue: boolean
  statusText: string
  openBills: number
  lastPayment: { amount: number; date: ISODate; label: string } | null
}

export type InvoiceStatus = 'draft' | 'final'
export interface Invoice {
  warehouseId?: string | null
  warehouseSentOn?: ISODate | null
  id: string
  no: string | null
  status: InvoiceStatus
  date: ISODate
  dealerId: string
  dealer: { name: string; area: string }
  soldBy: Named | null
  terms: DealerTerms
  discount: number
  received: number
  method: string
  total: number
  sample: boolean
  finalizedAt: string | null
}
export interface InvoiceListParams extends ListParams { status?: InvoiceStatus; dealerId?: string; pending?: boolean; sample?: boolean }

export interface Collection {
  transactionRef?: string | null
  id: string
  date: ISODate
  dealerId: string
  dealer: Named
  invoice: { no: string | null } | null
  amount: number
  method: string
  collectedBy: Named | null
}

export interface DeliveryLine { productId: string; qty: number; product: { name: string; unit: string } }
export interface Delivery {
  subInvoiceId?: string | null
  siteId?: string | null
  id: string
  no: string
  date: ISODate
  invoiceId: string
  invoice: { no: string | null }
  dealer: Named
  via: 'own' | 'courier' | 'pickup' | 'hired'
  receivedBy: string
  note: string
  cancelled: boolean
  credit: number | null
  lines: DeliveryLine[]
}
export interface PendingDelivery {
  warehouseId?: string
  warehouseSentOn?: ISODate
  id: string
  no: string | null
  date: ISODate
  dealer: { name: string; phone: string; area: string; address: string }
  sample: boolean
  /** partial = some goods already went */
  status: 'pending' | 'partial'
  /** only what is still to go */
  lines: { productId: string; name: string; unit: string; stock: number; toGo: number }[]
}
export interface LoadingRow { productId: string; name: string; unit: string; stock: number; toGo: number; bills: number; short: number }

export interface SalesReturn {
  id: string
  no: string
  date: ISODate
  invoice: { no: string | null }
  dealer: Named
  condition: string
  credit: number
  reason: string
  lines: DeliveryLine[]
}

// ------------------------------------------------------------------------------------ buying
export interface Supplier {
  id: string
  name: string
  contact: string
  phone: string
  address: string
  goods: string
  terms: 'credit' | 'cash' | string
  days: number
  opening: number
  /** with ?withDue */
  purchased?: number
  paid?: number
  due?: number
  pendingBills?: number
}
export interface Purchase {
  id: string
  billNo: string
  date: ISODate
  supplier: Named
  product: { name: string; unit: string }
  qty: number
  pending: boolean
  expected: ISODate | null
  received: number | null
  /** cost */
  rate?: number
  /** cost */
  amount?: number
}
export interface SupplierPayment {
  id: string
  date: ISODate
  supplier: Named
  purchase: { billNo: string } | null
  amount: number
  method: string
  note: string
}

export interface WarehouseSite {
  id: string
  name: string
  label: string
  main: boolean
  items: number
  units: number
  /** cost */
  value?: number
}
export interface SiteStockRow {
  id: string
  code: string
  name: string
  unit: string
  kind: string
  stock: number
  lowAt: number
  bySite: Record<string, number>
  /** cost */
  value?: number
}

// ------------------------------------------------------------------------------------ factory
export interface Factory {
  id: string
  name: string
  contact: string
  phone: string
  makes: string
  archived: boolean
  orders?: number
  openOrders?: number
  pending?: number
  /** cost */
  billed?: number
  paid?: number
  balance?: number
}
export interface FactoryOrder {
  id: string
  no: string
  type: string
  placed: ISODate
  expected: ISODate | null
  qty: number
  factory: { id: string; name: string }
  product: { id: string; name: string; unit: string }
  calc: {
    received: number
    pending: number
    status: 'Ordered' | 'Partly received' | 'Received in full'
    pct: number
    /** cost */
    billed?: number
    paid?: number
    balance?: number
    balanceText?: string
  }
}

// ------------------------------------------------------------------------------------ trade
export interface Shipment {
  id: string
  no: string
  direction: 'import' | 'export'
  party: string
  country: string
  productName: string
  qty: number
  unit: string
  lcNo: string
  status: string | null
  next: string | null
  steps: { key: string; label: string; date: ISODate | null; expected: ISODate | null }[]
  customs: { next: string | null; released: boolean; daysAtPort: number | null; overDays: number; demurrage: number }
  /** cost */
  usd?: number
}
export interface ShipmentAlert { shipmentId: string; no: string; level: 'urgent' | 'warn'; text: string }

// ------------------------------------------------------------------------------------ transport
export interface Vehicle {
  id: string
  name: string
  regNo: string
  type: string
  capacity: string
  ownership: string
  driverName: string
  driver: { id: string; name: string; phone: string } | null
  archived: boolean
  busyWith: { no: string; status: string } | null
}
export type TripStatus = 'planned' | 'on_the_way' | 'done' | 'cancelled'
export interface Trip {
  id: string
  no: string
  date: ISODate
  purpose: string
  status: TripStatus
  vehicle: { name: string; regNo: string } | null
  hireTransporter: string | null
  from: string
  to: string
  dealer: Named | null
  invoice: { no: string | null } | null
  load: string
  cost: number
  hireDue: number
  km: number | null
}
export interface TransportAlerts {
  papers: { vehicle: { id: string; name: string; regNo: string }; paper: string; date: ISODate; state: 'expired' | 'soon'; days: number }[]
  services: { vehicle: { id: string; name: string; regNo: string }; dueDate: ISODate | null; daysLeft: number | null; kmLeft: number | null; state: 'late' | 'soon' }[]
}
export interface Parcel {
  id: string
  date: ISODate
  provider: string
  trackingCode: string
  trackingUrl: string
  status: string
  cod: number
  recipientName: string
  phone: string
  invoice: { no: string | null } | null
  dealer: Named | null
  test: boolean
}
export interface MessageLog {
  id: string
  date: ISODate
  kind: string
  channel: string
  to: string
  name: string | null
  dealer: Named | null
  text: string
  status: string
  error: string | null
  ref: string | null
}

// ------------------------------------------------------------------------------------ people
export interface Employee {
  id: string
  name: string
  phone: string
  jobTitle: string
  department: string
  kind: 'staff' | 'worker'
  payType: 'salary' | 'sales' | 'daily' | 'contract'
  joined: ISODate
  active: boolean
  leftOn: ISODate | null
  /** pay: only with the Employees screen */
  salary?: number
  dailyRate?: number | null
}
export interface EmployeeListParams extends ListParams { active?: boolean; kind?: 'staff' | 'worker' }

export interface WorkDay {
  id: string
  date: ISODate
  employeeId: string
  employee: { name: string }
  status: 'present' | 'half' | 'absent' | 'leave' | string
  inAt: string | null
  outAt: string | null
}
export interface Attendance {
  rows: WorkDay[]
  board: { employee: { id: string; name: string }; status: string | null; inAt: string | null; outAt: string | null; late: boolean; away: boolean }[] | null
}
export interface LeaveRequest {
  id: string
  number?: string
  employeeId: string
  employeeName: string
  kind?: string
  fromDate: ISODate
  toDate: ISODate
  half: boolean
  days: number
  reason?: string
  status: 'pending' | 'approved' | 'declined' | 'cancelled'
}
export interface WorkReport {
  id: string
  number: string
  employeeId: string
  kind: string
  fromDate: ISODate
  toDate: ISODate
  title: string
  status: 'submitted' | 'reviewed' | 'approved' | 'changes' | 'withdrawn'
  submittedAt: string
  _count: { replies: number }
}

// ------------------------------------------------------------------------------------ money
export interface CashEntry {
  date: ISODate
  at: string
  details: string
  head: string
  in: number
  out: number
  method: string
  account: string
  balance?: number
}
export interface CashDay { date: ISODate; opening: number; in: number; out: number; closing: number; entries: CashEntry[] }
export interface CashAccounts { date: ISODate; accounts: { account: string; opening: number; in: number; out: number; balance: number }[]; total: number }

export interface TaxRate { id: string; name: string; kind: string; rate: number; appliesTo: string; active: boolean; note: string }
export interface TaxSetup { settings: Record<string, unknown> | null; rates: TaxRate[] }
export interface VatReport { from: ISODate; to: ISODate; output: number; input: number; advanceTax: number; paid: number; balance: number }
export interface TaxPayment { id: string; date: ISODate; kind: string; period: string; amount: number; method: string; ref: string }

export interface FixedAsset {
  id: string
  no: string
  name: string
  category: string
  location: string
  date: ISODate
  cost: number
  method: 'straight' | 'declining' | 'none'
  status: 'active' | 'disposed'
  calc: { accumulated: number; nbv: number; monthly: number; months: number; lastMonth: string | null; fullyDepreciated: boolean; gain: number | null }
}
export interface AssetSummary { count: number; active: number; cost: number; accumulated: number; nbv: number; monthly: number }

export interface InvestorRow {
  investor: { id: string; name: string; phone: string; status: 'active' | 'exited'; joined: ISODate }
  capital: number
  ownership: number
  shared: number
  taken: number
  available: number
  lastDate: ISODate | null
}
export interface Investors {
  rows: InvestorRow[]
  totalCapital: number
  /** profit */
  profit?: number
  distributed?: number
  pool?: number
}

export interface Pnl {
  month: string
  sales: number
  invoices: number
  cogs: number
  exportSales: number
  exportCost: number
  gross: number
  expenses: { label: string; amount: number }[]
  expensesTotal: number
  assetGain: number
  net: number
}
export interface SalesReport {
  series: { key: string; amount: number; bills: number; profit?: number }[]
  total: number
  byDealer: { id: string; name: string; amount: number }[]
  byItem: { id: string; name: string; qty: number; amount: number; profit?: number }[]
  byPerson: { id: string | null; name: string | null; amount: number }[]
}
export interface Payables {
  suppliers: { id: string; name: string; due: number }[]
  factories: { id: string; name: string; due: number }[]
  total: number
}

// ------------------------------------------------------------------------------------ my work
export interface MyWork {
  employee: Employee & { history?: unknown[] }
  today: WorkDay | null
  month: { days: WorkDay[]; sales: number; bills: number; target: number | null }
  leave: LeaveRequest[]
  advances: { id: string; date: ISODate; amount: number }[]
  reports: WorkReport[]
}

export type { Page }
