/**
 * A scanning desk (point 7): delivery, returns, factory or supplier receiving, stock count.
 *
 *   const desk = useScanDesk('delivery', 'SB-1042')
 *   <input onKeyDown={(e) => e.key === 'Enter' && desk.scan(e.currentTarget.value)} />
 *   desk.lines   → [{ productId, name, unit, qty }]   what to save with the delivery
 *   desk.last    → the last answer, e.g. "Only 6 pcs of Soap is left on SB-1042"
 *
 * The running count is sent with every scan, so the SERVER refuses the 11th carton of 10 before
 * anything is saved. Scans are sent one at a time in order (a fast scanner never races itself).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useScanMutation } from '../endpoints/barcode.api'
import { errorMessage } from '../errors'
import type { ScanMode, ScanResult } from '../types'

export interface DeskLine {
  productId: string
  name: string
  unit: string
  qty: number
}

export interface DeskEntry {
  at: number
  text: string
  ok: boolean
  message: string
}

export function useScanDesk(mode: ScanMode, ref = '') {
  const [scanMutation, state] = useScanMutation()
  const [lines, setLines] = useState<Record<string, DeskLine>>({})
  const [history, setHistory] = useState<DeskEntry[]>([])
  const [last, setLast] = useState<ScanResult | null>(null)
  const counted = useRef<Record<string, number>>({})
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  /** Bumped on reset and on a new bill/mode: answers to scans from before are dropped. */
  const generation = useRef(0)

  // another bill or mode is a new desk: its counts must never be sent with (or added to) the new one
  const deskKey = `${mode}\u0000${ref}`
  const [shownKey, setShownKey] = useState(deskKey)
  if (shownKey !== deskKey) {
    setShownKey(deskKey)
    setLines({})
    setHistory([])
    setLast(null)
  }
  useEffect(() => {
    generation.current++
    counted.current = {}
  }, [deskKey])

  const record = (text: string, ok: boolean, message: string) =>
    setHistory((h) => [{ at: Date.now(), text, ok, message }, ...h].slice(0, 100))

  const scan = useCallback(
    (raw: string) => {
      const text = raw.trim()
      if (!text) return Promise.resolve(null)
      const gen = generation.current
      // one scan at a time, in the order they were made
      const run = queue.current.then(async () => {
        if (gen !== generation.current) return null // the desk was reset while this waited
        try {
          const result = await scanMutation({ mode, text, ref, counted: { ...counted.current } }).unwrap()
          if (gen !== generation.current) return null
          setLast(result)
          record(text, result.ok, result.message)
          if (result.ok && result.product && mode !== 'lookup' && mode !== 'stock_count') {
            const p = result.product
            counted.current[p.id] = Math.round(((counted.current[p.id] ?? 0) + result.qty) * 1000) / 1000
            setLines((l) => ({ ...l, [p.id]: { productId: p.id, name: p.name, unit: p.unit, qty: counted.current[p.id] } }))
          }
          return result
        } catch (err) {
          if (gen === generation.current) record(text, false, errorMessage(err))
          return null
        }
      })
      queue.current = run
      return run
    },
    [scanMutation, mode, ref],
  )

  /** Take back a wrong count for one product. */
  const remove = useCallback((productId: string) => {
    delete counted.current[productId]
    setLines((l) => {
      const { [productId]: _gone, ...rest } = l
      return rest
    })
  }, [])

  const reset = useCallback(() => {
    generation.current++
    counted.current = {}
    setLines({})
    setHistory([])
    setLast(null)
  }, [])

  return {
    scan,
    remove,
    reset,
    lines: useMemo(() => Object.values(lines), [lines]),
    history,
    last,
    busy: state.isLoading,
  }
}
