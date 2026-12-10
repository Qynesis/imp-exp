/**
 * The browser security rules for the app's own pages – ONE definition used by:
 *
 *   vite.config.ts    puts the full Content-Security-Policy into the built index.html (<meta>)
 *   server/main.ts    sends the headers with the pages and files it serves
 *   vercel.json       sends the same headers on Vercel (npm run check:headers checks it matches)
 *
 * What they do:
 *   Content-Security-Policy  only this site's own scripts can run; data goes only to this site and
 *                            the API (VITE_API_URL). A script slipped into a product name or note
 *                            cannot run, and cannot send anything anywhere.
 *   Strict-Transport-Security  browsers use https only, for two years
 *   X-Frame-Options / frame-ancestors  no other site can show the app in a frame (click-jacking)
 *   X-Content-Type-Options   files are used only as what they say they are
 *   Referrer-Policy          other sites see at most this site's address, never a screen's address
 *   Permissions-Policy       camera (barcode scanning) and location (attendance) only for this site;
 *                            microphone, payment, USB and the rest are off
 *   Cross-Origin-Opener-Policy  a window opened from the app cannot reach back into it
 */

/**
 * The full policy, written into the built index.html as a <meta> tag. It is made at build time
 * because only the build knows VITE_API_URL – the API's origin must be listed in connect-src.
 */
export function contentSecurityPolicy(apiOrigin?: string | null): string {
  const connect = ["'self'", 'blob:', 'data:', apiOrigin].filter(Boolean).join(' ')
  return [
    "default-src 'self'",
    "script-src 'self'",
    // React and the animation libraries set style attributes; CSS files come from this site
    "style-src 'self' 'unsafe-inline'",
    // company logos may be links to images elsewhere
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    // PDF receipts are previewed from blob: URLs
    "frame-src 'self' blob:",
    "worker-src 'self' blob:",
    `connect-src ${connect}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "manifest-src 'self'",
  ].join('; ')
}

/**
 * The policy sent as an HTTP header, next to the <meta> one. A browser enforces BOTH, so this one
 * holds only what a <meta> tag cannot say (frame-ancestors, upgrade-insecure-requests) and
 * repeats the rules that must hold even on a page without the meta tag. It names no API origin,
 * so it can be static (vercel.json) and still never blocks the API.
 */
export function headerPolicy(opts: { https?: boolean } = {}): string {
  const rules = ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]
  if (opts.https) rules.push('upgrade-insecure-requests')
  return rules.join('; ')
}

/** The origin (scheme://host:port) of an API address, or null when it is empty or not a URL. */
export function originOf(url: string | undefined | null): string | null {
  if (!url) return null
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

export const PERMISSIONS_POLICY =
  'camera=(self), geolocation=(self), microphone=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), magnetometer=(), gyroscope=(), accelerometer=(), browsing-topics=()'

/** Headers for every page and file of the app. `https` adds HSTS (never sent over plain http). */
export function securityHeaders(opts: { https?: boolean } = {}): Record<string, string> {
  const h: Record<string, string> = {
    'Content-Security-Policy': headerPolicy(opts),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': PERMISSIONS_POLICY,
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-DNS-Prefetch-Control': 'off',
  }
  if (opts.https) h['Strict-Transport-Security'] = 'max-age=63072000; includeSubDomains'
  return h
}
