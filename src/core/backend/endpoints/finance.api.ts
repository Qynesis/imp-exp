/**
 * Money: dashboard, cashbook, tax and VAT, fixed assets, investors and reports.
 *
 *   GET /dashboard · GET /cashbook · GET /cashbook/accounts · GET /cashbook/entries · GET /tax
 *   GET /tax/vat-report · GET /tax/payments · GET /fixed-assets · GET /investors
 *   GET /reports/pnl · GET /reports/sales · GET /reports/payables
 */
import { api, listTags } from '../api'
import type {
  AssetSummary, CashAccounts, CashDay, CashEntry, Dashboard, FixedAsset, Investors, ListParams, Paged, Payables, Pnl,
  SalesReport, TaxPayment, TaxSetup, VatReport,
} from '../business.types'
import type { ISODate } from '../types'

/** Any money change can move these, so they share one tag. */
const MONEY = [{ type: 'Cash' as const, id: 'LIST' }, { type: 'Dashboard' as const, id: 'ALL' }]

export const financeApi = api.injectEndpoints({
  endpoints: (b) => ({
    getDashboard: b.query<Dashboard, void>({
      query: () => 'dashboard',
      providesTags: MONEY,
    }),
    getCashDay: b.query<CashDay, { date?: ISODate } | void>({
      query: (params) => ({ url: 'cashbook', params: params ?? undefined }),
      providesTags: MONEY,
    }),
    getCashAccounts: b.query<CashAccounts, { date?: ISODate } | void>({
      query: (params) => ({ url: 'cashbook/accounts', params: params ?? undefined }),
      providesTags: MONEY,
    }),
    getCashEntries: b.query<Paged<CashEntry, { totals: { in: number; out: number }; byHead: { head: string; in: number; out: number }[] }>, ListParams & { head?: string; account?: string } | void>({
      query: (params) => ({ url: 'cashbook/entries', params: params ?? undefined }),
      providesTags: MONEY,
    }),
    getTax: b.query<TaxSetup, void>({
      query: () => 'tax',
      providesTags: [{ type: 'Tax', id: 'LIST' }],
    }),
    getVatReport: b.query<VatReport, { from: ISODate; to: ISODate }>({
      query: (params) => ({ url: 'tax/vat-report', params }),
      providesTags: [{ type: 'Tax', id: 'LIST' }],
    }),
    getTaxPayments: b.query<Paged<TaxPayment>, ListParams | void>({
      query: (params) => ({ url: 'tax/payments', params: params ?? undefined }),
      providesTags: [{ type: 'Tax', id: 'LIST' }],
    }),
    getFixedAssets: b.query<Paged<FixedAsset, { summary: AssetSummary }>, ListParams & { status?: 'active' | 'disposed' } | void>({
      query: (params) => ({ url: 'fixed-assets', params: params ?? undefined }),
      providesTags: (r) => listTags('Asset', r?.items),
    }),
    getInvestors: b.query<Investors, void>({
      query: () => 'investors',
      providesTags: [{ type: 'Investor', id: 'LIST' }],
    }),
    /** Needs "see profit". */
    getPnl: b.query<Pnl, { month: string }>({
      query: (params) => ({ url: 'reports/pnl', params }),
      providesTags: [{ type: 'Report', id: 'LIST' }],
    }),
    getSalesReport: b.query<SalesReport, { from: ISODate; to: ISODate; grain: 'day' | 'month' }>({
      query: (params) => ({ url: 'reports/sales', params }),
      providesTags: [{ type: 'Report', id: 'LIST' }],
    }),
    getPayables: b.query<Payables, void>({
      query: () => 'reports/payables',
      providesTags: [{ type: 'Report', id: 'LIST' }],
    }),
  }),
})

export const {
  useGetDashboardQuery, useGetCashDayQuery, useGetCashAccountsQuery, useGetCashEntriesQuery, useGetTaxQuery,
  useGetVatReportQuery, useGetTaxPaymentsQuery, useGetFixedAssetsQuery, useGetInvestorsQuery, useGetPnlQuery,
  useGetSalesReportQuery, useGetPayablesQuery,
} = financeApi
