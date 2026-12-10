/** Small helpers every form sheet uses. */
import { errorMessage } from '@/core/backend'
import { todayISO } from '@shared/domain/format'

/** Ways money moves; the cashbook files each under its account. */
export const METHODS = ['Cash', 'Bank', 'bKash', 'Nagad', 'Rocket'] as const

/**
 * Runs a save for a FormSheet: returns nothing on success (the sheet closes) or the server's
 * message, shown in the sheet with what the person typed kept.
 */
export async function save(call: { unwrap(): Promise<unknown> } | (() => Promise<unknown>), done?: () => void): Promise<string | void> {
  try {
    await (typeof call === 'function' ? call() : call.unwrap())
    done?.()
  } catch (e) {
    return errorMessage(e, 'That could not be saved. Try again.')
  }
}

/** What a person typed → a number, or undefined when the box is empty. */
export const num = (s: string): number | undefined => {
  const t = s.replace(/,/g, '').trim()
  if (!t) return undefined
  const n = Number(t)
  return Number.isFinite(n) ? n : undefined
}
/** Empty text → undefined, so the server keeps its default. */
export const opt = (s: string) => (s.trim() ? s.trim() : undefined)
export const today = todayISO
