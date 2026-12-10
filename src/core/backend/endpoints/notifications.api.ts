/**
 * Alerts read state, kept per person on the server so it follows them to every device.
 * The alerts themselves are worked out from the books (shared `notifications()`), with the same
 * ids the server uses.
 *
 *   GET /notifications · POST /notifications/read · /notifications/unread · /notifications/read-all
 */
import { api } from '../api'

export interface NoticeRead {
  items: { id: string; read: boolean }[]
  unread: number
}

export const notificationsApi = api.injectEndpoints({
  endpoints: (b) => ({
    notificationsList: b.query<NoticeRead, void>({
      query: () => 'notifications',
      providesTags: ['Notice'],
    }),
    /** read or unread; the bell changes at once and rolls back if the server refuses */
    markNotices: b.mutation<{ unread: number }, { ids: string[]; read: boolean }>({
      query: ({ ids, read }) => ({ url: read ? 'notifications/read' : 'notifications/unread', method: 'POST', body: { ids } }),
      async onQueryStarted({ ids, read }, { dispatch, queryFulfilled }) {
        const set = new Set(ids)
        const patch = dispatch(notificationsApi.util.updateQueryData('notificationsList', undefined, (d) => {
          for (const n of d.items) if (set.has(n.id)) n.read = read
          d.unread = d.items.filter((n) => !n.read).length
        }))
        try {
          await queryFulfilled
        } catch {
          patch.undo()
        }
      },
    }),
    notificationsReadAll: b.mutation<{ unread: number }, void>({
      query: () => ({ url: 'notifications/read-all', method: 'POST' }),
      invalidatesTags: ['Notice'],
    }),
  }),
})

export const { useNotificationsListQuery, useMarkNoticesMutation, useNotificationsReadAllMutation } = notificationsApi
