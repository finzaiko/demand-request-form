# Demand Request Form

Aplikasi web sederhana untuk mengajukan **Demand Request** (software baru, penambahan fitur, dll).
Frontend **Webix**, backend **ElysiaJS + Bun**, database **PostgreSQL** (driver bawaan Bun `Bun.sql`, tanpa ORM).
Hasil akhir bisa di-compile menjadi **satu binary**; folder `uploads/` tetap di luar binary.

## Fitur

- Form request: Requestor, Department, Background, As-Is, To-Be, Impact Analysis, Expected Completion Date,
  Priority (P1–P4), Benefit, lampiran (pdf/docx/xlsx/png/jpg, maks 5MB per file).
- **Nomor request otomatis `DR-YYMM-XXX`** (mis. `DR-2612-001`), urut per bulan dan reset tiap bulan; bulan mengikuti `APP_TIMEZONE`
  (default `Asia/Jakarta`). Nomor dibuat atomik saat draft dibuat (tidak ada duplikat walau dibuat bersamaan), dan bisa dicari dari kolom pencarian.
- Tambahan kecil: **Title** dan **Tipe request** (New Software / New Feature / Enhancement / Bug Fix / Other).
- Field pengelolaan: status, progress (%), assign_to, tags, notes, revision, unique_slug, created/modified by/at.
- **Publish / Re-publish**: tiap publish menyimpan snapshot isi request (JSONB) ke `request_revisions`,
  revisi naik (Rev 0, 1, 2, …). Revisi lama bisa dibuka read-only.
- **Link detail** berbasis `unique_slug` acak (12 karakter base62): `http://host:3000/#/r/<slug>`.
- Tanpa approval. Hanya Project Admin, Requestor, dan Assignee.
- Komentar + log aktivitas, filter & pencarian daftar, soft delete, optimistic lock (anti-timpa saat edit bersamaan).
- Master: Users, Roles & Rules (permission), Departments, Tags.
- Preview PDF/gambar inline (iframe); docx/xlsx diunduh.

## Role & permission bawaan

| Permission | Fungsi |
|---|---|
| `request.create` | membuat request |
| `request.view_own` | melihat request yang **dibuat sendiri** (`created_by`) |
| `request.view_all` | melihat semua request |
| `request.edit_all` | admin request: edit, publish, assign, hapus, atas nama orang lain |
| `request.work` | assignee: ubah status/progress/notes/tag request yang di-assign kepadanya |
| `master.manage` / `user.manage` / `role.manage` | kelola master / user / role |

Role awal: **admin** (semua), **requestor** (`request.create`, `request.view_own`),
**assignee** (`request.create`, `request.view_own`, `request.work`).

Aturan visibilitas daftar & detail request:

- **Admin** (`request.view_all` / `request.edit_all`) melihat semua request.
- **Requestor** hanya melihat request yang dibuatnya sendiri (`created_by`) selama punya `request.view_own`.
  Mencabut permission itu dari role membuat user tidak melihat request apa pun miliknya.
- **Assignee** juga melihat request yang di-assign kepadanya (setelah dipublish), hanya jika punya `request.work`.
- Request yang dibuatkan admin atas nama requestor dianggap milik admin (pembuat), sehingga tidak muncul untuk requestor
  yang disebut. Jika ingin requestor melihatnya, minta requestor membuat sendiri atau tambahkan permission `request.view_all`.

Role & permission bisa diubah dari menu *Roles & Rules*. Tampilan aplikasi (UI) dan pesan error berbahasa Inggris.

Admin awal (dibuat otomatis jika tabel `users` kosong): `admin` / `admin123` — **segera ganti**.

## Menjalankan (development)

Prasyarat: [Bun](https://bun.sh) ≥ 1.2 dan PostgreSQL.

```bash
createdb demand_request
cp .env.example .env        # sesuaikan DATABASE_URL & JWT_SECRET
bun install
bun run dev                 # http://localhost:3000
```

Migrasi (`migrations/*.sql`) dijalankan otomatis saat start dan dicatat di tabel `schema_migrations`.
Menambah migrasi: buat file baru berurutan, mis. `003_xxx.sql`.

## Build ke binary

```bash
bun run build        # dist/demand-request-form (platform saat ini)
bun run build:all    # linux-x64, windows-x64, macos-arm64
```

Frontend (`frontend/`, termasuk Webix lokal) dan migrasi SQL tertanam di dalam binary
(lewat `scripts/gen-embedded.ts` → `src/embedded.ts`). Deploy:

```
deploy/
├── demand-request-form      # binary
├── .env                     # konfigurasi (dibaca dari folder kerja)
└── uploads/                 # file lampiran (di luar binary, otomatis dibuat)
```

Jalankan dari folder tersebut: `./demand-request-form`.
Setiap kali mengubah file di `frontend/` atau `migrations/`, build ulang binary.

## Deploy ke server Linux

Gunakan **systemd** (pengganti pm2 di Linux). Script siap pakai ada di `deploy/`:

```bash
bun run build:linux
sudo ./deploy/deploy.sh install --binary dist/demand-request-form-linux-x64 --create-db --with-backup
```

Panduan lengkap (nginx/Caddy + HTTPS, update & rollback, backup & restore): **`deploy/DEPLOY.md`**.

## Konfigurasi (`.env`)

| Variabel | Default | Keterangan |
|---|---|---|
| `PORT` / `HOST` | `3000` / `0.0.0.0` | |
| `DATABASE_URL` | `postgres://postgres:postgres@localhost:5432/demand_request` | |
| `JWT_SECRET` | (dev) | **wajib diganti** saat `NODE_ENV=production` |
| `UPLOAD_DIR` | `./uploads` | relatif terhadap folder kerja |
| `APP_TIMEZONE` | `Asia/Jakarta` | zona waktu untuk bulan (YYMM) pada nomor request |
| `COOKIE_SECURE` | `false` | `true` bila lewat HTTPS |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` / `ADMIN_FULLNAME` | `admin` / `admin123` / `Project Admin` | hanya untuk seed awal |

## Struktur

```
src/
  index.ts  config.ts  db.ts  migrate.ts  embedded.ts (generated)
  lib/        auth (JWT cookie + me), errors, slug, constants
  features/   auth, lookups, masters, users, roles, requests, attachments
frontend/     index.html, css/, js/ (api, ui, app, pages/*), vendor/webix
migrations/   001_init … 004_request_no.sql
deploy/       deploy.sh (systemd), backup.sh, DEPLOY.md
scripts/      gen-embedded.ts, build.ts
uploads/      file lampiran (di luar binary)
```

## Catatan teknis & keamanan

- Auth: JWT di cookie `httpOnly` + `SameSite=Lax`; password di-hash argon2id (`Bun.password`); percobaan login dibatasi.
- Hak akses dimuat dari DB tiap request, jadi perubahan role langsung berlaku.
- Upload: whitelist ekstensi, cek magic bytes, nama file di disk acak (UUID), batas 5MB, diunduh lewat
  `GET /api/files/:id` yang memeriksa hak akses (folder upload tidak disajikan sebagai static).
- Lampiran yang dihapus hanya di-soft-delete agar revisi lama tetap bisa membuka file-nya.
- Publish mensyaratkan: Title, Department, Background, As-Is, To-Be, Impact Analysis, Expected Completion Date, Benefit.
  Draft boleh disimpan tidak lengkap.
- Lampiran hanya bisa ditambah setelah draft pertama disimpan (butuh `unique_slug`).
- Routing frontend memakai hash (`#/r/<slug>`), jadi server tidak perlu SPA fallback.
- Ada rate-limit login in-memory; untuk produksi di belakang reverse proxy tambahkan HTTPS (dan set `COOKIE_SECURE=true`).

## Lisensi Webix

Folder `frontend/vendor/webix` berisi **Webix Standard (GPL v3)** dari npm. Untuk penggunaan komersial/closed-source
Anda perlu lisensi komersial Webix; lihat `frontend/vendor/webix/license.txt`.
Fitur Webix PRO (mis. `multicombo`) sengaja tidak dipakai.
