#!/usr/bin/env bash
# Backup harian: dump PostgreSQL + arsip folder uploads. Retensi default 14 hari.
# Dijalankan sebagai root (membaca config di /etc). Dipasang ke cron oleh: deploy.sh install --with-backup
set -euo pipefail

APP="${APP_NAME:-demand-request-form}"
ENV_FILE="${ENV_FILE:-/etc/$APP/$APP.env}"
OUT="${BACKUP_DIR:-/var/backups/$APP}"
KEEP_DAYS="${KEEP_DAYS:-14}"

get_env() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- | tr -d '"'; }

[[ -f "$ENV_FILE" ]] || { echo "Config tidak ditemukan: $ENV_FILE" >&2; exit 1; }
command -v pg_dump >/dev/null 2>&1 || { echo "pg_dump tidak ditemukan (pasang postgresql-client)" >&2; exit 1; }

DB_URL="$(get_env DATABASE_URL)"
UPLOAD_DIR="$(get_env UPLOAD_DIR)"
TS="$(date +%Y%m%d-%H%M%S)"

umask 077
mkdir -p "$OUT"
pg_dump --format=custom --no-owner --file "$OUT/db-$TS.dump" "$DB_URL"
if [[ -d "$UPLOAD_DIR" ]]; then
  tar -C "$(dirname "$UPLOAD_DIR")" -czf "$OUT/uploads-$TS.tar.gz" "$(basename "$UPLOAD_DIR")"
fi
find "$OUT" -type f \( -name 'db-*.dump' -o -name 'uploads-*.tar.gz' \) -mtime +"$KEEP_DAYS" -delete

echo "[backup] OK -> $OUT (db-$TS.dump, uploads-$TS.tar.gz)"
