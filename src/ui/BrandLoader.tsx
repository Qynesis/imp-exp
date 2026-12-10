/**
 * The Star Bangla loading logo: the mark breathes, a band of light sweeps across it, and a thin bar
 * runs underneath. Its styles live in index.html, because the same loader is the boot screen shown
 * before any script or CSS has downloaded – so the first paint and React's loader look identical.
 *
 *   <BrandLoader label="Signing you in" />          full size
 *   <BrandLoader size="sm" />                        inside a card
 *
 * Cheap by design: one 26 KB WebP (preloaded), transform and opacity only, no JS timers. It fades in
 * after 180 ms so fast loads never flash it. Taking over from the boot screen it neither fades in
 * again nor restarts: it joins the animation at the same point (page time modulo the period).
 */
import { useState, type CSSProperties } from 'react'
import { cls } from './cls'

const LOGO_SRC = '/media/starbangla-logo.webp'
const PERIOD_MS = 2400

function startState() {
  const t = typeof performance === 'undefined' ? 0 : performance.now()
  // the page has been up for a while (boot screen already shown): appear at once, in phase
  return { now: t > 400, phase: `${-(t % PERIOD_MS)}ms` }
}

export function BrandLoader({ label, size = 'lg', className }: { label?: string; size?: 'lg' | 'sm'; className?: string }) {
  const [start] = useState(startState)
  return (
    <div className={cls('bl', size === 'sm' && 'bl-sm', start.now && 'bl-now', className)} style={{ '--bl-phase': start.phase } as CSSProperties}
      role="status" aria-live="polite" aria-label={label || 'Loading'}>
      <div className="bl-mark">
        <img src={LOGO_SRC} alt="" width={360} height={184} decoding="async" />
        <div className="bl-shine" aria-hidden="true" />
      </div>
      <div className="bl-bar" aria-hidden="true" />
      {label && <p className="bl-text">{label}</p>}
    </div>
  )
}
