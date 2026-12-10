# Frontend development guide: the exin-be API

How the React app talks to the NestJS backend (`exin-be`): setup, sign-in, permissions, every
endpoint, errors, and the patterns to follow when you build a screen.

The integration code lives in **`src/core/backend/`**. Screens import from `@/core/backend` and
its endpoint, hook and util files (see "Importing"), and never call `fetch` themselves.

## Contents

1. [Setup](#1-setup)
2. [How it is built](#2-how-it-is-built)
3. [Sign-in and sessions](#3-sign-in-and-sessions)
4. [Roles and permissions](#4-roles-and-permissions)
5. [Data rules: dates, money, paging](#5-data-rules-dates-money-paging)
6. [Errors](#6-errors)
7. [Limits](#7-limits)
8. [Endpoint reference](#8-endpoint-reference)
9. [Patterns for screens](#9-patterns-for-screens)
10. [Adding an endpoint](#10-adding-an-endpoint)
11. [Rules and checklist](#11-rules-and-checklist)
12. [Troubleshooting](#12-troubleshooting)

---

## 1. Setup

**Run the backend** (in `exin-be/`):

```bash
npm install
npm run start:dev          # API on http://localhost:3000 (the next free port if 3000 is taken)
```

**Point the app at it** (in this repo):

```bash
npm install                # includes @reduxjs/toolkit and react-redux
# .env
VITE_API_URL=http://localhost:3000
npm run dev                # app on http://localhost:5173
```

The backend allows requests from `http://localhost:5173` in development (`CORS_ORIGINS` in its
`.env`). Add your production app address there before deploying.

If `VITE_API_URL` is not set, the app calls `/api/v1` on its own address. Use that only behind a
rewrite or proxy that forwards `/api` to the backend.

**Wrap the app once** in `src/main.tsx`:

```tsx
import { BackendProvider } from '@/core/backend'

createRoot(root).render(
  <StrictMode>
    <BackendProvider>
      <App />
    </BackendProvider>
  </StrictMode>,
)
```

`BackendProvider` provides the Redux store. It also:
- confirms a remembered session with `GET /api/me`;
- if the server cannot be reached for that, keeps the token (status `unreachable`) and checks again
  with growing waits, and at once when the network comes back;
- signs this tab out when another tab signs out, and signs it in when another tab signs in with
  "remember me".

Put `<ConnectionBanner />` at the top of the signed-in layout (the Shell already has it). It shows
"You are offline" or "The server is busy, trying again in 12 s [Try now]" and nothing otherwise.

**Production builds refuse an unsafe `VITE_API_URL`**: plain `http://` (except localhost), an
invalid address, or one with a user name or password. Every request then fails with
`kind: 'config'` instead of sending the session token where it could be read.

---

## 2. How it is built

### Two layers: the books bridge and the hooks

**The app's screens** (`src/features/*`, the menu in `src/app/Shell.tsx`) are the original ones,
unchanged. They read the company's books with `useBooks()` and change them with
`act(name, payload)`. On the server that store is `src/core/books/BooksBridge.tsx`:

| Piece | What it does |
|---|---|
| `GET /books?v=` | the books in the app's own `Db` format, **filtered for the signed-in role** on the server (screens the role can't open are empty, costs are 0 without "see costs"). Checked with `GET /books/version` every 15 s and on window focus; downloaded again only when something changed |
| `act(name, payload)` | applies the change on screen at once (`applyAction`), then sends the matching REST call(s) from `src/core/books/commands.ts` – one change at a time, in order (`src/core/books/sync.ts`) |
| after a burst | **one** download of the books for all the changes made together, not one per change |
| a new record | keeps its temporary id on screen. When the server answers with the real id, later changes that refer to it are rewritten to that id, and only those wait for fresh books – so "change the dealer I just made" is a change, never a second dealer |
| no connection | connection lost, timeout or server resting: the change **stays on screen and queued** (the sheet closes; the status says offline) and is sent again when the network is back or on the next 15 s check – with the **same `Idempotency-Key`**, so it can never be saved twice |
| a refusal | any other answer stops the queue, rolls the screen back to the server's books, and gives the server's `error` to the open sheet (`saveNow()`) and the notice. Server faults (5xx) add the `requestId` as a reference |
| `commands.ts` | all 133 actions → exin-be routes, including the logo (`saveCompany` → `POST`/`DELETE /company/logo`) and restoring a backup (`replaceAll` → `POST /books/restore`, 200 s limit, never repeated automatically). Numbered records (bills, orders, shipments…) carry their number as `id` and their database id as `uuid`; `ref()` picks the one the route needs |
| alerts | worked out from the books on screen (same ids as the server's); **read state is the server's**, per person, so it follows them to every device (`endpoints/notifications.api.ts`) |
| `legacy.ts` | the screens' few direct calls (`call`, `users`, `leave`, `attend`, `workReport`) translated to the new paths |
| Backup → Restore | Settings → Backup sends `POST /books/restore?dryRun=false` itself (`call`, 200 s limit, never repeated). A backup that would empty the books or leave fewer than half the records answers **409 `CONFIRM_REQUIRED`** with `detail.books` / `detail.backup` counts; the card shows them, asks, and sends the same file again with `&confirm=replace`. Every real restore keeps the books it replaced: **Undo last restore** appears when `GET /books/restore/last` says `saved: true` and calls `POST /books/restore/undo` (undo is itself undoable). Older servers without these routes answer 404, so the button stays hidden |
| Parcels → Update all statuses | one `POST /parcels/refresh` → `{ checked, changed, failed[] }`; on a server without it (404) it falls back to `POST /parcels/:id/refresh` per parcel |
| Error details | an error body's extra fields (anything besides `error`, `code`, `requestId`, `issues`, `fields`, `retryable`, `constraint`) reach screens as `ApiQueryError.detail` / `ApiError.detail`, with `ApiError.code` |
| My account | click your name in the menu (or Settings → My account): your details (`PATCH /me`, Superadmin; others read-only), change password (`POST /me/password`, other devices are signed out), and every signed-in device (`GET /me/sessions`, sign out one with `DELETE /me/sessions/:id`, or all others with `POST /logout-others`) |
| Users | Settings → Users lists the books' users with status, phone and last sign-in from `GET /users`. The user sheet: details, role (not your own), linked employee (`PATCH /users/:id`, Superadmin), a new password (`POST /users/:id/password`), hold with a reason / release (`/hold`, `/release`), unlock after wrong passwords (`/unlock`), remove (`DELETE`, Superadmin) |
| Roles | `saveRole` never sends `settings` or `my-work` in `perms`: the server refuses them (Settings is admins only; My work follows the linked employee) |
| Waiting | `app/ApiActivity.tsx`: a 3 px bar at the top while any request the person caused is open (after 250 ms; background polls are ignored). Sign-out shows a full-screen "Signing out…" and first gives pending changes up to 5 s to reach the server |
| Bill approval | Sell: admins see **Approve and print** (`final: true`); everyone else **Send for approval** (`submit: true` → `pending`). Admins approve (`POST /invoices/:id/approve`) or decline with a reason (`POST /invoices/:id/decline`) from "Waiting for your approval" or the bill sheet. Not-final bills: **Edit** (`#/sell/edit/<id>`, PUT) and **Delete** (DELETE). Only final bills count anywhere; stock moves on delivery. Spec: docs/backend/11 |
| Bill copies | `InvoiceDoc copy="customer" \| "office"`; `InvoiceCopies` prints both (each on its own page). The office copy adds the company costs (`officeCosts`), what is left after them, the office note and who sent / approved it. Company costs become expenses when the bill is approved |
| Correct records | Administration → **Correct records** (`src/features/corrections`): only for `me.records` (the Superadmin, or an admin granted it). Pick a kind (payments received, supplier and factory payments, factory bills, expenses, advances, salary payments, transfers, tax payments, returns, stock adjustments, workshop runs, final bills); a sheet sends **only the changed fields plus a reason** (`PATCH /<kind>/:id`) or removes with `DELETE /<kind>/:id?reason=`. The server's 400/403/404/409 message is shown in the sheet as it is |
| Rights for admins | People/Admins → open an admin → "Correcting saved records": two boxes → `PUT /admins/:id/grants { grants }` (Superadmin only). `useSession().records` comes from `GET /me` (older servers: the Superadmin only) |
| Screen check | `npm run test:screens` draws every screen, tab and sheet (demo books in memory; `EXIN_BE_ENV=…/exin-be/.env` for the real books, read-only) |
| No demo data | the app never loads sample bills or sample parcels, and the simulated "demo" courier is not offered (default courier: Manual). Courier **test mode** stays as a switch for trying bookings without keys; it is off for a new company |
| `npm run test:commands` | proves every action reaches a route exin-be really has |
| `npm run test:api` | also tests the sync against a fake server: order, one download per burst, temporary ids, offline hold with the same key, roll-back |

Profit is computed, so the server can't blank it in the snapshot: screens keep hiding it with
`useSee()`. **Sign-in, the session, retries and the connection banner** stay with
`@/core/backend` (below) – the bridge uses its `baseQuery`, so every rule in "Every request"
applies to the screens too.

**Hooks** (`@/core/backend`, RTK Query) are for anything new: every route has one (§8).


**Redux Toolkit + RTK Query.** RTK Query is a data layer: you describe an endpoint once and it
generates a typed React hook, with caching, request de-duplication and automatic refreshing.

```
src/core/backend/
  config.ts             API address (+ safety check), timeouts, cache, retry & breaker numbers
  types.ts              request and response shapes of the core areas (mirrors the backend)
  business.types.ts     response shapes of the business areas (sales, buying, factory, trade, …)
  api.requests.ts       GENERATED – a type for every request body and query the server validates
  errors.ts             ApiQueryError + errorMessage() / fieldErrors() / isCode()
  baseQuery.ts          the request pipeline (see "Every request" below)
  resilience/           circuitBreaker.ts – breaker, jittered backoff, Retry-After parsing
  connection/           connectionSlice – online? server ok / resting / probing?
  api.ts                the RTK Query API + cache tag names
  endpoints/            one file per backend area – hooks are generated here
    auth.api.ts  users.api.ts  roles.api.ts  company.api.ts  files.api.ts
    products.api.ts  barcode.api.ts  expenses.api.ts  system.api.ts
    sales.api.ts  purchasing.api.ts  factory.api.ts  trade.api.ts  logistics.api.ts
    people.api.ts  finance.api.ts                hand-written, typed answers
    more.api.ts         GENERATED – a hook for every other route (see "Every route has a hook")
  session/              authSlice (who is signed in) · tokenStorage (remember me)
  store.ts              the store + side effects (session, breaker → connection, online/offline)
  hooks/                useSession · useCan · useCanSee · useDebouncedValue · useScanDesk
  components/           ConnectionBanner · QueryState · ErrorDetails (+ backend.css)
  utils/files.ts        prepareUpload · downloadFile
  BackendProvider.tsx   wrap the app once
  index.ts              the CORE only (see "Importing" below)
```

### Importing (code splitting)

`@/core/backend` holds only what every screen needs: provider, store, session and permission
hooks, errors, connection state, the shared components and sign-in. **Feature areas are imported
from their own file**, so each lazily loaded screen carries only the endpoints it uses:

```tsx
import { QueryState, errorMessage, useCan } from '@/core/backend'
import { useGetProductsQuery, useAdjustStockMutation } from '@/core/backend/endpoints/products.api'
import { useScanDesk } from '@/core/backend/hooks/useScanDesk'
import { prepareUpload, downloadFile } from '@/core/backend/utils/files'
```

Importing an endpoint file from `index.ts` would put that area into the first download for every
user. Don't.

### Every request

`baseQuery.ts` runs these steps, in order, for every call:

1. **Refuse without sending** when the server address is unsafe (`kind: 'config'`), the device is
   offline (`kind: 'network'`), or the circuit breaker is open (`kind: 'unavailable'`, with
   `retryAt`).
2. **Headers**: `Authorization: Bearer …`, `Accept: application/json`, a new `X-Request-Id` per
   attempt (a UUID the server logs), and on writes an `Idempotency-Key` – **one per change**, kept
   for every attempt of that change. A new save (a new call of the mutation) gets a new key.
3. **30 s timeout**, then one error shape (`ApiQueryError`) carrying the request id.
4. **Circuit breaker**: no connection, timeouts, 502, 503 and 504 count as failures. After **4 in a
   row**, requests stop for **5 s** (doubling up to 60 s, with random jitter), then **one** request
   probes. Any other answer, even a 404, proves the server is alive and closes the breaker.
   429/503 with `Retry-After` pause all requests for as long as the server asked (up to 5 min),
   except a 429 from a route with its own limit (`login`, `password/*`, `me/password`,
   `emails/test`, `scan`), which only concerns that route. When a pause ends, the app probes
   `GET /status` by itself; once the server answers, everything on screen refetches, so screens
   that failed while it was down recover without a click. A cancelled probe frees its slot.
5. **401** on a signed-in request ends the session once, whatever screen asked, but only if the
   request carried the **current** token: a late 401 for an old session never signs out a newer
   one. A 403 ends the session only for the exact message "Your account is on hold…".
   Answers without the API's `{ error }` body (a proxy's HTML 413 or 502) get a message for their
   status instead of a generic one.
6. **Retries**, at most 2, waiting a random time between 0 and 400 ms · 2ⁿ, never while offline
   or while the breaker is open:
   - **reads** (GET) on transient failures (no connection, timeout, 408, 429, 502–504) or when the
     answer says `retryable`;
   - **writes** only while signed in, and only when the outcome is unknown (timeout, connection
     lost) or the answer says `retryable` (`IN_PROGRESS`, `CONCURRENT_UPDATE`, `TX_TIMEOUT`,
     `DB_UNAVAILABLE`…). The same `Idempotency-Key` goes with every attempt, so the server returns
     the first answer and nothing is saved twice. Sign-in, password codes, own password change,
     test email, scans and sign-out are **never** repeated.

   A write that is being retried keeps its mutation's `isLoading` true, so a disabled submit button
   stays disabled until the final answer.

### Under heavy traffic

These are what keep thousands of open browsers from overloading the server:

| Protection | Effect |
|---|---|
| Cache + de-duplication | Many components, one request; reopening a screen within 30 s sends nothing |
| No refetch on window focus | Switching tabs sends nothing |
| Full-jitter backoff | Browsers that failed together do not retry together |
| Circuit breaker | A struggling server gets a rest instead of a retry storm; jittered cool-downs spread the probes |
| `Retry-After` honoured | The server decides how long clients wait |
| Offline fast-fail | No requests that cannot succeed |
| Writes retried only with the same `Idempotency-Key` | A slow or lost save is never saved twice |

They protect the server; they don't add capacity to it. Capacity is the backend's job: load-test it
before launch (see Troubleshooting).

### What you get for free

| Feature | What it means for you |
|---|---|
| **Caching** | Data is kept for 60 s after the last screen stops using it. Reopening a screen within 30 s of its last fetch shows it instantly. |
| **De-duplication** | Ten components calling `useGetRolesQuery()` make one request. |
| **Automatic refresh** | After a change, exactly the affected data reloads. Holding a user refreshes that user and the user lists, nothing else. You never call `refetch()` after a mutation. |
| **Retries** | Reads (GET) retry twice, with jittered backoff, when the connection drops, a request times out, or the server is busy (408, 429, 502–504). Writes are sent again only when the outcome is unknown or the server says `retryable`, always with the same `Idempotency-Key`, so nothing is saved twice. |
| **Circuit breaker** | After 4 "server unavailable" failures in a row, requests pause briefly instead of piling on. |
| **Reconnect** | When the network comes back, or the server answers again after a pause, visible data refetches. |
| **Request ids** | Every request carries `X-Request-Id`; errors show it so support can find the exact log line. |
| **Code splitting** | Each `endpoints/*.api.ts` injects itself; a screen only loads what it imports. |

### Hook names

For an endpoint named `getUsers`, RTK Query generates:

| Hook | Use |
|---|---|
| `useGetUsersQuery(args, options?)` | Load on render, cache, refresh |
| `useLazyGetUsersQuery()` | Load when you call the trigger (e.g. on a button) |
| `useCreateUserMutation()` | Returns `[trigger, state]` for changes |

`options` worth knowing: `skip: true` (don't load yet), `pollingInterval: 60_000`,
`refetchOnMountOrArgChange: true`, and `selectFromResult` (re-render only when a part changes).

---

## 3. Sign-in and sessions

People sign in with **email or phone** and the password an admin gave them. The phone can be
typed in any form: `01711-223344`, `+8801711223344` and `8801711223344` all work.

```tsx
const [login, { isLoading, error }] = useLoginMutation()
const { reason } = useSession()   // why the last session ended, e.g. account on hold

await login({ login: emailOrPhone, password, remember }).unwrap()
```

`remember: false` keeps the session only until the tab closes. Offer it as "Keep me signed in" and
default it to off on shared computers.

### Session states (`useSession().status`)

| Status | Meaning | Show |
|---|---|---|
| `anonymous` | No token | Sign-in screen |
| `checking` | A remembered token is being confirmed (`GET /me`) | A loading screen – do not flash the sign-in screen |
| `unreachable` | A remembered token, but the server could not be reached to confirm it (or the app's server address is unsafe, `kind: 'config'`). Retried automatically | "Can't reach the server, retrying…" with `reason` – **not** the sign-in screen |
| `signedIn` | Confirmed; `user` holds the profile and access levels | The app |
| `expired` | The server refused the token (401, "Your account is on hold", or any other refusal of `GET /me`) | Sign-in screen with `reason` |

```tsx
function Root() {
  const { status, reason } = useSession()
  if (status === 'checking') return <Splash />
  if (status === 'unreachable') return <Splash notice={reason} />
  if (status !== 'signedIn') return <SignIn notice={reason} />
  return <App />
}
```

### When a session ends by itself

The server ends sessions immediately when:
- an admin puts the account on hold;
- an admin sets a new password for it;
- the account is deleted;
- the person changes their own password (other devices only);
- the token passes 30 days without use.

The next request then gets **401**. The app signs out everywhere at once and **wipes all cached
data**. You don't handle this per screen.

Signing out:

```tsx
const [logout] = useLogoutMutation()
await logout()    // signs out locally even if the server can't be reached; never retried
```

### Wrong passwords

After **8** wrong passwords the account is locked for **10 minutes** (status 429, with a message
saying how long). The owner gets an email, and an admin can unlock it early. The sign-in route also
allows only **10 attempts per minute per IP**.

### Forgot password

Three public calls; build them as three small screens on the sign-in page.

```tsx
const [forgot] = useForgotPasswordMutation()
const [verify] = useVerifyResetCodeMutation()
const [reset] = useResetPasswordMutation()

// 1. "Email or phone" → always the same answer, so show `message` and go to the code screen
const { message, expiresInMinutes } = await forgot({ login }).unwrap()

// 2. "6-digit code" (optional step – lets you show the code screen's error before asking for a password)
await verify({ login, code }).unwrap()

// 3. "New password" → every session of the account ends; send them to sign in
const { message: done } = await reset({ login, code, password }).unwrap()
```

How it behaves:
- The code is emailed to the account's **email** (an account with only a phone number gets no
  email: they ask an admin).
- The answer to step 1 is identical whether the account exists or not. Never say "no such account".
- A code works for **10 minutes**, **once**, with **5 tries** (step 2 and 3 each count as a try).
  Wrong code → `"The code is wrong. N tries left."`; then `"Too many wrong codes. Ask for a new one."`.
- At most one code a minute and five an hour per account; a new code cancels the previous one.
  "Send again" can simply call step 1 again (after 60 s).
- Spaces and dashes in the code are ignored (`042 917` works). Use `inputMode="numeric"` and
  `autoComplete="one-time-code"` on the input.
- Accounts on hold cannot reset (`403`, "Your account is on hold").
- After the reset the person gets a "your password was changed" email.

---

## 4. Roles and permissions

| Role | How many | Can do |
|---|---|---|
| **Superadmin** | exactly one | Everything. The only one who creates, edits and deletes people and roles, and manages admins. |
| **Admin** | any | Every screen and company settings. Sees people and roles; sets passwords and holds, releases or unlocks staff accounts (not admins or the Superadmin). Cannot create, edit or delete people or roles. |
| **Accountant, Sales, Warehouse, Staff, custom** | any | The screens an admin gives the role: `none`, `view` or `edit` per screen. |

### Use the profile, not the role name

`GET /api/me` returns `access`: the level for **every** screen, computed by the server with the
same rules it enforces. Base menus and buttons on it:

```tsx
const canEdit = useCan('expenses', 'edit')     // false → hide "Add expense"
const canSee = useCan('reports')               // 'view' or better
const showCost = useCanSee('cost')             // buying prices
const { isAdmin, isSuperadmin } = useSession()
```

Never write `if (user.role.key === 'accountant')`. Admins can change what each role may do at any
time, and `access` already reflects that.

Hiding a button is only for the user's convenience. **The server checks every request again**, so
treat a 403 as normal: show the message.

### Screen ids (`PageId`)

`dashboard`, `factory-orders`, `suppliers`, `imports`, `trade`, `customs`, `products`,
`raw-materials`, `warehouse`, `transport`, `courier`, `deliveries`, `messages`, `sell`, `dealers`,
`sales-analytics`, `insights`, `cashbook`, `employees`, `attendance`, `staff-reports`, `expenses`,
`accounts`, `fixed-assets`, `investors`, `reports`, `settings` (admins only), `my-work` (anyone
linked to an employee).

Some screens **inherit** from others until an admin sets them. For example, `deliveries` follows
`sell`, `products` and `transport`, and `expenses` follows `cashbook`. `access` already includes
this.

### Costs and profit

Roles without "see costs" **do not receive** cost fields at all: `Product.cost` is missing from the
response, and so is `StockMove.unitCost`. Always treat them as optional:

```tsx
{product.cost !== undefined && <Money value={product.cost} />}
```

---

## 5. Data rules: dates, money, paging

| Kind | In JSON | Example |
|---|---|---|
| Business day | `'YYYY-MM-DD'` string | `"2026-11-25"` – send and display as is; **never** `new Date()` it (time zones shift the day) |
| Moment | ISO timestamp | `"2026-11-25T08:15:02.123Z"` – show in local time |
| Money | number, at most 2 decimals | `1500.5` |
| Quantity | number, at most 3 decimals | `12.125` |
| Ids | UUID strings; file ids are short strings | |
| "Today" | the business day in **Asia/Dhaka** | Future dates are refused for expenses and stock adjustments |

Today's business day for a date input:

```ts
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date()) // '2026-11-25'
```

### Paging

Every list takes `?page=1&size=25` (`size` is at most 200) and returns:

```json
{ "items": [ ... ], "page": 1, "size": 25, "total": 134, "pages": 6 }
```

While the next page loads, the hook's `data` keeps the previous page. Use `isFetching` for a small
spinner, not a full loading state.

### Empty values

In edit forms, send `""` or `null` to **clear** an optional field (`email`, `phone`, `employeeId`,
`barcode` …). Leave the key out to **keep** the current value.

---

## 6. Errors

Every error from the server has the same body:

```json
{ "error": "Only 30 pcs of Soap is left on SB-1042", "code": "BAD_REQUEST", "requestId": "3f1c…", "retryable": false }
```

- `error` is written for people. **Show it as it is.**
- `code` is the stable reason for code to check (`isCode(err, 'DUPLICATE')`). Never match on the message text.
- `requestId` finds the exact line in the server logs; show it in a "details" area for support.
  Every answer carries it, even "not valid JSON".
- `retryable: true` means sending the **same** request again (same `Idempotency-Key`) is safe and may
  work. The app does this by itself (below).
- Validation errors add `field` and `issues`:
  `{ "error": "email: Enter a valid email", "code": "VALIDATION_FAILED", "field": "email", "issues": [{ "path": "email", "message": "Enter a valid email" }] }`
- Duplicates add `fields` (`["email"]`); a broken database rule adds `constraint`.
  `fieldErrors(error)` puts the duplicate's message on each of those fields.

| `code` | Status | Meaning | Retryable |
|---|---|---|---|
| `VALIDATION_FAILED` | 400 | A field is missing or wrong (`issues`) | no |
| `INVALID_JSON` | 400 | The body is not JSON | no |
| `BAD_REQUEST` | 400 | A business rule refused it | no |
| `UNAUTHENTICATED` | 401 | Signed out | no |
| `FORBIDDEN` | 403 | The role may not do this | no |
| `NOT_FOUND` | 404 | No such record | no |
| `ROUTE_NOT_FOUND` | 404 | No such API route: the app and server versions differ | no |
| `CONFLICT` | 409 | Clashes with the current data | no |
| `DUPLICATE` | 409 | A unique value is taken (`fields`) | no |
| `CONCURRENT_UPDATE` | 409 | Saved by someone else at the same moment | **yes** |
| `IN_PROGRESS` | 409 | The same change is still being saved | **yes** |
| `IDEMPOTENCY_MISMATCH` | 422 | The key was used for a different body | no |
| `PAYLOAD_TOO_LARGE` / `UNSUPPORTED_MEDIA_TYPE` | 413 / 415 | Too big / wrong type | no |
| `RATE_LIMITED` | 429 | Too many requests; wait `Retry-After` | **yes** |
| `INTERNAL` | 500 | Server bug; quote `requestId` | no |
| `PROVIDER_FAILED` | 502 | File store, mail, courier or SMS provider failed | no |
| `DB_UNAVAILABLE` / `UNAVAILABLE` | 503 | Database down or busy; `Retry-After` given | **yes** |
| `TX_TIMEOUT` | 503 | Saving took too long and was rolled back. Nothing was saved | **yes** |
| `TIMEOUT` | 504 | Still running; it may finish. Retry with the same key to get the result | **yes** |

**Retries in the app** (`baseQuery.ts`): reads are retried on transient failures. A write is sent
again (at most twice, with backoff) only when signed in, and only when its outcome is unknown
(timeout, connection lost) or the answer says `retryable`. It always reuses the same
`Idempotency-Key`, so the server returns the first answer and nothing is saved twice. Sign-in,
password codes, own password change, test email, scans and sign-out are never repeated. See
"Every request" in §2 for the full rules.

In the app every hook error is an `ApiQueryError`:

```ts
interface ApiQueryError {
  status: number          // HTTP status; 0 = no connection or timeout
  message: string         // show this
  requestId?: string
  code?: string           // the server's stable reason, e.g. 'DUPLICATE'
  retryable?: boolean
  issues?: { path: string; message: string }[]
  fields?: string[]       // DUPLICATE: the taken fields (or VALIDATION_FAILED's `field`)
  constraint?: string     // a broken database rule, for support
  kind: 'http' | 'network' | 'timeout' | 'parse' | 'unavailable' | 'config'
  retryAt?: number        // 'unavailable': when requests go out again (ms since epoch)
}
```

```tsx
const [createUser, { error }] = useCreateUserMutation()
const errors = fieldErrors(error)                 // { email: 'Enter a valid email' } – or the DUPLICATE message
<Input name="email" error={errors.email} />
{error && !errors.email && <Alert>{errorMessage(error)}</Alert>}

if (isCode(error, 'ROUTE_NOT_FOUND')) { /* the app is older than the server: ask to reload */ }
```

Answers that never reached exin-be (a proxy's or CDN's HTML 413 or 502) have no `code`; the app
gives them a message for their status ("This is too big to send…", "The server is unavailable…").

| Status | Meaning | Do |
|---|---|---|
| 0 | Offline, timed out, server resting (`unavailable`) or unsafe address (`config`) | Show `message` + a retry button (already retried where safe) |
| 400 | Refused by a rule or bad input | Show `message`; put `issues` next to fields |
| 401 | Session ended | Nothing – the app signs out by itself |
| 403 | Not allowed | Show `message` ("Your role is view-only here.") |
| 404 | Not found (or not yours) | Show `message`, go back to the list |
| 409 | Duplicate or conflict ("That email is already used.") | Show `message`; `fieldErrors` puts a `DUPLICATE` next to its field. `IN_PROGRESS` / `CONCURRENT_UPDATE` were already retried |
| 422 | `IDEMPOTENCY_MISMATCH`: the key was reused for a different body | An app bug: report it with `requestId` |
| 413 / 415 | File too big / wrong type | Show `message` |
| 429 | Too many requests or too many wrong passwords | Show `message`; wait |
| 500 | Server bug | "Something went wrong" + `requestId` |
| 503 | Database waking up or unreachable, or saving timed out (`TX_TIMEOUT`, nothing saved) | Retry shortly (the app retries by itself) |
| 504 | Took too long; may still finish | Retry: the same key returns the result |

For lists and detail screens, `QueryState` does loading, error (with the request id and a
**Try again** button), empty, and "showing saved data, could not refresh" in one place:

```tsx
const q = useGetProductsQuery({ page, size: 50, q: search })
<QueryState query={q} empty={(d) => d.items.length === 0} emptyText="No products yet.">
  {(d) => <ProductTable rows={d.items} />}
</QueryState>
```

In forms, `<ErrorDetails error={error} />` shows the message, field issues and the request id
with a copy button.

Use `.unwrap()` when the next step depends on success, such as closing a dialog:

```tsx
try {
  await holdUser({ id, reason }).unwrap()
  closeDialog()
} catch (e) {
  setFormError(errorMessage(e))
}
```

---

## 7. Limits

| What | Limit |
|---|---|
| Requests per IP | 300 per minute (429 above) |
| Sign-in | 10 per minute per IP; 8 wrong passwords lock the account for 10 minutes |
| Own password change | 5 per minute |
| Forgot password | 5 per minute per IP; 1 code a minute and 5 an hour per account; a code lasts 10 minutes with 5 tries |
| Test email | 5 per minute |
| Barcode scans | 600 per minute (a fast scanner is fine) |
| JSON body | 2 MB (uploads: 5 MB) |
| Uploaded file | 3 MB after shrinking – photos (JPEG, PNG, WebP, GIF) and PDF only |
| Receipts per payment | 10 |
| Request time | 30 s, then 408 |
| Session | 30 days, extended while in use |
| Page size | 200 |

---

## 8. Endpoint reference

**The complete list is [docs/backend/09-api-reference.md](../backend/09-api-reference.md)**: all 270
routes, who may call each, every body and query field, the app hook, and whether a screen uses it.
It is generated from exin-be, so it is always complete. The tables below explain the core areas.

### Every route has a hook

`npm run gen:api` reads exin-be's controllers, services and zod DTOs and writes:

| File | What |
|---|---|
| `src/core/backend/api.requests.ts` | a type for every request body (`…Body`) and query (`…Query`) the server validates – fields with a server default are optional |
| `src/core/backend/endpoints/more.api.ts` | a hook for every route the hand-written files don't have, e.g. `useDealersCreateMutation({ body })`, `useFactoryOrdersReceiveMutation({ id, body })` |
| `docs/backend/09-api-reference.md` and `exin-be/docs/api-reference.md` | the full reference |

Generated hooks take `{ <path params>, body?, params? }` (or `void`), answer `unknown`, and a change
refreshes every cached query of its area plus the dashboard, cash and reports it moves. When a
screen needs a typed answer, move the route into its area file (`sales.api.ts` …) with a typed
answer and re-run the generator: it drops the route from `more.api.ts`. Run it after **every**
backend change to a route or DTO (`EXIN_BE_DIR` if exin-be is not at `../../../exin-be/exin-be`).

All paths are under `/api/v1`. **Who**: *public* = no sign-in; *signed in* = anyone signed in;
*admin* = Admin or Superadmin; *superadmin*; or a screen and level such as `expenses:edit`.

### Auth – `endpoints/auth.api.ts`

| Hook | Method & path | Who | Body / params → response |
|---|---|---|---|
| `useLoginMutation` | POST `/login` | public | `{ login, password, remember? }` → `{ token, user: Me }` |
| `useLogoutMutation` | POST `/logout` | signed in | → `{ ok }` |
| `useLogoutOthersMutation` | POST `/logout-others` | signed in | → `{ ok, ended }` |
| `useMeQuery` | GET `/me` | signed in | → `Me` (profile, `isAdmin`, `isSuperadmin`, `see`, `access`) |
| `useUpdateOwnProfileMutation` | PATCH `/me` | superadmin | `{ name?, email?, phone? }` → `Me` |
| `useChangeOwnPasswordMutation` | POST `/me/password` | signed in | `{ current, next }` → `{ ok }` (other devices signed out) |
| `useForgotPasswordMutation` | POST `/password/forgot` | public | `{ login }` → `{ ok, message, expiresInMinutes }` |
| `useVerifyResetCodeMutation` | POST `/password/verify-code` | public | `{ login, code }` → `{ ok }` |
| `useResetPasswordMutation` | POST `/password/reset` | public | `{ login, code, password }` → `{ ok, message }` |

### Users and admins – `endpoints/users.api.ts`

| Hook | Method & path | Who | Body / params → response |
|---|---|---|---|
| `useGetUsersQuery` | GET `/users` | admin | `?page&size&q&status&roleId` → `Page<User>` |
| `useGetUserQuery` | GET `/users/:id` | admin | → `User` |
| `useCreateUserMutation` | POST `/users` | **Superadmin** | `{ name, email?, phone?, password, roleId, employeeId? }` → `User` |
| `useUpdateUserMutation` | PATCH `/users/:id` | **Superadmin** | `{ id, body: { name?, email?, phone?, roleId?, employeeId? } }` → `User` |
| `useSetUserPasswordMutation` | POST `/users/:id/password` | admin | `{ id, password }` → `{ ok }` |
| `useHoldUserMutation` | POST `/users/:id/hold` | admin | `{ id, reason }` → `User` |
| `useReleaseUserMutation` | POST `/users/:id/release` | admin | `id` → `User` |
| `useUnlockUserMutation` | POST `/users/:id/unlock` | admin | `id` → `User` |
| `useDeleteUserMutation` | DELETE `/users/:id` | **Superadmin** | `id` → `{ ok }` |
| `useGetAdminsQuery` | GET `/admins` | superadmin | `?page&size&q&status` → `Page<User>` (the admin registry) |
| `useCreateAdminMutation` | POST `/admins` | superadmin | `{ name, email?, phone?, password }` → `User` |

Account rules (the server refuses with a message otherwise):
- An account needs an email, a phone, or both. Passwords are 8–128 characters.
- Only the Superadmin can create, change, hold or delete **admins**, or give the Admin role.
- Nobody can change the Superadmin's account here; the Superadmin uses `PATCH /me` and
  `POST /me/password`.
- Nobody can hold, delete or change the role of **their own** account.

### Roles – `endpoints/roles.api.ts`

| Hook | Method & path | Who | Body / params → response |
|---|---|---|---|
| `useGetRolesQuery` | GET `/roles` | admin | → `Role[]` (with `perms`, `see`, user count) |
| `useGetRolePagesQuery` | GET `/roles/pages` | admin | → `{ id, label }[]` for the role editor |
| `useCreateRoleMutation` | POST `/roles` | **Superadmin** | `{ name, perms?, see? }` → `{ id, key, name }` |
| `useUpdateRoleMutation` | PATCH `/roles/:id` | **Superadmin** | `{ id, body }` → role (optimistic: the editor updates at once) |
| `useDeleteRoleMutation` | DELETE `/roles/:id` | **Superadmin** | `id` → `{ ok }` (refused while accounts use it) |

`perms` looks like `{ sell: 'edit', products: 'view' }`. The Superadmin and Admin roles are fixed
(`system: true`) and can't be edited or deleted.

### Company – `endpoints/company.api.ts`

| Hook | Method & path | Who | Body / params → response |
|---|---|---|---|
| `useGetCompanyQuery` | GET `/company` | signed in | → `Company` |
| `useUpdateCompanyMutation` | PATCH `/company` | admin | `{ name?, tagline?, phone?, address?, invoicePrefix?, invoiceNote?, businessTypes? }` → `Company` |

### Files and receipts – `endpoints/files.api.ts`

| Hook | Method & path | Who | Body / params → response |
|---|---|---|---|
| `useUploadFileMutation` | POST `/files` | edit on any screen | `{ name, type, data (base64) }` → `{ id, name, type, size }` |
| `useGetFileLinkQuery` | GET `/files/:id/link` | signed in | → `{ url (5 min) \| null, fallback }` |
| `downloadFile()` helper | GET `/files/:id/download` | signed in | the bytes, as a download |
| `useDeleteFileMutation` | DELETE `/files?id=` | edit on any screen | → `{ ok }` (only while not on a saved payment) |
| `useAttachFileMutation` | POST `/attachments/attach` | edit on the payment's screen | `{ target, id, file }` → `{ attachments }` |
| `useDetachFileMutation` | POST `/attachments/detach` | edit on the payment's screen | same → `{ attachments }` |

`target` is one of: `collection`, `supplierPayment`, `factoryPayment`, `expense`, `advance`,
`investorTxn`, `transfer`, `taxPayment`, `expenseEntry`.

### Products and stock – `endpoints/products.api.ts`

| Hook | Method & path | Who | Body / params → response |
|---|---|---|---|
| `useGetProductsQuery` | GET `/products` | products or raw-materials: view | `?page&size&q&kind&categoryId&archived&lowStock` → `Page<Product>` |
| `useGetProductQuery` | GET `/products/:id` | view on its screen | → `Product` |
| `useGetStockMovesQuery` | GET `/products/:id/stock-moves` | view on its screen | `{ id, page?, size? }` → `Page<StockMove>` |
| `useCreateProductMutation` | POST `/products` | edit on its screen | `ProductBody` → `Product` |
| `useUpdateProductMutation` | PATCH `/products/:id` | edit on its screen | `{ id, body }` → `Product` |
| `useArchiveProductMutation` / `useRestoreProductMutation` | POST `/products/:id/archive` · `/restore` | edit | `id` → `Product` |
| `useAdjustStockMutation` | POST `/stock/adjust` | edit | `{ productId, qty (±), reason, note?, date }` → `{ stock, warning }` |
| `useGetCategoriesQuery` | GET `/categories` | products: view | → `Category[]` |
| `useCreateCategoryMutation` | POST `/categories` | products: edit | `{ name, parentId? }` → `Category` |

Notes:
- Raw materials (`kind: 'raw'`) belong to the `raw-materials` screen; everything else to
  `products`. A list without `kind` shows only the kinds the person may see.
- Products that were used are **archived**, never deleted.
- A stock adjustment may take stock below zero. Show `warning` when it is set.
- Only roles with "see costs" may change `cost`.

### Barcodes (point 7) – `endpoints/barcode.api.ts`

| Hook | Method & path | Who | Body / params → response |
|---|---|---|---|
| `useScanMutation` | POST `/scan` | depends on `mode` | `{ mode, text, ref?, counted? }` → `ScanResult` |
| `useGetScansQuery` | GET `/scans` | warehouse or deliveries: view | `?mode&ref&page&size` → `Page<ScanLogEntry>` |
| `useNewBarcodeMutation` | POST `/barcodes/new` | products: edit | → `{ barcode }` (next in-house EAN-13) |
| `useLabelsMutation` | POST `/barcodes/labels` | products or warehouse: view | `{ productIds, kind: 'unit' \| 'carton' }` → what to print |

Scan modes:

| `mode` | `ref` | The server refuses | Who |
|---|---|---|---|
| `lookup` | – | – (just finds the product) | anyone |
| `stock_count` | – | – | products or warehouse: view |
| `delivery` | bill no `SB-1042` | more than is left on the bill or in stock | deliveries: edit |
| `return_in` | challan `DL-58` or bill | more than went out | deliveries: edit |
| `factory_receive` | order `FO-12` | more than the factory still owes | admin or warehouse: edit |
| `purchase_receive` | supplier bill id | more than billed | admin or warehouse: edit |

Labels:
- A plain label (`2000000000015`) counts 1.
- A **carton** label (`2000000000015*24`) counts 24 in one scan.
- Scanning a bill or challan number returns `document` instead of a product.

Use the `useScanDesk` hook, not `useScanMutation` directly (see [§9](#9-patterns-for-screens)).

### Expenses (point 9) – `endpoints/expenses.api.ts`

| Hook | Method & path | Who | Body / params → response |
|---|---|---|---|
| `useGetExpensesQuery` | GET `/expenses` | expenses: view | `?head&from&to&page&size` → `Page<Expense>` + `totalAmount` |
| `useAddExpenseMutation` | POST `/expenses` | expenses: edit | `{ date, head, details?, amount, method, attachments?: fileIds }` → `Expense` |
| `useGetExpenseHeadsQuery` | GET `/expenses/heads` | expenses: view | → `string[]` |
| `useGetExpenseOverviewQuery` | GET `/expenses/overview` | expenses: view | `?from&to` → totals per head, due, paid ahead |
| `useGetExpenseHeadQuery` | GET `/expenses/heads/:head` | expenses: view | `{ head, from?, to? }` → every record of one head ("one click") |
| `useGetExpenseAccountsQuery` | GET `/expense-accounts` | expenses: view | → accounts with balance + totals |
| `useGetExpenseStatementQuery` | GET `/expense-accounts/:id` | expenses: view | `{ id, upTo? }` → charges, entries, balance |
| `useCreateExpenseAccountMutation` | POST `/expense-accounts` | expenses: edit | `ExpenseAccountBody` → account |
| `useUpdateExpenseAccountMutation` | PATCH `/expense-accounts/:id` | expenses: edit | `{ id, body }` → account |
| `useAddExpenseEntryMutation` | POST `/expense-entries` | expenses: edit | `{ accountId, date, kind, period?, amount, method?, note?, attachments? }` |
| `useRemoveExpenseEntryMutation` | DELETE `/expense-entries/:id` | expenses: edit | `{ id, accountId }` → `{ ok }` |

Expense rules:
- **One-time** expenses are paid when entered.
- **Regular accounts** (rent, electricity) charge automatically every day, week, month or year.
  `variable` accounts are charged only by bills.
- `balance > 0` means **due** (বকেয়া); `balance < 0` means **paid ahead** (অগ্রিম).
- Entries:
  - `bill` needs `period` (`'2026-11'`, `'2026'` or a date), one per period;
  - `payment` needs `method`;
  - `adjustment` needs a `note` and may be negative.
- Dates can't be in the future. In a range, `from` can't be after `to`. Both default to this month.

### Email and status – `endpoints/system.api.ts`

| Hook | Method & path | Who | Body / params → response |
|---|---|---|---|
| `useGetEmailsQuery` | GET `/emails` | admin | `?status&to&template&page&size` → email log |
| `useSendTestEmailMutation` | POST `/emails/test` | admin | `{ to? }` → the real result (`sent` or the provider's error) |
| `useRetryEmailMutation` | POST `/emails/:id/retry` | admin | `id` → the email (failed → queued) |
| `useGetStatusQuery` | GET `/status` | public | → `{ ok, time }` |

Emails are sent by the server on its own when:
- an account is created;
- an admin sets a password;
- the person changes their own password;
- an account is put on hold or released;
- an account locks after too many wrong passwords.

The app never sends these. No email ever contains a password.

### Business areas (REST)

Lists, dashboard and reports have typed hooks in one file per exin-be module: `sales.api.ts`,
`purchasing.api.ts`, `factory.api.ts`, `trade.api.ts`, `logistics.api.ts`, `people.api.ts`,
`finance.api.ts` (answers in `business.types.ts`). Every change (create, edit, pay, deliver,
receive…) has a generated hook in `more.api.ts`. The workspace forms are in
`src/features/workspace/forms/` (one file per area: `stock`, `buying`, `selling`, `transport`,
`trade`). Every list takes `?page&size&q`
(size ≤ 200) and answers `{ items, page, size, total, pages }`; date filters are `from` / `to`
(`YYYY-MM-DD`). Records with business numbers (`SB-1042`, `FO-12`, `IMP-007`) can be read by id or
by number. Send an `Idempotency-Key` header on every change (the app's `baseQuery` already does).

| Area | Routes (all under `/api/v1`) | Screen (view / edit) |
|---|---|---|
| Suppliers | GET/POST `suppliers` (`?withDue`) · GET/PUT/DELETE `suppliers/:id` (ledger: bills with paid/due) · GET `suppliers/:id/items` · GET/POST `supplier-payments` | suppliers |
| Supplier bills | GET/POST `purchases` (`pending` defaults to true) · POST `purchases/:id/receive` `{ date, siteId?, short?, note }` · DELETE `purchases/:id` (waiting and unpaid only) · GET `warehouse/to-receive` | suppliers; receiving = warehouse edit or admin |
| Warehouses | GET/POST `warehouses` · PUT/DELETE `warehouses/:id` · GET `warehouse/stock` (`?siteId&supplierId`) · GET/POST `stock-transfers` · DELETE `stock-transfers/:id` | warehouse (code: admin) |
| Dealers and dues | GET/POST `dealers` (`?withDue&owing&area&salesId`) · GET/PUT/DELETE `dealers/:id` (ledger with due dates, overdue days) · GET `receivables` · GET/POST `collections` | dealers; collect = cashbook or sell edit |
| Estimates | GET/POST `quotes` · PUT/DELETE `quotes/:id` · POST `quotes/:id/status` `{ status: sent \| approved \| rejected, date, answer? }` | sell |
| Bills | GET/POST `invoices` (`?status&dealerId&pending&sample`) · GET `invoices/:idOrNo` (lines, taxes, deliveries, returns, collections, `toGo`, `deliveryStatus`, `due`) · PUT/DELETE `invoices/:id` (drafts only) | sell |
| Delivery | GET `deliveries/pending` · GET `deliveries/loading-list` · GET/POST `deliveries` · DELETE `deliveries/:id` (undo) · POST `invoices/:id/close-remainder` `{ date, credit, note }` · GET/POST `returns` | deliveries |
| Factory | `factories` (+ `/:id/archive`, `/restore`, `?withTotals`) · `factory-estimates` (+ `/:id/status`) · `factory-orders` (+ `/:idOrNo`, `/:id/amend`, `/:id/receive`, `/:id/bills`, `/:id/payments`, `/:id/settle`) · GET `products/:id/at-factory` · GET/POST `productions` | factory-orders; receive = warehouse edit or admin; production = products edit |
| Imports and exports | `shipments` (`?direction&next&open`) · GET `shipments/alerts` · GET `shipments/:idOrNo` · PATCH `:id/basics` · PUT `:id/trade` · POST/PATCH `:id/steps/:key` · POST/PUT/DELETE `:id/costs[/:costId]` · POST `:id/duties` · POST `:id/costs/:costId/refund` · PUT `:id/customs` · POST `:id/customs/docs` · POST `:id/customs/stages/:stage` · POST/PUT/DELETE `:id/events[/:eventId]` · POST `:id/realise` · DELETE `:id` | imports / trade; customs work = customs; arrival = warehouse |
| Transport | `vehicles` (+ `/:id/stats`, `/archive`, `/restore`) · GET `transport/alerts` · `trips` (+ `/:id/status`) · GET/POST `transport/costs` | transport |
| Courier, messages | `parcels` (+ `/:id/status`, DELETE `parcels/test`) · GET/POST `messages` | courier · messages |
| Employees and pay | `employees` (+ `/:id/status`, `/:id/history`) · PUT `sales-targets` · GET/POST `advances` · GET `payroll?month=` · POST `payroll` · GET `payroll/runs` · `workplaces` · `staff-transfers` | employees |
| Attendance and leave | GET `attendance` (`?date` gives a day board) · PUT `attendance/register` · PUT `attendance/day` · POST `attendance/check` `{ op: in \| out, tz, lat?, lng? }` · `leave` (+ `/:id/decide`, DELETE `/:id`) · GET `leave/balance` · PUT `leave/quota` (admin) | attendance / employees; check-in and own leave: anyone linked to an employee |
| Written reports | GET/POST `work-reports` · GET/PUT `work-reports/:id` · POST `/:id/withdraw` · `/:id/review` · `/:id/reply` | writer, line manager, staff-reports |
| My work | GET `my-work` | anyone linked to an employee (only their own rows) |
| Cashbook | GET `cashbook?date` · GET `cashbook/entries` (`?from&to&head&account`) · GET `cashbook/accounts` · PUT `cashbook/opening` (admin) · `account-transfers` | cashbook |
| Tax and notes | GET `tax` · POST/PUT `tax/rates[/:id]` (a change needs a `note`) · PUT `tax/settings` · PUT `tax/country` (admin) · `tax/payments` · GET `tax/vat-report` · `change-notes` · POST `products/cost-change` | accounts |
| Fixed assets | `fixed-assets` (+ PUT/DELETE `/:id`, POST `/depreciation`, `/depreciation/undo`, `/:id/dispose`, `/:id/undo-dispose`) | fixed-assets |
| Investors | `investors` (+ `/:id/status`) · POST/DELETE `investor-money` · `profit-distributions` | investors (distribute needs "see profit") |
| Reports | GET `dashboard` · GET `reports/pnl?month` · GET `reports/pnl-months?from&to` · GET `reports/sales?from&to&grain` · GET `reports/payables` | dashboard · reports (P&L needs "see profit") |

**Masked figures.** For roles without "see costs" the server leaves out buying rates, product cost,
factory money, shipment money and stock value. Without "see profit" it leaves out profit. Build the screens
so a missing field shows as "—".

**Numbering.** Bills get `invoicePrefix + n` when made final; `DL-n` deliveries, `CL-n` closed rests,
`RT-n` returns, `QT-1nn` estimates, `FO-n` factory orders, `EST-1nn` factory estimates, `IMP-nnn` /
`EXP-nnn` shipments, `TR-1nnn` trips, `TR-nnn` stock transfers, `ST-nnn` staff transfers, `LV-nnn` leave,
`WR-nnn` reports, `FA-yyyy-nnnnn` assets, `PD-n` profit distributions.

---

## 9. Patterns for screens

### List with search and paging

```tsx
export function UsersPage() {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const q = useDebouncedValue(search, 300)          // one request after typing stops
  const { data, isLoading, isFetching, error } = useGetUsersQuery({ q: q || undefined, page, size: 25 })

  useEffect(() => setPage(1), [q])                   // a new search starts at page 1

  if (isLoading) return <TableSkeleton />
  if (error) return <ErrorState message={errorMessage(error)} />
  return (
    <>
      <SearchBox value={search} onChange={setSearch} busy={isFetching} />
      <UserTable rows={data!.items} />
      <Pager page={data!.page} pages={data!.pages} onChange={setPage} />
    </>
  )
}
```

`isLoading` is true only for the first load. `isFetching` is true for every refetch. Show
skeletons for the first and a small spinner for the second.

### Form with server validation

```tsx
const [createUser, { isLoading, error }] = useCreateUserMutation()
const errors = fieldErrors(error)

async function onSubmit(values: CreateUserBody) {
  try {
    await createUser(values).unwrap()
    toast('Account created – an email was sent if it has an email address')
    close()
  } catch {
    /* errors above show next to the fields */
  }
}
```

Validate obvious things in the browser for speed (required, email shape). The server is the
authority: always show its message.

### Dialogs that change one row

```tsx
const [hold, { isLoading }] = useHoldUserMutation()
await hold({ id: user.id, reason }).unwrap()   // the user and every user list refresh by themselves
```

### Receipt upload then save (points 8 and 9)

```tsx
const [upload] = useUploadFileMutation()
const [addExpense] = useAddExpenseMutation()

async function save(form: ExpenseForm, files: File[]) {
  const ids: string[] = []
  for (const f of files) {
    const body = await prepareUpload(f)          // throws UploadRejected with a message for people
    ids.push((await upload(body).unwrap()).id)
  }
  await addExpense({ ...form, attachments: ids }).unwrap()
}
```

Showing a receipt:

```tsx
const token = useAppSelector(selectToken)
<button onClick={() => downloadFile(file.id, token!, file.name)}>Open</button>
```

### Barcode desk (point 7)

```tsx
export function DeliveryDesk({ billNo }: { billNo: string }) {
  const desk = useScanDesk('delivery', billNo)
  return (
    <>
      <input
        autoFocus
        placeholder="Scan"
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          desk.scan(e.currentTarget.value)
          e.currentTarget.value = ''
        }}
      />
      {desk.last && <Banner tone={desk.last.ok ? 'ok' : 'error'}>{desk.last.message}</Banner>}
      <LinesTable lines={desk.lines} onRemove={desk.remove} />
    </>
  )
}
```

USB and Bluetooth scanners type the code and press Enter, so a focused input is all you need.
`desk.lines` is what you save with the delivery, return or receipt. Scans go out one at a time in
order and are never retried. Changing `mode` or the bill (`ref`) starts a fresh desk: counts,
lines and history are cleared, and answers to scans made before the change are dropped.
`desk.reset()` does the same by hand.

### Guarding routes and buttons

```tsx
function RequireAccess({ page, level = 'view', children }: { page: PageId; level?: 'view' | 'edit'; children: ReactNode }) {
  return useCan(page, level) ? children : <NoAccess />
}

{useCan('expenses', 'edit') && <Button onClick={openAdd}>Add expense</Button>}
```

### Load on hover (prefetch)

```tsx
const prefetch = useProductsPrefetch('getProduct')
<Row onMouseEnter={() => prefetch(product.id, { ifOlderThan: 30 })} />
```

### Only re-render for what you use

```tsx
const { name } = useGetCompanyQuery(undefined, { selectFromResult: ({ data }) => ({ name: data?.name ?? '' }) })
```

---

## 10. Adding an endpoint

When the backend gets a new route, first run **`npm run gen:api`**: the route gets a typed request
and a hook in `more.api.ts`, and appears in the reference. That is enough to call it. When a screen
needs its answer typed or finer cache tags, write it by hand:

1. **Types** – add the response shape to `types.ts` or `business.types.ts`; take the request type
   from `api.requests.ts`.
2. **Endpoint** – add it to the matching `endpoints/<area>.api.ts`. For a new area, create a file
   there; screens import it directly. **Don't** export it from `index.ts` (that would put it in
   every user's first download – see "Importing").

   ```ts
   getDealers: b.query<Page<Dealer>, DealerListParams | void>({
     query: (params) => ({ url: 'dealers', params: params ?? undefined }),
     providesTags: (r) => listTags('Dealer', r?.items),
   }),
   saveDealer: b.mutation<Dealer, DealerBody>({
     query: (body) => ({ url: 'dealers', method: 'POST', body }),
     invalidatesTags: [{ type: 'Dealer', id: 'LIST' }],
   }),
   ```

3. **Tag** – a new kind of data needs its name added to `TAGS` in `api.ts` (and to `AREA_TAGS` in
   `scripts/gen-api.ts` if the area's changes should refresh it).
4. **Export the hooks** at the bottom of the file and use them in the screen.
5. **Re-run `npm run gen:api`** – it drops the route from `more.api.ts` and marks it hand-written.

Tag rules:
- Queries **provide** tags; mutations **invalidate** them.
- A list provides one tag per row plus `{ type, id: 'LIST' }`.
- A change to one row invalidates that row's tag and the `LIST` tag.
- A mutation whose answer *is* the new record can write it into the cache with
  `upsertQueryData` / `updateQueryData` instead of refetching. See `updateProduct` and `adjustStock`.

---

## 11. Rules and checklist

Rules:
- Import from `@/core/backend` and its `endpoints/`, `hooks/` and `utils/` files only. No `fetch`,
  no axios, no token handling in screens.
- Check `isCode(error, 'DUPLICATE')`, never the message text.
- No server data in `useState` or in other Redux slices. The RTK Query cache is the single source;
  derive from it with `selectFromResult` or `useMemo`.
- Show the server's `message`. Don't invent your own text for refusals.
- Never store passwords, and never log tokens or `Authorization` headers.
- Business days are strings (`'YYYY-MM-DD'`). Don't pass them through `new Date()`.
- Base UI on `useCan` / `useCanSee`, never on role names.

Before opening a pull request:
- [ ] First-load state (`isLoading`), refetch state (`isFetching`), empty state and error state are all handled.
- [ ] Buttons for changes are hidden or disabled without `edit` access.
- [ ] Submit buttons are disabled while the mutation `isLoading` (no double submits).
- [ ] Field errors from `fieldErrors(error)` show next to the inputs.
- [ ] Cost and profit fields are treated as optional.
- [ ] Search inputs use `useDebouncedValue`.
- [ ] No manual `refetch()` after a mutation – tags handle it.

---

## 12. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Every call fails with status 0 | Backend not running, or wrong `VITE_API_URL` | Start `exin-be`; check `.env`; restart `npm run dev` after changing it |
| Browser console: "blocked by CORS policy" | The app's address is not in the backend's `CORS_ORIGINS` | Add it to `exin-be/.env` and restart the backend |
| Signed out right after signing in | The backend restarted with a different database, or the account was put on hold | Sign in again; check the account in Users |
| A list doesn't refresh after a change | The mutation doesn't invalidate that list's tag | Add the tag to `invalidatesTags` |
| First request of the day is slow (a few seconds) | The Neon database was asleep | Normal; reads retry automatically |
| Every call fails at once with "server is busy or unreachable" | The circuit breaker is open after repeated failures or a `Retry-After` | Wait for the countdown in the banner or press **Try now**; check the backend's health |
| Every call fails with a message about `VITE_API_URL` (`kind: 'config'`) | Production build with a plain-http or malformed API address | Use `https://` in `VITE_API_URL` and rebuild |
| Browser console: "Refused to connect … Content Security Policy" | The API's origin isn't in the built page's `connect-src` | It's taken from `VITE_API_URL` at **build** time: set it, then rebuild |
| `npm run check:headers` fails | `vercel.json` and `shared/security/headers.ts` differ | `npm run check:headers -- --write` |
| Browser console: "header x-request-id is not allowed" (preflight) | The backend's CORS doesn't allow the app's request headers | Allow `Authorization, Content-Type, Idempotency-Key, X-Request-Id` in exin-be's CORS |
| Errors show the app's own request id, not the server's, and `Retry-After` pauses never happen (cross-origin only) | The backend doesn't expose its response headers | Expose `X-Request-Id, Retry-After, Content-Disposition` (`Access-Control-Expose-Headers`) |
| `ROUTE_NOT_FOUND` (404) | The app and the server are different versions | Deploy both; reload the app |
| `cost` is undefined | The role may not see costs | Expected – treat it as optional |
| 403 "Your role is view-only here." | Missing `edit` on that screen | Hide the button with `useCan(page, 'edit')` |

Every error shown to people should keep its `requestId` reachable (a "details" toggle or a copy
button). With it, the backend team finds the exact request in the logs.

### Before launch: load-test the backend

The frontend protections keep clients polite; they can't make the server handle more. Before
going live with thousands of users, run a load test against a staging copy of exin-be (for example
k6 or Artillery) with realistic traffic: mostly list and detail reads, some writes, and a sign-in
burst at 9 am. Watch p95 latency, the share of 429 and 5xx responses, and database connections.
Raise the per-IP limit for offices where many people share one public IP.
