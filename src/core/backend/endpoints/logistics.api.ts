/**
 * Transport, courier parcels and messages.
 *
 *   GET /vehicles · GET /trips · GET /transport/alerts · GET /parcels · GET /messages
 */
import { api, listTags } from '../api'
import type { ListParams, MessageLog, Paged, Parcel, TransportAlerts, Trip, Vehicle } from '../business.types'

export const logisticsApi = api.injectEndpoints({
  endpoints: (b) => ({
    getVehicles: b.query<Paged<Vehicle>, ListParams & { archived?: boolean } | void>({
      query: (params) => ({ url: 'vehicles', params: params ?? undefined }),
      providesTags: (r) => listTags('Vehicle', r?.items),
    }),
    getTrips: b.query<Paged<Trip>, ListParams & { status?: string; vehicleId?: string } | void>({
      query: (params) => ({ url: 'trips', params: params ?? undefined }),
      providesTags: (r) => listTags('Trip', r?.items),
    }),
    getTransportAlerts: b.query<TransportAlerts, void>({
      query: () => 'transport/alerts',
      providesTags: [{ type: 'Vehicle', id: 'LIST' }],
    }),
    getParcels: b.query<Paged<Parcel, { byStatus: { status: string; count: number; cod: number }[] }>, ListParams & { status?: string } | void>({
      query: (params) => ({ url: 'parcels', params: params ?? undefined }),
      providesTags: (r) => listTags('Parcel', r?.items),
    }),
    getMessages: b.query<Paged<MessageLog>, ListParams | void>({
      query: (params) => ({ url: 'messages', params: params ?? undefined }),
      providesTags: (r) => listTags('Message', r?.items),
    }),
  }),
})

export const { useGetVehiclesQuery, useGetTripsQuery, useGetTransportAlertsQuery, useGetParcelsQuery, useGetMessagesQuery } = logisticsApi
