# Qyndms

Books for importers, exporters and traders who order from factories: factory orders, suppliers,
LC shipments (import and export), customs clearance, stock, dealer sales and invoices, cashbook and
dues, payroll, reports, roles and custom fields. Powered by Qynesis.

Written in strict TypeScript: React and Vite in the browser, plain Node on the server.

## Run it

```
npm install
npm run dev            # frontend only: companies and books kept in this browser
npm run dev:server     # also starts the books server on :8787 (shared books, real sign-in)
```

Demo logins (`owner@demo.com`, `accountant@demo.com`, `sales@demo.com`, `warehouse@demo.com`) and the
platform owner (`admin@starbangla.local`) are listed on the sign-in page. In frontend-only mode they all
use the password `demo1234`.

| Command | What it does |
|---|---|
| `npm run typecheck` | Type-checks browser, server and shared code |
| `npm run lint` | ESLint with typescript-eslint and the React hooks rules |
| `npm run build` | Type-checks, then builds the app into `dist/` |
| `npm run build:server` | Bundles the server into `dist-server/main.mjs` |
| `npm start` | Runs the bundled server, which also serves `dist/` |
| `npm run server` | Runs the server from source, restarting on changes |

## Folder layout

```
shared/                    code used by both the browser and the server (no React, no Node APIs)
  domain/
    types.ts               the data model: Db and every record in it
    actions.ts             every change a person can make to the books, with typed payloads
    calc/                  calculations per area (dealers, suppliers, factory, shipments, customs,
                           cashbook, payroll, reports), cached per version of the books
    catalog.ts             fixed lists and trade presets (extra fields, customs documents)
    permissions.ts         screens, access levels, default roles
    seed.ts                empty books and the demo company
    format.ts              dates, money and number formatting
  api/
    contract.ts            request and response types
    core.ts                the API itself; runs on the server and in the browser
server/                    Node: HTTP adapter, file and Postgres storage, hashing, Vercel entry
src/
  app/                     shell, navigation, error boundary, and features.ts (the screen registry)
  core/                    API client, browser-only backend, store, sessions, router
  ui/                      design system: buttons, cards, tables, forms, sheets, toasts
  components/              widgets shared by several screens
  features/<area>/         one folder per screen: index.tsx plus its sheets
  i18n/                    English / Bangla switch and the Bangla dictionary
  styles/                  tokens, layout, components, screens, responsive, print
  config/brand.ts          brand name, "Powered by", default logo
```

### Adding a screen

1. Add its id to `PageId` in `shared/domain/types.ts` and a label to `PAGES` in `shared/domain/permissions.ts`
   (so roles can be given access).
2. Create `src/features/<name>/index.tsx` with a default-exported component.
3. Add one entry to `FEATURES` in `src/app/features.ts`. The menu, phone tab bar, routing, permissions and
   code splitting all follow from that entry.

New data goes in `Db` (`types.ts`), changes to it in `actions.ts`, and derived numbers in `calc/`.

### English and Bangla

The language switch (sidebar, phone menu and sign-in page) is remembered per device. Screens are
written in English; `src/i18n/` shows them in Bangla without touching the components:

- `bnPhrases.ts`: English phrase → Bangla, exactly as the screens write it. Add a line when you add a label.
- `bn.ts`: patterns for text with numbers, dates and money in it (`18 days left`, `Tk 4.4 L`, month names).
- `translator.ts`: swaps the text on the page and restores the English when switching back. Names,
  amounts and invoice numbers are data and stay as typed. Mark an element `data-no-translate` to skip it.

The Bangla code is its own chunk, downloaded only by people who choose Bangla.

### Performance

- Every screen, the sign-in page, the platform page and the browser-only backend are separate chunks,
  downloaded on first use and preloaded while the browser is idle.
- Calculations are cached per version of the books, so ledgers and dues are computed once per change,
  not on every render.

## Two ways to run

- **Frontend only (default).** No server and no database: companies, logins and books are kept in the
  browser's storage on that device. This is what Vercel hosts. Data stays on one device; download backups.
- **With the server.** Shared books for many users and devices. Build with `VITE_BACKEND=server`.

The plan for the production backend (NestJS, PostgreSQL and Prisma) is in
[docs/backend/](docs/backend/README.md). It covers the full Prisma schema, the API, business rules,
security, integrations, testing and deployment, and how to migrate existing books.

## Put it on Vercel (frontend only)

Import the repository in Vercel (framework: Vite) and deploy. Nothing else is needed.

To switch to the shared server later, follow the steps at the top of `server/vercel.ts`.

## Put it on your own server

```
VITE_BACKEND=server npm run build
npm run build:server
PORT=8787 DATA_DIR=/var/lib/books PLATFORM_ADMIN_PASSWORD=... npm start   # books in files
DATABASE_URL=postgres://... npm start                                     # or in Postgres
```

Run it behind HTTPS (nginx, Caddy or similar). Back up `DATA_DIR` (or the database). Settings can go in
a `.env` file next to `package.json`; see `.env.example`.

## Deploy the frontend with Docker (Hostinger VPS)

Docker Compose runs Nginx for the React app. Deploy the NestJS API (`exin-be`) and its database
separately. The browser calls `/api/v1` on the app's own domain by default. Nginx forwards those
requests to `API_UPSTREAM`, including the original path and query string. Set `API_UPSTREAM` to
the API origin, without a trailing slash or `/api/v1`.

### Configure the API connection

The VPS settings in `docker/production.env` send API requests to `http://200.97.183.206:8000`.
Pass that file with `--env-file` when starting the production container. If the API gets an HTTPS
address, update `API_UPSTREAM` in the same file.

```sh
docker run -d --name exin-frontend --restart unless-stopped \
  --env-file docker/production.env \
  -p 127.0.0.1:3000:80 \
  exin-frontend:2026-12-10
```

If the API also runs in Docker on the VPS, create a shared network once with
`docker network create exin-shared`. Attach the API service to that external network in its own
Compose file, with `exin-be` as its service name or network alias. Keep any networks it already uses.
To use that network in Compose, set these values in `docker/production.env`, using the port the API
listens on inside its container. The API can then keep port 8000 off the public host interface.

```dotenv
EXIN_NETWORK=exin-shared
EXIN_NETWORK_EXTERNAL=true
API_UPSTREAM=http://exin-be:8000
```

### Start and check the deployment

Point the VPS's HTTPS reverse proxy at `http://127.0.0.1:3000`. Use `HOST_PORT` to change the
published port, and `HOST_BIND` if the proxy needs a different host interface. A proxy container
on the same Docker network can forward to `http://frontend:80`.

```sh
docker compose --env-file docker/production.env config --quiet
docker compose --env-file docker/production.env up -d --build --wait --wait-timeout 60
docker compose --env-file docker/production.env ps
curl --fail --show-error http://127.0.0.1:3000/health
curl --fail --show-error http://127.0.0.1:3000/api/v1/health/ready
docker compose --env-file docker/production.env logs --tail=100 frontend
```

`/health` checks the frontend container. The API readiness request checks that Nginx can reach the
backend and that its dependencies are ready. If you set `FRONTEND_API_URL` to make the browser
contact the API directly, enable CORS for the app's HTTPS origin on `exin-be`, check readiness
at the API address, and rebuild the frontend when changing that URL.

### Update and roll back

After updating the checkout, build and deploy with a unique `FRONTEND_IMAGE_TAG` for each release.
Keep the previous image locally.

```sh
FRONTEND_IMAGE_TAG=release-2 docker compose --env-file docker/production.env up -d --build --wait --wait-timeout 60
```

To roll back, use the previous tag with `--no-build`.

```sh
FRONTEND_IMAGE_TAG=release-1 docker compose --env-file docker/production.env up -d --no-build --wait --wait-timeout 60
```

Set `FRONTEND_IMAGE_TAG` in `docker/production.env` to the active tag for subsequent Compose commands.
If only `API_UPSTREAM` changes, apply it with
`docker compose --env-file docker/production.env up -d --no-build --wait`.

### Docker Desktop prompts for an old GPG key

On Linux, Docker Desktop uses the host's `pass` store for registry credentials. Creating a new
GPG key leaves existing Docker credentials encrypted with the old key. If you can unlock the old
key, re-encrypt Docker's entries with your new key. Use the primary fingerprint from
`gpg --list-secret-keys --fingerprint` in place of `NEW_GPG_FINGERPRINT`.

```sh
pass init --path=docker-credential-helpers NEW_GPG_FINGERPRINT
```

If you can't unlock the old key, archive the encrypted Docker entries before initializing a fresh
Docker credential store and signing in to the registry again. Keep GPG key material and registry
credentials in the host's credential store. See the [Docker Desktop setup guide](https://docs.docker.com/desktop/setup/install/linux/#signing-in-with-docker-desktop-for-linux).

## Platform owner

The operator has a separate sign-in that lists every company, opens any company's books and resets any
user's password. Set `PLATFORM_ADMIN_EMAIL` and `PLATFORM_ADMIN_PASSWORD`; without a password one is
generated on first start (written to `server/data/platform-admin.txt`, or printed in the log with
Postgres). Every use is recorded in the audit log. Passwords are stored only as hashes.
