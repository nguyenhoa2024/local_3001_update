#!/usr/bin/env bash
# ============================================================================
#  WEB-CONFIG (sever-config :3001) — cài đặt server mới trên Ubuntu 20.04/22.04/24.04
#
#  Cách 1 (máy trắng, 1 lệnh — repo private nên cần token GitHub):
#    export GITHUB_TOKEN=github_pat_xxx
#    curl -fsSL -H "Authorization: token $GITHUB_TOKEN" \
#      https://raw.githubusercontent.com/nguyenhoa2024/local_3001_update/main/deploy/ubuntu/setup.sh \
#      | sudo GITHUB_TOKEN="$GITHUB_TOKEN" bash
#
#  Cách 2 (đã clone repo):
#    sudo bash deploy/ubuntu/setup.sh
#
#  Tuỳ chọn (đặt biến môi trường trước lệnh, sau "sudo"):
#    GITHUB_TOKEN=github_pat_xxx    token đọc repo private (lưu vào ~/.git-credentials để update)
#    APP_DIR=/opt/web-config        thư mục cài (mặc định /opt/web-config, hoặc thư mục repo nếu chạy cách 2)
#    APP_USER=ubuntu                user chạy PM2 (mặc định: user gọi sudo)
#    BRANCH=main                    nhánh Git
#    NODE_MAJOR=20                  phiên bản Node.js (>=18)
#    ALLOW_FROM="1.2.3.4 10.0.0.0/8" IP/subnet được vào cổng 3001 (mặc định: chỉ mạng LAN nội bộ)
#    SKIP_FIREWALL=1                không đụng tới ufw
#    INSTALL_CHROME=1               cài Google Chrome cho pinterest_scraper.py
#    INSTALL_CLOUDFLARED=1          cài cloudflared (Cloudflare Tunnel)
#    TELEGRAM_CHITIEU_TOKEN=xxx     ghi token cho chitieu_bot và bật bot
#
#  Ví dụ:
#    curl -fsSL .../setup.sh | sudo ALLOW_FROM="113.161.1.2" INSTALL_CLOUDFLARED=1 bash
# ============================================================================
set -euo pipefail
{ # đọc trọn script trước khi chạy (an toàn với curl | bash)

REPO_URL="${REPO_URL:-https://github.com/nguyenhoa2024/local_3001_update.git}"
BRANCH="${BRANCH:-main}"
NODE_MAJOR="${NODE_MAJOR:-20}"
PORT=3001
ALLOW_FROM="${ALLOW_FROM:-10.0.0.0/8 172.16.0.0/12 192.168.0.0/16}"

c_ok()   { printf '\033[1;32m[OK]\033[0m %s\n' "$*"; }
c_info() { printf '\033[1;36m[..]\033[0m %s\n' "$*"; }
c_warn() { printf '\033[1;33m[!!]\033[0m %s\n' "$*"; }
die()    { printf '\033[1;31m[XX]\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Cần chạy bằng root: sudo bash $0"
command -v apt-get >/dev/null || die "Script này chỉ hỗ trợ Ubuntu/Debian (apt)."

# ── Xác định thư mục cài ────────────────────────────────────────────────────
SCRIPT_DIR=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi
if [ -z "${APP_DIR:-}" ]; then
  if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/../../sever-config.js" ]; then
    APP_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
  else
    APP_DIR=/opt/web-config
  fi
fi

APP_USER="${APP_USER:-${SUDO_USER:-root}}"
id "$APP_USER" >/dev/null 2>&1 || die "User '$APP_USER' không tồn tại."
APP_HOME="$(getent passwd "$APP_USER" | cut -d: -f6)"
as_user() { sudo -u "$APP_USER" -H env "PATH=$PATH" bash -c "$*"; }

c_info "Thư mục cài : $APP_DIR"
c_info "User chạy   : $APP_USER ($APP_HOME)"

# ── 1. Gói hệ thống ─────────────────────────────────────────────────────────
export DEBIAN_FRONTEND=noninteractive
c_info "Cài gói hệ thống (apt)…"
apt-get update -y
apt-get install -y curl git ca-certificates gnupg build-essential \
  python3 python3-venv python3-pip python-is-python3 ufw tzdata
timedatectl set-timezone Asia/Ho_Chi_Minh 2>/dev/null || true
c_ok "Gói hệ thống xong"

# ── 2. Node.js + PM2 ────────────────────────────────────────────────────────
cur_major="$(node -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/' || true)"
if [ -z "$cur_major" ] || [ "$cur_major" -lt 18 ]; then
  c_info "Cài Node.js ${NODE_MAJOR}.x (NodeSource)…"
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
fi
c_ok "Node $(node -v)"
if ! command -v pm2 >/dev/null; then
  c_info "Cài PM2…"
  npm install -g pm2
fi
c_ok "PM2 $(pm2 -v 2>/dev/null | tail -1)"

# ── 3. Lấy mã nguồn ─────────────────────────────────────────────────────────
# Repo private → cần GITHUB_TOKEN (Personal Access Token, quyền Contents: Read).
# Token lưu vào ~/.git-credentials (chmod 600) của APP_USER để update.sh git pull được.
if [ -n "${GITHUB_TOKEN:-}" ]; then
  cred="$APP_HOME/.git-credentials"
  touch "$cred"; chown "$APP_USER": "$cred"; chmod 600 "$cred"
  sed -i '\#@github.com#d' "$cred"
  printf 'https://x-access-token:%s@github.com\n' "$GITHUB_TOKEN" >> "$cred"
  as_user "git config --global credential.helper store"
  c_ok "Đã lưu GitHub token cho $APP_USER"
fi
if [ -d "$APP_DIR/.git" ]; then
  c_info "Repo đã có → git pull"
  chown -R "$APP_USER": "$APP_DIR"
  as_user "cd '$APP_DIR' && git fetch origin '$BRANCH' && git checkout '$BRANCH' && git pull --ff-only origin '$BRANCH'"
else
  [ -e "$APP_DIR" ] && [ -n "$(ls -A "$APP_DIR" 2>/dev/null)" ] && die "$APP_DIR đã tồn tại và không phải repo Git — đặt APP_DIR khác."
  mkdir -p "$APP_DIR"; chown "$APP_USER": "$APP_DIR"
  as_user "git clone --branch '$BRANCH' '$REPO_URL' '$APP_DIR'"
fi
c_ok "Mã nguồn tại $APP_DIR"

# ── 4. Python venv cho image_fetcher / pinterest / chitieu_bot ─────────────
c_info "Tạo Python venv + cài thư viện…"
as_user "cd '$APP_DIR' && python3 -m venv .venv && .venv/bin/pip install -q --upgrade pip && .venv/bin/pip install -q -r requirements.txt"
c_ok "Python $("$APP_DIR/.venv/bin/python" -V 2>&1)"

# ── 5. Tuỳ chọn: Chrome, cloudflared ────────────────────────────────────────
if [ "${INSTALL_CHROME:-0}" = "1" ]; then
  c_info "Cài Google Chrome…"
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/chrome.deb" https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
  apt-get install -y "$tmp/chrome.deb"; rm -rf "$tmp"
  c_ok "Chrome: $(google-chrome --version 2>/dev/null || echo '?')"
fi
if [ "${INSTALL_CLOUDFLARED:-0}" = "1" ] && ! command -v cloudflared >/dev/null; then
  c_info "Cài cloudflared…"
  arch="$(dpkg --print-architecture)"
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/cf.deb" "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${arch}.deb"
  apt-get install -y "$tmp/cf.deb"; rm -rf "$tmp"
  c_ok "$(cloudflared --version 2>/dev/null | head -1)"
fi

# ── 6. Token chitieu_bot (tuỳ chọn) ─────────────────────────────────────────
if [ -n "${TELEGRAM_CHITIEU_TOKEN:-}" ]; then
  printf '%s\n' "$TELEGRAM_CHITIEU_TOKEN" > "$APP_DIR/chitieu_bot/token_chitieu.txt"
  chown "$APP_USER": "$APP_DIR/chitieu_bot/token_chitieu.txt"
  chmod 600 "$APP_DIR/chitieu_bot/token_chitieu.txt"
  c_ok "Đã ghi token chitieu_bot"
fi

# ── 7. Tường lửa ────────────────────────────────────────────────────────────
# Admin KHÔNG có đăng nhập (chỉ dựa vào đường dẫn) → tuyệt đối không mở 3001 ra Internet.
if [ "${SKIP_FIREWALL:-0}" != "1" ]; then
  c_info "Cấu hình ufw…"
  ssh_ports="$(ss -tlnpH 2>/dev/null | awk '/sshd/ {n=split($4,a,":"); print a[n]}' | sort -u)"
  [ -z "$ssh_ports" ] && ssh_ports=22
  for p in $ssh_ports; do ufw allow "$p/tcp" comment 'ssh' >/dev/null; done
  for src in $ALLOW_FROM; do
    ufw allow from "$src" to any port "$PORT" proto tcp comment 'web-config' >/dev/null
  done
  ufw --force enable >/dev/null
  c_ok "ufw bật: SSH ($ssh_ports) + cổng $PORT chỉ cho: $ALLOW_FROM"
else
  c_warn "Bỏ qua firewall (SKIP_FIREWALL=1) — nhớ tự chặn cổng $PORT khỏi Internet!"
fi

# ── 8. Chạy bằng PM2 + tự khởi động khi reboot ─────────────────────────────
c_info "Kiểm tra cú pháp…"
as_user "cd '$APP_DIR' && node --check sever-config.js && node --check name-service/generator.js"
c_info "Khởi động PM2…"
as_user "cd '$APP_DIR' && pm2 startOrRestart deploy/ubuntu/ecosystem.config.js && pm2 save"
env PATH="$PATH" pm2 startup systemd -u "$APP_USER" --hp "$APP_HOME" >/dev/null
systemctl enable "pm2-$APP_USER" >/dev/null 2>&1 || true
c_ok "PM2 đã đăng ký systemd (pm2-$APP_USER)"

# ── 9. Health check ─────────────────────────────────────────────────────────
ok=0
for _ in $(seq 1 15); do
  if curl -fsS -m 3 "http://127.0.0.1:$PORT/api/server-log/stats" >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done
IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
echo
if [ "$ok" = "1" ]; then
  c_ok "Server đang chạy:  http://${IP:-<IP>}:$PORT/admin_nguyenhoa"
else
  c_warn "Server chưa phản hồi — xem log: sudo -u $APP_USER pm2 logs sever-config --lines 50"
fi
cat <<EOF

  Cập nhật code      : sudo bash $APP_DIR/deploy/ubuntu/update.sh
  Trạng thái         : sudo -u $APP_USER pm2 list
  Log                : sudo -u $APP_USER pm2 logs sever-config
  Bot Telegram 3001  : cấu hình trong admin (lưu vào bot/bot-config.json)
  chitieu_bot        : ghi token vào $APP_DIR/chitieu_bot/token_chitieu.txt rồi chạy lại setup.sh
  Chuyển dữ liệu cũ  : xem README.md mục "Chuyển dữ liệu từ máy Windows"
EOF
exit 0
}
