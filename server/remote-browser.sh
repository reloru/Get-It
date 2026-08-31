#!/usr/bin/env bash
#
# A real, headed Firefox on a box, reachable from a phone.
#
#   sudo bash server/remote-browser.sh
#
# Why this exists: some sites will not let an automated browser in. Meta's
# two-step page renders an empty DOM to headless Chromium — nothing to click,
# nothing to type into — and no selector work fixes that, because being
# headless is the thing being detected.
#
# So stop automating the login. Run a genuine browser, drive it yourself from
# your phone, and keep the cookies. Anything yt-dlp or gallery-dl needs a
# session for works the same way afterwards.
#
# Reachable over your tailnet only, never Funnel. A public remote browser
# signed into your accounts is a browser anyone who finds the URL can use as
# you.

set -euo pipefail

VNC_PORT=5900
WEB_PORT=6080
SCREEN="${SCREEN_SIZE:-1280x800x24}"
BROWSER_USER="${SUDO_USER:-ubuntu}"
# No --profile at all: Firefox picks its own default location and gets it
# right whether it is a snap or a deb. Two attempts at choosing a path both
# failed the same way — /var/lib is outside snap confinement entirely, and a
# dotted directory in $HOME is refused too, because snap's home interface
# only grants non-hidden files. Both surface as "Your Firefox profile cannot
# be loaded", which reads like a corrupt profile rather than a sandbox
# saying no. export_cookies finds the default profile by glob.
BROWSER_HOME="$(getent passwd "${SUDO_USER:-ubuntu}" | cut -d: -f6)"
BROWSER_HOME="${BROWSER_HOME:-/home/${SUDO_USER:-ubuntu}}"

[[ $EUID -eq 0 ]] || { echo "Run with sudo." >&2; exit 1; }

say() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }

say "Installing Firefox, a virtual display, and noVNC"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq xvfb x11vnc novnc websockify firefox python3 curl ca-certificates >/dev/null 2>&1 \
  || apt-get install -y -qq xvfb x11vnc novnc websockify firefox-esr python3 curl ca-certificates >/dev/null

BROWSER_BIN=$(command -v firefox || command -v firefox-esr)
[[ -n "$BROWSER_BIN" ]] || { echo "No Firefox found after install." >&2; exit 1; }

# A 1 GB micro will swap while Firefox renders a heavy page. Without this it
# gets OOM-killed mid-login, which looks like the site blocking you.
if [[ ! -f /swapfile ]] && [[ $(free -m | awk '/^Mem:/{print $2}') -lt 2000 ]]; then
  say "Adding 2G swap (small instance)"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi



say "Writing services"
cat >/etc/systemd/system/rb-display.service <<UNIT
[Unit]
Description=Virtual display for the remote browser
[Service]
ExecStart=/usr/bin/Xvfb :1 -screen 0 $SCREEN -nolisten tcp
Restart=always
[Install]
WantedBy=multi-user.target
UNIT

cat >/etc/systemd/system/rb-firefox.service <<UNIT
[Unit]
Description=Remote browser
After=rb-display.service
Requires=rb-display.service
[Service]
User=$BROWSER_USER
Environment=DISPLAY=:1
Environment=HOME=$BROWSER_HOME
ExecStart=$BROWSER_BIN --no-remote
Restart=always
RestartSec=3
[Install]
WantedBy=multi-user.target
UNIT

# -localhost matters: the VNC port must never be reachable off the box. The
# only way in is the tailnet-scoped proxy below.
cat >/etc/systemd/system/rb-vnc.service <<UNIT
[Unit]
Description=VNC for the remote browser
After=rb-display.service
Requires=rb-display.service
[Service]
ExecStart=/usr/bin/x11vnc -display :1 -forever -shared -localhost -rfbport $VNC_PORT -nopw -quiet
Restart=always
[Install]
WantedBy=multi-user.target
UNIT

cat >/etc/systemd/system/rb-web.service <<UNIT
[Unit]
Description=noVNC web front end
After=rb-vnc.service
Requires=rb-vnc.service
[Service]
ExecStart=/usr/bin/websockify --web=/usr/share/novnc $WEB_PORT localhost:$VNC_PORT
Restart=always
[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable --now rb-display rb-vnc rb-firefox rb-web >/dev/null

say "Finding the tailnet address"
# The plain tailnet IP, deliberately. `tailscale serve` needs HTTPS certs
# enabled on the tailnet; without them it advertises an https:// URL that
# will not load, which is worse than no URL at all. Over the tailnet, http
# is already encrypted by WireGuard — the browser's "not secure" badge only
# means there is no TLS layered on top of that.
if command -v tailscale >/dev/null 2>&1; then
  tsip=$(tailscale ip -4 2>/dev/null | head -1 || true)
else
  tsip=""
  echo "  Tailscale is not installed here."
fi

install -m 755 "$(dirname "${BASH_SOURCE[0]}")/export_cookies.py" /usr/local/bin/export-cookies 2>/dev/null || true

say "Done"
cat <<INFO

  Open this on your iPhone, with Tailscale on:

    http://${tsip:-YOUR-TAILNET-IP}:$WEB_PORT/vnc.html?autoconnect=1&resize=scale

  Firefox appears. Sign in to whatever site you need, as yourself.

  Then come back here and send its cookies to Get It:

    sudo export-cookies --site facebook.com \\
      --to https://YOUR-GETIT-HOST --token YOUR_TOKEN

  http is correct above. Tailscale encrypts it with WireGuard; the browser
  only warns because there is no TLS on top.

  Logs    : journalctl -u rb-firefox -f

INFO
