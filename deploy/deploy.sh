#!/usr/bin/env bash
#
# Deploy / update Demand Request Form (single binary) sebagai service systemd.
#
#   sudo ./deploy.sh install  --binary ./demand-request-form-linux-x64 --create-db [opsi]
#   sudo ./deploy.sh update   --binary ./demand-request-form-linux-x64
#   sudo ./deploy.sh rollback
#   sudo ./deploy.sh status | logs | restart
#   sudo ./deploy.sh uninstall [--purge]
#
# Opsi install:
#   --binary PATH     binary hasil `bun run build:linux`          (wajib)
#   --create-db       buat role + database PostgreSQL lokal otomatis
#   --db-url URL      pakai PostgreSQL yang sudah ada (postgres://user:pass@host:5432/db)
#   --port N          port aplikasi                                 (default 3000)
#   --listen ADDR     alamat bind. Default 127.0.0.1 (di belakang nginx/Caddy);
#                     pakai 0.0.0.0 bila diakses langsung tanpa reverse proxy
#   --https           aplikasi diakses lewat HTTPS -> COOKIE_SECURE=true
#   --timezone TZ     zona waktu untuk nomor DR-YYMM-XXX            (default Asia/Jakarta)
#   --with-backup     pasang cron backup harian (DB + uploads) jam 02:00
#   --force-env       timpa file konfigurasi yang sudah ada
#   --no-start        hanya pasang, jangan start service
#   --skip-check      lewati validasi file ELF (untuk pengujian)
#
set -euo pipefail

APP="${APP_NAME:-demand-request-form}"
APP_USER="${APP_USER:-drf}"
APP_DIR="${APP_DIR:-/opt/$APP}"
DATA_DIR="${DATA_DIR:-/var/lib/$APP}"
CONF_DIR="${CONF_DIR:-/etc/$APP}"
UNIT_DIR="${UNIT_DIR:-/etc/systemd/system}"
ENV_FILE="$CONF_DIR/$APP.env"
UNIT_FILE="$UNIT_DIR/$APP.service"
BIN="$APP_DIR/$APP"
SERVICE="$APP.service"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/$APP}"

# ---------- helper ----------
log()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[!]\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m[x]\033[0m %s\n' "$*" >&2; exit 1; }

need_root()    { [[ $EUID -eq 0 ]] || die "Jalankan sebagai root: sudo $0 $*"; }
need_systemd() { command -v systemctl >/dev/null 2>&1 || die "systemctl tidak ditemukan. Script ini membutuhkan systemd."; }

get_env() { [[ -f "$ENV_FILE" ]] && grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- | tr -d '"' || true; }

check_binary() {
  local f="$1"
  [[ -n "$f" ]]  || die "Sertakan --binary /path/ke/binary"
  [[ -f "$f" ]]  || die "File tidak ditemukan: $f"
  [[ -s "$f" ]]  || die "File kosong: $f"
  if [[ "${SKIP_CHECK:-0}" != "1" ]]; then
    [[ "$(head -c4 "$f" | tail -c3)" == "ELF" ]] \
      || die "$f bukan executable Linux (ELF). Build dengan: bun run build:linux"
  fi
}

wait_healthy() {
  local port host
  port="$(get_env PORT)"; port="${port:-3000}"
  host="$(get_env HOST)"; host="${host:-127.0.0.1}"
  [[ "$host" == "0.0.0.0" ]] && host="127.0.0.1"
  for _ in $(seq 1 40); do
    if command -v curl >/dev/null 2>&1; then
      curl -fsS "http://$host:$port/healthz" >/dev/null 2>&1 && return 0
    else
      (exec 3<>"/dev/tcp/$host/$port") 2>/dev/null && return 0
    fi
    sleep 0.5
  done
  return 1
}

show_failure() {
  warn "Service tidak sehat. Log terakhir:"
  journalctl -u "$SERVICE" -n 40 --no-pager 2>/dev/null || true
}

ensure_user() {
  if id "$APP_USER" >/dev/null 2>&1; then return; fi
  local nologin; nologin="$(command -v nologin || echo /usr/sbin/nologin)"
  useradd --system --home-dir "$DATA_DIR" --no-create-home --shell "$nologin" "$APP_USER"
  log "User sistem '$APP_USER' dibuat"
}

create_local_db() {
  command -v psql >/dev/null 2>&1 || die "psql tidak ditemukan. Pasang PostgreSQL atau gunakan --db-url."
  has_role() { (cd / && runuser -u postgres -- psql -qtAX -c "SELECT 1 FROM pg_roles WHERE rolname='$DB_USER'"); }
  has_db()   { (cd / && runuser -u postgres -- psql -qtAX -c "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'"); }
  local pass
  if [[ -n "$(has_role)" ]]; then
    die "Role PostgreSQL '$DB_USER' sudah ada. Gunakan --db-url dengan password yang benar."
  fi
  pass="$(openssl rand -hex 16)"
  (cd / && runuser -u postgres -- psql -v ON_ERROR_STOP=1 -qtAX -c "CREATE ROLE \"$DB_USER\" LOGIN PASSWORD '$pass'")
  if [[ -z "$(has_db)" ]]; then
    (cd / && runuser -u postgres -- psql -v ON_ERROR_STOP=1 -qtAX -c "CREATE DATABASE \"$DB_NAME\" OWNER \"$DB_USER\"")
  fi
  DB_URL="postgres://$DB_USER:$pass@127.0.0.1:5432/$DB_NAME"
  log "Database '$DB_NAME' dan role '$DB_USER' dibuat"
}

write_env() {
  if [[ -f "$ENV_FILE" && "$FORCE_ENV" != "1" ]]; then
    log "Konfigurasi sudah ada, dipertahankan: $ENV_FILE"
    return
  fi
  [[ -n "$DB_URL" ]] || die "Database belum ditentukan. Gunakan --create-db atau --db-url."
  GEN_ADMIN_PASS="$(openssl rand -base64 12 | tr -d '/+=' | cut -c1-14)"
  umask 077
  cat > "$ENV_FILE" <<ENVEOF
NODE_ENV=production
PORT=$PORT
HOST=$LISTEN
DATABASE_URL=$DB_URL
JWT_SECRET=$(openssl rand -hex 32)
UPLOAD_DIR=$DATA_DIR/uploads
COOKIE_SECURE=$COOKIE_SECURE
APP_TIMEZONE=$TIMEZONE
# Hanya dipakai saat pertama start (tabel users kosong). Baris ini dihapus otomatis setelah service sehat.
ADMIN_USERNAME=admin
ADMIN_PASSWORD=$GEN_ADMIN_PASS
ENVEOF
  chown "root:$APP_USER" "$ENV_FILE"; chmod 640 "$ENV_FILE"
  log "Konfigurasi dibuat: $ENV_FILE"
}

write_unit() {
  cat > "$UNIT_FILE" <<UNITEOF
[Unit]
Description=Demand Request Form
After=network-online.target postgresql.service
Wants=network-online.target
StartLimitIntervalSec=120
StartLimitBurst=10

[Service]
Type=simple
User=$APP_USER
Group=$APP_USER
WorkingDirectory=$DATA_DIR
EnvironmentFile=$ENV_FILE
ExecStart=$BIN
Restart=always
RestartSec=3
LimitNOFILE=65535

# Hardening (tanpa MemoryDenyWriteExecute karena JIT JavaScriptCore membutuhkannya)
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$DATA_DIR
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
LockPersonality=true

[Install]
WantedBy=multi-user.target
UNITEOF
}

install_backup() {
  local src; src="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/backup.sh"
  if [[ -f "$src" ]]; then
    install -m 0750 -o root -g root "$src" "$APP_DIR/backup.sh"
    if [[ "$WITH_BACKUP" == "1" ]]; then
      [[ -d /etc/cron.d ]] || { warn "/etc/cron.d tidak ada (pasang cron). Backup otomatis dilewati."; return 0; }
      printf '0 2 * * * root %s/backup.sh >> /var/log/%s-backup.log 2>&1\n' "$APP_DIR" "$APP" > "/etc/cron.d/$APP-backup"
      chmod 644 "/etc/cron.d/$APP-backup"
      log "Cron backup harian (02:00) dipasang -> $BACKUP_DIR"
    fi
  fi
}

# ---------- perintah ----------
cmd_install() {
  need_root install; need_systemd; check_binary "$BINARY"
  command -v openssl >/dev/null 2>&1 || die "openssl dibutuhkan untuk membuat secret acak."

  ensure_user
  install -d -m 0755 -o root -g root "$APP_DIR" "$CONF_DIR"
  install -d -m 0750 -o "$APP_USER" -g "$APP_USER" "$DATA_DIR" "$DATA_DIR/uploads"
  install -m 0755 -o root -g root "$BINARY" "$BIN"
  log "Binary dipasang: $BIN"

  if [[ -z "$DB_URL" && ( ! -f "$ENV_FILE" || "$FORCE_ENV" == "1" ) ]]; then
    [[ "$CREATE_DB" == "1" ]] && create_local_db
  fi
  write_env
  write_unit
  install_backup

  systemctl daemon-reload
  systemctl enable "$SERVICE" >/dev/null 2>&1
  log "Service di-enable (otomatis jalan saat boot)"

  if [[ "$NO_START" == "1" ]]; then
    warn "--no-start: service belum dijalankan. Jalankan: systemctl start $SERVICE"
    return
  fi
  systemctl restart "$SERVICE"
  if wait_healthy; then
    log "Service sehat"
    if [[ -n "${GEN_ADMIN_PASS:-}" ]]; then
      sed -i '/^ADMIN_PASSWORD=/d;/^ADMIN_USERNAME=/d;/^# Hanya dipakai saat pertama start/d' "$ENV_FILE"
    fi
  else
    show_failure; die "Instalasi selesai tetapi service gagal start."
  fi

  echo
  echo "  Aplikasi : http://$(get_env HOST):$(get_env PORT)  (HOST=0.0.0.0 -> akses lewat IP server)"
  if [[ -n "${GEN_ADMIN_PASS:-}" ]]; then
    echo "  Login    : admin / $GEN_ADMIN_PASS   <- simpan, hanya ditampilkan sekali. Segera ganti password."
  fi
  echo "  Config   : $ENV_FILE"
  echo "  Uploads  : $DATA_DIR/uploads"
  echo "  Log      : journalctl -u $SERVICE -f     (atau: $0 logs)"
  echo "  Berikutnya: pasang nginx/Caddy + HTTPS (lihat DEPLOY.md), lalu set COOKIE_SECURE=true"
}

cmd_update() {
  need_root update; need_systemd; check_binary "$BINARY"
  [[ -x "$BIN" ]] || die "Belum terpasang. Jalankan install dulu."

  if [[ -x "$APP_DIR/backup.sh" && "$SKIP_BACKUP" != "1" ]]; then
    log "Backup sebelum update…"
    "$APP_DIR/backup.sh" || warn "Backup gagal (lanjut update). Gunakan --no-backup untuk melewati."
  fi

  cp -p "$BIN" "$BIN.prev"
  install -m 0755 -o root -g root "$BINARY" "$BIN.new"
  mv -f "$BIN.new" "$BIN"
  log "Binary baru dipasang (versi lama disimpan sebagai $BIN.prev)"

  systemctl restart "$SERVICE"
  if wait_healthy; then
    log "Update berhasil, service sehat"
  else
    show_failure
    warn "Update gagal, mengembalikan binary sebelumnya…"
    mv -f "$BIN.prev" "$BIN"
    systemctl restart "$SERVICE"
    wait_healthy && warn "Rollback berhasil; versi lama berjalan lagi." || warn "Service masih bermasalah, periksa log."
    warn "Catatan: migrasi database yang sudah terlanjur berjalan TIDAK ikut dibatalkan (pulihkan dari backup bila perlu)."
    exit 1
  fi
}

cmd_rollback() {
  need_root rollback; need_systemd
  [[ -f "$BIN.prev" ]] || die "Tidak ada versi sebelumnya ($BIN.prev)"
  mv -f "$BIN" "$BIN.failed"
  mv -f "$BIN.prev" "$BIN"
  systemctl restart "$SERVICE"
  wait_healthy && log "Rollback berhasil" || { show_failure; die "Service tidak sehat setelah rollback"; }
}

cmd_uninstall() {
  need_root uninstall; need_systemd
  systemctl disable --now "$SERVICE" 2>/dev/null || true
  rm -f "$UNIT_FILE" "/etc/cron.d/$APP-backup"
  systemctl daemon-reload
  rm -rf "$APP_DIR"
  log "Service dan binary dihapus."
  if [[ "$PURGE" == "1" ]]; then
    rm -rf "$DATA_DIR" "$CONF_DIR"
    id "$APP_USER" >/dev/null 2>&1 && userdel "$APP_USER" || true
    warn "Config, uploads, dan user dihapus. Database PostgreSQL TIDAK dihapus."
  else
    log "Data dipertahankan: $DATA_DIR dan $CONF_DIR (gunakan --purge untuk menghapus)"
  fi
}

# ---------- parsing argumen ----------
CMD="${1:-}"; [[ $# -gt 0 ]] && shift || true
BINARY=""; PORT=3000; LISTEN="127.0.0.1"; COOKIE_SECURE=false; TIMEZONE="Asia/Jakarta"
DB_URL=""; CREATE_DB=0; DB_NAME="demand_request"; DB_USER="drf"
WITH_BACKUP=0; FORCE_ENV=0; NO_START=0; SKIP_BACKUP=0; PURGE=0; SKIP_CHECK="${SKIP_CHECK:-0}"; GEN_ADMIN_PASS=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --binary)      BINARY="${2:-}"; shift 2 ;;
    --port)        PORT="${2:-}"; shift 2 ;;
    --listen)      LISTEN="${2:-}"; shift 2 ;;
    --https)       COOKIE_SECURE=true; shift ;;
    --timezone)    TIMEZONE="${2:-}"; shift 2 ;;
    --db-url)      DB_URL="${2:-}"; shift 2 ;;
    --create-db)   CREATE_DB=1; shift ;;
    --db-name)     DB_NAME="${2:-}"; shift 2 ;;
    --db-user)     DB_USER="${2:-}"; shift 2 ;;
    --with-backup) WITH_BACKUP=1; shift ;;
    --force-env)   FORCE_ENV=1; shift ;;
    --no-start)    NO_START=1; shift ;;
    --no-backup)   SKIP_BACKUP=1; shift ;;
    --skip-check)  SKIP_CHECK=1; shift ;;
    --purge)       PURGE=1; shift ;;
    -h|--help)     sed -n '2,28p' "$0"; exit 0 ;;
    *) die "Opsi tidak dikenal: $1 (lihat --help)" ;;
  esac
done
export SKIP_CHECK

case "$CMD" in
  install)   cmd_install ;;
  update)    cmd_update ;;
  rollback)  cmd_rollback ;;
  status)    need_systemd; systemctl status "$SERVICE" --no-pager || true; wait_healthy && log "Health check OK" || warn "Health check GAGAL" ;;
  logs)      journalctl -u "$SERVICE" -f -n 100 ;;
  restart)   need_root restart; systemctl restart "$SERVICE"; wait_healthy && log "Service sehat" || { show_failure; exit 1; } ;;
  uninstall) cmd_uninstall ;;
  ""|-h|--help) sed -n '2,28p' "$0" ;;
  *) die "Perintah tidak dikenal: $CMD (install | update | rollback | status | logs | restart | uninstall)" ;;
esac
