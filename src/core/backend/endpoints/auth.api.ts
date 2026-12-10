/**
 * Sign-in and the signed-in person.
 *
 *   POST /login · POST /logout · POST /logout-others · GET /me · PATCH /me · POST /me/password
 */
import { api } from '../api'
import { profileLoaded, signedIn, signedOut } from '../session/authSlice'
import type {
  ChangeOwnPasswordBody, ForgotPasswordBody, ForgotPasswordResult, LoginBody, LoginResult, Me, Ok, ResetPasswordBody,
  ResetPasswordResult, UpdateOwnProfileBody, VerifyResetCodeBody,
} from '../types'

export const authApi = api.injectEndpoints({
  endpoints: (b) => ({
    /** `remember: false` keeps the session only until the tab closes (shared computers). */
    login: b.mutation<LoginResult, LoginBody & { remember?: boolean }>({
      query: ({ remember: _remember, ...body }) => ({ url: 'login', method: 'POST', body }),
      async onQueryStarted({ remember = true }, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled
          // never show the previous person's cached data to the new one
          dispatch(api.util.resetApiState())
          dispatch(signedIn({ token: data.token, user: data.user, remember }))
          dispatch(authApi.util.upsertQueryData('me', undefined, data.user))
        } catch {
          /* the form shows the error from the hook */
        }
      },
    }),

    /** Ends the session on the server, then here – even if the server cannot be reached. */
    logout: b.mutation<Ok, void>({
      query: () => ({ url: 'logout', method: 'POST' }),
      async onQueryStarted(_, { dispatch, queryFulfilled }) {
        // a failure here must not escape as an unhandled rejection: signing out locally is the point
        await queryFulfilled.catch(() => undefined)
        dispatch(signedOut())
      },
    }),

    /** Sign out on every other device (keeps this one). */
    logoutOthers: b.mutation<{ ok: true; ended: number }, void>({
      query: () => ({ url: 'logout-others', method: 'POST' }),
    }),

    /** Who am I + every screen's access level. Menus and guards read this. */
    me: b.query<Me, void>({
      query: () => 'me',
      providesTags: ['Me'],
      async onQueryStarted(_, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled
          dispatch(profileLoaded(data))
        } catch {
          /* a 401 already ended the session in baseQuery */
        }
      },
    }),

    /** Superadmin only: own name, email and phone. */
    updateOwnProfile: b.mutation<Me, UpdateOwnProfileBody>({
      query: (body) => ({ url: 'me', method: 'PATCH', body }),
      async onQueryStarted(_, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled
          dispatch(authApi.util.upsertQueryData('me', undefined, data))
          dispatch(profileLoaded(data))
        } catch {
          /* shown by the hook */
        }
      },
    }),

    /** Other devices are signed out; this one stays signed in. */
    changeOwnPassword: b.mutation<Ok, ChangeOwnPasswordBody>({
      query: (body) => ({ url: 'me/password', method: 'POST', body }),
    }),

    // ---------------------------------------------------------------- forgot password (public)
    /** Step 1: a 6-digit code is emailed to the account (same answer whether or not it exists). */
    forgotPassword: b.mutation<ForgotPasswordResult, ForgotPasswordBody>({
      query: (body) => ({ url: 'password/forgot', method: 'POST', body }),
    }),
    /** Step 2 (optional): is the code right? Counts as one of the code's tries. */
    verifyResetCode: b.mutation<Ok, VerifyResetCodeBody>({
      query: (body) => ({ url: 'password/verify-code', method: 'POST', body }),
    }),
    /** Step 3: set the new password. Every session of the account ends; sign in with the new one. */
    resetPassword: b.mutation<ResetPasswordResult, ResetPasswordBody>({
      query: (body) => ({ url: 'password/reset', method: 'POST', body }),
    }),
  }),
})

export const {
  useLoginMutation,
  useLogoutMutation,
  useLogoutOthersMutation,
  useMeQuery,
  useUpdateOwnProfileMutation,
  useChangeOwnPasswordMutation,
  useForgotPasswordMutation,
  useVerifyResetCodeMutation,
  useResetPasswordMutation,
} = authApi
