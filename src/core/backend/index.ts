/**
 * The exin-be API for React – the CORE only, so the app's first download stays small.
 *
 *   import { BackendProvider, useSession, QueryState, errorMessage } from '@/core/backend'
 *
 * Feature areas are imported from their own file, so each lazily loaded screen carries only the
 * endpoints it uses (RTK Query injects them when the file loads):
 *
 *   import { useGetProductsQuery } from '@/core/backend/endpoints/products.api'
 *   import { useAddExpenseMutation } from '@/core/backend/endpoints/expenses.api'
 *   import { useScanDesk } from '@/core/backend/hooks/useScanDesk'
 *
 * See README.md in this folder.
 */
export { BackendProvider } from './BackendProvider'
export { store, makeStore, retryConnectionNow, type RootState, type AppDispatch, type AppStore } from './store'
export { api, listTags, type Tag } from './api'
export { API_URL, API_CONFIG_PROBLEM } from './config'
export {
  errorMessage, fieldErrors, isApiError, isStatus, isCode, isServerUnavailable, isTransient,
  type ApiQueryError, type ApiErrorKind,
} from './errors'

export {
  selectToken, selectUser, selectSessionStatus, selectSessionReason, selectIsSignedIn, selectIsAdmin, selectIsSuperadmin,
  signedOut, type SessionStatus,
} from './session/authSlice'
export { selectConnection, selectIsOnline, type ConnectionState, type ServerHealth } from './connection/connectionSlice'

export { ConnectionBanner } from './components/ConnectionBanner'
export { QueryState, type QueryLike } from './components/QueryState'
export { ErrorDetails } from './components/ErrorDetails'

export { useAppDispatch, useAppSelector, useSession, useAccess, useCan, useCanSee } from './hooks/useApp'
export { useDebouncedValue } from './hooks/useDebouncedValue'

// sign-in is needed on the first screen, so it is part of the core
export * from './endpoints/auth.api'

export type * from './types'
