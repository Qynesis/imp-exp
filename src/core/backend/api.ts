/**
 * The one RTK Query API. It starts empty; each area adds its endpoints in its own file under
 * endpoints/ with `api.injectEndpoints`, so a screen only pulls in the API code it uses.
 *
 * Cache rules (tags): a query `provides` tags, a mutation `invalidates` them, and RTK Query
 * refetches exactly the affected queries – e.g. holding a user refreshes that user and the user
 * lists, nothing else. `{ type, id: 'LIST' }` stands for "every list of this type".
 */
import { createApi } from '@reduxjs/toolkit/query/react'
import { baseQuery } from './baseQuery'
import { CACHE_SECONDS } from './config'

export const TAGS = [
  'Me', 'User', 'Admin', 'Role', 'Company',
  'Product', 'StockMove', 'Category', 'Scan',
  'Expense', 'ExpenseAccount', 'ExpenseOverview',
  'Email', 'File',
  // business areas
  'Dashboard', 'Dealer', 'Invoice', 'Collection', 'Delivery', 'Return',
  'Supplier', 'Purchase', 'SupplierPayment', 'Warehouse',
  'Factory', 'FactoryOrder', 'Shipment',
  'Vehicle', 'Trip', 'Parcel', 'Message',
  'Employee', 'Attendance', 'Leave', 'WorkReport',
  'Cash', 'Tax', 'Asset', 'Investor', 'Report', 'Field', 'AccountHead', 'Notice',
] as const
export type Tag = (typeof TAGS)[number]

export const api = createApi({
  reducerPath: 'api',
  baseQuery,
  tagTypes: TAGS,
  keepUnusedDataFor: CACHE_SECONDS,
  // the network came back: refresh what is on screen
  refetchOnReconnect: true,
  // switching back to the tab refreshes only data older than 30 s (no request storms)
  refetchOnFocus: false,
  refetchOnMountOrArgChange: 30,
  endpoints: () => ({}),
})

/** Tags for a paged or plain list: one per row, plus the LIST tag. */
export function listTags<T extends Tag>(type: T, rows: readonly { id: string }[] | undefined) {
  return [...(rows ?? []).map(({ id }) => ({ type, id })), { type, id: 'LIST' as const }]
}
