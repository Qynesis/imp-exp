/**
 * Renders a screen of the app (and its URL tabs) to HTML with given books, the way the browser
 * would draw it – to catch screens that crash on real data ("Something went wrong on this screen").
 * Effects don't run here; render-time code does, which is where data-shape crashes happen.
 */
import { createElement as h, type ComponentType } from 'react'
import { renderToString } from 'react-dom/server'
import { Provider } from 'react-redux'
import type { Db } from '@shared/domain'
import type { Me } from '@/core/backend/types'
import { store } from '@/core/backend/store'
import { signedIn } from '@/core/backend/session/authSlice'
import { StoreContext, type StoreValue } from '@/core/store/context'
import { UIProvider } from '@/ui'
import { FEATURES } from '@/app/features'

/** Screens whose tab is in the URL (#/warehouse/log): every tab is rendered. */
export const URL_TABS: Record<string, string[]> = {
  courier: ['parcels', 'track', 'couriers'], deliveries: ['pending', 'delivered', 'returns'], employees: ['people', 'register', 'leave', 'places', 'payroll'],
  messages: ['send', 'log', 'settings'], trade: ['overview', 'list', 'lc', 'calculator', 'partners'], transport: ['trips', 'vehicles', 'transporters', 'costs'],
  warehouse: ['in', 'log', 'stock', 'moves', 'sources', 'sites'],
}

export async function renderAll(db: Db, me: Me): Promise<{ screen: string; error?: string; where?: string }[]> {
  store.dispatch(signedIn({ token: 'render-check', user: me, remember: false }))
  const value = {
    phase: 'ready', db, session: { userId: me.id, email: '', tenantId: 'company' }, billing: null, setBilling() {}, sync: 'saved', notice: '', clearNotice() {},
    act: () => null, saveNow: async () => null, signIn: async () => {}, signOut() {}, status: async () => ({}), platform: async () => ({}), openCompany: async () => {},
    platformSignOut() {}, users: async () => {}, workReport: async () => {}, attend: async () => {}, leave: async () => {}, call: async () => ({}),
  } as unknown as StoreValue
  const out: { screen: string; error?: string; where?: string }[] = []
  for (const f of FEATURES) {
    const Screen = (await f.load()).default as ComponentType<{ params: string[] }>
    for (const tab of [undefined, ...(URL_TABS[f.id] ?? [])]) {
      const screen = `${f.id}${tab ? '/' + tab : ''}`
      ;(globalThis as { location?: { hash: string } }).location!.hash = `#/${screen}`
      try {
        renderToString(h(Provider, { store }, h(UIProvider, null, h(StoreContext.Provider, { value }, h(Screen, { params: tab ? [tab] : [] })))))
        out.push({ screen })
      } catch (e) {
        const err = e as Error
        const where = (err.stack ?? '').split('\n').filter((l) => /\/(src|shared)\//.test(l)).slice(0, 4).map((l) => l.trim().replace(/^at /, '').replace(/\(?\/[^ ]*\/exin-app/, '(')).join(' ← ')
        out.push({ screen, error: err.message, where })
      }
    }
  }
  return out
}

/** Every sheet module of the app (sheets open on a click and are drawn outside their screen). */
const SHEET_MODULES = import.meta.glob(['/src/features/**/sheets/*.tsx', '/src/features/**/*Sheet*.tsx', '/src/app/*Sheet*.tsx'])

/** Props a sheet may ask for, taken from the books (first matching record). */
function sheetProps(db: Db): Record<string, unknown> {
  const first = <T,>(xs: T[] | undefined, ok: (x: T) => boolean = () => true) => xs?.find(ok)
  const inv = first(db.invoices, (i) => i.status === 'final') ?? first(db.invoices)
  const order = first(db.factoryOrders)
  const shipment = first(db.imports)
  const supplier = first(db.suppliers)
  const product = first(db.products, (p) => !p.archived)
  const dealer = first(db.dealers)
  const trip = first(db.trips)
  const purchase = first(db.purchases)
  const category = first(db.categories)
  return {
    id: inv?.id, invoiceId: inv?.id, bill: inv, orderId: order?.id, order, importId: shipment?.id, shipment, supplierId: supplier?.id, supplier,
    productId: product?.id, product, dealerId: dealer?.id, dealer, vehicleId: first(db.vehicles)?.id, tripId: trip?.id, trip, purchase,
    categoryId: category?.id, category, userId: first(db.users)?.id, roleId: first(db.roles)?.id, estimateId: first(db.estimates)?.id,
    employeeId: first(db.employees)?.id, parcelId: first(db.parcels)?.id, month: new Date().toISOString().slice(0, 7), head: 'Office', kind: 'finished',
    transporter: first(db.trips, (t) => !!t.hire)?.hire?.transporter ?? 'Test transport', contactKey: dealer ? `dealer:${dealer.id}` : '', onAdd: () => {},
    name: first(db.imports, (s) => s.direction !== 'export')?.supplier ?? '',
  }
}

export async function renderSheets(db: Db, me: Me): Promise<{ sheet: string; error?: string; where?: string }[]> {
  store.dispatch(signedIn({ token: 'render-check', user: me, remember: false }))
  const value = {
    phase: 'ready', db, session: { userId: me.id, email: '', tenantId: 'company' }, billing: null, setBilling() {}, sync: 'saved', notice: '', clearNotice() {},
    act: () => null, saveNow: async () => null, signIn: async () => {}, signOut() {}, status: async () => ({}), platform: async () => ({}), openCompany: async () => {},
    platformSignOut() {}, users: async () => {}, workReport: async () => {}, attend: async () => {}, leave: async () => {}, call: async () => ({}),
  } as unknown as StoreValue
  const props = sheetProps(db)
  const out: { sheet: string; error?: string; where?: string }[] = []
  for (const [file, load] of Object.entries(SHEET_MODULES)) {
    const mod = (await load()) as Record<string, unknown>
    for (const [name, C] of Object.entries(mod)) {
      if (typeof C !== 'function' || !/^[A-Z]/.test(name) || !/Sheet$/.test(name)) continue
      const sheet = `${file.replace('/src/features/', '').replace('.tsx', '')} → ${name}`
      try {
        // the order the app uses: the books store OUTSIDE the UI provider that draws sheets
        renderToString(h(Provider, { store }, h(StoreContext.Provider, { value }, h(UIProvider, null, h(C as ComponentType<Record<string, unknown>>, props)))))
        out.push({ sheet })
      } catch (e) {
        const err = e as Error
        const where = (err.stack ?? '').split('\n').filter((l) => /\/(src|shared)\//.test(l)).slice(0, 4).map((l) => l.trim().replace(/^at /, '').replace(/\(?\/[^ ]*\/exin-app/, '(')).join(' ← ')
        out.push({ sheet, error: err.message, where })
      }
    }
  }
  return out
}
