/**
 * How the app's link to the server is doing, for the connection banner and for screens that want
 * to say "saved when you are back online".
 *
 *   online      the device has a network
 *   server      'ok'        answering normally
 *               'resting'   the circuit breaker is open: requests pause until `retryAt`
 *               'probing'   the pause is over and one request is checking whether it is back
 *
 * Fed by the browser's online/offline events and by the circuit breaker (see store.ts); screens
 * only read it.
 */
import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import type { BreakerSnapshot } from '../resilience/circuitBreaker'

export type ServerHealth = 'ok' | 'resting' | 'probing'

export interface ConnectionState {
  online: boolean
  server: ServerHealth
  /** When requests go out again (ms since epoch); 0 when not resting. */
  retryAt: number
}

const initialState: ConnectionState = {
  online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  server: 'ok',
  retryAt: 0,
}

export const connectionSlice = createSlice({
  name: 'connection',
  initialState,
  reducers: {
    networkChanged(state, action: PayloadAction<boolean>) {
      state.online = action.payload
    },
    breakerChanged(state, action: PayloadAction<BreakerSnapshot>) {
      const s = action.payload
      state.server = s.state === 'closed' ? 'ok' : s.state === 'open' ? 'resting' : 'probing'
      state.retryAt = s.state === 'closed' ? 0 : s.retryAt
    },
  },
  selectors: {
    selectConnection: (s) => s,
    selectIsOnline: (s) => s.online,
  },
})

export const { networkChanged, breakerChanged } = connectionSlice.actions
export const { selectConnection, selectIsOnline } = connectionSlice.selectors
