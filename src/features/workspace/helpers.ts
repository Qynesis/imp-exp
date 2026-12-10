/** Non-component helpers shared by the workspace screens. */
import { useState } from 'react'
import { errorMessage } from '@/core/backend'
import type { Me, User } from '@/core/backend/types'

/** Runs a server call and keeps the outcome (error or success line) for the form to show. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const run = async (fn: () => Promise<unknown>, success = '') => {
    setBusy(true)
    setError('')
    setDone('')
    try {
      await fn()
      setDone(success)
      return true
    } catch (e) {
      setError(errorMessage(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, done, run, setError }
}

export const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—')
export const fmtMoney = (n: number | undefined) => (n === undefined ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: 2 }))
export const today = () => new Date().toISOString().slice(0, 10)
export const monthStart = () => today().slice(0, 8) + '01'

/** The server's rule: the Superadmin manages everyone else; an admin manages staff accounts only. */
export const canManage = (me: Me | null, u: User) =>
  !!me && u.id !== me.id && u.role.key !== 'superadmin' && (me.isSuperadmin || (me.isAdmin && u.role.key !== 'admin'))
