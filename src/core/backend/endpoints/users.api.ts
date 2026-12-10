/**
 * Accounts (admins and the Superadmin) and the Superadmin's admin registry.
 *
 *   GET/POST /users · GET/PATCH/DELETE /users/:id · POST /users/:id/{password,hold,release,unlock}
 *   GET/POST /admins
 */
import { api, listTags } from '../api'
import type {
  CreateAdminBody, CreateUserBody, Ok, Page, UpdateUserBody, User, UserListParams,
} from '../types'

/** Everything a change to one account can make stale. Role user-counts change too. */
const afterAccountChange = (id?: string) => [
  ...(id ? [{ type: 'User' as const, id }] : []),
  { type: 'User' as const, id: 'LIST' },
  { type: 'Admin' as const, id: 'LIST' },
  { type: 'Role' as const, id: 'LIST' },
  { type: 'Email' as const, id: 'LIST' }, // most account changes queue an email
]

export const usersApi = api.injectEndpoints({
  endpoints: (b) => ({
    getUsers: b.query<Page<User>, UserListParams | void>({
      query: (params) => ({ url: 'users', params: params ?? undefined }),
      providesTags: (r) => listTags('User', r?.items),
    }),
    getUser: b.query<User, string>({
      query: (id) => `users/${id}`,
      providesTags: (_r, _e, id) => [{ type: 'User', id }],
    }),
    createUser: b.mutation<User, CreateUserBody>({
      query: (body) => ({ url: 'users', method: 'POST', body }),
      invalidatesTags: () => afterAccountChange(),
    }),
    updateUser: b.mutation<User, { id: string; body: UpdateUserBody }>({
      query: ({ id, body }) => ({ url: `users/${id}`, method: 'PATCH', body }),
      invalidatesTags: (_r, _e, { id }) => afterAccountChange(id),
    }),
    /** A new password chosen by the admin; the person is signed out everywhere. */
    setUserPassword: b.mutation<Ok, { id: string; password: string }>({
      query: ({ id, password }) => ({ url: `users/${id}/password`, method: 'POST', body: { password } }),
      invalidatesTags: (_r, _e, { id }) => afterAccountChange(id),
    }),
    /** Restrict the account: no sign-in, signed out everywhere now. */
    holdUser: b.mutation<User, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `users/${id}/hold`, method: 'POST', body: { reason } }),
      invalidatesTags: (_r, _e, { id }) => afterAccountChange(id),
    }),
    releaseUser: b.mutation<User, string>({
      query: (id) => ({ url: `users/${id}/release`, method: 'POST' }),
      invalidatesTags: (_r, _e, id) => afterAccountChange(id),
    }),
    /** Clear a lockout after too many wrong passwords. */
    unlockUser: b.mutation<User, string>({
      query: (id) => ({ url: `users/${id}/unlock`, method: 'POST' }),
      invalidatesTags: (_r, _e, id) => [{ type: 'User', id }, { type: 'User', id: 'LIST' }],
    }),
    deleteUser: b.mutation<Ok, string>({
      query: (id) => ({ url: `users/${id}`, method: 'DELETE' }),
      invalidatesTags: (_r, _e, id) => afterAccountChange(id),
    }),

    // ---------------------------------------------------------------- Superadmin
    getAdmins: b.query<Page<User>, UserListParams | void>({
      query: (params) => ({ url: 'admins', params: params ?? undefined }),
      providesTags: (r) => [...listTags('User', r?.items), { type: 'Admin', id: 'LIST' }],
    }),
    createAdmin: b.mutation<User, CreateAdminBody>({
      query: (body) => ({ url: 'admins', method: 'POST', body }),
      invalidatesTags: () => afterAccountChange(),
    }),
  }),
})

export const {
  useGetUsersQuery,
  useLazyGetUsersQuery,
  useGetUserQuery,
  useCreateUserMutation,
  useUpdateUserMutation,
  useSetUserPasswordMutation,
  useHoldUserMutation,
  useReleaseUserMutation,
  useUnlockUserMutation,
  useDeleteUserMutation,
  useGetAdminsQuery,
  useCreateAdminMutation,
} = usersApi
