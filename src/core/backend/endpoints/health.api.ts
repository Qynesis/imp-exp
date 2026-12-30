import { api } from '../api'

interface Liveness {
  status: 'ok'
  pid: number
  uptime: number
}

type Indicators = Record<string, { status: 'up' | 'down'; driver?: string; message?: string }>
interface Readiness {
  status: 'ok' | 'error' | 'shutting_down'
  info?: Indicators
  error?: Indicators
  details: Indicators
}

/** Explicit diagnostics only. The connection monitor continues to use /status. */
export const healthApi = api.injectEndpoints({
  endpoints: (b) => ({
    healthLive: b.query<Liveness, void>({
      query: () => 'health/live',
      keepUnusedDataFor: 0,
    }),
    healthReady: b.query<Readiness, void>({
      query: () => 'health/ready',
      keepUnusedDataFor: 0,
    }),
  }),
})

export const { useHealthLiveQuery, useHealthReadyQuery } = healthApi
