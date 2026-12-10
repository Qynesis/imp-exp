/**
 * Imports and exports (LC shipments), with customs.   GET /shipments · GET /shipments/alerts
 */
import { api, listTags } from '../api'
import type { ListParams, Paged, Shipment, ShipmentAlert } from '../business.types'

export const tradeApi = api.injectEndpoints({
  endpoints: (b) => ({
    getShipments: b.query<Paged<Shipment>, ListParams & { direction?: 'import' | 'export'; open?: boolean; next?: string } | void>({
      query: (params) => ({ url: 'shipments', params: params ?? undefined }),
      providesTags: (r) => listTags('Shipment', r?.items),
    }),
    getShipmentAlerts: b.query<ShipmentAlert[], void>({
      query: () => 'shipments/alerts',
      providesTags: [{ type: 'Shipment', id: 'LIST' }],
    }),
  }),
})

export const { useGetShipmentsQuery, useGetShipmentAlertsQuery } = tradeApi
