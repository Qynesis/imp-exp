/**
 * One quiet line at the top of the app when the link to the server is not normal:
 *
 *   offline   "You are offline. Check your internet connection."
 *   resting   "The server is busy. Trying again in 12 s."  [Try now]
 *   probing   "Reconnecting…"
 *
 * Renders nothing when all is well. Reads only `connection` – never sends requests itself, except
 * "Try now", which lets the next request through as the probe.
 */
import { useEffect, useState } from 'react'
import { useAppSelector } from '../hooks/useApp'
import { selectConnection } from '../connection/connectionSlice'
import { retryConnectionNow } from '../store'
import './backend.css'

function useSecondsUntil(at: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!at) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [at])
  return at ? Math.max(0, Math.ceil((at - now) / 1000)) : 0
}

export function ConnectionBanner() {
  const { online, server, retryAt } = useAppSelector(selectConnection)
  const seconds = useSecondsUntil(server === 'resting' ? retryAt : 0)

  if (!online) {
    return (
      <div className="conn-banner offline" role="status" aria-live="polite">
        <span className="conn-dot" aria-hidden />
        You are offline. Check your internet connection – the app reconnects by itself.
      </div>
    )
  }
  if (server === 'ok') return null
  return (
    <div className="conn-banner" role="status" aria-live="polite">
      <span className="conn-dot" aria-hidden />
      {server === 'probing' || seconds === 0 ? (
        'Reconnecting to the server…'
      ) : (
        <>
          The server is busy or unreachable. Trying again in {seconds} s.
          <button type="button" className="conn-action" onClick={retryConnectionNow}>Try now</button>
        </>
      )}
    </div>
  )
}
