/**
 * Wrap the app once:
 *
 *   <BackendProvider><App /></BackendProvider>
 *
 * It provides the store and keeps the session honest:
 *   - a token from a previous visit is confirmed with GET /api/me (status 'checking' → 'signedIn')
 *   - if the server cannot be reached for that, the token is kept (status 'unreachable') and the
 *     check is repeated with growing, jittered waits – and at once when the network comes back
 *   - signing out in another tab signs out this one; signing in there (remember me) signs in here
 */
import { useEffect, useRef, type ReactNode } from 'react'
import { Provider } from 'react-redux'
import { RETRY } from './config'
import { useMeQuery } from './endpoints/auth.api'
import { isApiError } from './errors'
import { useAppDispatch, useAppSelector } from './hooks/useApp'
import { jitteredDelay } from './resilience/circuitBreaker'
import { selectIsOnline } from './connection/connectionSlice'
import { selectSessionStatus, selectToken, sessionExpired, sessionUnconfirmed, signedOut, tokenAdopted } from './session/authSlice'
import { onTokenChangedElsewhere } from './session/tokenStorage'
import { store } from './store'

/** Longest wait between session checks while the server is unreachable. */
const MAX_CHECK_WAIT_MS = 60_000

function SessionKeeper() {
  const dispatch = useAppDispatch()
  const token = useAppSelector(selectToken)
  const status = useAppSelector(selectSessionStatus)
  const online = useAppSelector(selectIsOnline)
  // confirms a remembered token and loads the profile + access levels; skipped when signed out
  const me = useMeQuery(undefined, { skip: !token })
  const attempt = useRef(0)
  const { isError, error, refetch, isFetching } = me
  const unconfirmed = status === 'checking' || status === 'unreachable'

  // the check failed for a reason that is not the token: keep it, say so, try again later
  useEffect(() => {
    if (!unconfirmed || !isError || isFetching || !isApiError(error)) return
    // a bad server address will not fix itself: say so instead of a splash screen forever
    if (error.kind === 'config') return void dispatch(sessionUnconfirmed(error.message))
    // the server refused this token (401 and "on hold" already ended it in baseQuery; any other
    // refusal, e.g. 404, also means it cannot be confirmed): sign in again
    if (error.kind === 'http' && error.status < 500 && error.status !== 408 && error.status !== 429) {
      return void dispatch(sessionExpired(error.message))
    }
    dispatch(sessionUnconfirmed(error.message))
    if (!online) return // the 'online' event triggers the next try
    const wait = Math.max(error.retryAt ? error.retryAt - Date.now() : 0, 1000 + jitteredDelay(attempt.current++, RETRY.baseDelayMs * 5, MAX_CHECK_WAIT_MS))
    const timer = setTimeout(() => void refetch(), wait)
    return () => clearTimeout(timer)
  }, [unconfirmed, isError, isFetching, error, online, refetch, dispatch])

  useEffect(() => {
    if (status === 'signedIn') attempt.current = 0
  }, [status])

  // back online while unconfirmed: try at once
  useEffect(() => {
    if (online && status === 'unreachable') void refetch()
  }, [online, status, refetch])

  // a session adopted from another tab must be confirmed (and its profile loaded)
  const lastToken = useRef(token)
  useEffect(() => {
    const previous = lastToken.current
    lastToken.current = token
    // from no token, un-skipping the hook fetches by itself; from another token, ask again
    if (token && previous && previous !== token) {
      try {
        void refetch()
      } catch {
        /* not started yet: the hook starts it itself */
      }
    }
  }, [token, refetch])

  useEffect(
    () =>
      onTokenChangedElsewhere({
        removed: () => dispatch(signedOut()),
        stored: (next) => dispatch(tokenAdopted(next)),
      }),
    [dispatch],
  )
  return null
}

export function BackendProvider({ children }: { children: ReactNode }) {
  return (
    <Provider store={store}>
      <SessionKeeper />
      {children}
    </Provider>
  )
}
