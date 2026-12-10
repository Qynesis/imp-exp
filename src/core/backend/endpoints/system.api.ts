/**
 * Email log (admins) and server status.
 *
 *   GET /emails · POST /emails/test · POST /emails/:id/retry · GET /status
 */
import { api, listTags } from '../api'
import type { EmailListParams, EmailLogEntry, Page, Status, TestEmailResult } from '../types'

export const systemApi = api.injectEndpoints({
  endpoints: (b) => ({
    getEmails: b.query<Page<EmailLogEntry>, EmailListParams | void>({
      query: (params) => ({ url: 'emails', params: params ?? undefined }),
      providesTags: (r) => listTags('Email', r?.items),
    }),
    /** Sends right away and answers with the real result – use it to check the email settings. */
    sendTestEmail: b.mutation<TestEmailResult, { to?: string } | void>({
      query: (body) => ({ url: 'emails/test', method: 'POST', body: body ?? {} }),
      invalidatesTags: [{ type: 'Email', id: 'LIST' }],
    }),
    retryEmail: b.mutation<EmailLogEntry, string>({
      query: (id) => ({ url: `emails/${id}/retry`, method: 'POST' }),
      invalidatesTags: (_r, _e, id) => [{ type: 'Email', id }, { type: 'Email', id: 'LIST' }],
    }),
    /** For an "is the server up?" indicator. Poll with { pollingInterval: 60_000 } if needed. */
    getStatus: b.query<Status, void>({
      query: () => 'status',
      keepUnusedDataFor: 30,
    }),
  }),
})

export const { useGetEmailsQuery, useSendTestEmailMutation, useRetryEmailMutation, useGetStatusQuery } = systemApi
