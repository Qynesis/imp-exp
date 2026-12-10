/**
 * Factories and the orders placed with them.   GET /factories · GET /factory-orders
 */
import { api, listTags } from '../api'
import type { Factory, FactoryOrder, ListParams, Paged } from '../business.types'

export const factoryApi = api.injectEndpoints({
  endpoints: (b) => ({
    getFactories: b.query<Paged<Factory>, ListParams & { withTotals?: boolean; archived?: boolean } | void>({
      query: (params) => ({ url: 'factories', params: params ?? undefined }),
      providesTags: (r) => listTags('Factory', r?.items),
    }),
    getFactoryOrders: b.query<Paged<FactoryOrder>, ListParams & { factoryId?: string; open?: boolean } | void>({
      query: (params) => ({ url: 'factory-orders', params: params ?? undefined }),
      providesTags: (r) => listTags('FactoryOrder', r?.items),
    }),
  }),
})

export const { useGetFactoriesQuery, useGetFactoryOrdersQuery } = factoryApi
