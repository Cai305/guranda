#!/usr/bin/env bash
# One-time setup on the VPS (as root): installs the auto-deploy script and its
# systemd timer from this repo's main branch.
#   curl -fsSL https://raw.githubusercontent.com/Cai305/guranda/main/deploy/vps/install-autodeploy.sh | bash
set -euo pipefail

APP_DIR=/opt/guranda
RAW=https://raw.githubusercontent.com/Cai305/guranda/main/deploy/vps

command -v git >/dev/null || { apt-get update -qq && apt-get install -y -qq git; }
command -v flock >/dev/null || { apt-get update -qq && apt-get install -y -qq util-linux; }
docker compose version >/dev/null

curl -fsSL "$RAW/deploy.sh" -o "$APP_DIR/deploy.sh"
chmod 755 "$APP_DIR/deploy.sh"
curl -fsSL "$RAW/guranda-deploy.service" -o /etc/systemd/system/guranda-deploy.service
curl -fsSL "$RAW/guranda-deploy.timer" -o /etc/systemd/system/guranda-deploy.timer

systemctl daemon-reload
systemctl enable --now guranda-deploy.timer
systemctl list-timers guranda-deploy.timer --no-pager
