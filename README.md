# Demand Request Form

A simple web application for submitting **Demand Requests** (new software, feature additions, etc.).
Frontend: **Webix**, backend: **ElysiaJS + Bun**, database: **PostgreSQL** (Bun's built-in driver `Bun.sql`, no ORM).
The final result can be compiled into a **single binary**; the `uploads/` folder stays outside the binary.

## Features

- Request form: Requestor, Department, Background, As-Is, To-Be, Impact Analysis, Expected Completion Date,
  Priority (P1–P4), Benefit, attachments (pdf/docx/xlsx/png/jpg, max 5MB per file).
- **Automatic request number `DR-YYMM-XXX`** (e.g. `DR-2612-001`), sequential per month and reset every month; the month follows `APP_TIMEZONE`
  (default `Asia/Jakarta`). Numbers are generated atomically when a draft is created (no duplicates even when created concurrently), and can be found via the search column.
- Small extras: **Title** and **Request Type** (New Software / New Feature / Enhancement / Bug Fix / Other).
- Management fields: status, progress (%), assign_to, tags, notes, revision, unique_slug, created/modified by/at.
- **Publish / Re-publish**: each publish saves a snapshot of the request content (JSONB) to `request_revisions`,
  and the revision increments (Rev 0, 1, 2, …). Old revisions can be opened read-only.
- **Detail link** based on a random `unique_slug` (12 base62 characters): `http://host:3000/#/r/<slug>`.
- No approval workflow. Only Project Admin, Requestor, and Assignee.
- Comments + activity log, list filtering & search, soft delete, optimistic locking (prevents overwriting during concurrent edits).
- Masters: Users, Roles & Rules (permissions), Departments, Tags.
- Inline PDF/image preview (iframe); docx/xlsx files are downloaded.

## Default roles & permissions

| Permission | Purpose |
|---|---|
| `request.create` | create requests |
| `request.view_own` | view requests **created by oneself** (`created_by`) |
| `request.view_all` | view all requests |
| `request.edit_all` | request admin: edit, publish, assign, delete, on behalf of others |
| `request.work` | assignee: change status/progress/notes/tags of requests assigned to them |
| `master.manage` / `user.manage` / `role.manage` | manage masters / users / roles |

Default roles: **admin** (everything), **requestor** (`request.create`, `request.view_own`),
**assignee** (`request.create`, `request.view_own`, `request.work`).

Request list & detail visibility rules:

- **Admin** (`request.view_all` / `request.edit_all`) sees all requests.
- **Requestor** only sees requests they created themselves (`created_by`) as long as they have `request.view_own`.
  Revoking that permission from the role makes the user see none of their own requests.
- **Assignee** also sees requests assigned to them (after publishing), only if they have `request.work`.
- Requests created by an admin on behalf of a requestor are considered owned by the admin (the creator), so they do not appear for the
  mentioned requestor. If the requestor should see it, ask the requestor to create it themselves or add the `request.view_all` permission.

Roles & permissions can be changed from the *Roles & Rules* menu. The application UI and error messages are in English.

Initial admin (created automatically if the `users` table is empty): `admin` / `admin123` — **change immediately**.

## Running (development)

Prerequisites: [Bun](https://bun.sh) ≥ 1.2 and PostgreSQL.

```bash
createdb demand_request
cp .env.example .env        # adjust DATABASE_URL & JWT_SECRET
bun install
bun run dev                 # http://localhost:3000
```

Migrations (`migrations/*.sql`) run automatically on startup and are recorded in the `schema_migrations` table.
To add a migration: create a new sequential file, e.g. `003_xxx.sql`.

## Building into a binary

```bash
bun run build        # dist/demand-request-form (current platform)
bun run build:all    # linux-x64, windows-x64, macos-arm64
```

The frontend (`frontend/`, including the local Webix copy) and SQL migrations are embedded inside the binary
(via `scripts/gen-embedded.ts` → `src/embedded.ts`). Deploy:

```
deploy/
├── demand-request-form      # binary
├── .env                     # configuration (read from the working directory)
└── uploads/                 # attachment files (outside the binary, created automatically)
```

Run it from that folder: `./demand-request-form`.
Every time you change files in `frontend/` or `migrations/`, rebuild the binary.

## Deploying to a Linux server

Use **systemd** (the Linux replacement for pm2). Ready-made scripts are in `deploy/`:

```bash
bun run build:linux
sudo ./deploy/deploy.sh install --binary dist/demand-request-form-linux-x64 --create-db --with-backup
```

Full guide (nginx/Caddy + HTTPS, updates & rollback, backup & restore): **`deploy/DEPLOY.md`**.

## Configuration (`.env`)

| Variable | Default | Description |
|---|---|---|
| `PORT` / `HOST` | `3000` / `0.0.0.0` | |
| `DATABASE_URL` | `postgres://postgres:postgres@localhost:5432/demand_request` | |
| `JWT_SECRET` | (dev) | **must be changed** when `NODE_ENV=production` |
| `UPLOAD_DIR` | `./uploads` | relative to the working directory |
| `APP_TIMEZONE` | `Asia/Jakarta` | timezone for the month (YYMM) in request numbers |
| `COOKIE_SECURE` | `false` | `true` when served over HTTPS |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` / `ADMIN_FULLNAME` | `admin` / `admin123` / `Project Admin` | only for the initial seed |

## Structure

```
src/
  index.ts  config.ts  db.ts  migrate.ts  embedded.ts (generated)
  lib/        auth (JWT cookie + me), errors, slug, constants
  features/   auth, lookups, masters, users, roles, requests, attachments
frontend/     index.html, css/, js/ (api, ui, app, pages/*), vendor/webix
migrations/   001_init … 004_request_no.sql
deploy/       deploy.sh (systemd), backup.sh, DEPLOY.md
scripts/      gen-embedded.ts, build.ts
uploads/      attachment files (outside the binary)
```

## Technical & security notes

- Auth: JWT in an `httpOnly` cookie with `SameSite=Lax`; passwords are hashed with argon2id (`Bun.password`); login attempts are rate-limited.
- Access rights are loaded from the DB on every request, so role changes take effect immediately.
- Uploads: extension whitelist, magic-byte check, random filenames on disk (UUID), 5MB limit, served via
  `GET /api/files/:id` which checks access rights (the upload folder is not served as static).
- Deleted attachments are only soft-deleted so old revisions can still open their files.
- Publishing requires: Title, Department, Background, As-Is, To-Be, Impact Analysis, Expected Completion Date, Benefit.
  Drafts may be saved incomplete.
- Attachments can only be added after the first draft is saved (requires `unique_slug`).
- Frontend routing uses a hash (`#/r/<slug>`), so the server needs no SPA fallback.
- There is an in-memory login rate limit; for production behind a reverse proxy, add HTTPS (and set `COOKIE_SECURE=true`).

## Webix license

The `frontend/vendor/webix` folder contains **Webix Standard (GPL v3)** from npm. For commercial/closed-source use
you need a commercial Webix license; see `frontend/vendor/webix/license.txt`.
Webix PRO features (e.g. `multicombo`) are deliberately not used.
