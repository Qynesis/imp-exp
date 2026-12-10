/**
 * A thin bar across the top of the screen while the app waits for the server: a screen loading
 * its data, a form saving, a change on its way. It shows only after 250 ms, so quick answers
 * never flicker, and it ignores the background checks (books version, alerts) the app makes by itself.
 */
import { useEffect, useState } from 'react'
import { useAppSelector } from '@/core/backend'
import { useBooks } from '@/core/store/context'

const BACKGROUND = new Set(['books', 'booksVersion', 'notificationsList', 'status'])

export function ApiActivity() {
  const { sync } = useBooks()
  const waiting = useAppSelector((s) => {
    const { queries, mutations } = s.api
    for (const q of Object.values(queries)) if (q?.status === 'pending' && !BACKGROUND.has(q.endpointName ?? '')) return true
    for (const m of Object.values(mutations)) if (m?.status === 'pending') return true
    return false
  })
  const busy = waiting || sync === 'saving'
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!busy) {
      const t = window.setTimeout(() => setShown(false), 0)
      return () => window.clearTimeout(t)
    }
    const t = window.setTimeout(() => setShown(true), 250)
    return () => window.clearTimeout(t)
  }, [busy])
  return <div className={shown ? 'api-bar on' : 'api-bar'} role="progressbar" aria-hidden={!shown} aria-label="Working with the server" />
}
