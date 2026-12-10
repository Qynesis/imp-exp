/** Which screens the signed-in person may open – the same `access` the server enforces. */
import { useSession } from '@/core/backend'
import type { PageId } from '@/core/backend/types'

export function useMay() {
  const { user } = useSession()
  return (...pages: PageId[]) => !!user && pages.some((p) => (user.access[p] ?? 'none') !== 'none')
}
