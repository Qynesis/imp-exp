/**
 * Who is signed in. The token lives here (and in tokenStorage); the profile comes from the API.
 *
 *   anonymous  no token
 *   checking   a token from a previous visit, not confirmed yet (GET /api/me is on its way)
 *   unreachable a token from a previous visit, but the server cannot be reached to confirm it; the
 *              app keeps the token and tries again with backoff (a dead network is not a sign-out)
 *   signedIn   confirmed
 *   expired    the server refused the token (signed out elsewhere, put on hold, password reset)
 */
import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import type { Me } from '../types'
import { loadToken } from './tokenStorage'

export type SessionStatus = 'anonymous' | 'checking' | 'unreachable' | 'signedIn' | 'expired'

export interface AuthState {
  token: string | null
  user: Me | null
  status: SessionStatus
  /** Why the session ended, to show on the sign-in screen. */
  reason: string | null
}

const initialToken = typeof window === 'undefined' ? null : loadToken()

const initialState: AuthState = {
  token: initialToken,
  user: null,
  status: initialToken ? 'checking' : 'anonymous',
  reason: null,
}

export const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    signedIn(state, action: PayloadAction<{ token: string; user: Me; remember: boolean }>) {
      state.token = action.payload.token
      state.user = action.payload.user
      state.status = 'signedIn'
      state.reason = null
    },
    profileLoaded(state, action: PayloadAction<Me>) {
      state.user = action.payload
      if (state.token) {
        state.status = 'signedIn'
        state.reason = null
      }
    },
    /** GET /me failed for a reason that is not about the token (offline, timeout, server down). */
    sessionUnconfirmed(state, action: PayloadAction<string>) {
      if (state.token && state.status !== 'signedIn') {
        state.status = 'unreachable'
        state.reason = action.payload
      }
    },
    /** Another tab of this browser signed in (remember me): use the same session here. */
    tokenAdopted(state, action: PayloadAction<string>) {
      if (state.token === action.payload) return
      state.token = action.payload
      state.user = null
      state.status = 'checking'
      state.reason = null
    },
    signedOut(state) {
      state.token = null
      state.user = null
      state.status = 'anonymous'
      state.reason = null
    },
    sessionExpired(state, action: PayloadAction<string>) {
      state.token = null
      state.user = null
      state.status = 'expired'
      state.reason = action.payload
    },
  },
  selectors: {
    selectToken: (s) => s.token,
    selectUser: (s) => s.user,
    selectSessionStatus: (s) => s.status,
    selectSessionReason: (s) => s.reason,
    selectIsSignedIn: (s) => s.status === 'signedIn',
    selectIsAdmin: (s) => !!s.user?.isAdmin,
    selectIsSuperadmin: (s) => !!s.user?.isSuperadmin,
  },
})

export const { signedIn, profileLoaded, sessionUnconfirmed, tokenAdopted, signedOut, sessionExpired } = authSlice.actions
export const {
  selectToken, selectUser, selectSessionStatus, selectSessionReason, selectIsSignedIn, selectIsAdmin, selectIsSuperadmin,
} = authSlice.selectors
