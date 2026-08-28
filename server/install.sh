#!/usr/bin/env bash
#
# Install Get It on an Ubuntu box (built for Oracle Cloud ARM, works on x86).
#
#   sudo bash server/install.sh                 # service only
#   sudo bash server/install.sh --with-login    # + headless Chromium for Meta sign-in
#   sudo TUNNEL_TOKEN=ey... bash server/install.sh --with-login
#
# Idempotent: safe to re-run to upgrade.

set -euo pipefail

APP_DIR=/opt/get-it
DATA_DIR=/var/lib/get-it
SERVICE_USER=getit
PORT="${GETIT_PORT:-8788}"
WITH_LOGIN=0
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

for arg in "$@"; do
  case "$arg" in
    --with-login) WITH_LOGIN=1 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

if [[ $EUID -ne 0 ]]; then
  echo "Run with sudo." >&2
  exit 1
fi

say() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }

say "Installing system packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq python3 python3-venv python3-pip ffmpeg curl ca-certificates >/dev/null

say "Creating service user and directories"
id -u "$SERVICE_USER" >/dev/null 2>&1 || useradd --system --home "$DATA_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
install -d -o "$SERVICE_USER" -g "$SERVICE_USER" -m 750 "$DATA_DIR"
install -d -o "$SERVICE_USER" -g "$SERVICE_USER" -m 700 "$DATA_DIR/cookies"
install -d -o "$SERVICE_USER" -g "$SERVICE_USER" -m 750 "$DATA_DIR/work"
install -d -m 755 "$APP_DIR"

say "Installing application"
for f in app.py fetcher.py store.py metalogin.py; do
  install -m 644 "$SRC_DIR/$f" "$APP_DIR/$f"
done

say "Installing Python dependencies (this is the slow part)"
[[ -d $APP_DIR/venv ]] || python3 -m venv "$APP_DIR/venv"
"$APP_DIR/venv/bin/pip" install --quiet --upgrade pip
# curl-cffi gives yt-dlp the browser TLS fingerprint that several sites
# require before they will answer at all.
"$APP_DIR/venv/bin/pip" install --quiet --upgrade "yt-dlp[default,curl-cffi]" gallery-dl

if [[ $WITH_LOGIN -eq 1 ]]; then
  say "Installing headless Chromium for Instagram/Facebook sign-in"
  "$APP_DIR/venv/bin/pip" install --quiet --upgrade playwright
  "$APP_DIR/venv/bin/playwright" install --with-deps chromium
fi

say "Writing systemd service"
cat >/etc/systemd/system/get-it.service <<UNIT
[Unit]
Description=Get It media downloader
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$SERVICE_USER
Group=$SERVICE_USER
Environment=GETIT_DATA=$DATA_DIR
Environment=GETIT_PORT=$PORT
Environment=GETIT_BIND=127.0.0.1
Environment=GETIT_MAX_HEIGHT=${GETIT_MAX_HEIGHT:-1080}
Environment=PATH=$APP_DIR/venv/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=$APP_DIR/venv/bin/python $APP_DIR/app.py
Restart=always
RestartSec=3

# It downloads arbitrary media from the internet, so give it as little of
# the box as it can work with.
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=$DATA_DIR
ProtectKernelTunables=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes

[Install]
WantedBy=multi-user.target
UNIT

say "Adding the weekly extractor update"
# The single most important piece of maintenance. Sites change their
# players constantly; yt-dlp keeps up, but only if it is updated.
cat >/etc/systemd/system/get-it-update.service <<'UNIT'
[Unit]
Description=Update yt-dlp and gallery-dl

[Service]
Type=oneshot
ExecStart=/opt/get-it/venv/bin/pip install --quiet --upgrade "yt-dlp[default,curl-cffi]" gallery-dl
ExecStartPost=/bin/systemctl restart get-it.service
UNIT

cat >/etc/systemd/system/get-it-update.timer <<'UNIT'
[Unit]
Description=Weekly extractor update

[Timer]
OnCalendar=weekly
Persistent=true
RandomizedDelaySec=3h

[Install]
WantedBy=timers.target
UNIT

systemctl daemon-reload
systemctl enable --now get-it.service >/dev/null
systemctl enable --now get-it-update.timer >/dev/null

if [[ -n "${TUNNEL_TOKEN:-}" ]]; then
  say "Installing Cloudflare Tunnel"
  if ! command -v cloudflared >/dev/null 2>&1; then
    arch=$(dpkg --print-architecture)
    curl -fsSL -o /tmp/cloudflared.deb \
      "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${arch}.deb"
    dpkg -i /tmp/cloudflared.deb >/dev/null
    rm -f /tmp/cloudflared.deb
  fi
  cloudflared service uninstall >/dev/null 2>&1 || true
  cloudflared service install "$TUNNEL_TOKEN"
  systemctl enable --now cloudflared >/dev/null 2>&1 || true
fi

sleep 2
TOKEN=$(cat "$DATA_DIR/token" 2>/dev/null || echo "<not created yet>")

say "Done"
cat <<INFO

  Service : $(systemctl is-active get-it.service)
  Local   : http://127.0.0.1:$PORT
  Token   : $TOKEN

  Open the setup page (through your tunnel hostname):
    https://YOUR-HOSTNAME/?t=$TOKEN

  Health check, no token needed:
    curl -s http://127.0.0.1:$PORT/health

  Logs:
    journalctl -u get-it -f

INFO
