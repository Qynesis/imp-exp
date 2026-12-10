/**
 * Typed Redux hooks and the session/permission hooks screens use.
 *
 *   const user = useAppSelector(selectUser)
 *   const canEdit = useCan('expenses', 'edit')      // hide buttons the server would refuse anyway
 *   const { isAdmin, isSuperadmin } = useSession()
 */
import { useDispatch, useSelector } from 'react-redux'
import type { AccessLevel, PageId } from '../types'
import { selectSessionReason, selectSessionStatus, selectUser } from '../session/authSlice'
import type { AppDispatch, RootState } from '../store'

export const useAppDispatch = useDispatch.withTypes<AppDispatch>()
export const useAppSelector = useSelector.withTypes<RootState>()

export function useSession() {
  const user = useAppSelector(selectUser)
  const status = useAppSelector(selectSessionStatus)
  const reason = useAppSelector(selectSessionReason)
  return {
    user,
    status,
    /** Why the last session ended (show it on the sign-in screen). */
    reason,
    isSignedIn: status === 'signedIn',
    isChecking: status === 'checking',
    isAdmin: !!user?.isAdmin,
    isSuperadmin: !!user?.isSuperadmin,
    /** change / remove saved records – from GET /me (the Superadmin always; older servers: the Superadmin only) */
    records: user?.records ?? { edit: !!user?.isSuperadmin, delete: !!user?.isSuperadmin },
  }
}

const RANK: Record<AccessLevel, number> = { none: 0, view: 1, edit: 2 }

/** The signed-in person's level on a screen, from GET /api/me (the same rules the server uses). */
export function useAccess(page: PageId): AccessLevel {
  return useAppSelector((s) => s.auth.user?.access[page] ?? 'none')
}

/** May the signed-in person do at least `level` on `page`? */
export function useCan(page: PageId, level: Exclude<AccessLevel, 'none'> = 'view'): boolean {
  return RANK[useAccess(page)] >= RANK[level]
}

/** May they see buying prices / profit? */
export function useCanSee(what: 'cost' | 'profit'): boolean {
  return useAppSelector((s) => !!s.auth.user?.see[what])
}
