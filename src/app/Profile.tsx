/**
 * The profile button next to the bell. Hovering (or focusing, or tapping) it shows who is signed in:
 * name, role, email, phone, last sign-in, what the role may see, whether changes are saved, and
 * the way to My account and out.
 *
 * The card is drawn in a portal with fixed position, because the sidebar scrolls and would clip it.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSession } from '@/core/backend'
import { go } from '@/core/router'
import { useBooks, type SyncState } from '@/core/store/context'
import { cls, Icon, Pill } from '@/ui'
import { initials, when } from '@/features/settings/accounts'

const SYNC_TEXT: Record<SyncState, string> = { saved: 'All changes saved', saving: 'Saving…', offline: 'Offline, will retry' }

const OPEN_DELAY = 120
const CLOSE_DELAY = 220
const CARD_W = 300

export function ProfileButton({ dark }: { dark?: boolean }) {
  const { user, isSuperadmin, isAdmin } = useSession()
  const { sync, signOut, session } = useBooks()
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)

  const later = useCallback((fn: () => void, ms: number) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(fn, ms)
  }, [])
  const show = () => later(() => setOpen(true), OPEN_DELAY)
  const hide = () => later(() => setOpen(false), CLOSE_DELAY)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  // place the card under the button, kept inside the window
  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect()
    if (!r) return
    const left = Math.min(Math.max(8, r.right - CARD_W), window.innerWidth - CARD_W - 8)
    setPos({ top: r.bottom + 8, left: Math.max(8, left) })
  }, [])
  useLayoutEffect(() => {
    if (!open) return
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, place])

  // Escape and a click elsewhere close it
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        btn.current?.focus()
      }
    }
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (!btn.current?.contains(t) && !card.current?.contains(t)) setOpen(false)
    }
    document.addEventListener('keydown', key)
    document.addEventListener('pointerdown', down)
    return () => {
      document.removeEventListener('keydown', key)
      document.removeEventListener('pointerdown', down)
    }
  }, [open])

  if (!user) return null
  const kind = isSuperadmin ? 'Superadmin' : isAdmin ? 'Admin' : user.role?.name
  const sees = [user.see?.cost && 'costs', user.see?.profit && 'profit'].filter(Boolean) as string[]
  const rights = [user.records?.edit && 'edit', user.records?.delete && 'remove'].filter(Boolean) as string[]
  const openAccount = () => {
    setOpen(false)
    go('account')
  }

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={cls('profile-btn', dark && 'dark', open && 'open')}
        aria-label={`Your profile: ${user.name}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerEnter={(e) => e.pointerType === 'mouse' && show()}
        onPointerLeave={(e) => e.pointerType === 'mouse' && hide()}
        onFocus={show}
        onClick={() => {
          window.clearTimeout(timer.current)
          setOpen((o) => !o)
        }}
      >
        <span className="avatar">{initials(user.name)}</span>
        <span className={cls('profile-dot', sync)} aria-hidden="true" />
      </button>

      {open && pos && createPortal(
        <div
          ref={card}
          className="profile-card"
          role="dialog"
          aria-label="Your profile"
          style={{ top: pos.top, left: pos.left, width: CARD_W }}
          onPointerEnter={() => window.clearTimeout(timer.current)}
          onPointerLeave={(e) => e.pointerType === 'mouse' && hide()}
        >
          <div className="profile-top">
            <span className="avatar lg">{initials(user.name)}</span>
            <div className="profile-who">
              <b>{user.name}</b>
              <Pill tone={isSuperadmin || isAdmin ? 'good' : 'info'}>{kind}</Pill>
            </div>
          </div>
          <dl className="profile-kv">
            <div><dt>Email</dt><dd>{user.email || '—'}</dd></div>
            <div><dt>Phone</dt><dd>{user.phone || '—'}</dd></div>
            {kind !== user.role?.name && <div><dt>Role</dt><dd>{user.role?.name}</dd></div>}
            <div><dt>Last sign-in</dt><dd>{when(user.lastLoginAt, '—')}</dd></div>
            <div><dt>Sees</dt><dd>{sees.length ? sees.join(' and ') : 'No costs or profit'}</dd></div>
            {rights.length > 0 && <div><dt>Saved records</dt><dd>May {rights.join(' and ')}</dd></div>}
          </dl>
          <div className={cls('profile-sync', sync)} role="status"><span className="profile-dot static" />{SYNC_TEXT[sync]}</div>
          <div className="profile-actions">
            <button type="button" className="profile-link" onClick={openAccount}><Icon name="settings" size={16} />My account</button>
            <button type="button" className="profile-link danger" onClick={() => { setOpen(false); signOut() }}>
              <Icon name="logout" size={16} />{session.viaPlatform ? 'All companies' : 'Sign out'}
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
