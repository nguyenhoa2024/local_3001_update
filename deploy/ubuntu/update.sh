#!/usr/bin/env bash
# Cập nhật code từ GitHub rồi restart PM2 (dữ liệu runtime trong .gitignore không bị đụng).
#   sudo bash /opt/web-config/deploy/ubuntu/update.sh
set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
APP_USER="${APP_USER:-$(stat -c %U "$APP_DIR")}"
BRANCH="${BRANCH:-main}"
as_user() { sudo -u "$APP_USER" -H env "PATH=$PATH" bash -c "$*"; }

cd "$APP_DIR"
echo "[..] git pull ($BRANCH) tại $APP_DIR (user $APP_USER)"
as_user "cd '$APP_DIR' && git fetch origin '$BRANCH' && git pull --ff-only origin '$BRANCH'"
as_user "cd '$APP_DIR' && .venv/bin/pip install -q -r requirements.txt"
as_user "cd '$APP_DIR' && node --check sever-config.js && node --check name-service/generator.js"
# admin.html được cache trong RAM → bắt buộc restart
as_user "cd '$APP_DIR' && pm2 startOrRestart deploy/ubuntu/ecosystem.config.js && pm2 save"
echo "[OK] Đã cập nhật. Nhấn Ctrl+Shift+R trên trình duyệt để nạp admin.html mới."
