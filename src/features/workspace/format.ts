/** Formatting and search helpers for the business-area screens (components live in kit.tsx). */
import { useState } from 'react'
import { useDebouncedValue } from '@/core/backend'
import { fdate, tk } from '@shared/domain/format'

/** Lists ask the server for up to 200 rows, its maximum; the table pages them in the browser. */
export const LIST_SIZE = 200

/** Money the role may not see arrives as undefined: show a dash, never 0. */
export const money = (n: number | null | undefined) => (n === undefined || n === null ? '—' : tk(n))
export const day = (s: string | null | undefined) => (s ? fdate(s) : '—')
export const qty = (n: number | null | undefined, unit = '') => (n === undefined || n === null ? '—' : `${n.toLocaleString('en-IN', { maximumFractionDigits: 3 })}${unit ? ' ' + unit : ''}`)

/** Search text, debounced for the server (one request when typing stops). */
export function useSearch() {
  const [text, setText] = useState('')
  const q = useDebouncedValue(text.trim(), 300)
  return { text, setText, q: q || undefined }
}
