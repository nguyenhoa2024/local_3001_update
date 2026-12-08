# UI_XTOUCH_AUDIT — Audit UI cổng 3011 và đồng bộ XXTouch (chỉ đọc)

- **Ngày:** 2026-11-28
- **Tài liệu quy trình:** `nguyenhoa2024/local_3001_update`, commit `2c57671` (thêm mục 13–21)
- **Phạm vi:** chỉ audit. **Không sửa, không tạo tính năng.** File mới duy nhất ở bước này là chính báo cáo này.
- **Trạng thái tích hợp:** `ADDED_BUT_NOT_ACTIVATED` (chưa có gì được thêm). **Không có extension hook** ở cả 3001 lẫn 3011 (xem mục 3). Dừng ở đây, chờ duyệt kế hoạch.

---

## 0. ⚠ Lệch giữa tài liệu và runtime: cổng 3011 KHÔNG thuộc WEB-CONFIG

Tài liệu ghi "source duy nhất `C:\NODEJS\WEB-CONFIG`" và "server local port 3011". Kiểm chứng runtime (mục 18.2–18.3) cho kết quả khác:

| Kiểm tra | Kết quả |
|---|---|
| Tiến trình nghe `0.0.0.0:3011` | PID 3532 = PM2 app **`vision-ocr`** (id 16) |
| Script | `C:\ALL_CODE_BUIL_PC\ORC_XXtouch\src\server.js` (server Vision OCR build ở phiên trước, theo yêu cầu "build riêng vào `C:\ALL_CODE_BUIL_PC\ORC_XXtouch`") |
| WEB-CONFIG (`sever-config`, PID 19200) | Chỉ nghe **3001** (`0.0.0.0` và `::1`), không nghe 3011 |
| UI ở 3011 | `/vision_admin` = file `C:\ALL_CODE_BUIL_PC\ORC_XXtouch\public\vision_admin.html` |

Hệ quả:
- "Audit UI 3011" có nghĩa là audit UI của **ORC_XXtouch**, không phải của WEB-CONFIG.
- Thiết bị XXTouch hiện **chỉ** báo trạng thái về **3001**, qua `POST /api/server-log` (mục 2.2).
- Theo quy tắc ADD-ONLY, **mọi file của cả hai server giờ đều là "file hiện có"**, kể cả ORC_XXtouch vừa build.

👉 **Cần bạn xác nhận** phạm vi (mục 7, câu 1).

---

## 1. UI 3011 hiện tại (`/vision_admin`)

### 1.1 Cách phục vụ

| Hạng mục | Thực tế |
|---|---|
| Framework | Không có. Một file HTML với CSS và JS inline, vanilla JS, không có bước build |
| Serve | `server.js` gọi `fs.readFileSync(public/vision_admin.html)` **mỗi lần tải trang** (I/O đồng bộ), không gzip, không ETag, `Cache-Control: no-cache` |
| Kích thước | **37.659 B** chưa nén. Nếu gzip được 12.413 B (−67%). Server hiện **không** nén |
| Tài nguyên ngoài | Google Fonts (`fonts.googleapis.com` / `gstatic`), 1 stylesheet và 1–2 file font. LAN không có Internet thì dùng font dự phòng |
| CSP | `default-src 'self'`, `connect-src 'self'`, `frame-ancestors 'none'` → trang **không** gọi được API ở cổng khác (3001), không nhúng được |
| Route | `GET /vision_admin` (không có `/` con), `GET /client/VisionClient.lua`. `HEAD /vision_admin` trả 404 |
| Trang (tab) | Tổng quan · Thử OCR · Màu XXTouch · Màn hình mẫu · Hướng dẫn Lua (đổi tab bằng JS, lưu tab vào `localStorage`) |

### 1.2 Request và polling

| Thời điểm | Request |
|---|---|
| Lúc tải | HTML 37,7 KB + Google Fonts CSS và font + `GET /stats` + `GET /jobs` |
| Khi đang mở | **Mỗi 3 giây** gọi `GET /stats` (1,4 KB) + `GET /jobs` (tối đa 100 job, khoảng 16 KB khi đầy). **Có dừng khi tab ẩn** (`document.hidden`). Lỗi thì không giãn nhịp (vẫn 3 giây) |
| Tab Màn hình mẫu | `GET /screens` khi mở tab |
| Thời gian phản hồi (127.0.0.1) | Mọi API khoảng 1,5–2,1 ms |

### 1.3 Responsive (ảnh chụp Edge headless)

| Độ rộng | Kết quả |
|---|---|
| 1440 px | Tốt |
| 1024 px | Tốt. Bảng Engine xuống dòng ở cột nhãn nhưng vẫn đọc được |
| **390 px** (iPhone, chụp qua iframe vì headless ép tối thiểu khoảng 500 px) | ❌ **Tràn ngang:** hàng header (2 badge + ô API key 120 px + nút theme) rộng hơn 390 px nên nút theme bị cắt. Thẻ "Engine" và "Job gần đây" rộng hơn màn hình do bảng 5 cột không có `overflow-x` |

### 1.4 Vấn đề tìm thấy

Không sửa được vì ADD-ONLY. Chỉ ghi nhận để thiết kế UI mới tránh lặp lại.

| # | Mức | Vấn đề | Bằng chứng |
|---|---|---|---|
| U1 | Cao | Tràn ngang ở mobile 390 px | Ảnh chụp, mục 1.3 |
| U2 | Cao | **API key nằm trong `localStorage` và trên URL (`?key=`)**. Trái mục 15 của tài liệu ("không đưa secret vào … localStorage"). Key trên URL còn lưu vào lịch sử trình duyệt | Code `store.set('vision_key', …)`, `URLSearchParams(location.search).get('key')` |
| U3 | TB | **Vẽ lại toàn bộ** bảng Job (100 dòng) và bảng Engine bằng `innerHTML` mỗi 3 giây, kể cả khi không có gì đổi. Trái mục 15 ("không render lại toàn bộ bảng") | Hàm `refresh()` |
| U4 | TB | **Rò object URL:** mỗi lần mở ảnh ở tab OCR/Màu tạo `URL.createObjectURL` nhưng không bao giờ `revokeObjectURL`. Ảnh 1170×2532 giữ vài chục MB cho tới khi đóng tab | Hàm `loadImage()` |
| U5 | TB | `/stats` mỗi lần gọi chạy `readdirSync` + `statSync` thư mục tạm (đồng bộ trên event loop) **và reset** histogram event-loop-delay cùng mốc CPU dùng chung. Mở **2 tab admin** là số ELD và CPU hiển thị bị méo lẫn nhau | `src/metrics.js` → `eld.reset()`, `lastCpu` dùng chung |
| U6 | TB | Không có trạng thái loading hay retry. Mất kết nối chỉ hiện badge "Mất kết nối", các KPI hiện `–` không giải thích. Lỗi không giãn nhịp polling | Ảnh 390 px (iframe không gọi được API) |
| U7 | Thấp | Trang không nén, không ETag, `readFileSync` mỗi lần tải | Mục 1.1 |
| U8 | Thấp | Ở mobile, nút điều hướng chỉ còn icon (`span` bị `display:none`) nên **mất tên truy cập** (không có `aria-label`). Ô API key không có `<label>` | CSS `@media (max-width:760px)` |
| U9 | Thấp | Console có cảnh báo `[DOM] Password field is not contained in a form` | Log Edge |
| U10 | Thấp | Request OCR đầu tiên sau khi khởi động mất **4.332 ms**. Các lần sau khoảng 200–700 ms (warm-up lần đầu của torch/EasyOCR) | KPI "OCR P50/P95" ngay sau khởi động |
| U11 | Thiết kế | **Không có khái niệm thiết bị:** không đăng ký, không heartbeat, không online/offline, không screenshot hay log thiết bị. "Thiết bị" chỉ là trường `owner` của job | API 3011 |
| U12 | Thiết kế | **Không có realtime** (không WebSocket, SSE hay Socket.IO). Chỉ có polling, cộng long-poll `?wait=` cho từng job | Source `server.js` |

---

## 2. Cơ chế liên quan đến XXTouch hiện có

### 2.1 Server 3011 (ORC_XXtouch)

- Client `VisionClient.lua` gửi `device_id` theo từng request `/analyze`. Job chỉ đọc được bởi đúng `device_id` đó.
- Không có endpoint heartbeat, status, log hay screenshot của thiết bị.
- Xác thực: `X-Vision-Key` (một key chung cho mọi thiết bị và cả admin, không phân quyền theo thiết bị). Không có CORS header, nên chỉ gọi được từ cùng origin.

### 2.2 Server 3001 (WEB-CONFIG): `/api/server-log` (chỉ đọc source, không sửa)

| Hạng mục | Thực tế (`sever-config.js` dòng 23–151, 4517–4556) |
|---|---|
| Thiết bị gửi | `POST /api/server-log` body `{device, content}`. Rate limit 600 lần/phút/IP |
| Lưu trữ | Mảng trong RAM, **tối đa 5.000 log** (mới nhất ở đầu), mất khi restart |
| **Định danh thiết bị** | Theo **IP** (`getDevices()` gom nhóm theo IP, `device` chỉ là tên kèm theo). Đổi IP do DHCP hoặc nhiều máy chung NAT sẽ gom sai |
| Thời gian | Chỉ `HH:MM:SS` (giờ VN), **không có ngày**, không `received_at` dạng epoch |
| Trạng thái | Đoán từ từ khoá trong nội dung (`LIVE`/`DIE`/`SPAM`/`OTHER`) |
| Chống trùng | **Không có** `event_id`/`sequence`, nên Lua gửi lại thì thành log trùng |
| Đọc | `GET /api/server-log[?ip&device&status&limit]`, `/devices`, `/stats`. **Không cần xác thực** (chỉ giới hạn CORS theo origin LAN, client trong LAN gọi thẳng đọc được hết) |
| UI 3001 | Tab Server Log của `admin.html`. Chế độ "Tự động" gọi **3 request mỗi 3 giây** và vẽ lại **500 dòng** bằng `innerHTML` |
| Chi phí server | `getDevices()` duyệt toàn bộ 5.000 log ở **mỗi** lần gọi `/devices` và `/stats` |
| CORS | `ALLOWED_ORIGINS` chấp nhận `localhost` / `127.0.0.1` / `192.168.x.x` **kèm mọi cổng**. Về mặt CORS, trang ở origin `:3011` đọc được log 3001, nhưng CSP `connect-src 'self'` của trang 3011 hiện tại chặn việc này |

---

## 3. Cơ chế mở rộng (extension, autoload, hook)

| Server | Hook nạp plugin hoặc route mới? | Bằng chứng |
|---|---|---|
| 3001 `sever-config.js` | **Không** | Một chuỗi `if` cố định, không có `require` động hay đọc thư mục plugin (đã audit trong `VISION_AUDIT.md`) |
| 3001 `admin.html` | **Không** | Không có iframe, script động hay danh sách menu cấu hình được. CSP `frame-ancestors 'none'` |
| 3011 `src/server.js` | **Không** | Router cố định. Static chỉ phục vụ đúng 2 file (`vision_admin.html`, `VisionClient.lua`), không có thư mục `public/` tổng quát hay `extensions/` |
| 3011 `vision_admin.html` | **Không** | CSP `connect-src 'self'`, không nạp script ngoài |

👉 Theo mục 15 và mục 21.8: **không thể** thêm API heartbeat, realtime hay UI mới vào 3001 hoặc 3011 chỉ bằng file mới.

---

## 4. Rủi ro hiệu năng khi nhiều thiết bị (100 máy)

| Nguồn | Ước lượng hoặc đo | Ghi chú |
|---|---|---|
| Polling UI 3011 hiện tại | 0,67 request/giây cho mỗi tab, khoảng 6 KB/giây khi đầy job | Thấp. Vấn đề chính là vẽ lại toàn bộ (U3) và méo metric khi nhiều tab (U5) |
| Polling UI 3001 Server Log | 1 request/giây cho mỗi tab, mỗi lần duyệt 5.000 log × 2, vẽ 500 dòng | Mở nhiều tab là CPU 3001 tăng tuyến tính |
| Heartbeat nếu thêm cho 100 máy | 15 giây/lần → 6,7 request/giây | Rẻ nếu xử lý O(1) và không ghi đĩa mỗi lần |
| Screenshot | Ảnh 1170×2532 PNG khoảng 50–110 KB. 100 máy × 1 ảnh mỗi 10 giây = **khoảng 1 MB/s** | Phải là **theo yêu cầu** hoặc thumbnail có TTL, không broadcast Base64 |
| OCR (đo ở phiên trước) | Trần khoảng 9 ảnh/giây trên máy này | Không trộn tải UI vào process OCR |

---

## 5. Đề xuất kiến trúc (CHƯA làm, chờ duyệt)

Vì cả 3001 và 3011 đều không có hook, đây là các phương án **không sửa file nào hiện có**:

### Phương án S: "Device Hub" sidecar riêng (khuyến nghị)

```text
iPhone (Lua mới: VisionDevice.lua)
   │ heartbeat 15s / event / log / screenshot-on-demand
   ▼
Device Hub  (thư mục MỚI, cổng MỚI, PM2 app MỚI, Node 20, không có package npm)
   ├─ REST: /hub/v1/heartbeat · /events (batch) · /screenshots · /devices · /snapshot
   ├─ SSE : /hub/v1/stream (1 kết nối cho mỗi tab UI, event id tăng dần, replay bằng Last-Event-ID)
   ├─ đọc (server-to-server, chỉ GET): 3011 /stats + /jobs (dùng key Vision) · 3001 /api/server-log
   └─ UI : /hub (trang mới, responsive, vá DOM theo từng dòng, không lưu key vào localStorage)
```

| Hạng mục | Thiết kế |
|---|---|
| Realtime | **SSE** (`text/event-stream`), không cần thư viện. Node 20 không có WebSocket server built-in, mà WS sẽ cần package `ws`. SSE có sẵn cơ chế reconnect của trình duyệt và `Last-Event-ID`. Server giữ ring buffer khoảng 2.000 event để replay; vượt buffer thì UI gọi `/snapshot` để đồng bộ lại |
| Device identity | `device_id` ổn định do Lua sinh một lần (UUID ngẫu nhiên lưu file trên máy). **Không** dùng IP, số điện thoại hay Apple ID |
| Heartbeat | 15 giây ± jitter. **Offline khi quá 45 giây** (3 nhịp) không có heartbeat. Gồm `device_id, client_version, sequence, timestamp, status, capabilities` |
| Event envelope | Đúng schema mục 16: `event_id, event_type, device_id, sequence, timestamp, schema_version, payload` + `received_at` do server gắn |
| Chống trùng / sai thứ tự | Server bỏ event có `sequence` ≤ giá trị đã nhận của thiết bị đó (lưu `last_seq` từng máy) và trùng `event_id` (LRU). UI cũng bỏ event có id ≤ id đã áp dụng |
| Screenshot | Upload **khi được yêu cầu** hoặc khi có lỗi. Lưu tối đa N ảnh mỗi máy, TTL 10 phút, trả qua URL có xác thực. Không đẩy Base64 qua SSE |
| Log | Giới hạn 1–2 KB mỗi dòng, **lọc secret** (token, cookie, password, key) trước khi lưu hay hiển thị. Ring buffer giới hạn số dòng mỗi máy và tổng |
| Vision jobs | Hub hỏi 3011 `/jobs` mỗi 2–5 giây bằng **một** vòng lặp duy nhất ở server rồi phát event `vision.job.*` qua SSE. UI không tự hỏi 3011 |
| Lệnh xuống thiết bị (mục 17) | **Mặc định tắt, chỉ giám sát.** Nếu bạn muốn bật sau: allowlist lệnh, `command_id`, TTL, ACK theo trạng thái, không thực thi Lua hay shell tuỳ ý |
| Bảo mật | Key admin riêng (khác key thiết bị). UI dùng **cookie phiên HttpOnly** thay cho `localStorage`. Key thiết bị không bao giờ đi qua SSE. CSP chặt |
| Ảnh hưởng 3001/3011 | Không. Chỉ **đọc** qua HTTP với nhịp thấp (≤ 1 request/2 giây cho mỗi nguồn) |

Lưu ý: tài liệu mục 16 viết "Nếu muốn có API/WebSocket mới mà không có plugin hook … dừng và báo cáo". Phương án S **không** thêm route vào server cũ, mà dựng một process mới, giống cách đã làm với ORC_XXtouch. Vì vậy cần bạn **duyệt rõ ràng**.

### Phương án H: thêm hook vào ORC_XXtouch (cần cho phép sửa file)

Thêm khoảng 2 dòng vào `src/server.js` để nạp `extensions/*`. Gọn hơn (một cổng 3011), nhưng **vi phạm ADD-ONLY** và phải **restart `vision-ocr`**. Chỉ làm khi bạn cho phép bằng văn bản.

### Phương án U: chỉ UI, không có API mới

Không làm được: 3011 không phục vụ được file mới (static cố định, CSP `'self'`), và mở bằng `file://` thì CORS 3001 cũng không cho origin `null`. Ngoài ra không có heartbeat thì không có trạng thái online/offline.

---

## 6. Kế hoạch test (sau khi duyệt)

- **Mô phỏng thiết bị** 1 → 10 → 30 → 100 máy: heartbeat 15 giây, event và log ngẫu nhiên, screenshot theo yêu cầu. Cố ý gửi **trùng** và **sai thứ tự**.
- **Realtime:** ngắt SSE giữa chừng, restart Hub, cho tab ngủ rồi tỉnh lại. Kiểm tra replay bằng `Last-Event-ID`, đồng bộ lại khi vượt buffer, không nhân đôi kết nối, listener hay timer.
- **UI:** mở/đóng trang 50 lần bằng Edge headless, theo dõi `performance.memory` và số EventSource/timer. Chụp 1440 / 1024 / 390 px (390 qua iframe). Kiểm tra các trạng thái loading, empty, offline, error, retry.
- **Soak 30 phút** ở 100 máy: RSS, heap, số SSE client, độ sâu hàng đợi event, độ trễ event từ thiết bị tới UI (P50/P95).
- **Chưa có iPhone thật** trong môi trường này: test bằng simulator Node, đồng thời chạy `VisionDevice.lua` trên Lua 5.4 (lupa) với HTTP thật, như đã làm với `VisionClient.lua`. Ghi rõ **chưa xác nhận trên XXTouch thật**.

---

## 7. Cần bạn quyết

1. **Phạm vi:** tài liệu ghi source WEB-CONFIG, nhưng cổng 3011 là ORC_XXtouch. Xác nhận audit và mở rộng cho **3011 = ORC_XXtouch**?
2. **Phương án:** S (Device Hub sidecar, cổng mới, thư mục mới, khuyến nghị) · H (cho sửa `server.js` của ORC_XXtouch) · dừng tại đây.
3. Nếu chọn S: cổng đề xuất **3012** (đã kiểm tra là trống) và thư mục `C:\ALL_CODE_BUIL_PC\ORC_XXtouch_hub\` (hoặc vị trí khác bạn chọn).
4. Hub có nên **đọc log từ 3001** (`/api/server-log`) để gộp vào timeline không, hay chỉ dùng heartbeat/event mới?
5. **Lệnh từ UI xuống thiết bị:** giữ **tắt** (chỉ giám sát, mặc định) hay muốn bật một số lệnh trong allowlist?
