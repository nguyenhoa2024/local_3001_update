# WEB-CONFIG — sever-config (port 3001)

Server cấu hình LAN zero-dependency (Node.js ≥ 18): admin UI, quản lý acc, bot Telegram, Lua, name generator (port 9124, tự spawn), tải ảnh.

| Thành phần | File | Ghi chú |
|---|---|---|
| Server chính | `sever-config.js`, `admin.html`, `runtime-ports.js` | cổng **3001**, admin tại `/admin_nguyenhoa` |
| Name generator | `name-service/generator.js` + `data/` | cổng 9124 (127.0.0.1), server tự spawn |
| Tải ảnh | `image_fetcher.py`, `pinterest_scraper.py` | Python, server gọi `python` |
| Bot chi tiêu | `chitieu_bot/bot.py` | Python, cần `token_chitieu.txt` |
| Triển khai Ubuntu | `deploy/ubuntu/` | `setup.sh`, `update.sh`, `ecosystem.config.js` |

> ⚠️ **Bảo mật:** admin **không có đăng nhập**, chỉ có đường dẫn che chắn (đường dẫn này ghi sẵn trong code).
> Giữ repo ở chế độ **private**, và **không bao giờ** mở cổng 3001 ra Internet. `setup.sh` bật `ufw` và chỉ cho mạng LAN (hoặc các IP trong `ALLOW_FROM`) vào cổng 3001.
> Muốn truy cập từ xa thì dùng Cloudflare Tunnel kèm Cloudflare Access, hoặc VPN.

---

## 🚀 Cài server mới trên Ubuntu (20.04 / 22.04 / 24.04)

Repo đang để **private** nên cần một GitHub token:
GitHub → Settings → Developer settings → **Fine-grained tokens** → chỉ chọn repo `local_3001_update`, quyền **Contents: Read-only**.

SSH vào máy rồi chạy:

```bash
export GITHUB_TOKEN=github_pat_xxxxxxxx
curl -fsSL -H "Authorization: token $GITHUB_TOKEN" \
  https://raw.githubusercontent.com/nguyenhoa2024/local_3001_update/main/deploy/ubuntu/setup.sh \
  | sudo GITHUB_TOKEN="$GITHUB_TOKEN" bash
```

Token được lưu vào `~/.git-credentials` (chmod 600) của user chạy, để `update.sh` dùng `git pull` được về sau.

Hoặc clone repo trước (git sẽ hỏi username + token):

```bash
sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/nguyenhoa2024/local_3001_update.git ~/web-config
cd ~/web-config && sudo GITHUB_TOKEN=github_pat_xxx bash deploy/ubuntu/setup.sh
```

Script sẽ tự làm:
1. Cài `git`, `build-essential`, `python3` + `venv`, `ufw` và đặt múi giờ `Asia/Ho_Chi_Minh`
2. Cài Node.js 20 (NodeSource) và **PM2**
3. Clone code về `/opt/web-config` (hoặc dùng thư mục repo hiện tại)
4. Tạo `.venv` và cài `requirements.txt`
5. Bật firewall: SSH + cổng 3001 chỉ cho LAN/`ALLOW_FROM`
6. Chạy `pm2 start deploy/ubuntu/ecosystem.config.js`, rồi `pm2 save` và `pm2 startup` để tự chạy lại khi reboot
7. Gọi thử `http://127.0.0.1:3001/api/server-log/stats` và in ra link admin

### Tuỳ chọn

Đặt biến môi trường **sau** `sudo`:

```bash
curl -fsSL -H "Authorization: token $GITHUB_TOKEN" \
  https://raw.githubusercontent.com/nguyenhoa2024/local_3001_update/main/deploy/ubuntu/setup.sh \
  | sudo GITHUB_TOKEN="$GITHUB_TOKEN" ALLOW_FROM="113.161.1.2 192.168.1.0/24" INSTALL_CLOUDFLARED=1 bash
```

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `GITHUB_TOKEN` | — | Token đọc repo private |
| `APP_DIR` | `/opt/web-config` | Thư mục cài |
| `APP_USER` | user gọi `sudo` | User chạy PM2 |
| `BRANCH` | `main` | Nhánh Git |
| `NODE_MAJOR` | `20` | Phiên bản Node.js |
| `ALLOW_FROM` | `10.0.0.0/8 172.16.0.0/12 192.168.0.0/16` | IP/subnet được vào cổng 3001 |
| `SKIP_FIREWALL` | `0` | `1` = không đụng tới ufw |
| `INSTALL_CHROME` | `0` | `1` = cài Google Chrome (cho `pinterest_scraper.py`) |
| `INSTALL_CLOUDFLARED` | `0` | `1` = cài `cloudflared` |
| `TELEGRAM_CHITIEU_TOKEN` | — | Ghi token cho `chitieu_bot` và bật bot |

---

## 🔄 Cập nhật code

```bash
sudo bash /opt/web-config/deploy/ubuntu/update.sh
```

Lệnh này chạy `git pull`, cài lại thư viện Python, `node --check`, rồi `pm2 restart`. Sau đó nhấn **Ctrl+Shift+R** trên trình duyệt (vì `admin.html` được cache trong RAM).

## 🛠 Lệnh PM2 hay dùng (Ubuntu)

```bash
pm2 list
pm2 logs sever-config --lines 50 --nostream
pm2 restart sever-config
sudo ss -tlnp | grep -E ':3001|:9124'      # kiểm tra có tiến trình trùng cổng không
curl http://127.0.0.1:3001/api/server-log/stats
```

Lệnh cho Windows xem `pm2_start.md` và file `ecosystem.config.js` ở thư mục gốc.

---

## 📦 Những gì KHÔNG có trong Git (xem `.gitignore`)

Đây là dữ liệu runtime và bí mật. Server **tự tạo** các thư mục rỗng khi chạy lần đầu:

| Đường dẫn | Nội dung |
|---|---|
| `accounts/` | dữ liệu acc (cookie/token/mật khẩu), rất lớn |
| `images/`, `downloads/` | ảnh đã tải |
| `data/` | proxy, device-lan, ip-banner, nội dung post… |
| `bot/bot-config.json` | token bot Telegram (đặt trong admin) |
| `lua/` | script Lua upload qua admin (chứa API key) + `lua-config.json` (token) |
| `chitieu_bot/token_chitieu.txt`, `data.json` | token và dữ liệu bot chi tiêu |
| `name-service/used.txt`, `name-state.json` | trạng thái chống trùng tên |
| `runtime/` | `ports.json`, sinh tự động |
| `cloudflared.exe`, `node_modules/` | binary |

### Chuyển dữ liệu từ máy Windows

Dừng PM2 ở **cả hai** máy trước khi copy, rồi từ PowerShell trên máy Windows chạy:

```powershell
cd C:\NODEJS\WEB-CONFIG
tar -czf web-config-state.tgz data bot lua runtime chitieu_bot\token_chitieu.txt chitieu_bot\data.json name-service\used.txt name-service\name-state.json config.json pinterest-config.json
scp web-config-state.tgz user@SERVER:/tmp/
```

Trên Ubuntu:

```bash
pm2 stop all
cd /opt/web-config && tar -xzf /tmp/web-config-state.tgz && sudo chown -R $USER: .
pm2 restart all
```

`accounts/` và `images/` rất lớn, nên copy riêng bằng `rsync` (từ WSL hoặc Git Bash):
`rsync -avP /c/NODEJS/WEB-CONFIG/accounts/ user@SERVER:/opt/web-config/accounts/`
