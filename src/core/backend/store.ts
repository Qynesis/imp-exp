/**
 * The Redux store: the RTK Query cache (`api`), who is signed in (`auth`) and how the link to the
 * server is doing (`connection`).
 *
 * Side effects live in ONE place, here, not scattered in components:
 *   signed in          → save the token (local or session storage, per "remember me")
 *   signed out/expired → forget the token and wipe every cached answer, so the next person
 *                        signing in on this computer never sees the previous person's data
 *   another tab signed in → wipe the cache (it belonged to the previous session)
 *   circuit breaker    → mirrored into `connection` for the banner
 *   device online/offline → `connection.online`; coming back online lets requests out at once
 */
import { configureStore, createListenerMiddleware, isAnyOf, type Dispatch } from '@reduxjs/toolkit'
import { setupListeners } from '@reduxjs/toolkit/query/react'
import { api } from './api'
import { API_CONFIG_PROBLEM, API_URL } from './config'
import { breakerChanged, connectionSlice, networkChanged } from './connection/connectionSlice'
import { apiBreaker } from './resilience/circuitBreaker'
import { authSlice, sessionExpired, signedIn, signedOut, tokenAdopted } from './session/authSlice'
import { clearToken, saveToken } from './session/tokenStorage'

const sideEffects = createListenerMiddleware()

let reconnect: (() => void) | null = null

/**
 * "Try now": end the circuit breaker's pause and refetch what is on screen, as if the network had
 * just come back. Does nothing while the device is offline.
 */
export function retryConnectionNow(): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  // closing an open breaker refreshes the screen by itself (see watchBreaker)
  if (apiBreaker.snapshot().state === 'closed') reconnect?.()
  else apiBreaker.reset()
}

const PROBE_TIMEOUT_MS = 10_000

/**
 * The cool-down is over: ask the public GET /status whether the server is back, without waiting
 * for some screen to happen to send a request. Its answer drives the breaker like any other.
 */
function probeServer(): void {
  if (API_CONFIG_PROBLEM || (typeof navigator !== 'undefined' && navigator.onLine === false)) return
  if (!apiBreaker.allowRequest()) return // another request is already probing
  fetch(`${API_URL}/status`, { headers: { Accept: 'application/json' }, credentials: 'omit', signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) })
    .then((res) => (res.status >= 502 && res.status <= 504 ? apiBreaker.recordFailure() : apiBreaker.recordSuccess()))
    .catch(() => apiBreaker.recordFailure())
}

/**
 * Mirrors the breaker into `connection`, probes when a cool-down ends, and refetches what is on
 * screen once the server is back – so screens that failed while it was down recover by themselves.
 */
function watchBreaker(dispatch: Dispatch): void {
  let previous = apiBreaker.snapshot().state
  let timer: ReturnType<typeof setTimeout> | undefined
  apiBreaker.subscribe((snapshot) => {
    dispatch(breakerChanged(snapshot))
    clearTimeout(timer)
    if (snapshot.state === 'open') timer = setTimeout(probeServer, Math.max(0, snapshot.retryAt - Date.now()))
    if (previous !== 'closed' && snapshot.state === 'closed') reconnect?.()
    previous = snapshot.state
  })
}

sideEffects.startListening({
  actionCreator: signedIn,
  effect: ({ payload }) => saveToken(payload.token, payload.remember),
})

sideEffects.startListening({
  matcher: isAnyOf(signedOut, sessionExpired),
  effect: (_action, { dispatch }) => {
    clearToken()
    dispatch(api.util.resetApiState())
  },
})

sideEffects.startListening({
  actionCreator: tokenAdopted,
  effect: (_action, { dispatch }) => {
    dispatch(api.util.resetApiState())
  },
})

export function makeStore() {
  const store = configureStore({
    reducer: {
      [api.reducerPath]: api.reducer,
      [authSlice.reducerPath]: authSlice.reducer,
      [connectionSlice.reducerPath]: connectionSlice.reducer,
    },
    middleware: (getDefault) => getDefault().prepend(sideEffects.middleware).concat(api.middleware),
    devTools: import.meta.env.DEV,
  })

  // refetchOnReconnect needs the browser's online event; RTK Query also tracks focus here
  setupListeners(store.dispatch, (dispatch, actions) => {
    const online = () => {
      dispatch(networkChanged(true))
      const wasClosed = apiBreaker.snapshot().state === 'closed'
      // the network is back: do not wait out a cool-down caused by being offline. Closing an open
      // breaker refetches by itself (watchBreaker); otherwise refetch here.
      apiBreaker.reset()
      if (wasClosed) dispatch(actions.onOnline())
    }
    reconnect = () => dispatch(actions.onOnline())
    const offline = () => {
      dispatch(networkChanged(false))
      dispatch(actions.onOffline())
    }
    const focus = () => dispatch(actions.onFocus())
    const visibility = () => dispatch(document.visibilityState === 'visible' ? actions.onFocus() : actions.onFocusLost())
    if (typeof window === 'undefined' || !window.addEventListener) return () => {}
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    window.addEventListener('focus', focus)
    window.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
      window.removeEventListener('focus', focus)
      window.removeEventListener('visibilitychange', visibility)
    }
  })

  watchBreaker(store.dispatch)
  return store
}

export const store = makeStore()

export type AppStore = ReturnType<typeof makeStore>
export type RootState = ReturnType<AppStore['getState']>
export type AppDispatch = AppStore['dispatch']
