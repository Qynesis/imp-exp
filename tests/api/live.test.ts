/**
 * Every exin-be endpoint, live, through the app's real RTK Query layer – as the Superadmin, plus a
 * temporary Admin (what admins may and may not do) and a temporary user (permissions, sessions,
 * "forgot password").
 *
 *   API_TEST_LOGIN=…  API_TEST_PASSWORD=…  npm run test:api:live
 *
 * Optional:
 *   API_TEST_URL=http://localhost:3000      the backend (default)
 *   API_TEST_MAIL_LOG=../exin-be/logs        exin-be's log folder with MAIL_DRIVER=log – enables the
 *                                            forgot-password check (the code is read from the log)
 *
 * Use a development or staging backend, never production. Temporary users and roles are deleted at
 * the end. Things the API cannot delete are reused on the next run and labelled "[API test]": one
 * archived product, one category, one inactive expense account; each run adds one expense of 1.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- tests poke at untyped results on purpose */
import fs from 'node:fs'
import path from 'node:path'
import { API_URL } from '../../src/core/backend/config'
import { authApi } from '../../src/core/backend/endpoints/auth.api'
import { barcodeApi } from '../../src/core/backend/endpoints/barcode.api'
import { companyApi } from '../../src/core/backend/endpoints/company.api'
import { expensesApi } from '../../src/core/backend/endpoints/expenses.api'
import { filesApi } from '../../src/core/backend/endpoints/files.api'
import { productsApi } from '../../src/core/backend/endpoints/products.api'
import { rolesApi } from '../../src/core/backend/endpoints/roles.api'
import { systemApi } from '../../src/core/backend/endpoints/system.api'
import { usersApi } from '../../src/core/backend/endpoints/users.api'
import { makeStore } from '../../src/core/backend/store'
import { check, failedCount, has, isPage, m, ok, q, refused, show, sleep } from './kit'

const LABEL = '[API test]'
const RUN = `${LABEL} ${Date.now().toString(36)}`
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date())
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const newPassword = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 10)}`

/** The newest "verification code" email to `email` in exin-be's log (MAIL_DRIVER=log). */
function codeFromLog(dir: string, email: string): string | null {
  const files = fs.readdirSync(dir).filter((f) => f.startsWith('app-') && f.endsWith('.log')).sort()
  if (!files.length) return null
  const lines = fs.readFileSync(path.join(dir, files[files.length - 1]), 'utf8').split('\n').reverse()
  for (const l of lines) {
    if (!l.includes(email) || !l.includes('verification code')) continue
    const c = /"subject":"(\d{6}) /.exec(l)
    if (c) return c[1]
  }
  return null
}

export async function run(): Promise<number> {
  const login = process.env.API_TEST_LOGIN
  const password = process.env.API_TEST_PASSWORD
  if (!login || !password) {
    console.error('Set API_TEST_LOGIN and API_TEST_PASSWORD (the Superadmin of a development backend).')
    return 1
  }
  const mailLog = process.env.API_TEST_MAIL_LOG
  console.log(`API: ${API_URL}\n`)

  const sa = makeStore() // the Superadmin
  const u = makeStore() // a temporary user
  const cleanup = { users: [] as string[], roles: [] as string[] }
  const email = `api-test-${Date.now().toString(36)}@example.com`
  let pw = newPassword('Test-pass')
  let saId = '', roleId = '', userId = '', adminId = '', productId = '', fileId = '', expenseId = '', barcode = ''
  const adminEmail = 'admin-' + email
  const adminPw = newPassword('Admin-pass')

  // ------------------------------------------------------------------ status, sign-in, profile
  await check('GET /status (public)', async () => has(ok(await q(sa, systemApi.endpoints.getStatus)), ['ok', 'time'], 'status'))
  await check('POST /login, wrong password → 401, session untouched', async () => {
    const e = refused(await m(sa, authApi.endpoints.login, { login, password: 'wrong-password-x', remember: false }), 401)
    if (sa.getState().auth.status !== 'anonymous') throw new Error('session changed')
    return e.message
  })
  await check('POST /login as Superadmin → signedIn with the full profile', async () => {
    const d = ok(await m(sa, authApi.endpoints.login, { login, password, remember: false }))
    has(d.user, ['id', 'name', 'isAdmin', 'isSuperadmin', 'access'], 'Me')
    if (!d.user.isSuperadmin) throw new Error('this account is not the Superadmin')
    if (sa.getState().auth.status !== 'signedIn') throw new Error('store not signed in')
    saId = d.user.id
    return `${Object.keys(d.user.access).length} screens in access`
  })
  if (!saId) return failedCount()
  await check('GET /me', async () => {
    if (ok(await q(sa, authApi.endpoints.me)).id !== saId) throw new Error('another user')
  })
  await check('PATCH /me (Superadmin; same name)', async () => {
    const me = ok(await q(sa, authApi.endpoints.me))
    if (ok(await m(sa, authApi.endpoints.updateOwnProfile, { name: me.name })).name !== me.name) throw new Error('name changed')
  })

  // ------------------------------------------------------------------ company
  await check('GET /company + PATCH /company (same tagline)', async () => {
    const c = ok(await q(sa, companyApi.endpoints.getCompany))
    const d = ok(await m(sa, companyApi.endpoints.updateCompany, { tagline: c.tagline ?? '' }))
    if ((d.tagline ?? '') !== (c.tagline ?? '')) throw new Error('tagline changed')
    return c.name
  })

  // ------------------------------------------------------------------ roles
  await check('GET /roles + GET /roles/pages', async () => {
    const roles = ok(await q(sa, rolesApi.endpoints.getRoles))
    const pages = ok(await q(sa, rolesApi.endpoints.getRolePages))
    if (!roles.some((r: any) => r.system)) throw new Error('no fixed roles')
    return `${roles.length} roles, ${pages.length} pages`
  })
  await check('POST /roles + PATCH /roles/:id (expenses & products: view)', async () => {
    roleId = ok(await m(sa, rolesApi.endpoints.createRole, { name: `${RUN} role`, perms: { expenses: 'view' } })).id
    cleanup.roles.push(roleId)
    ok(await m(sa, rolesApi.endpoints.updateRole, { id: roleId, body: { perms: { expenses: 'view', products: 'view' } } }))
  })
  await check('PATCH a fixed role → refused', async () => {
    const fixed = ok(await q(sa, rolesApi.endpoints.getRoles)).find((r: any) => r.system)
    const r = await m(sa, rolesApi.endpoints.updateRole, { id: fixed.id, body: { name: 'x' } })
    if (!r.error) throw new Error('a fixed role was changed')
    return show(r.error)
  })

  // ------------------------------------------------------------------ users and admins
  await check('POST /users', async () => {
    userId = ok(await m(sa, usersApi.endpoints.createUser, { name: `${RUN} user`, email, password: pw, roleId })).id
    cleanup.users.push(userId)
  })
  await check('POST /users, same email → 409', async () => refused(await m(sa, usersApi.endpoints.createUser, { name: 'dup', email, password: pw, roleId }), 409).message)
  await check('POST /users, bad email → 400 with field issues', async () => {
    const e = refused(await m(sa, usersApi.endpoints.createUser, { name: 'x', email: 'not-an-email', password: pw, roleId }), 400)
    if (!e.issues?.length) throw new Error('no field issues')
    return 'fields: ' + e.issues.map((i: any) => i.path).join(', ')
  })
  await check('GET /users (search) + GET /users/:id + PATCH /users/:id', async () => {
    const p = ok(await q(sa, usersApi.endpoints.getUsers, { q: email, page: 1, size: 10 }))
    isPage(p, 'users')
    if (!p.items.some((x: any) => x.id === userId)) throw new Error('not found by search')
    ok(await q(sa, usersApi.endpoints.getUser, userId))
    if (!ok(await m(sa, usersApi.endpoints.updateUser, { id: userId, body: { name: `${RUN} user renamed` } })).name.includes('renamed')) throw new Error('not renamed')
  })
  await check('GET /admins + POST /admins (Superadmin only)', async () => {
    isPage(ok(await q(sa, usersApi.endpoints.getAdmins, { page: 1, size: 5 })), 'admins')
    adminId = ok(await m(sa, usersApi.endpoints.createAdmin, { name: `${RUN} admin`, email: adminEmail, password: adminPw })).id
    cleanup.users.push(adminId)
  })
  await check('Superadmin cannot hold or delete their own account', async () => {
    const a = await m(sa, usersApi.endpoints.holdUser, { id: saId, reason: 'x' })
    const b = await m(sa, usersApi.endpoints.deleteUser, saId)
    if (!a.error || !b.error) throw new Error('allowed!')
    return `${a.error.status}, ${b.error.status}`
  })

  // ------------------------------------------------------------------ an Admin: every screen, but people and roles are the Superadmin's
  const ad = makeStore()
  await check('Admin signs in with full screen access', async () => {
    const d = ok(await m(ad, authApi.endpoints.login, { login: adminEmail, password: adminPw, remember: false }))
    if (!d.user.isAdmin || d.user.isSuperadmin) throw new Error('not a plain admin')
    const limited = Object.entries(d.user.access).filter(([, lvl]) => lvl !== 'edit').map(([k]) => k)
    return limited.length ? 'not edit on: ' + limited.join(', ') : 'edit on every screen'
  })
  await check('Admin may list people and roles', async () => {
    isPage(ok(await q(ad, usersApi.endpoints.getUsers, { size: 5 })), 'users')
    ok(await q(ad, rolesApi.endpoints.getRoles))
  })
  await check('Admin may NOT create, edit or delete people (403)', async () => {
    const c = refused(await m(ad, usersApi.endpoints.createUser, { name: 'x', email: 'x-' + email, password: pw, roleId }), 403)
    refused(await m(ad, usersApi.endpoints.updateUser, { id: userId, body: { name: 'changed by admin' } }), 403)
    refused(await m(ad, usersApi.endpoints.deleteUser, userId), 403)
    return c.message
  })
  await check('Admin may NOT create, edit or delete roles (403)', async () => {
    const c = refused(await m(ad, rolesApi.endpoints.createRole, { name: `${RUN} admin-made role` }), 403)
    refused(await m(ad, rolesApi.endpoints.updateRole, { id: roleId, body: { name: 'changed by admin' } }), 403)
    refused(await m(ad, rolesApi.endpoints.deleteRole, roleId), 403)
    return c.message
  })
  await check('Admin may NOT open the admin registry or add admins (403)', async () => {
    refused(await q(ad, usersApi.endpoints.getAdmins, {}), 403)
    refused(await m(ad, usersApi.endpoints.createAdmin, { name: 'x', email: 'y-' + email, password: pw }), 403)
  })
  await check('Admin may set a staff password and hold/release staff', async () => {
    pw = newPassword('Set-by-admin')
    ok(await m(ad, usersApi.endpoints.setUserPassword, { id: userId, password: pw }), 'set password')
    ok(await m(ad, usersApi.endpoints.holdUser, { id: userId, reason: LABEL }), 'hold')
    ok(await m(ad, usersApi.endpoints.releaseUser, userId), 'release')
  })
  await check('Admin may NOT hold or reset another admin, or the Superadmin', async () => {
    const other = ok(await m(sa, usersApi.endpoints.createAdmin, { name: `${RUN} admin 2`, email: 'admin2-' + email, password: adminPw })).id
    cleanup.users.push(other)
    const h = await m(ad, usersApi.endpoints.holdUser, { id: other, reason: 'x' })
    const p = await m(ad, usersApi.endpoints.setUserPassword, { id: other, password: newPassword('x') })
    const s2 = await m(ad, usersApi.endpoints.holdUser, { id: saId, reason: 'x' })
    if (!h.error || !p.error || !s2.error) throw new Error('allowed!')
    return `${h.error.status}, ${p.error.status}, ${s2.error.status}`
  })
  await m(ad, authApi.endpoints.logout)

  // ------------------------------------------------------------------ the temporary user: permissions and sessions
  await check('test user signs in; access follows the role', async () => {
    const d = ok(await m(u, authApi.endpoints.login, { login: email, password: pw, remember: false }))
    if (d.user.access.expenses !== 'view' || d.user.access.products !== 'view' || d.user.isAdmin) throw new Error('unexpected access')
  })
  await check('test user: GET /users → 403', async () => refused(await q(u, usersApi.endpoints.getUsers, {}), 403).message)
  await check('test user: POST /expenses with view only → 403', async () =>
    refused(await m(u, expensesApi.endpoints.addExpense, { date: today, head: 'x', amount: 1, method: 'cash' }), 403).message)
  await check('test user: GET /expenses → ok', async () => isPage(ok(await q(u, expensesApi.endpoints.getExpenses, {})), 'expenses'))
  await check('POST /me/password → this device stays, other devices end', async () => {
    const other = makeStore()
    ok(await m(other, authApi.endpoints.login, { login: email, password: pw, remember: false }))
    const next = newPassword('Own-pass')
    ok(await m(u, authApi.endpoints.changeOwnPassword, { current: pw, next }))
    pw = next
    await q(other, authApi.endpoints.me)
    if (other.getState().auth.status !== 'expired') throw new Error('other device still signed in')
    ok(await q(u, authApi.endpoints.me), 'this device')
  })
  await check('POST /logout-others', async () => has(ok(await m(u, authApi.endpoints.logoutOthers)), ['ended'], 'logout-others'))
  await check('POST /users/:id/hold → the user is signed out; sign-in refused', async () => {
    ok(await m(sa, usersApi.endpoints.holdUser, { id: userId, reason: LABEL }))
    await q(u, authApi.endpoints.me)
    if (u.getState().auth.status !== 'expired') throw new Error('still signed in')
    return refused(await m(u, authApi.endpoints.login, { login: email, password: pw, remember: false }), 403).message
  })
  await check('POST /users/:id/release + /password (admin sets) + /unlock', async () => {
    ok(await m(sa, usersApi.endpoints.releaseUser, userId))
    pw = newPassword('Admin-set')
    ok(await m(sa, usersApi.endpoints.setUserPassword, { id: userId, password: pw }))
    ok(await m(u, authApi.endpoints.login, { login: email, password: pw, remember: false }), 'sign-in with the new password')
    ok(await m(sa, usersApi.endpoints.unlockUser, userId))
  })
  await check('POST /logout → anonymous', async () => {
    await m(u, authApi.endpoints.logout)
    if (u.getState().auth.status !== 'anonymous') throw new Error(u.getState().auth.status)
  })

  // ------------------------------------------------------------------ forgot password
  if (mailLog) {
    await check('forgot → wrong code → right code → reset → code cannot be reused → sign in', async () => {
      const f = ok(await m(u, authApi.endpoints.forgotPassword, { login: email }))
      has(f, ['message', 'expiresInMinutes'], 'forgot')
      const unknown = ok(await m(u, authApi.endpoints.forgotPassword, { login: 'nobody-' + email }))
      if (unknown.message !== f.message) throw new Error('the answer reveals whether the account exists')
      await sleep(1500)
      const code = codeFromLog(mailLog, email)
      if (!code) throw new Error('no code in ' + mailLog)
      const wrong = refused(await m(u, authApi.endpoints.verifyResetCode, { login: email, code: code === '000000' ? '111111' : '000000' }), 400)
      ok(await m(u, authApi.endpoints.verifyResetCode, { login: email, code: `${code.slice(0, 3)} ${code.slice(3)}` }), 'verify (with a space)')
      pw = newPassword('Reset-pass')
      ok(await m(u, authApi.endpoints.resetPassword, { login: email, code, password: pw }), 'reset')
      if (!(await m(u, authApi.endpoints.resetPassword, { login: email, code, password: pw + 'y' })).error) throw new Error('the code worked twice')
      ok(await m(u, authApi.endpoints.login, { login: email, password: pw, remember: false }), 'sign-in after reset')
      return `wrong code: "${wrong.message}"`
    })
  } else {
    console.log('SKIP  forgot password (set API_TEST_MAIL_LOG to exin-be\'s log folder)')
  }
  // signed in again for the checks below
  if (u.getState().auth.status !== 'signedIn') await m(u, authApi.endpoints.login, { login: email, password: pw, remember: false })

  // ------------------------------------------------------------------ products and stock
  await check('categories: GET, and the test category exists', async () => {
    const cats = ok(await q(sa, productsApi.endpoints.getCategories))
    if (!cats.some((c: any) => c.name === `${LABEL} category`)) ok(await m(sa, productsApi.endpoints.createCategory, { name: `${LABEL} category` }))
  })
  await check('POST /barcodes/new', async () => {
    barcode = ok(await m(sa, barcodeApi.endpoints.newBarcode)).barcode
    if (!/^\d{13}$/.test(barcode)) throw new Error('not EAN-13: ' + barcode)
    return barcode
  })
  await check('test product: reuse the archived one, or POST /products', async () => {
    const found = ok(await q(sa, productsApi.endpoints.getProducts, { q: `${LABEL} soap`, archived: true, size: 5 })).items[0]
    if (found) {
      productId = found.id
      ok(await m(sa, productsApi.endpoints.restoreProduct, productId))
      return 'restored ' + productId
    }
    const cat = ok(await q(sa, productsApi.endpoints.getCategories)).find((c: any) => c.name === `${LABEL} category`)
    productId = ok(await m(sa, productsApi.endpoints.createProduct, { name: `${LABEL} soap`, unit: 'pcs', cost: 40, price: 55, lowAt: 5, categoryId: cat?.id, barcode, perCarton: 24 })).id
    return 'created ' + productId
  })
  await check('GET /products (search) + GET /products/:id', async () => {
    const p = ok(await q(sa, productsApi.endpoints.getProducts, { q: `${LABEL} soap`, page: 1, size: 10 }))
    isPage(p, 'products')
    if (!p.items.some((x: any) => x.id === productId)) throw new Error('not in the list')
    const one = ok(await q(sa, productsApi.endpoints.getProduct, productId))
    barcode = one.barcode ?? barcode
  })
  await check('PATCH /products/:id writes the answer into the cache', async () => {
    await sa.dispatch(productsApi.endpoints.getProduct.initiate(productId) as any)
    const price = () => (productsApi.endpoints.getProduct.select(productId)(sa.getState() as any).data as any)?.price
    const next = price() === 61 ? 62 : 61
    ok(await m(sa, productsApi.endpoints.updateProduct, { id: productId, body: { price: next } }))
    await sleep(50)
    if (price() !== next) throw new Error(`cache has ${price()}, expected ${next}`)
  })
  await check('POST /stock/adjust: +30, −40 (below-zero warning), +10', async () => {
    ok(await m(sa, productsApi.endpoints.adjustStock, { productId, qty: 30, reason: 'opening', note: RUN, date: today }))
    const b = ok(await m(sa, productsApi.endpoints.adjustStock, { productId, qty: -40, reason: 'damage', note: RUN, date: today }))
    ok(await m(sa, productsApi.endpoints.adjustStock, { productId, qty: 10, reason: 'correction', note: RUN, date: today }))
    return 'warning: ' + (b.warning ?? '(none – stock was above 40 already)')
  })
  await check('stock adjust dated in the future → 400', async () =>
    {
      const e = refused(await m(sa, productsApi.endpoints.adjustStock, { productId, qty: 1, reason: 'correction', date: '2099-01-01' }), 400)
      if (!/future/i.test(e.message)) throw new Error('refused for another reason: ' + e.message)
      return e.message
    })
  await check('GET /products/:id/stock-moves', async () => isPage(ok(await q(sa, productsApi.endpoints.getStockMoves, { id: productId, page: 1, size: 10 })), 'moves'))
  await check('cost is hidden from a role without "see costs"', async () => {
    if (ok(await q(u, productsApi.endpoints.getProduct, productId)).cost !== undefined) throw new Error('test user sees cost')
    const c = ok(await q(sa, productsApi.endpoints.getProduct, productId)).cost
    if (c === undefined) throw new Error('Superadmin sees no cost')
    return `Superadmin sees ${c}, test user nothing`
  })

  // ------------------------------------------------------------------ barcodes
  await check('POST /scan lookup: unit counts 1, carton counts 24', async () => {
    const a = ok(await m(sa, barcodeApi.endpoints.scan, { mode: 'lookup', text: barcode }))
    const b = ok(await m(sa, barcodeApi.endpoints.scan, { mode: 'lookup', text: barcode + '*24' }))
    if (a.qty !== 1 || b.qty !== 24) throw new Error(`qty ${a.qty} / ${b.qty}`)
  })
  await check('POST /scan stock_count + delivery without a bill (refused politely)', async () => {
    ok(await m(sa, barcodeApi.endpoints.scan, { mode: 'stock_count', text: barcode }))
    const r = ok(await m(sa, barcodeApi.endpoints.scan, { mode: 'delivery', text: barcode, ref: 'SB-999999' }))
    if (r.ok) throw new Error('accepted a delivery for an unknown bill')
    return r.message
  })
  await check('GET /scans + POST /barcodes/labels', async () => {
    isPage(ok(await q(sa, barcodeApi.endpoints.getScans, { page: 1, size: 5 })), 'scans')
    const l = ok(await m(sa, barcodeApi.endpoints.labels, { productIds: [productId], kind: 'carton' }))
    if (!l[0]?.ok) throw new Error(JSON.stringify(l[0]))
    return l[0].text
  })
  await check('POST /products/:id/archive', async () => {
    if (!ok(await m(sa, productsApi.endpoints.archiveProduct, productId))) throw new Error('no answer')
  })

  // ------------------------------------------------------------------ files and expenses
  await check('POST /files (PNG) + wrong type refused', async () => {
    fileId = ok(await m(sa, filesApi.endpoints.uploadFile, { name: 'api-test.png', type: 'image/png', data: PNG })).id
    const r = await m(sa, filesApi.endpoints.uploadFile, { name: 'x.exe', type: 'application/x-msdownload', data: PNG })
    if (!r.error) throw new Error('an .exe was accepted')
    return show(r.error)
  })
  await check('GET /files/:id/link + download with the token', async () => {
    has(ok(await q(sa, filesApi.endpoints.getFileLink, fileId)), ['url', 'fallback'], 'link')
    const res = await fetch(`${API_URL}/files/${fileId}/download`, { headers: { Authorization: `Bearer ${sa.getState().auth.token}` } })
    if (!res.ok) throw new Error('download ' + res.status)
    return `${(await res.arrayBuffer()).byteLength} bytes, ${res.headers.get('content-type')}`
  })
  await check('GET /expenses/heads + overview', async () => {
    ok(await q(sa, expensesApi.endpoints.getExpenseHeads))
    ok(await q(sa, expensesApi.endpoints.getExpenseOverview, {}))
  })
  await check('POST /expenses with a receipt; future date → 400', async () => {
    expenseId = ok(await m(sa, expensesApi.endpoints.addExpense, { date: today, head: LABEL, details: RUN, amount: 1, method: 'cash', attachments: [fileId] })).id
    return refused(await m(sa, expensesApi.endpoints.addExpense, { date: '2099-01-01', head: LABEL, amount: 1, method: 'cash' }), 400).message
  })
  await check('GET /expenses (by head, with totalAmount) + GET /expenses/heads/:head', async () => {
    const p = ok(await q(sa, expensesApi.endpoints.getExpenses, { head: LABEL }))
    isPage(p, 'expenses')
    has(p, ['totalAmount'], 'expenses')
    ok(await q(sa, expensesApi.endpoints.getExpenseHead, { head: LABEL }))
  })
  await check('attach + detach + delete a second file', async () => {
    const f = ok(await m(sa, filesApi.endpoints.uploadFile, { name: 'api-test-2.png', type: 'image/png', data: PNG }))
    const a = ok(await m(sa, filesApi.endpoints.attachFile, { target: 'expense', id: expenseId, file: f.id }))
    const d = ok(await m(sa, filesApi.endpoints.detachFile, { target: 'expense', id: expenseId, file: f.id }))
    ok(await m(sa, filesApi.endpoints.deleteFile, f.id))
    return `${a.attachments.length} → ${d.attachments.length} attachments`
  })
  await check('expense account: bill 100 − payment 40 = due 60; entries removed; deactivated', async () => {
    const list = ok(await q(sa, expensesApi.endpoints.getExpenseAccounts))
    const accounts: any[] = Array.isArray(list) ? list : list.accounts ?? list.items ?? []
    const acc = accounts.find((a) => a.name === `${LABEL} rent`)
      ?? ok(await m(sa, expensesApi.endpoints.createExpenseAccount, { name: `${LABEL} rent`, head: LABEL, frequency: 'variable', start: today }))
    const before = ok(await q(sa, expensesApi.endpoints.getExpenseStatement, { id: acc.id })).balance
    const bill = ok(await m(sa, expensesApi.endpoints.addExpenseEntry, { accountId: acc.id, date: today, kind: 'bill', period: today, amount: 100 }))
    const pay = ok(await m(sa, expensesApi.endpoints.addExpenseEntry, { accountId: acc.id, date: today, kind: 'payment', amount: 40, method: 'cash' }))
    const after = ok(await q(sa, expensesApi.endpoints.getExpenseStatement, { id: acc.id })).balance
    ok(await m(sa, expensesApi.endpoints.removeExpenseEntry, { id: pay.id, accountId: acc.id }))
    ok(await m(sa, expensesApi.endpoints.removeExpenseEntry, { id: bill.id, accountId: acc.id }))
    ok(await m(sa, expensesApi.endpoints.updateExpenseAccount, { id: acc.id, body: { name: acc.name, head: LABEL, frequency: 'variable', start: acc.start ?? today, active: false } }))
    if (after - before !== 60) throw new Error(`balance moved by ${after - before}, expected 60`)
  })

  // ------------------------------------------------------------------ email
  await check('GET /emails + POST /emails/test + retry a sent email (refused)', async () => {
    const p = ok(await q(sa, systemApi.endpoints.getEmails, { page: 1, size: 5 }))
    isPage(p, 'emails')
    const t = ok(await m(sa, systemApi.endpoints.sendTestEmail, {}))
    const sent = p.items.find((e: any) => e.status === 'sent')
    const r = sent ? await m(sa, systemApi.endpoints.retryEmail, sent.id) : null
    if (r && !r.error) throw new Error('a sent email was retried')
    return `test email: ${t.status ?? 'ok'}`
  })

  // ------------------------------------------------------------------ cleanup
  await check('cleanup: DELETE test users and role; a deleted user is signed out', async () => {
    for (const id of cleanup.users) ok(await m(sa, usersApi.endpoints.deleteUser, id), 'delete user')
    for (const id of cleanup.roles) ok(await m(sa, rolesApi.endpoints.deleteRole, id), 'delete role')
    await q(u, authApi.endpoints.me)
    if (u.getState().auth.status !== 'expired') throw new Error('deleted user still signed in: ' + u.getState().auth.status)
    return `${cleanup.users.length} users, ${cleanup.roles.length} role removed`
  })
  await check('POST /logout (Superadmin)', async () => {
    await m(sa, authApi.endpoints.logout)
    if (sa.getState().auth.status !== 'anonymous') throw new Error('still signed in')
  })
  return failedCount()
}
