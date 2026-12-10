/**
 * The three states every data screen has, done the same way everywhere:
 *
 *   const q = useGetProductsQuery(args)
 *   <QueryState query={q} empty={(d) => d.items.length === 0} emptyText="No products yet.">
 *     {(data) => <ProductTable rows={data.items} />}
 *   </QueryState>
 *
 *   first load     a spinner
 *   error, no data the message, the reference id and a Try again button
 *   error, old data the old data stays on screen with a small "could not refresh" note
 *   empty          `emptyText`
 *   refreshing     the data stays; a thin bar shows it is updating (no layout jump)
 */
import type { ReactNode } from 'react'
import { errorMessage } from '../errors'
import { ErrorDetails } from './ErrorDetails'
import './backend.css'

export interface QueryLike<T> {
  data?: T
  error?: unknown
  isLoading: boolean
  isFetching: boolean
  isError: boolean
  refetch: () => unknown
}

export function QueryState<T>({ query, children, empty, emptyText = 'Nothing here yet.', loadingText = 'Loading…' }: {
  query: QueryLike<T>
  children: (data: T) => ReactNode
  empty?: (data: T) => boolean
  emptyText?: ReactNode
  loadingText?: string
}) {
  const { data, error, isLoading, isFetching, isError, refetch } = query

  if (isLoading) {
    return (
      <div className="q-state" role="status" aria-busy="true">
        <span className="q-spinner" aria-hidden />
        {loadingText}
      </div>
    )
  }
  if (isError && data === undefined) {
    return (
      <div className="q-state">
        <ErrorDetails error={error} />
        <button type="button" className="q-retry" onClick={() => void refetch()} disabled={isFetching}>
          {isFetching ? 'Trying…' : 'Try again'}
        </button>
      </div>
    )
  }
  if (data === undefined) return null
  return (
    <div className="q-body" aria-busy={isFetching}>
      {isFetching && <div className="q-refreshing" aria-hidden />}
      {isError && (
        <p className="q-stale" role="status">
          Showing saved data – it could not be refreshed ({errorMessage(error)}).{' '}
          <button type="button" onClick={() => void refetch()}>Retry</button>
        </p>
      )}
      {empty?.(data) ? <div className="empty-state">{emptyText}</div> : children(data)}
    </div>
  )
}
