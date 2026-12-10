import { useEffect } from 'react'
import { go } from '@/core/router'
import { useBooks, type StoreValue } from './context'

/**
 * After an action that makes a numbered record (factory order, shipment, bill): wait for the server's
 * answer, then the number the record has now. The server numbers records itself, so the number shown
 * before it answered (FO-6) can differ from the saved one (FO-1).
 *   { id }   saved (or held while offline: then the number shown so far)
 *   { why }  the server refused it – the message to show, nothing was saved
 */
export async function afterCreate(store: Pick<StoreValue, 'saveNow' | 'savedId'>, collection: string, tempId: string): Promise<{ id?: string; why?: string }> {
  const why = await store.saveNow()
  if (why) return { why }
  const id = store.savedId ? store.savedId(collection, tempId) : tempId
  return id ? { id } : { why: 'It was not saved. Check the details and try again.' }
}

/**
 * A detail page opened with a number the server has since changed (a record made a moment ago):
 * go to the record's real number. While the change is still being saved, say so instead of
 * "not found".   'moved' → redirecting · 'saving' → still saving · null → nothing to do
 */
export function useMovedRecord(collection: string, id: string | undefined, base: string): 'moved' | 'saving' | null {
  const { db, savedId, sync } = useBooks()
  const rows = ((db as unknown as Record<string, { id: string }[] | undefined>)[collection] ?? [])
  const exists = !!id && rows.some((r) => r.id === id)
  const moved = !exists && id ? savedId?.(collection, id) : undefined
  useEffect(() => {
    if (id && moved && moved !== id) go(base + moved)
  }, [id, moved, base])
  if (!id || exists) return null
  if (moved && moved !== id) return 'moved'
  return sync === 'saving' || sync === 'offline' ? 'saving' : null
}
