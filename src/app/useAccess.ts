import { useMemo } from 'react'
import { byId, levelFor, type AccessLevel, type PageId } from '@shared/domain'
import { useSession } from '@/core/backend'
import { useBooks } from '@/core/store/context'
import { FEATURES, TAB_COUNT, TAB_PRIORITY, featureById, type FeatureDef, type NavGroup, type ScreenId } from './features'

/** What the signed-in user may open, grouped for the menu. */
export function useAccess() {
  const { db, session } = useBooks()
  const { isSuperadmin, records } = useSession()
  const mayCorrect = records.edit || records.delete
  return useMemo(() => {
    const level = (id: ScreenId): AccessLevel => {
      const rule = featureById(id)?.access
      if (rule === 'anyone') return 'edit'
      if (rule === 'superadmin') return isSuperadmin ? 'edit' : 'none'
      if (rule === 'records') return mayCorrect ? 'edit' : 'none'
      // My work is for everyone but the Superadmin; an unlinked login sees how to get it linked
      if (id === 'my-work') return isSuperadmin ? 'none' : 'view'
      // admins: the same test as Settings (edit on settings = admin)
      if (rule === 'admin') return levelFor(db, session.userId, 'settings') === 'edit' ? 'edit' : 'none'
      return levelFor(db, session.userId, id as PageId)
    }
    const allowed = FEATURES.filter((f) => level(f.id) !== 'none')
    const groups: { title?: NavGroup; items: FeatureDef[] }[] = []
    for (const f of allowed) {
      const last = groups[groups.length - 1]
      if (last && last.title === f.group) last.items.push(f)
      else groups.push({ title: f.group, items: [f] })
    }
    const tabs = TAB_PRIORITY.filter((id) => level(id) !== 'none').slice(0, TAB_COUNT).map((id) => featureById(id)).filter((f): f is FeatureDef => !!f?.tab)
    return { user: byId(db.users, session.userId), level, allowed, groups, tabs, first: allowed[0] }
  }, [db, session.userId, isSuperadmin, mayCorrect])
}
