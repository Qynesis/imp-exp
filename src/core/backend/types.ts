/**
 * What the exin-be API sends and accepts. Mirrors the server's DTOs (src/modules/<area>/dto) and
 * its response shapes. Money and quantities arrive as numbers, business days as 'YYYY-MM-DD',
 * moments as ISO timestamps.
 */

export type ISODate = string
export type ISODateTime = string
export type UUID = string

// ------------------------------------------------------------------------------------------ common

export interface Page<T> {
  items: T[]
  page: number
  size: number
  total: number
  pages: number
}

export interface PageParams {
  page?: number
  size?: number
  q?: string
}

export interface Ok {
  ok: true
}

/** Every error body: `{ error, requestId }`, plus `issues` for validation errors. */
export interface ApiErrorBody {
  error: string
  /** Stable reason, e.g. VALIDATION_FAILED, DUPLICATE, IN_PROGRESS, TX_TIMEOUT (server error-codes.ts). */
  code?: string
  /** The server says sending the same request again (same Idempotency-Key) is safe and may work. */
  retryable?: boolean
  requestId?: string
  issues?: { path: string; message: string }[]
  /** VALIDATION_FAILED: the first field at fault. */
  field?: string
  /** DUPLICATE: the fields whose value is taken, e.g. ['email']. */
  fields?: string[]
  /** A broken database rule (for support; never shown as is). */
  constraint?: string
}

// ------------------------------------------------------------------------------------------ access

export type AccessLevel = 'none' | 'view' | 'edit'
export type PageId =
  | 'dashboard' | 'factory-orders' | 'suppliers' | 'imports' | 'trade' | 'customs' | 'products' | 'raw-materials'
  | 'warehouse' | 'transport' | 'courier' | 'deliveries' | 'messages' | 'sell' | 'dealers' | 'sales-analytics'
  | 'insights' | 'cashbook' | 'employees' | 'attendance' | 'staff-reports' | 'expenses' | 'accounts'
  | 'fixed-assets' | 'investors' | 'reports' | 'settings' | 'my-work'
export type RolePageId = Exclude<PageId, 'settings' | 'my-work'>
export type Permissions = Partial<Record<RolePageId, AccessLevel>>
export interface See {
  cost?: boolean
  profit?: boolean
}

// ------------------------------------------------------------------------------------------ auth

export interface RoleRef {
  id: UUID
  key: string
  name: string
}

/** GET /api/me – who is signed in, and every screen's access level (menus follow this). */
export interface Me {
  id: UUID
  name: string
  email: string | null
  phone: string | null
  employeeId: UUID | null
  lastLoginAt: ISODateTime | null
  role: RoleRef
  isSuperadmin: boolean
  isAdmin: boolean
  see: { cost: boolean; profit: boolean }
  access: Record<PageId, AccessLevel>
  /** May change / remove saved records (payments, expenses, returns…): the Superadmin, or an admin granted it. Older servers: missing. */
  records?: { edit: boolean; delete: boolean }
  /** 'records.edit' | 'records.delete' this person holds */
  grants?: RecordGrant[]
}

export type RecordGrant = 'subInvoices.approve' | 'records.edit' | 'records.delete'

export interface LoginBody {
  /** Email or phone number, typed any way. */
  login: string
  password: string
}
export interface LoginResult {
  token: string
  user: Me
}
export interface ChangeOwnPasswordBody {
  current: string
  next: string
}
export interface UpdateOwnProfileBody {
  name?: string
  email?: string | null
  phone?: string | null
  /** The Superadmin's own link to an employee, so they get My work; null unlinks. */
  employeeId?: string | null
}

/** Forgot password, step 1: email or phone, as on the sign-in screen. */
export interface ForgotPasswordBody {
  login: string
}
export interface ForgotPasswordResult {
  ok: true
  /** The same answer whether or not the account exists – show it as it is. */
  message: string
  expiresInMinutes: number
}
/** Step 2 (optional): check the 6-digit code before asking for the new password. */
export interface VerifyResetCodeBody {
  login: string
  code: string
}
/** Step 3: the new password, with the code. Ends every session of the account. */
export interface ResetPasswordBody {
  login: string
  code: string
  password: string
}
export interface ResetPasswordResult {
  ok: true
  message: string
}

// ------------------------------------------------------------------------------------------ users and roles

export type AccountStatus = 'active' | 'on_hold'

export interface User {
  id: UUID
  name: string
  email: string | null
  phone: string | null
  status: AccountStatus
  holdReason: string | null
  heldAt: ISODateTime | null
  heldBy: UUID | null
  lockedUntil: ISODateTime | null
  lastLoginAt: ISODateTime | null
  passwordChangedAt: ISODateTime
  employeeId: UUID | null
  createdBy: UUID | null
  createdAt: ISODateTime
  role: RoleRef
  /** Admins only: the record rights the Superadmin gave (older servers: missing) */
  grants?: RecordGrant[]
}

export interface UserListParams extends PageParams {
  status?: AccountStatus
  roleId?: UUID
}
export interface CreateUserBody {
  name: string
  email?: string
  phone?: string
  password: string
  roleId: UUID
  employeeId?: UUID
}
export type CreateAdminBody = Omit<CreateUserBody, 'roleId' | 'employeeId'>
export interface UpdateUserBody {
  name?: string
  email?: string | null
  phone?: string | null
  roleId?: UUID
  employeeId?: UUID | null
}

export interface Role {
  id: UUID
  key: string
  name: string
  system: boolean
  perms: Permissions
  see: See
  users: number
}
export interface RolePage {
  id: RolePageId
  label: string
}
export interface RoleBody {
  name: string
  perms?: Permissions
  see?: See
}

// ------------------------------------------------------------------------------------------ company

export type BusinessType = 'general' | 'garments' | 'food' | 'machinery' | 'electronics' | 'toys' | 'medical'
export interface Company {
  name: string
  tagline: string
  phone: string
  address: string
  invoicePrefix: string
  invoiceNote: string
  logoUrl: string
  businessTypes: BusinessType[]
  booksVersion: number
  updatedAt: ISODateTime
}
export type UpdateCompanyBody = Partial<Pick<Company, 'name' | 'tagline' | 'phone' | 'address' | 'invoicePrefix' | 'invoiceNote' | 'businessTypes'>>

// ------------------------------------------------------------------------------------------ files

export type UploadType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'application/pdf'
export interface UploadBody {
  name: string
  type: UploadType
  /** base64, with or without a data: prefix */
  data: string
}
export interface StoredFile {
  id: string
  name: string
  type: string
  size: number
}
export interface FileLink {
  /** A 5-minute link straight from storage, or null (then use `fallback` with the session token). */
  url: string | null
  expiresInSeconds: number
  fallback: string
}
export type AttachTarget =
  | 'collection' | 'supplierPayment' | 'factoryPayment' | 'expense' | 'advance' | 'investorTxn' | 'transfer' | 'taxPayment' | 'expenseEntry'
export interface AttachBody {
  target: AttachTarget
  id: UUID
  file: string
}

// ------------------------------------------------------------------------------------------ products

export type ProductKind = 'finished' | 'raw' | 'packaging' | 'gift'
export type ProductSource = 'supplier' | 'import' | 'factory' | 'workshop'
export interface Product {
  id: UUID
  code: string
  name: string
  categoryId: UUID | null
  kind: ProductKind
  unit: string
  pack: string
  /** Missing for roles without "see costs". */
  cost?: number
  price: number
  stock: number
  lowAt: number
  sources: ProductSource[]
  archived: boolean
  barcode: string | null
  perCarton: number | null
  custom: Record<string, string | number | boolean | null>
  createdAt: ISODateTime
  updatedAt: ISODateTime
}
export interface ProductListParams extends PageParams {
  kind?: ProductKind
  categoryId?: UUID
  archived?: boolean
  lowStock?: boolean
}
export interface ProductBody {
  code?: string
  name: string
  categoryId?: UUID | null
  kind?: ProductKind
  unit: string
  pack?: string
  cost?: number
  price?: number
  lowAt?: number
  sources?: ProductSource[]
  barcode?: string | null
  perCarton?: number | null
  custom?: Product['custom']
}
export interface StockMove {
  id: UUID
  productId: UUID
  date: ISODate
  qty: number
  kind: string
  unitCost?: number | null
  refType: string
  refId: UUID
  refNo: string
  createdAt: ISODateTime
  createdBy: UUID | null
}
export interface AdjustStockBody {
  productId: UUID
  /** + adds, − takes off */
  qty: number
  reason: string
  note?: string
  date: ISODate
}
export interface AdjustStockResult {
  productId: UUID
  stock: number
  warning: string | null
}
export interface Category {
  id: UUID
  name: string
  parentId: UUID | null
}

// ------------------------------------------------------------------------------------------ barcodes

export type ScanMode = 'lookup' | 'factory_receive' | 'purchase_receive' | 'delivery' | 'return_in' | 'stock_count'
export interface ScanBody {
  mode: ScanMode
  /** Exactly what the scanner typed: "2000000000015" or a carton "SOAP-1*24". */
  text: string
  /** The document being counted against: SB-1042, DL-58, FO-12 or a supplier bill id. */
  ref?: string
  /** What this desk already counted in this session, per product id. */
  counted?: Record<UUID, number>
  siteId?: UUID
}
export interface ScanResult {
  ok: boolean
  message: string
  product: { id: UUID; name: string; code: string; unit: string; barcode: string } | null
  qty: number
  carton: boolean
  /** How many more may still be counted against the document after this scan. */
  left: number | null
  document?: { kind: 'invoice' | 'delivery' | 'factoryOrder'; id: UUID; no: string }
}
export interface ScanLogEntry {
  id: UUID
  at: ISODateTime
  userId: UUID | null
  mode: ScanMode
  ref: string
  text: string
  productId: UUID | null
  qty: number
  carton: boolean
  ok: boolean
  message: string
  siteId: UUID | null
}
export interface LabelsBody {
  productIds: UUID[]
  kind?: 'unit' | 'carton'
}
export type Label =
  | { productId: UUID; name: string; ok: true; text: string; caption: string; price?: number }
  | { productId: UUID; name: string; ok: false; message: string }

// ------------------------------------------------------------------------------------------ expenses

export type ExpenseFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'variable'
export interface DateRange {
  from?: ISODate
  to?: ISODate
}
export interface Expense {
  id: UUID
  date: ISODate
  head: string
  details: string
  amount: number
  method: string
  attachments: StoredFile[] | null
  createdAt: ISODateTime
}
export interface ExpenseListParams extends DateRange {
  page?: number
  size?: number
  head?: string
}
export interface ExpenseBody {
  date: ISODate
  head: string
  details?: string
  amount: number
  method: string
  /** File ids from POST /api/files. */
  attachments?: string[]
}
export interface ExpenseOverview {
  from: ISODate
  to: ISODate
  heads: { head: string; oneTime: number; regular: number; count: number; total: number }[]
  total: number
  regularDue: number
  regularAdvance: number
}
export interface Charge {
  date: ISODate
  period: string
  label: string
  amount: number
  source: 'auto' | 'bill'
  entryId?: UUID
}
export type BalanceStatus = 'due' | 'advance' | 'settled'
export interface ExpenseAccount {
  id: UUID
  name: string
  head: string
  party: string
  phone: string
  frequency: ExpenseFrequency
  amount: number
  start: ISODate
  end: ISODate | null
  note: string
  active: boolean
}
export interface ExpenseAccountRow extends ExpenseAccount {
  charged: number
  paid: number
  adjusted: number
  /** > 0 due (বকেয়া), < 0 paid ahead (অগ্রিম) */
  balance: number
  status: BalanceStatus
  current: Charge | null
}
export interface ExpenseAccountList {
  accounts: ExpenseAccountRow[]
  totals: { due: number; advance: number }
}
export type ExpenseEntryKind = 'bill' | 'payment' | 'adjustment'
export interface ExpenseEntry {
  id: UUID
  accountId: UUID
  date: ISODate
  kind: ExpenseEntryKind
  period: string | null
  amount: number
  method: string
  note: string
  attachments?: StoredFile[] | null
  createdAt: ISODateTime
}
export interface ExpenseStatement {
  account: ExpenseAccount
  charges: Charge[]
  charged: number
  paid: number
  adjusted: number
  balance: number
  status: BalanceStatus
  current: Charge | null
  lastPaymentId: UUID | null
  entries: ExpenseEntry[]
}
export interface ExpenseHeadSummary {
  head: string
  from: ISODate
  to: ISODate
  oneTime: Expense[]
  regular: {
    account: Pick<ExpenseAccount, 'id' | 'name' | 'party' | 'frequency' | 'amount' | 'active'>
    charges: Charge[]
    payments: ExpenseEntry[]
    adjustments: ExpenseEntry[]
    balance: number
    status: BalanceStatus
  }[]
  totals: { oneTime: number; regularCharged: number; regularPaid: number; cost: number; due: number; advance: number }
}
export interface ExpenseAccountBody {
  name: string
  head: string
  party?: string
  phone?: string
  frequency: ExpenseFrequency
  amount?: number
  start: ISODate
  end?: ISODate | null
  note?: string
  active?: boolean
}
export interface ExpenseEntryBody {
  accountId: UUID
  date: ISODate
  kind: ExpenseEntryKind
  /** Bills only: '2026-11', '2026' or a date. */
  period?: string
  amount: number
  method?: string
  note?: string
  attachments?: string[]
}

// ------------------------------------------------------------------------------------------ email

export type EmailStatus = 'queued' | 'sending' | 'sent' | 'failed'
export interface EmailLogEntry {
  id: UUID
  to: string
  toName: string
  template: string
  subject: string
  status: EmailStatus
  attempts: number
  nextAttemptAt: ISODateTime
  lastError: string | null
  providerMessageId: string | null
  sentAt: ISODateTime | null
  createdBy: UUID | null
  createdAt: ISODateTime
}
export interface EmailListParams extends PageParams {
  status?: EmailStatus
  to?: string
  template?: string
}
export interface TestEmailResult {
  id: UUID
  to: string
  subject: string
  status: EmailStatus
  attempts: number
  lastError: string | null
  sentAt: ISODateTime | null
  driver: 'log' | 'file' | 'smtp'
}

// ------------------------------------------------------------------------------------------ health

export interface Status {
  ok: boolean
  time: ISODateTime
}
