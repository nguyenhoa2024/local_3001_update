# VISION_AUDIT — Giai đoạn A (chỉ audit, chưa sửa source)

> **Cập nhật 2026-11-28 — quyết định của người dùng:** không tích hợp vào 3001 (cả phương án A/B/C bên dưới đều không dùng).
> Vision được build thành **server riêng** tại `C:\ALL_CODE_BUIL_PC\ORC_XXtouch` (cổng 3011, PM2 app `vision-ocr`).
> Thư mục `C:\NODEJS\WEB-CONFIG` chỉ có thêm đúng file này; đã kiểm chứng bằng SHA256 rằng 128/129 file code/config
> giống hệt bản chụp ban đầu, file còn lại (`name-service/used.txt`) là dữ liệu runtime do name-generator của 3001 tự ghi.

- **Ngày:** 2026-11-28
- **Tài liệu quy trình:** `nguyenhoa2024/local_3001_update` — `CLAUDE_VISION_OCR_WORKFLOW.md` (commit `01f3453`)
- **Source path đã xác nhận:** `C:\NODEJS\WEB-CONFIG`
- **File tạo mới trong giai đoạn này:** chỉ `VISION_AUDIT.md` (file này). Không sửa, đổi tên, xoá hay format file nào khác.
- **Trạng thái tích hợp:** `ADDED_BUT_NOT_ACTIVATED` — chưa có module nào được tạo; server 3001 **không có hook mở rộng** (xem mục 4).

---

## 1. Trạng thái Git

- `C:\NODEJS\WEB-CONFIG` **không phải Git repository** (`fatal: not a git repository`).
- Không thể dùng `git status` / `git diff` làm bằng chứng. Thay thế: **manifest SHA256** của toàn bộ file (trừ `node_modules/`) chụp trước khi làm, so lại sau khi làm. Manifest lưu ngoài project (scratchpad của phiên), không thêm file vào server.
- Không tự `git init` trong thư mục server (sẽ tạo `.git/` — thay đổi môi trường, chờ người dùng quyết).

## 2. Kiến trúc hiện tại

| Hạng mục | Thực tế |
|---|---|
| Node.js | v20.20.2 (`engines: >=18`) |
| package.json | `server-config-manager@2.0.0`, **zero dependencies**, scripts `start`, `dev` |
| Entry point | `sever-config.js` (~241 KB, ~4930 dòng), 1 file duy nhất |
| HTTP | `http.createServer` thuần, không Express. Listener `0.0.0.0:3001` + `::1:3001` |
| Router | Một hàm `_httpHandler` với chuỗi `if (method === … && url === …)` / `matchPath()` tuần tự; cuối chuỗi `jsonErr(404)` (dòng ~4801) |
| Middleware | Không có pipeline. Mỗi route tự gọi `postRateCheck`, `csrfBlocked`, `luaTokenOK`, `readBody*` |
| Process phụ | Tự spawn `name-service/generator.js` (127.0.0.1:9124) |
| PM2 | App `sever-config` từ `ecosystem.config.js` (fork, 1 instance, `max_memory_restart: 300M`) |
| `sever-log.js` | **Không tồn tại** trong source. Log server nằm trong `sever-config.js` (`/api/server-log`) |
| Admin UI | `admin.html` đọc 1 lần khi khởi động, giữ Buffer + gzip trong RAM |

## 3. API, bảo mật, upload hiện có

- **~75 route** cũ: `/get/*`, `/set/*`, `/acc/*`, `/img/*`, `/lua/*`, `/api/*` (names, proxy, server-log, ip-banner, uid-*), `/bot/*`, `/pinterest/*`, `/tipa`, `/import`, `/check/batch`… **Không có prefix `/api/v1/vision`** → không xung đột tên.
- **Auth:** không có API key chung. Chỉ có `luaTokenOK()` (token trong `lua/lua-config.json`, qua `?token=` hoặc header `X-Lua-Token`, so sánh timing-safe; **token rỗng = cho qua**). Route phá dữ liệu kiểu GET dùng `csrfBlocked()` (Sec-Fetch-*).
- **Rate limit:** in-memory theo IP: 120 POST/phút (thường) và 600/phút (bucket cao cho log/bot). IP lấy qua `getClientIP` (chỉ tin header khi nguồn là loopback/LAN của máy).
- **CORS:** chỉ LAN, localhost, `*.trycloudflare.com`.
- **Upload:** `readBodyRaw()` gom **toàn bộ body vào RAM** rồi `parseMultipart(buf)` — không streaming. Trần: ảnh 64 MB, acc 400 MB, data 300 MB. Upload acc có staging `.pending` nguyên tử.
- **Lỗi:** handler bọc `.catch → 500`; `unhandledRejection`/`uncaughtException` chỉ log, không exit.

## 4. Cơ chế mở rộng module — KẾT LUẬN

Đã kiểm tra:
- Không có `require` động, không quét thư mục `modules/` / `plugins/`, không đọc danh sách route từ config.
- `require` duy nhất ngoài core: `./runtime-ports` (chỉ ghi `runtime/ports.json`, không nhận route).
- `server` là biến cục bộ, không `module.exports`; handler không có fallthrough hook trước 404.

👉 **Server 3001 KHÔNG có cơ chế plugin/extension hook.** Theo quy tắc #5 của tài liệu, không thể kích hoạt `/api/v1/vision/*` *trên cổng 3001* chỉ bằng file mới. Dừng tại điểm tích hợp, chờ người dùng chọn phương án (mục 7).

## 5. Môi trường & khả năng OCR local (đã probe, chỉ đọc)

| Hạng mục | Kết quả |
|---|---|
| CPU / RAM máy này | 20 logical cores / 31.8 GB (≠ môi trường mục tiêu 8 cores / 16 GB → benchmark phải ghi rõ, có thể giới hạn concurrency để mô phỏng) |
| Windows OCR built-in (`Windows.Media.Ocr`) | **Có**, gọi được từ PowerShell 5.1. Ngôn ngữ đã cài: **chỉ `en-US`**. `MaxImageDimension = 10000` |
| Tesseract | Không có |
| Python 3.13 OCR libs (paddleocr, easyocr, rapidocr, pytesseract, PIL, cv2) | Không có |
| Image decode/resize trong Node | Không có thư viện (zero-dep). Đọc được width/height từ header PNG/JPEG/WEBP bằng code thuần |

Hệ quả:
- Phương án **không cần dependency**: Windows OCR qua một worker PowerShell **thường trú** (pool cố định, không spawn mỗi request), trả text + bounding box theo pixel ảnh gốc. Hạn chế: tiếng Việt có dấu nhận kém khi chưa cài language pack `vi-VN` (cài language pack = thay đổi hệ điều hành → xin phép riêng).
- Engine khác (Tesseract/PaddleOCR/RapidOCR) cần cài phần mềm hoặc pip package → **xin phép riêng**, không tự cài.
- AI Cloud: dùng `fetch`/`https` có sẵn của Node 20, không cần SDK. Key qua biến môi trường (tên đề xuất `VISION_AI_API_KEY`, `VISION_AI_PROVIDER`, `VISION_AI_MODEL`), không ghi giá trị vào file.

Ghi chú: PM2 đang có `vision-api` (cổng 10101) và `vision-redis` thuộc dự án khác ngoài `WEB-CONFIG`. Theo mục 1 của tài liệu, **không đọc, không tham chiếu** source đó.

## 6. Rủi ro hiệu năng cần lưu ý (của source cũ — chỉ ghi nhận, KHÔNG sửa)

1. `readBodyRaw` buffer toàn body → 100 máy × ảnh vài MB cùng lúc sẽ dồn RAM nếu đi qua đường upload cũ. Module Vision phải có **multipart parser streaming riêng**, không dùng lại `readBodyRaw`.
2. `jsonOK` dùng `zlib.gzipSync` (đồng bộ) cho response >1 KB tới browser → block event loop với payload lớn.
3. `sleepSync`/`atomicRename` dùng `Atomics.wait` trên main thread (chặn ngắn khi retry EPERM).
4. Rate limit 120 POST/phút/IP: nếu nhiều iPhone đi qua NAT chung 1 IP thì OCR sẽ bị 429 nếu chạy trên cổng 3001 → lý do thêm để Vision có limiter riêng.
5. `max_memory_restart: 300M` cho `sever-config`: đưa OCR/ảnh vào cùng process dễ chạm ngưỡng → PM2 restart cả server cũ. **Lý do mạnh để chạy Vision ở process riêng.**

## 7. Phương án tích hợp (chờ người dùng chọn)

### Phương án A — Service riêng, cổng riêng (KHUYẾN NGHỊ, không sửa file cũ)
- Toàn bộ code trong thư mục **mới** `C:\NODEJS\WEB-CONFIG\modules\vision\` + entry mới `vision-server.js` + `ecosystem.vision.config.js` (file mới, không đụng `ecosystem.config.js`).
- Nghe cổng **3011** (đã kiểm tra đang trống), prefix `/api/v1/vision`. XXTouch gọi `http://<LAN_IP>:3011/api/v1/vision/...`.
- Tách process → OCR/RAM không ảnh hưởng 3001, không dính `max_memory_restart` của server cũ.
- Auth: header `X-Vision-Key` (biến môi trường `VISION_API_KEY`, bắt buộc — **không** "rỗng = cho qua").
- Không xuất hiện trong admin `/admin_nguyenhoa` (muốn có tab admin thì phải sửa `admin.html` → không làm).
- Kích hoạt cần người dùng tự chạy `pm2 start ecosystem.vision.config.js` (Claude không tự start/restart production).
- Lưu ý đối chiếu tài liệu: đây là service **bổ sung**, không thay thế server 3001 (tài liệu cấm "tạo server mới thay thế").

### Phương án B — Wrapper entry cùng cổng 3001 (không sửa file cũ nhưng đổi cách chạy production)
- File mới `sever-config.vision-wrapper.js` vá `http.createServer` trước khi `require('./sever-config.js')`, chặn `/api/v1/vision/*`, còn lại chuyển nguyên cho handler cũ.
- Phải đổi PM2 app `sever-config` sang script mới = **thay đổi production**; monkey-patch dễ vỡ khi source cũ đổi; OCR chung process với server cũ (rủi ro mục 6.5). **Không khuyến nghị.**

### Phương án C — Sửa tối thiểu `sever-config.js` (cần người dùng cho phép RIÊNG)
- 2 dòng: `require('./modules/vision')` + 1 dòng ủy quyền `if (await vision.handle(req,res,url,method)) return;` ngay trước 404.
- Vi phạm quy tắc "không sửa file cũ" → **chỉ làm khi người dùng chấp thuận bằng văn bản**. Hiện **không làm**.

## 8. File dự kiến THÊM (Phương án A) — không sửa file nào

```text
modules/vision/            (thư mục mới — đã kiểm tra chưa tồn tại)
  index.js, vision.router.js, vision.controller.js, vision.service.js,
  vision.queue.js, vision.validator.js, vision.normalizer.js, vision.errors.js,
  multipart.stream.js      (parser streaming riêng, ghi file tạm tên ngẫu nhiên)
  engines/ocr.engine.js    (adapter; mặc định windows-ocr)
  engines/ocr.windows.ps1  (worker PowerShell thường trú)
  engines/ai.engine.js     (adapter Cloud, timeout, retry có backoff, circuit breaker)
  utils/image.js           (signature PNG/JPEG/WEBP, dimensions, giới hạn pixel)
  utils/coordinates.js
  tests/                   (node:test có sẵn của Node 20 — không thêm dependency)
vision-server.js           (entry cổng 3011)
ecosystem.vision.config.js
lua/VisionClient.lua       ⚠ thư mục lua/ là dữ liệu runtime của server (lua-config.json) → đặt ở modules/vision/client/VisionClient.lua thay thế
VISION_IMPLEMENTATION.md, VISION_PERFORMANCE_REPORT.md, VISION_API_REFERENCE.md, VISION_DEPLOYMENT.md
```

Trước khi tạo từng file: kiểm tra path chưa tồn tại (quy tắc #7).

## 9. Kế hoạch test (tóm tắt)

- `node --test modules/vision/tests` (built-in): PNG/JPEG/WEBP hợp lệ; file hỏng; MIME giả; vượt dung lượng/pixel; thiếu/sai key; queue đầy → `VISION_QUEUE_FULL`; OCR timeout; AI 429/5xx/timeout (mock); circuit breaker → fallback OCR-only; client ngắt giữa upload; cleanup file tạm; job TTL → `expired`; cách ly job giữa 2 `device_id`; map tọa độ resize → gốc.
- Regression API cũ: chỉ gọi route **đọc** (`/get`, `/get/cofig`, `/acc/folders`, `/lua/all`…) và so trước/sau. **Không** gọi `/acc/:folder/get` hay `/uid` (xoá acc thật).
- Benchmark: client mô phỏng bằng Node thuần (100 virtual clients), ghi rõ máy 20 cores/32 GB, kích thước ảnh, tỷ lệ OCR/AI; AI mock nếu chưa có key (ghi rõ không đại diện latency thật). Soak ≥30 phút nếu được phép. Đo RSS/heap/external/arrayBuffers, ELD, P50/P95/P99, queue depth.

## 10. Câu hỏi cần người dùng quyết

1. Chọn phương án tích hợp **A / B / C** (khuyến nghị A).
2. OCR local: chấp nhận Windows OCR `en-US` (không cài gì) hay cho phép cài language pack `vi-VN` / Tesseract / RapidOCR?
3. Provider AI Cloud và có API key để test thật không (nếu không → mock).
4. Có muốn `git init` riêng cho `WEB-CONFIG` để theo dõi diff về sau không (hiện dùng manifest SHA256).
