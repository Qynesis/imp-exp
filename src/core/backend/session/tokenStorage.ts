/**
 * Where the session token is kept between page loads.
 *
 *   remember = true   localStorage: stays signed in after the browser closes (own devices)
 *   remember = false  sessionStorage: signed out when the tab closes (shared computers)
 *
 * The token is opaque and the server can end it at any time (hold, password reset, sign-out), so a
 * stolen copy stops working as soon as an admin acts. Storage can be blocked (private windows):
 * every access is guarded and the app then simply keeps the token in memory.
 */
const KEY = 'exin-api-session'

function safely<T>(fn: () => T, fallback: T): T {
  try {
    return fn()
  } catch {
    return fallback
  }
}

export function loadToken(): string | null {
  return safely(() => sessionStorage.getItem(KEY) ?? localStorage.getItem(KEY), null)
}

export function saveToken(token: string, remember: boolean): void {
  safely(() => {
    // remove only the other store: removing this key first would tell other tabs "signed out"
    ;(remember ? sessionStorage : localStorage).removeItem(KEY)
    ;(remember ? localStorage : sessionStorage).setItem(KEY, token)
  }, undefined)
}

export function clearToken(): void {
  safely(() => {
    localStorage.removeItem(KEY)
    sessionStorage.removeItem(KEY)
  }, undefined)
}

/**
 * Other tabs of this browser (the storage event fires only there):
 *   key removed      → signed out elsewhere: sign out here too
 *   new token stored → signed in elsewhere with "remember me": adopt that session
 * Tokens kept in sessionStorage belong to one tab and are never shared.
 */
export function onTokenChangedElsewhere(handlers: { removed: () => void; stored: (token: string) => void }): () => void {
  const listener = (e: StorageEvent) => {
    if (e.key !== KEY && e.key !== null) return
    if (e.storageArea && e.storageArea !== safely(() => localStorage, null)) return
    if (e.newValue === null) handlers.removed()
    else if (e.newValue) handlers.stored(e.newValue)
  }
  window.addEventListener('storage', listener)
  return () => window.removeEventListener('storage', listener)
}
