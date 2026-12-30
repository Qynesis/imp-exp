# `@/core/backend` – the exin-be API in React (Redux Toolkit + RTK Query)

Everything a screen needs to talk to the NestJS backend: typed hooks for every route, caching,
sign-in, permissions, uploads, the barcode desk, and protection for a busy or unreachable server.
The full guide is `docs/frontend/api-integration.md`; every route is in `docs/backend/09-api-reference.md`.

**The app's screens run on `src/core/books/BooksBridge.tsx`**: the original screens, fed by the role-filtered
`GET /books`, with every `act()` sent to the REST routes by `src/core/books/commands.ts` (see the guide, §2).

**Every exin-be route has a hook.** `npm run gen:api` writes `api.requests.ts` (request types from the
server's zod schemas) and `endpoints/more.api.ts` (hooks for the routes not written by hand). Run it
after every backend change to a route or DTO.

**Imports (code splitting):** `@/core/backend` is the core only. Feature areas come from their own
file, so each lazy screen carries only its endpoints:

```tsx
import { QueryState, errorMessage, useCan } from '@/core/backend'
import { useGetProductsQuery } from '@/core/backend/endpoints/products.api'
import { useScanDesk } from '@/core/backend/hooks/useScanDesk'
import { prepareUpload, downloadFile } from '@/core/backend/utils/files'
```

## Setup (once)

```bash
npm install                      # @reduxjs/toolkit and react-redux are in package.json
echo "VITE_API_URL=http://localhost:3000" >> .env
```

```tsx
// src/main.tsx
import { BackendProvider } from '@/core/backend'

createRoot(root).render(
  <StrictMode>
    <BackendProvider>
      <App />
    </BackendProvider>
  </StrictMode>,
)
```

## Files

```
config.ts          API address (+ safety check), timeouts, cache, retry & breaker numbers
types.ts           every request and response shape (mirrors the backend DTOs)
errors.ts          one error shape (ApiQueryError: code, retryable, issues, fields…) +
                   errorMessage() / fieldErrors() / isCode()
baseQuery.ts       request pipeline: safety checks, X-Request-Id, Idempotency-Key, timeout,
                   breaker, Retry-After, 401 → session ends, jittered retries: reads on
                   transient failures; writes only when the outcome is unknown or `retryable`,
                   with the same Idempotency-Key
resilience/        circuit breaker + backoff + Retry-After parsing (pure, unit tested)
connection/        connection slice: online? server ok / resting / probing?
components/        ConnectionBanner, QueryState, ErrorDetails
api.ts             the RTK Query API (empty) + cache tags
endpoints/*.api.ts one file per backend area – injected, so screens load only what they use
session/           authSlice (who is signed in) + tokenStorage (remember me)
store.ts           the store + side effects (save token, wipe cache on sign-out, breaker →
                   connection, probe GET /status after a pause and refetch when it answers)
hooks/             useSession, useCan, useDebouncedValue, useScanDesk
utils/files.ts     prepareUpload (shrinks photos), downloadFile (with the token)
BackendProvider    <Provider> + confirms a remembered session (retries while unreachable)
                   + cross-tab sign-out and sign-in
```

## Why it is fast

| What | How |
|---|---|
| No duplicate requests | Ten components asking for the same list share one request and one cached answer |
| No needless refetching | Data is cached for 60 s after the last screen stops using it; reopening a screen within 30 s of its last fetch uses the cache |
| Exact refreshes | Every query *provides* tags, every change *invalidates* them: holding a user refreshes that user and the user lists – nothing else |
| No refetch after saving | Product edits, stock adjustments and company edits write the server's answer straight into the cache |
| Instant role editing | Role changes show at once (optimistic) and roll back if the server refuses |
| Fewer search requests | `useDebouncedValue` sends one request when typing stops, not one per key |
| Small uploads | Receipt photos are shrunk to 1600 px JPEG before upload (5 MB → ~300 KB) |
| Prefetch | `useProductsPrefetch('getProduct')` / `useExpensesPrefetch(…)` load a row on hover |
| Code splitting | Each `endpoints/*.api.ts` injects itself; unused areas never load |
| Resilient | Reads retry twice (full-jitter backoff) on timeout/408/429/502–504; a write is sent again only when its outcome is unknown or the server says `retryable`, with the same `Idempotency-Key`, so nothing is saved twice; screens refetch when the network or the server comes back |
| Gentle under load | Circuit breaker: 4 "unavailable" failures in a row pause requests 5–60 s (jittered), then one probe; `Retry-After` is honoured; offline requests are not sent |

## Security built in

- The token goes only in the `Authorization` header; "remember me" off keeps it in `sessionStorage`.
- Production builds refuse a plain-http (non-localhost) or malformed `VITE_API_URL`, so the token is never sent in clear text.
- The built page carries a Content-Security-Policy that allows scripts only from this site and data only to this site and the API (`shared/security/headers.ts`).
- A 401 ends the session everywhere in the app at once – but only for the token that request carried, so a late answer never signs out a newer session. A held account is signed out immediately.
- Sign-out (or expiry) **wipes the whole cache**, so the next person never sees the previous one's data.
- Signing out in one tab signs out the others.
- `useCan` / `useCanSee` hide what the server would refuse anyway – the server still checks everything.

## Examples

**Sign in**

```tsx
const [login, { isLoading, error }] = useLoginMutation()
const { reason } = useSession() // e.g. "Your account is on hold. Contact your admin."

<form onSubmit={(e) => { e.preventDefault(); login({ login: id, password, remember }) }}>
  {error && <p role="alert">{errorMessage(error)}</p>}
</form>
```

**A paged, searchable list**

```tsx
const [search, setSearch] = useState('')
const [page, setPage] = useState(1)
const q = useDebouncedValue(search, 300)
const { data, isFetching } = useGetUsersQuery({ q: q || undefined, page, size: 25 })
// `data` keeps the previous page while the next loads – no flicker
```

**Change with field errors**

```tsx
const [createUser, { error }] = useCreateUserMutation()
const errors = fieldErrors(error) // { email: 'Enter a valid email' } or, for a DUPLICATE, its message
await createUser({ name, email, password, roleId }).unwrap() // throws ApiQueryError on refusal
if (isCode(error, 'DUPLICATE')) { /* check the code, never the message text */ }
```

**Hold an account (admins)**

```tsx
const [hold] = useHoldUserMutation()
await hold({ id: user.id, reason: 'Left the company' }).unwrap() // the lists refresh by themselves
```

**Permissions**

```tsx
const canEdit = useCan('expenses', 'edit')
const seesCost = useCanSee('cost')
const { isAdmin, isSuperadmin } = useSession()
```

**Expense with a receipt (points 8 and 9)**

```tsx
const [upload] = useUploadFileMutation()
const [addExpense] = useAddExpenseMutation()

const file = await upload(await prepareUpload(input.files[0])).unwrap()
await addExpense({ date, head: 'Office', amount: 1500, method: 'Cash', attachments: [file.id] }).unwrap()
// the overview and the one-click head view refresh themselves
const { data } = useGetExpenseHeadQuery({ head: 'Office', from: '2026-11-01' })
```

**Barcode delivery desk (point 7)**

```tsx
const desk = useScanDesk('delivery', 'SB-1042')
<input autoFocus onKeyDown={(e) => {
  if (e.key === 'Enter') { desk.scan(e.currentTarget.value); e.currentTarget.value = '' }
}} />
{desk.last && <p className={desk.last.ok ? 'ok' : 'bad'}>{desk.last.message}</p>}
// desk.lines → what to save with the delivery
```

**Open a receipt**

```tsx
const token = useAppSelector(selectToken)
await downloadFile(file.id, token!, file.name)
```

## Adding a backend route

1. Add its types to `types.ts`.
2. Add the endpoint to the matching `endpoints/<area>.api.ts` (or a new file there – imported by
   screens directly, **not** exported from `index.ts`): a `query` with `providesTags`, or a
   `mutation` with `invalidatesTags`.
3. Use the generated hook (`useXxxQuery` / `useXxxMutation`) in the screen.

### API integration checks

Run `node tests/api/reference.mjs` to verify hook exports against the checked-in
reference. Pass the backend reference path as the first argument to check another
copy. The diagnostic endpoints in `endpoints/health.api.ts` are opt-in.
Run `npm run test:commands` for command routes and `npm run test:api` for mock
requests, validation errors, offline retries and refresh failures. These checks
do not use production data or establish live server availability.
