/**
 * Keeps the app gentle with a server that is down or overloaded.
 *
 *   closed     normal: every request goes out
 *   open       too many "server unavailable" failures in a row: requests fail at once, without
 *              touching the network, until the cool-down ends
 *   half-open  the cool-down ended: ONE request goes out as a probe. Success closes the breaker;
 *              failure opens it again with a longer cool-down
 *
 * The server can also ask for a pause itself (429 or 503 with Retry-After): the breaker opens until
 * then. Pure and framework-free so it can be unit tested.
 */
import { BREAKER } from '../config'

export type BreakerState = 'closed' | 'open' | 'half-open'

export interface BreakerSnapshot {
  state: BreakerState
  /** When requests may go out again (ms since epoch); 0 while closed. */
  retryAt: number
  failures: number
}

export interface BreakerOptions {
  failureThreshold: number
  baseCooldownMs: number
  maxCooldownMs: number
  now?: () => number
  random?: () => number
}

/** Exponential delay with full jitter: a random wait between 0 and base·2^attempt, capped. */
export function jitteredDelay(attempt: number, baseMs: number, maxMs: number, random: () => number = Math.random): number {
  const ceiling = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt))
  return Math.round(random() * ceiling)
}

/**
 * Seconds or an HTTP date → milliseconds to wait, or null when absent or nonsense. Capped at 5
 * minutes so a broken header cannot freeze the app.
 */
export function parseRetryAfter(value: string | null | undefined, now: number = Date.now()): number | null {
  if (!value) return null
  const v = value.trim()
  let ms: number | null = null
  if (/^\d+(\.\d+)?$/.test(v)) ms = Number(v) * 1000
  else {
    const at = Date.parse(v)
    if (Number.isFinite(at)) ms = at - now
  }
  if (ms === null || !Number.isFinite(ms) || ms <= 0) return null
  return Math.min(ms, 5 * 60_000)
}

export class CircuitBreaker {
  private state: BreakerState = 'closed'
  private failures = 0
  private trips = 0
  private openUntil = 0
  private probing = false
  private readonly o: Required<BreakerOptions>
  private readonly listeners = new Set<(s: BreakerSnapshot) => void>()

  constructor(options: BreakerOptions) {
    this.o = { now: Date.now, random: Math.random, ...options }
  }

  snapshot(): BreakerSnapshot {
    return { state: this.state, retryAt: this.state === 'closed' ? 0 : this.openUntil, failures: this.failures }
  }

  /** Call before sending. False = do not send (the server needs a rest); the snapshot says until when. */
  allowRequest(): boolean {
    if (this.state === 'closed') return true
    if (this.state === 'open') {
      if (this.o.now() < this.openUntil) return false
      this.set('half-open')
    }
    // half-open: exactly one probe at a time
    if (this.probing) return false
    this.probing = true
    return true
  }

  /** The server answered (any status that is not "unavailable"): it is alive. */
  recordSuccess(): void {
    this.probing = false
    if (this.state === 'closed' && this.failures === 0) return
    this.failures = 0
    this.trips = 0
    this.openUntil = 0
    this.set('closed')
  }

  /** No connection, timeout, 502, 503 or 504. */
  recordFailure(): void {
    this.probing = false
    this.failures++
    if (this.state === 'half-open' || this.failures >= this.o.failureThreshold) this.trip()
    else this.emit()
  }

  /** The probe was cancelled by the app: it proved nothing, so the next request may probe instead. */
  releaseProbe(): void {
    this.probing = false
  }

  /** The server asked for a pause (Retry-After on 429 or 503). */
  pauseFor(ms: number): void {
    this.probing = false
    this.openUntil = Math.max(this.openUntil, this.o.now() + ms)
    this.set('open')
  }

  /** Forget everything (e.g. the device just came back online). */
  reset(): void {
    this.failures = 0
    this.trips = 0
    this.openUntil = 0
    this.probing = false
    this.set('closed')
  }

  subscribe(fn: (s: BreakerSnapshot) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private trip(): void {
    const cooldown = this.o.baseCooldownMs * 2 ** this.trips
    this.trips++
    // jitter between 50 % and 100 % of the cool-down so every browser does not probe at once
    const wait = Math.min(this.o.maxCooldownMs, Math.round(cooldown * (0.5 + this.o.random() / 2)))
    this.openUntil = this.o.now() + wait
    this.set('open')
  }

  private set(state: BreakerState): void {
    this.state = state
    this.emit()
  }

  private emit(): void {
    const s = this.snapshot()
    for (const fn of this.listeners) fn(s)
  }
}

/** The one breaker for the exin-be API. */
export const apiBreaker = new CircuitBreaker(BREAKER)
