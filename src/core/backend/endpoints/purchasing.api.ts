/**
 * Buying and stock places: suppliers, supplier bills and payments, warehouses.
 *
 *   GET /suppliers · GET /purchases · GET /warehouse/to-receive · GET /supplier-payments
 *   GET /warehouses · GET /warehouse/stock
 */
import { api, listTags } from '../api'
import type { ListParams, Paged, Purchase, SiteStockRow, Supplier, SupplierPayment, WarehouseSite } from '../business.types'

export const purchasingApi = api.injectEndpoints({
  endpoints: (b) => ({
    getSuppliers: b.query<Paged<Supplier>, ListParams & { withDue?: boolean } | void>({
      query: (params) => ({ url: 'suppliers', params: params ?? undefined }),
      providesTags: (r) => listTags('Supplier', r?.items),
    }),
    /** Supplier bills; `pending: true` = goods not received yet. */
    getPurchases: b.query<Paged<Purchase>, ListParams & { supplierId?: string; pending?: boolean } | void>({
      query: (params) => ({ url: 'purchases', params: { pending: false, ...(params ?? {}) } }),
      providesTags: (r) => listTags('Purchase', r?.items),
    }),
    getToReceive: b.query<Paged<Purchase>, ListParams | void>({
      query: (params) => ({ url: 'warehouse/to-receive', params: params ?? undefined }),
      providesTags: (r) => listTags('Purchase', r?.items),
    }),
    getSupplierPayments: b.query<Paged<SupplierPayment, { totalAmount: number }>, ListParams & { supplierId?: string } | void>({
      query: (params) => ({ url: 'supplier-payments', params: params ?? undefined }),
      providesTags: (r) => listTags('SupplierPayment', r?.items),
    }),
    getWarehouses: b.query<WarehouseSite[], void>({
      query: () => 'warehouses',
      providesTags: (r) => listTags('Warehouse', r),
    }),
    getSiteStock: b.query<Paged<SiteStockRow, { sites: { id: string; label: string; main: boolean }[] }>, ListParams & { siteId?: string } | void>({
      query: (params) => ({ url: 'warehouse/stock', params: params ?? undefined }),
      providesTags: [{ type: 'Warehouse', id: 'STOCK' }, { type: 'Product', id: 'LIST' }],
    }),
  }),
})

export const {
  useGetSuppliersQuery, useGetPurchasesQuery, useGetToReceiveQuery, useGetSupplierPaymentsQuery,
  useGetWarehousesQuery, useGetSiteStockQuery,
} = purchasingApi
