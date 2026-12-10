/**
 * Roles and per-screen access (admins).
 *
 *   GET/POST /roles · GET /roles/pages · PATCH/DELETE /roles/:id
 */
import { api, listTags } from '../api'
import type { Ok, Role, RoleBody, RolePage } from '../types'

export const rolesApi = api.injectEndpoints({
  endpoints: (b) => ({
    getRoles: b.query<Role[], void>({
      query: () => 'roles',
      providesTags: (r) => listTags('Role', r),
    }),
    /** The screen list for the role editor – it never changes while the app runs. */
    getRolePages: b.query<RolePage[], void>({
      query: () => 'roles/pages',
      keepUnusedDataFor: 3600,
    }),
    createRole: b.mutation<Pick<Role, 'id' | 'key' | 'name'>, RoleBody>({
      query: (body) => ({ url: 'roles', method: 'POST', body }),
      invalidatesTags: [{ type: 'Role', id: 'LIST' }],
    }),
    /**
     * Optimistic: the role editor shows the change at once and rolls back if the server refuses.
     * 'Me' is refreshed because your own access may have just changed.
     */
    updateRole: b.mutation<Omit<Role, 'system' | 'users'>, { id: string; body: Partial<RoleBody> }>({
      query: ({ id, body }) => ({ url: `roles/${id}`, method: 'PATCH', body }),
      async onQueryStarted({ id, body }, { dispatch, queryFulfilled }) {
        const patch = dispatch(
          rolesApi.util.updateQueryData('getRoles', undefined, (roles) => {
            const role = roles.find((r) => r.id === id)
            if (!role) return
            if (body.name) role.name = body.name
            if (body.perms) role.perms = body.perms
            if (body.see) role.see = body.see
          }),
        )
        try {
          await queryFulfilled
        } catch {
          patch.undo()
        }
      },
      invalidatesTags: (_r, _e, { id }) => [{ type: 'Role', id }, 'Me'],
    }),
    deleteRole: b.mutation<Ok, string>({
      query: (id) => ({ url: `roles/${id}`, method: 'DELETE' }),
      invalidatesTags: (_r, _e, id) => [{ type: 'Role', id }, { type: 'Role', id: 'LIST' }],
    }),
  }),
})

export const {
  useGetRolesQuery,
  useGetRolePagesQuery,
  useCreateRoleMutation,
  useUpdateRoleMutation,
  useDeleteRoleMutation,
} = rolesApi
