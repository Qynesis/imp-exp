/**
 * Selling: dealers and dues, bills, collections, deliveries and returns.
 *
 *   GET /dealers · GET /receivables · GET /collections · GET /invoices · GET /deliveries/pending
 *   GET /deliveries/loading-list · GET /deliveries · GET /returns
 */
import { api, listTags } from '../api'
import type {
  Collection, Dealer, DealerListParams, Delivery, Invoice, InvoiceListParams, ListParams, LoadingRow, Paged,
  PendingDelivery, Receivable, SalesReturn,
} from '../business.types'

export const salesApi = api.injectEndpoints({
  endpoints: (b) => ({
    getDealers: b.query<Paged<Dealer>, DealerListParams | void>({
      query: (params) => ({ url: 'dealers', params: params ?? undefined }),
      providesTags: (r) => listTags('Dealer', r?.items),
    }),
    getReceivables: b.query<{ rows: Receivable[]; total: number }, void>({
      query: () => 'receivables',
      providesTags: [{ type: 'Dealer', id: 'LIST' }, { type: 'Collection', id: 'LIST' }],
    }),
    getCollections: b.query<Paged<Collection, { totalAmount: number }>, ListParams & { dealerId?: string } | void>({
      query: (params) => ({ url: 'collections', params: params ?? undefined }),
      providesTags: (r) => listTags('Collection', r?.items),
    }),
    getInvoices: b.query<Paged<Invoice, { totalAmount: number; totalReceived: number }>, InvoiceListParams | void>({
      query: (params) => ({ url: 'invoices', params: params ?? undefined }),
      providesTags: (r) => listTags('Invoice', r?.items),
    }),
    getPendingDeliveries: b.query<Paged<PendingDelivery>, ListParams & { dealerId?: string } | void>({
      query: (params) => ({ url: 'deliveries/pending', params: params ?? undefined }),
      providesTags: [{ type: 'Delivery', id: 'PENDING' }, { type: 'Invoice', id: 'LIST' }],
    }),
    getLoadingList: b.query<LoadingRow[], void>({
      query: () => 'deliveries/loading-list',
      providesTags: [{ type: 'Delivery', id: 'PENDING' }],
    }),
    getDeliveries: b.query<Paged<Delivery>, ListParams & { dealerId?: string; invoiceId?: string } | void>({
      query: (params) => ({ url: 'deliveries', params: params ?? undefined }),
      providesTags: (r) => listTags('Delivery', r?.items),
    }),
    getReturns: b.query<Paged<SalesReturn, { reasons: { reason: string; count: number; credit: number }[] }>, ListParams | void>({
      query: (params) => ({ url: 'returns', params: params ?? undefined }),
      providesTags: (r) => listTags('Return', r?.items),
    }),
  }),
})

export const {
  useGetDealersQuery, useGetReceivablesQuery, useGetCollectionsQuery, useGetInvoicesQuery,
  useGetPendingDeliveriesQuery, useGetLoadingListQuery, useGetDeliveriesQuery, useGetReturnsQuery,
} = salesApi
