/**
 * Open / close for an app sidebar – one behaviour for every shell:
 *
 *   wide screens   `collapsed` folds the sidebar to an icon rail. The choice is remembered on
 *                  this device (a convenience; it falls back to open if storage is blocked).
 *   phones         the sidebar is a drawer: `open` slides it in over the page with a backdrop.
 *                  It closes on Escape, on the backdrop, and whenever `routeKey` changes (a link
 *                  was followed), and the page behind does not scroll while it is open.
 *
 *   const side = useSidebar(route)
 *   <div className={cls('shell', side.collapsed && 'side-collapsed', side.open && 'side-open')}>
 */
import { useCallback, useEffect, useState } from 'react'

const KEY = 'side-collapsed'

function load(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export interface SidebarState {
  /** Wide screens: folded to icons. */
  collapsed: boolean
  toggleCollapsed: () => void
  /** Phones: the drawer is showing. */
  open: boolean
  setOpen: (open: boolean) => void
}

export function useSidebar(routeKey: string): SidebarState {
  const [collapsed, setCollapsed] = useState(load)
  const [open, setOpen] = useState(false)
  const [lastRoute, setLastRoute] = useState(routeKey)

  // following a link closes the drawer (adjusting state during render, no effect needed)
  if (lastRoute !== routeKey) {
    setLastRoute(routeKey)
    setOpen(false)
  }

  const toggleCollapsed = useCallback(() => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(KEY, c ? '0' : '1')
      } catch {
        /* storage blocked: the choice lasts for this visit only */
      }
      return !c
    })
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    // a drawer left open while the window grows to desktop width would hide the rail state
    const wide = window.matchMedia('(min-width: 861px)')
    const onWide = () => wide.matches && setOpen(false)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    wide.addEventListener('change', onWide)
    return () => {
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKey)
      wide.removeEventListener('change', onWide)
    }
  }, [open])

  return { collapsed, toggleCollapsed, open, setOpen }
}
