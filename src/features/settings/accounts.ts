/** Small helpers for the account screens (kept apart so the sheets export only components). */

/** A date and time for people, or `none` when there is none. */
export const when = (iso?: string | null, none = 'Never') => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : none)

/** Locked after too many wrong passwords, and the lock has not run out yet. */
export const isLocked = (until?: string | null) => !!until && new Date(until).getTime() > Date.now()

/** "Chrome on Windows" from a user agent, without a library. */
export function deviceName(ua?: string | null): string {
  if (!ua) return 'Unknown device'
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /node|undici|curl|axios/i.test(ua) ? 'Script' : 'Browser'
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : ''
  return os ? `${browser} on ${os}` : browser
}

/** "Md Arman" → "MA"; one word → its first two letters. */
export const initials = (name?: string | null) => {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (!words.length) return '?'
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[words.length - 1][0]).toUpperCase()
}

/** The role a staff login normally gets: no screens of its own, only My work. Found by name, since server roles have generated ids. */
export const isOwnProfileRole = (r: { id: string; name: string; system?: boolean; perms?: Record<string, string | undefined> }) =>
  !r.system && (r.id === 'staff' || /own profile/i.test(r.name) || !Object.values(r.perms ?? {}).some((l) => l === 'view' || l === 'edit'))
