# Deploy ke server Linux

## Pakai apa? systemd (pengganti pm2 di Linux)

`pm2` adalah process manager untuk Node.js. Di Linux, fungsi yang sama sudah disediakan oleh **systemd**
(terpasang di Ubuntu, Debian, RHEL, Rocky, dll). Untuk single binary, systemd adalah opsi terbaik:

| | systemd (disarankan) | pm2 | Docker |
|---|---|---|---|
| Perlu pasang tambahan | tidak | ya (Node + pm2) | ya (Docker) |
| Auto-restart saat crash | ya | ya | ya |
| Jalan otomatis saat boot | ya (`enable`) | perlu `pm2 startup` | ya |
| Log | `journalctl` (rotasi otomatis) | file log + `pm2-logrotate` | `docker logs` |
| Isolasi / hardening | ya (sandbox bawaan unit) | tidak | ya (container) |
| Urutan start (tunggu PostgreSQL) | ya (`After=`) | tidak | via compose |

pm2 tetap bisa menjalankan binary (`pm2 start ./demand-request-form`), tetapi hanya menambah lapisan yang tidak perlu.
Docker masuk akal bila server Anda memang sudah serba-container.

Padanan perintah:

| pm2 | systemd |
|---|---|
| `pm2 start app` | `sudo systemctl start demand-request-form` |
| `pm2 restart app` | `sudo systemctl restart demand-request-form` |
| `pm2 stop app` | `sudo systemctl stop demand-request-form` |
| `pm2 logs app` | `sudo journalctl -u demand-request-form -f` |
| `pm2 status` | `systemctl status demand-request-form` |
| `pm2 startup` + `pm2 save` | `sudo systemctl enable demand-request-form` (sudah otomatis oleh script) |

Aplikasi ini satu proses (Bun), jadi tidak perlu mode cluster ala pm2.

## Arsitektur yang dipasang script

```
Internet ─► nginx / Caddy (HTTPS :443) ─► 127.0.0.1:3000  demand-request-form (systemd, user 'drf')
                                                         └─► PostgreSQL

/opt/demand-request-form/demand-request-form        binary (milik root, tidak bisa diubah service)
/etc/demand-request-form/demand-request-form.env    konfigurasi & secret (root:drf, 640)
/var/lib/demand-request-form/uploads/               file lampiran (di luar binary)
/var/backups/demand-request-form/                   backup (opsional)
```

## 1. Build binary (di laptop / CI)

```bash
bun install
bun run build:linux            # dist/demand-request-form-linux-x64
# CPU server lama tanpa AVX2 (error "Illegal instruction")? pakai:
bun run build:linux-baseline
```

## 2. Kirim ke server

```bash
scp dist/demand-request-form-linux-x64 deploy/deploy.sh deploy/backup.sh user@server:/tmp/drf/
```

## 3. Install

PostgreSQL lokal (script membuat role + database otomatis):

```bash
sudo apt install -y postgresql          # jika belum ada
cd /tmp/drf && chmod +x deploy.sh backup.sh
sudo ./deploy.sh install --binary ./demand-request-form-linux-x64 --create-db --with-backup
```

PostgreSQL yang sudah ada / di server lain:

```bash
sudo ./deploy.sh install --binary ./demand-request-form-linux-x64 \
     --db-url 'postgres://user:pass@db-host:5432/demand_request' --with-backup
```

Script akan: membuat user sistem `drf`, memasang binary, membuat `.env` dengan `JWT_SECRET` acak, membuat unit systemd
(+ hardening), menjalankan service, menunggu `/healthz`, lalu menampilkan **password admin acak** (hanya sekali).
Migrasi database berjalan otomatis saat aplikasi start pertama kali.

Opsi lain: `--port 3000`, `--listen 0.0.0.0` (akses langsung tanpa reverse proxy), `--https`, `--timezone Asia/Jakarta`.

## 4. Reverse proxy + HTTPS

Aplikasi default hanya mendengarkan `127.0.0.1`. Pasang salah satu:

**Caddy** (HTTPS otomatis) — `/etc/caddy/Caddyfile`:

```
dr.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

**nginx** — `/etc/nginx/sites-available/demand-request-form`:

```nginx
server {
    listen 80;
    server_name dr.example.com;
    client_max_body_size 8m;            # upload maks 5MB per file

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/demand-request-form /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d dr.example.com
```

Setelah HTTPS aktif, set cookie aman:

```bash
sudo sed -i 's/^COOKIE_SECURE=.*/COOKIE_SECURE=true/' /etc/demand-request-form/demand-request-form.env
sudo systemctl restart demand-request-form
```

> Jangan set `COOKIE_SECURE=true` bila masih diakses lewat `http://` — login akan tampak berhasil tetapi sesi tidak tersimpan.

Firewall: buka 80/443 saja (`sudo ufw allow 'Nginx Full'`); port 3000 tidak perlu dibuka.

## 5. Operasional sehari-hari

```bash
sudo ./deploy.sh status
sudo ./deploy.sh logs                       # journalctl -f
sudo ./deploy.sh restart

# Update versi baru: backup otomatis → ganti binary → restart → health check
# Jika service tidak sehat, otomatis rollback ke binary sebelumnya.
sudo ./deploy.sh update --binary ./demand-request-form-linux-x64
sudo ./deploy.sh rollback                   # kembali manual ke versi sebelumnya
```

Catatan update: migrasi database yang sudah berjalan **tidak** ikut dibatalkan saat rollback binary.
Karena itu `update` selalu membuat backup dulu (lewati dengan `--no-backup`).

Edit konfigurasi: `sudo nano /etc/demand-request-form/demand-request-form.env` lalu `sudo systemctl restart demand-request-form`.
Ganti zona waktu nomor `DR-YYMM-XXX` lewat `APP_TIMEZONE`.

## 6. Backup & restore

`--with-backup` memasang cron harian 02:00 (`/opt/demand-request-form/backup.sh`): `pg_dump` + arsip `uploads/`,
disimpan di `/var/backups/demand-request-form`, retensi 14 hari (`KEEP_DAYS`). Salin folder itu ke penyimpanan lain/offsite.

Restore:

```bash
sudo systemctl stop demand-request-form
DBURL=$(sudo grep ^DATABASE_URL= /etc/demand-request-form/demand-request-form.env | cut -d= -f2-)
sudo pg_restore --clean --if-exists --no-owner -d "$DBURL" /var/backups/demand-request-form/db-YYYYMMDD-HHMMSS.dump
sudo tar -xzf /var/backups/demand-request-form/uploads-YYYYMMDD-HHMMSS.tar.gz -C /var/lib/demand-request-form/
sudo chown -R drf:drf /var/lib/demand-request-form
sudo systemctl start demand-request-form
```

## 7. Troubleshooting

| Gejala | Penyebab / solusi |
|---|---|
| Service gagal start | `sudo journalctl -u demand-request-form -n 50 --no-pager` (biasanya `DATABASE_URL` salah atau PostgreSQL belum jalan) |
| `Illegal instruction` | CPU tanpa AVX2 → build dengan `bun run build:linux-baseline` |
| Login berhasil tetapi langsung keluar | `COOKIE_SECURE=true` padahal diakses lewat HTTP |
| Upload 413 | `client_max_body_size` nginx terlalu kecil (set ≥ 8m) |
| `permission denied` saat upload | folder uploads harus milik `drf`: `sudo chown -R drf:drf /var/lib/demand-request-form` |
| Ingin melepas sandbox untuk uji | beri `#` pada baris `ProtectSystem=`/`ProtectHome=` di unit, lalu `systemctl daemon-reload && systemctl restart …` |

Hapus instalasi: `sudo ./deploy.sh uninstall` (data tetap) atau `--purge` (hapus config, uploads, user; database tidak disentuh).
