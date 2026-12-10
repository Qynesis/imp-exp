/**
 * The company's books as the old screens use them, and a plain call for the changes.
 *
 *   GET /books?v=<version>   the role-filtered books ({ same, version } when nothing changed)
 *   GET /books/version       cheap check whether anything changed
 *   any route                `send` – one REST call; every cached list refreshes after it
 */
import { api, TAGS } from '../backend/api'
import type { Db } from '@shared/domain'
import type { Req } from './commands'

export type BooksAnswer = { same: true; version: string } | { version: string; db: Db }

export const booksApi = api.injectEndpoints({
  endpoints: (b) => ({
    books: b.query<BooksAnswer, { v?: string }>({
      query: (params) => ({ url: 'books', params: params.v ? params : undefined }),
      keepUnusedDataFor: 0,
    }),
    booksVersion: b.query<{ version: string }, void>({
      query: () => 'books/version',
      keepUnusedDataFor: 0,
    }),
    /** One change (or a GET for a legacy screen call). Every cached RTK list refreshes after a change. */
    send: b.mutation<unknown, Req | { method: 'GET'; url: string }>({
      query: (r) => ({ url: r.url, method: r.method, ...('body' in r && r.body !== undefined ? { body: r.body } : {}), ...('timeout' in r && r.timeout ? { timeout: r.timeout } : {}), ...('key' in r && r.key ? { headers: { 'Idempotency-Key': r.key } } : {}) }),
      invalidatesTags: (_r, _e, r) => (r.method === 'GET' ? [] : [...TAGS]),
    }),
  }),
})
