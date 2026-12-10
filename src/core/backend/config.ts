/**
 * Where the NestJS API (exin-be) lives, and the numbers that shape how the app talks to it.
 *
 *   VITE_API_URL=http://localhost:3000        development (exin-be's CORS_ORIGINS includes :5173)
 *   VITE_API_URL=https://api.starbangla.com   production
 *   (unset)                                   same origin: /api/v1, e.g. behind a Vercel rewrite
 *
 * Every value here is safe to ship to the browser: there are no secrets in the frontend. The
 * session token is the only credential, and it never leaves for any address but this one.
 */

/** exin-be's route prefix – must match API_PREFIX in exin-be's .env. */
export const API_PREFIX = '/api/v1'

/**
 * The server's address without the prefix. VITE_API_URL may be given either way –
 * "http://localhost:3000" or "http://localhost:3000/api/v1" – the prefix is added once.
 */
const RAW_API_URL = (import.meta.env.VITE_API_URL ?? '')
  .trim()
  .replace(/\/+$/, '')
  .replace(/\/api(\/v\d+)?$/, '')

/**
 * Why the configured address must not be used, or null when it is fine. A session token sent over
 * plain http can be read by anyone on the same network, so outside development only https (or this
 * computer) is allowed. Requests are refused with this message instead of leaking the token.
 */
export const API_CONFIG_PROBLEM: string | null = (() => {
  if (!RAW_API_URL) return null
  let url: URL
  try {
    url = new URL(RAW_API_URL)
  } catch {
    return `VITE_API_URL is not a valid address: "${RAW_API_URL}".`
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'VITE_API_URL must start with https://.'
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol === 'http:' && !local && import.meta.env.PROD) {
    return 'The app is set to reach the server over plain http. Use https:// in VITE_API_URL so passwords and data stay private.'
  }
  if (url.username || url.password) return 'VITE_API_URL must not contain a user name or password.'
  return null
})()

export const API_ROOT = API_CONFIG_PROBLEM ? '' : RAW_API_URL
export const API_URL = `${API_ROOT}${API_PREFIX}`

/** A request taking longer than this is cancelled and reported as a timeout. */
export const REQUEST_TIMEOUT_MS = 30_000
/** Downloads (receipts, PDFs) may be larger and slower than JSON. */
export const DOWNLOAD_TIMEOUT_MS = 60_000

/** How long unused cached data stays in memory (seconds). Screens opened again within this are instant. */
export const CACHE_SECONDS = 60
/** A screen opened again shows its cached data and refetches only when the data is older than this. */
export const REFRESH_AFTER_SECONDS = 30

/**
 * Retries – reads, and writes the server can de-duplicate (baseQuery.ts). Delays grow exponentially with random "full jitter", so thousands of
 * browsers that lost the server at the same moment do not come back at the same moment.
 */
export const RETRY = {
  maxRetries: 2,
  baseDelayMs: 400,
  maxDelayMs: 8_000,
} as const

/**
 * Circuit breaker: after this many failures in a row that mean "the server is down or overloaded"
 * (no connection, timeout, 502, 503, 504), requests stop going out for a cool-down instead of piling
 * more load on a struggling server. The cool-down doubles each time (with jitter) up to the max.
 */
export const BREAKER = {
  failureThreshold: 4,
  baseCooldownMs: 5_000,
  maxCooldownMs: 60_000,
} as const

/** Receipt uploads: the server refuses bigger files; photos are shrunk in the browser first. */
export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024
export const MAX_PHOTO_SIDE = 1600
