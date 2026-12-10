# API tests (exin-be integration)

No test framework needed: each suite runs the app's real `src/core/backend` code through Vite's
SSR loader (`harness.mjs`), so `import.meta.env` and aliases behave as in the browser.

| Command | Needs | Checks |
|---|---|---|
| `npm run test:api` | nothing (starts a mock server) | the request pipeline: read retries; write retries only when the outcome is unknown or `retryable`, with the same Idempotency-Key (never for sign-out or rate-limited routes); X-Request-Id; error codes and field errors; 401 handling (only for the current token); Retry-After pause (not for per-route limits); circuit breaker, probe after a pause; offline; de-duplication; and the books bridge's sync (order, one download per burst, temporary ids, offline hold with the same key, roll-back) |
| `npm run test:api:live` | a running **development** exin-be | every endpoint, as the Superadmin plus a temporary user: permissions, sessions, hold/release, forgot password, products, stock, barcodes, files, expenses, email |
| `npm run test:commands` | nothing | every old-app action (`src/core/books/commands.ts`) becomes a call to a route exin-be really has – run after `npm run gen:api` |

Live run:

```bash
API_TEST_LOGIN=superadmin@… API_TEST_PASSWORD=… \
API_TEST_MAIL_LOG=../exin-be/logs \      # optional: enables the forgot-password check (MAIL_DRIVER=log)
API_TEST_URL=http://localhost:3000 \     # optional, this is the default
npm run test:api:live
```

Never point it at production. Temporary users and roles are deleted at the end; what the API cannot
delete is labelled `[API test]` and reused on the next run (one product, one category, one expense
account), except one expense of 1 per run.

Add a check to `live.test.ts` whenever an endpoint is added to `src/core/backend/endpoints/`.
