/**
 * Expenses (point 9): one-time expenses, regular accounts, and the one-click views.
 *
 *   GET/POST /expenses · GET /expenses/heads · GET /expenses/overview · GET /expenses/heads/:head
 *   GET/POST /expense-accounts · GET/PATCH /expense-accounts/:id
 *   POST /expense-entries · DELETE /expense-entries/:id
 */
import { api, listTags } from '../api'
import type {
  DateRange, Expense, ExpenseAccount, ExpenseAccountBody, ExpenseAccountList, ExpenseBody, ExpenseEntry, ExpenseEntryBody,
  ExpenseHeadSummary, ExpenseListParams, ExpenseOverview, ExpenseStatement, ISODate, Ok, Page,
} from '../types'

/** Any money change makes the overview and the one-click head views stale. */
const OVERVIEW = { type: 'ExpenseOverview' as const, id: 'LIST' }

export const expensesApi = api.injectEndpoints({
  endpoints: (b) => ({
    // ---------------------------------------------------------------- one-time
    getExpenses: b.query<Page<Expense> & { totalAmount: number }, ExpenseListParams | void>({
      query: (params) => ({ url: 'expenses', params: params ?? undefined }),
      providesTags: (r) => listTags('Expense', r?.items),
    }),
    addExpense: b.mutation<Expense, ExpenseBody>({
      query: (body) => ({ url: 'expenses', method: 'POST', body }),
      invalidatesTags: [{ type: 'Expense', id: 'LIST' }, { type: 'Expense', id: 'HEADS' }, OVERVIEW],
    }),
    getExpenseHeads: b.query<string[], void>({
      query: () => 'expenses/heads',
      providesTags: [{ type: 'Expense', id: 'HEADS' }],
      keepUnusedDataFor: 600,
    }),

    // ---------------------------------------------------------------- one-click views
    getExpenseOverview: b.query<ExpenseOverview, DateRange | void>({
      query: (range) => ({ url: 'expenses/overview', params: range ?? undefined }),
      providesTags: [OVERVIEW],
    }),
    /** Every record of one head – what opens when a head is clicked in the overview. */
    getExpenseHead: b.query<ExpenseHeadSummary, { head: string } & DateRange>({
      query: ({ head, ...range }) => ({ url: `expenses/heads/${encodeURIComponent(head)}`, params: range }),
      providesTags: [OVERVIEW],
    }),

    // ---------------------------------------------------------------- regular accounts
    getExpenseAccounts: b.query<ExpenseAccountList, void>({
      query: () => 'expense-accounts',
      providesTags: (r) => listTags('ExpenseAccount', r?.accounts),
    }),
    getExpenseStatement: b.query<ExpenseStatement, { id: string; upTo?: ISODate }>({
      query: ({ id, upTo }) => ({ url: `expense-accounts/${id}`, params: upTo ? { upTo } : undefined }),
      providesTags: (_r, _e, { id }) => [{ type: 'ExpenseAccount', id }],
    }),
    createExpenseAccount: b.mutation<ExpenseAccount, ExpenseAccountBody>({
      query: (body) => ({ url: 'expense-accounts', method: 'POST', body }),
      invalidatesTags: [{ type: 'ExpenseAccount', id: 'LIST' }, { type: 'Expense', id: 'HEADS' }, OVERVIEW],
    }),
    updateExpenseAccount: b.mutation<ExpenseAccount, { id: string; body: ExpenseAccountBody }>({
      query: ({ id, body }) => ({ url: `expense-accounts/${id}`, method: 'PATCH', body }),
      invalidatesTags: (_r, _e, { id }) => [{ type: 'ExpenseAccount', id }, { type: 'ExpenseAccount', id: 'LIST' }, OVERVIEW],
    }),
    /** A bill, a payment (whole or in parts) or a correction – with receipt file ids. */
    addExpenseEntry: b.mutation<ExpenseEntry, ExpenseEntryBody>({
      query: (body) => ({ url: 'expense-entries', method: 'POST', body }),
      invalidatesTags: (_r, _e, { accountId }) => [{ type: 'ExpenseAccount', id: accountId }, { type: 'ExpenseAccount', id: 'LIST' }, OVERVIEW],
    }),
    removeExpenseEntry: b.mutation<Ok, { id: string; accountId: string }>({
      query: ({ id }) => ({ url: `expense-entries/${id}`, method: 'DELETE' }),
      invalidatesTags: (_r, _e, { accountId }) => [{ type: 'ExpenseAccount', id: accountId }, { type: 'ExpenseAccount', id: 'LIST' }, OVERVIEW],
    }),
  }),
})

export const {
  useGetExpensesQuery,
  useAddExpenseMutation,
  useGetExpenseHeadsQuery,
  useGetExpenseOverviewQuery,
  useGetExpenseHeadQuery,
  useGetExpenseAccountsQuery,
  useGetExpenseStatementQuery,
  useCreateExpenseAccountMutation,
  useUpdateExpenseAccountMutation,
  useAddExpenseEntryMutation,
  useRemoveExpenseEntryMutation,
  usePrefetch: useExpensesPrefetch,
} = expensesApi
