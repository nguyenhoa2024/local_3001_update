# WEB-CONFIG — Tài Liệu Quy Trình Đầy Đủ

> Server: `sever-config.js` | Admin UI: `admin.html` | Scraper: `pinterest_scraper.py`
> Port: 3001 | Admin: `/admin_nguyenhoa`

---

## 1. SET CONFIG

### Constants
| Item | File | Value |
|------|------|-------|
| PORT | sever-config.js:102 | 3001 |
| ADMIN_PATH | :103 | `/admin_nguyenhoa` |
| DATA_DIR | :104 | `./data` |
| CFG_FILE | :105 | `./data/config.json` |
| BACKUP_SERVER_FILE | :165 | `./data/backup-server.txt` |
| POST_CONTENT_FILE | :170 | `./data/post-content.json` |
| RATE_LIMIT | :120-121 | 120 POST/phut/IP |

### CONFIG_KEYS (15 keys)
`like_newfeed, like_uid, share_newfeed, share_uid, follow_uid, comment_newfeed, comment_uid, like_page_id, follow_page_id, like_group_id, join_group_id, watch_video, watch_reel, surf_newfeed, upload_avt`

- NUMERIC_KEYS: `like_newfeed, share_newfeed, surf_newfeed` (giá trị 0-9999)
- DATA_KEYS: tất cả key còn lại (on/off + mảng ID từ file .txt)

### Toggle Keys (Admin UI — BOOL_KEYS)
- `like_newfeed` — Like Newfeed
- `share_newfeed` — Share Newfeed
- `upload_avt` — Upload AVT

### Nội dung đăng bài
- Lưu trong `data/post-content.json`: `[{content, updated_at}]`
- Thêm bài → push vào cuối mảng
- GET next → **pop bài cuối (cũ nhất) → cập nhật timestamp → unshift lên đầu** → xoay vòng

### Server Backup
- Dropdown chọn: `local` hoặc `nguyenhoa`
- Lưu vào `data/backup-server.txt`
- Phone GET để biết dùng server nào

### API Endpoints

| Method | Path | Mô tả |
|--------|------|-------|
| GET | `/get/cofig` | Full config + data (cached Buffer) |
| GET | `/get` | Server timestamp (VN timezone) |
| GET | `/get-data` | Reload data từ disk → RAM |
| GET | `/get/:key` | Mảng ID của data key |
| GET | `/get/backup-server` | Server backup hiện tại |
| GET | `/get/post-content` | Danh sách tất cả bài viết |
| GET | `/get/post-content/next` | Lấy bài xoay vòng (cũ nhất → đẩy lên đầu) |
| POST | `/import` | Lưu config (rate limited) |
| POST | `/data/:key` | Upload data (text 1 ID/dòng hoặc JSON array, max 5M IDs) |
| POST | `/set/backup-server` | Đặt server backup `{backup_server}` |
| POST | `/post-content/add` | Thêm bài viết `{content}` |
| POST | `/post-content/delete` | Xóa bài viết `{index}` |

---

## 2. BOT TELEGRAM

### Config
```json
{
  "token": "123:ABC...",
  "group_id": "-100xxx",
  "user_id": "164xxx",
  "cost_per_acc": 1500,
  "price_per_live": 3000,
  "enabled": true
}
```

### Quy trình
- Nhận data từ `/bot/data` hoặc `/data` → parse LIVE/DIE/SPAM → đếm + lưu history
- Mỗi 1 giờ: tự gửi dashboard report (nếu có hoạt động)
- Mỗi 30 giây: flush batch messages cho group
- History giữ 24h, cleanup mỗi 30 phút
- Dashboard: biểu đồ bar + emoji, thống kê 1h/24h, lợi nhuận

### API Endpoints

| Method | Path | Mô tả |
|--------|------|-------|
| GET | `/bot/config` | Config (token masked) |
| GET | `/bot/stats` | Stats 1h & 24h + profit |
| POST | `/bot/config` | Update config |
| POST | `/bot/test` | Gửi test message |
| POST | `/bot/report` | Force gửi dashboard |
| POST | `/bot/data` | Nhận report LIVE/DIE/SPAM |

---

## 3. FILE LUA

### Config
- File: `lua/lua-config.json`
- Extensions cho phép: `.lua`, `.txt`, `.json`
- `lua-config.json` **ẩn** khỏi danh sách file download
- Mỗi file có flag `token_required` (bật/tắt yêu cầu token)
- `run_lua`: trạng thái bật/tắt chạy lua

### Quy trình load
1. `loadLuaConfig()` → đọc lua-config.json
2. `saveLuaConfig()` → sync danh sách file từ disk, loại bỏ `lua-config.json`
3. Load lần đầu luôn gọi save để sync

### Token Protection
- File download/zip check `?token=xxx` param hoặc `X-Lua-Token` header
- Mỗi file có thể toggle token_required riêng

### API Endpoints

| Method | Path | Mô tả |
|--------|------|-------|
| GET | `/lua/run` | Trạng thái chạy lua |
| GET | `/lua/config` | Config + file list (token masked) |
| GET | `/lua/token` | Token đầy đủ (admin) |
| GET | `/lua/all` | JSON tất cả link download (kèm token) |
| GET | `/lua/zip` | Download ZIP tất cả file (check token) |
| GET | `/lua/download/:file` | Download 1 file (check token, stream) |
| GET | `/lua/read/:file` | Đọc nội dung file (UTF-8) |
| GET | `/lua/reload` | Scan lại folder |
| POST | `/lua/run` | Bật/tắt chạy lua `{enabled}` |
| POST | `/lua/token` | Set token `{token}` |
| POST | `/lua/upload` | Upload file (multipart) |
| POST | `/lua/save/:file` | Ghi nội dung file `{content}` |
| POST | `/lua/delete` | Xoá file `{name}` |
| POST | `/lua/toggle` | Toggle token_required `{name, token_required}` |

### ZIP Builder
- Store mode (không nén, nhanh)
- Mod time/date dùng thời gian hiện tại (không còn bug 1979)
- Download file đơn lẻ có header `Last-Modified`

---

## 4. THƯ MỤC ẢNH

### Config
- File: `images/img-config.json`
- Mỗi collection: `{enabled, mode: 'round-robin'|'random', files: [...]}`
- Extensions: `.jpg, .jpeg, .png, .gif, .webp, .bmp, .svg`

### Mode
- `round-robin`: tăng counter mỗi request
- `random`: random pick

### API Endpoints

| Method | Path | Mô tả |
|--------|------|-------|
| GET | `/img/collections` | Danh sách collections |
| GET | `/img/{col}/config` | Config 1 collection |
| GET | `/img/{col}/next` | Lấy ảnh tiếp (RR/random), trả binary |
| GET | `/img/{col}/view/{file}` | Xem 1 ảnh |
| GET | `/img/{col}/all` | Download ZIP tất cả ảnh |
| POST | `/img/create` | Tạo collection `{name}` |
| POST | `/img/delete-collection` | Xoá collection `{name}` |
| POST | `/img/{col}/config` | Update enabled/mode |
| POST | `/img/{col}/upload` | Upload ảnh (multipart) |
| POST | `/img/{col}/delete` | Xoá 1 ảnh `{name}` |

---

## 5. QUẢN LÝ ACCOUNT

### Cấu trúc
```
accounts/
├── {folder}/
│   ├── accounts.json    ← [{uid, passwd, twofa, cookie, token, mail, passmail, note, updated_at}]
│   ├── config.json      ← {delete_after_fetch: bool}
│   └── file/{uid}/      ← backup files (.adbk, .zip, ...)
└── _trash/
    ├── trash.json       ← [{folder, uid, account, trash_id, moved_at, expires_at}]
    └── files/{trash_id}/ ← backup files đã xoá
```

### `_trash` ẩn khỏi danh sách folders

### GET `/acc/{folder}/get` — Xoay vòng account
1. Tìm account **cũ nhất** (`updated_at` nhỏ nhất)
2. Cập nhật `updated_at` = thời gian hiện tại
3. Trả response: `{status: true, account: {...}, files: [...]}`
4. Nếu `delete_after_fetch` = true → chuyển vào thùng rác
5. Nếu `delete_after_fetch` = false → **đẩy lên đầu mảng** (unshift)
6. Ghi disk (queueSaveAccFolder — tuần tự)
7. Lần get tiếp → lấy acc tiếp theo (xoay vòng)

### Trash System
- `moveToTrash()`: **copy** file sang trash (không rename)
- File gốc giữ **60 giây** cho phone kịp download → tự xoá
- Trash items hết hạn sau **30 ngày** → tự xoá vĩnh viễn
- Cleanup chạy mỗi 1 giờ
- API trash/list trả kèm **files** metadata

### Export TXT
- Format: `uid|passwd|twofa|cookie|token|mail|passmail|note`
- Field trống → **không thêm dấu `|`** (dùng `.filter(v => v).join('|')`)

### Copy All (Sửa Account)
- Nút "⎘ Copy All" trong form sửa → copy tất cả field có data, cách nhau `|`

### API Endpoints

| Method | Path | Mô tả |
|--------|------|-------|
| GET | `/acc/folders` | Danh sách folders (filter _trash) |
| GET | `/acc/{folder}/list` | Tất cả accounts + files |
| GET | `/acc/{folder}/get` | Lấy acc cũ nhất (xoay vòng, đẩy lên đầu) |
| GET | `/acc/{folder}/get/{uid}` | Lấy acc theo UID (đẩy lên đầu) |
| GET | `/acc/{folder}/uid/{uid}` | Lấy 1 acc theo UID |
| GET | `/acc/{folder}/export` | Export TXT (pipe-separated, bỏ field trống) |
| GET | `/acc/{folder}/download/{uid}/{file}` | Download file backup |
| GET | `/acc/trash/list` | Xem thùng rác (kèm files) |
| POST | `/acc/create-folder` | Tạo folder `{name}` |
| POST | `/acc/delete-folder` | Xoá folder `{name}` |
| POST | `/acc/toggle-delete-after-fetch` | Bật/tắt xóa sau khi lấy `{name, enabled}` |
| POST | `/acc/{folder}/put` | Upsert account (JSON / array / multipart + files) |
| POST | `/acc/{folder}/delete` | Xoá 1 account `{uid}` |
| POST | `/acc/{folder}/delete-all` | Xoá tất cả accounts |
| POST | `/acc/trash/restore` | Khôi phục từ thùng rác `{trash_id}` |
| POST | `/acc/trash/delete` | Xóa vĩnh viễn `{trash_id}` |

### Multipart Upload
- Stream trực tiếp xuống disk (không buffer RAM)
- Parse boundary → extract JSON `data` field → upsert → stream files → ghi disk

---

## 6. CHECK UID (Facebook)

### Quy trình
- Gọi `graph.facebook.com/{uid}/picture?redirect=false&type=large`
- URL chứa `static.xx.fbcdn.net/rsrc.php` → **DIE** (avatar mặc định)
- Khác → **LIVE**

### API Endpoints

| Method | Path | Mô tả |
|--------|------|-------|
| GET | `/check/uid/{uid}` | Check 1 UID → `{uid, live}` |
| POST | `/check/batch` | Check batch `{uids: [...]}` max 50 → `{results}` |

---

## 7. PINTEREST DOWNLOAD

### Kiến trúc
```
Admin UI → POST /pinterest/start → Node.js spawn Python → stdout JSON progress → pinJobs update
Phone → GET /pinterest/api/photos → auto download nếu hết ảnh → trả binary/JSON
```

### Constants
| Item | Value |
|------|-------|
| PIN_SCRAPER | `./pinterest_scraper.py` |
| PIN_PHOTOS | `./images/pinterest_photos` |
| PIN_USED | `./images/pinterest_photos/_used` |
| PIN_CFG_FILE | `./pinterest-config.json` |
| PIN_PYTHON | Auto-detect: AppData\Local\Programs\Python → C:\PythonXX → fallback `python` |

### Config (`pinterest-config.json`)
```json
{
  "keywords": ["gái xinh", "vietnam portrait"],
  "auto_count": 20
}
```

### pinJobs (RAM)
```javascript
pinJobs[jobId] = {
  status: 'running' | 'done' | 'error',
  keyword, downloaded, total, startTime, outputDir, pid, error
}
```

### Python Scraper (`pinterest_scraper.py`)
```bash
python pinterest_scraper.py --keyword "..." --count 20 --output ./images/pinterest_photos
```

**Quy trình:**
1. Load cache: `pinterest-used-urls.txt` + `pinterest-used-hashes.txt`
2. Selenium headless Chrome → scroll Pinterest search → thu thập URL ảnh
3. Nâng cấp thumbnail `/236x/` → `/736x/`
4. Lọc URL đã có trong cache → scroll thêm nếu chưa đủ (tối đa 80 scrolls, dừng sau 8 lần không có URL mới)
5. Download song song 8 threads (ThreadPoolExecutor)
6. Mỗi ảnh: tính **MD5 hash** → trùng → bỏ qua | < 10KB → bỏ qua
7. Tên file: `pin_{timestamp}_{random6}.jpg`
8. Stdout: `{"downloaded": N, "total": M}` (Node.js parse realtime)
9. Lưu URL + hash mới vào cache files
10. Log lỗi → `scraper.log` (không in stdout)

**Chống trùng 2 lớp:**
- URL dedup: không crawl lại link đã biết
- MD5 dedup: cùng ảnh khác URL CDN → vẫn skip

### Phone API (`GET /pinterest/api/photos`)
```
?count=1         → trả binary image (mặc định)
?count=5         → trả JSON [{filename, url}]
?keyword=...     → ghi đè keyword mặc định
```

**Quy trình:**
1. Check `pinterest_photos/` có đủ ảnh?
2. **Không đủ** → auto download:
   - Keyword: param > random từ config > lỗi
   - Download count = max(auto_count, requested)
   - Đợi tối đa 120 giây
3. **Vẫn không có** → **recycle**: chuyển ảnh từ `_used/` về `pinterest_photos/`
4. **Cả _used cũng trống** → lỗi 404
5. Shuffle random → pick count ảnh
6. count=1: trả binary + chuyển vào `_used/`
7. count>1: trả JSON URLs + chuyển vào `_used/`

### Clear All (`POST /pinterest/clear`)
- Xoá tất cả ảnh trong `pinterest_photos/` + `_used/`
- Xoá `pinterest-used-urls.txt` + `pinterest-used-hashes.txt`
- Lần download sau được tải lại ảnh cũ (cache trống)

### API Endpoints

| Method | Path | Mô tả |
|--------|------|-------|
| GET | `/pinterest/jobs` | Danh sách jobs |
| GET | `/pinterest/job/{id}` | Tiến độ 1 job |
| GET | `/pinterest/images` | Liệt kê ảnh + số đã dùng |
| GET | `/pinterest/config` | Đọc config |
| GET | `/pinterest/file/{filename}` | Serve 1 ảnh (check cả _used) |
| GET | `/pinterest/api/photos` | Phone API (auto download + recycle) |
| POST | `/pinterest/start` | Bắt đầu job `{keyword, count}` |
| POST | `/pinterest/config` | Lưu config `{keywords, auto_count}` |
| POST | `/pinterest/clear` | Xoá tất cả ảnh + cache |

---

## 8. ADMIN UI

### Pages
| Page | Nav | Chức năng chính |
|------|-----|----------------|
| Set Config | navMain | Toggle keys, data keys, surf_newfeed, server backup, nội dung đăng bài |
| API Reference | navApi | 69 endpoints, filter by method/group, test trực tiếp |
| Bot Telegram | navBot | Config token/IDs, xem stats, test/report |
| File Lua | navLua | Upload/delete/toggle/sửa file, bật/tắt run lua |
| Thư Mục Ảnh | navImg | Tạo/xoá collection, upload ảnh, config mode |
| Quản Lý Account | navAcc | CRUD account, upload backup, export TXT, thùng rác |
| Download Ảnh Pinterest | navPinterest | Download job, config keywords, Phone API URL, clear all |
| Check UID | navCheck | Check batch UID live/die |

### Modal Pattern (QUY TẮC BẮT BUỘC)
Tất cả modal có textarea phải dùng **cùng 1 mẫu**:
```
Overlay:  position:fixed; inset:0; background:rgba(0,0,0,.6)
          align-items:center; justify-content:center
Khung:    background:var(--bg2); border:1px solid var(--accent)
          border-radius:14px; padding:22px
          width:95%; max-width:900px; max-height:85vh
          display:flex; flex-direction:column; gap:12px
Header:   Title (flex:1) + nút Lưu + nút Đóng (✕)
Textarea: min-height:calc(70vh); max-height:calc(85vh - 80px)
          resize:vertical; overflow-y:auto
          font-family:var(--mono); font-size:14px
JS:       display = 'flex' khi mở
```
**KHÔNG ĐƯỢC:** full screen | flex:1 trên textarea | textarea nhỏ mặc định

---

## 9. CẤU TRÚC THƯ MỤC

```
WEB-CONFIG/
├── sever-config.js          ← Server chính (Node.js, zero deps)
├── admin.html               ← Admin UI (single file)
├── pinterest_scraper.py     ← Python Selenium scraper
├── pinterest-config.json    ← Keywords + auto_count
├── package.json
├── logo.png
├── data/
│   ├── config.json          ← CONFIG_KEYS values
│   ├── backup-server.txt    ← "local" hoặc "nguyenhoa"
│   ├── post-content.json    ← Bài viết xoay vòng
│   └── {key}.txt            ← Data arrays (like_uid, share_uid, ...)
├── bot/
│   └── bot-config.json      ← Token, IDs, prices
├── lua/
│   ├── lua-config.json      ← Token, files list, run_lua (ẩn khỏi download)
│   ├── *.lua, *.txt, *.json ← Files cho phone download
├── images/
│   ├── img-config.json      ← Collections config
│   ├── {collection}/        ← Ảnh theo collection
│   ├── pinterest_photos/    ← Ảnh Pinterest (folder chung duy nhất)
│   │   └── _used/           ← Ảnh đã trả cho phone
│   ├── pinterest-used-urls.txt   ← URL đã tải
│   └── pinterest-used-hashes.txt ← MD5 đã tải
├── accounts/
│   ├── {folder}/
│   │   ├── accounts.json
│   │   ├── config.json
│   │   └── file/{uid}/*.adbk
│   └── _trash/
│       ├── trash.json
│       └── files/{trash_id}/
└── scraper.log              ← Python scraper log
```

---

## 10. TỔNG HỢP API — 69 Endpoints

### ⚙ Set Config (12)
`/get/cofig` `/get` `/get-data` `/get/:key` `/get/backup-server` `/get/post-content` `/get/post-content/next` `/import` `/data/:key` `/set/backup-server` `/post-content/add` `/post-content/delete`

### 🤖 Bot Telegram (6)
`/bot/config` (GET+POST) `/bot/stats` `/bot/test` `/bot/report` `/bot/data`

### 📄 File Lua (14)
`/lua/run` (GET+POST) `/lua/config` `/lua/token` (GET+POST) `/lua/all` `/lua/zip` `/lua/reload` `/lua/download/:file` `/lua/read/:file` `/lua/upload` `/lua/save/:file` `/lua/delete` `/lua/toggle`

### 🖼 Thư Mục Ảnh (10)
`/img/collections` `/img/{col}/config` (GET+POST) `/img/{col}/next` `/img/{col}/view/:file` `/img/{col}/all` `/img/create` `/img/delete-collection` `/img/{col}/upload` `/img/{col}/delete`

### 👤 Account (16)
`/acc/folders` `/acc/{folder}/list` `/acc/{folder}/get` `/acc/{folder}/get/{uid}` `/acc/{folder}/uid/{uid}` `/acc/{folder}/export` `/acc/{folder}/download/{uid}/{file}` `/acc/create-folder` `/acc/delete-folder` `/acc/toggle-delete-after-fetch` `/acc/{folder}/put` `/acc/{folder}/delete` `/acc/{folder}/delete-all` `/acc/trash/list` `/acc/trash/restore` `/acc/trash/delete`

### 🔍 Check UID (2)
`/check/uid/{uid}` `/check/batch`

### 📸 Pinterest (9)
`/pinterest/start` `/pinterest/jobs` `/pinterest/job/{id}` `/pinterest/images` `/pinterest/config` (GET+POST) `/pinterest/api/photos` `/pinterest/file/{filename}` `/pinterest/clear`
