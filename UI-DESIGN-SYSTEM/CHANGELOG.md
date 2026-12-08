# UI DESIGN SYSTEM CHANGELOG

## 2026-09-05

### Added
- Master UI/UX prompt.
- Typography system with Inter, weights, scale, line-height, Vietnamese rendering rules and responsive typography.
- Color tokens.
- Spacing and radius tokens.
- Button, input, select, table, card, badge, modal and toast standards.
- Sidebar, header and dashboard layout rules.
- UI-only scope protection to prevent accidental backend/API/business-logic changes.
- Git workflow and update validation rules.
- Scoped animation system: Animated Gradient Border, Border Beam, Active Glow, Neon Pulse, Static Glow and Blink.
- Strong/Fast Button Moving Border preset for buttons explicitly selected by the user.
- Button Moving Border default speed: 1500ms, with fast range 1000–1300ms; continuous smooth linear motion.
- Strong border visibility and medium-to-strong glow while keeping text readable and preventing layout shift.
- Animation color remains separate from animation behavior; final theme colors are still chosen by the user later.

### Rules
- Animation is scoped only to the target explicitly named by the user unless the user requests global application.
- Disabled components do not animate.
- `prefers-reduced-motion` must be respected.
- Animation must not change layout dimensions or business logic.

## 2026-09-07 — Áp dụng Design System cho admin.html (WEB-CONFIG)

### Changed
- Thêm `<style id="ds-layer">` đặt cuối `<body>` admin.html (additive, thắng cascade; KHÔNG sửa CSS/JS/markup cũ).
- Token: `--color-*`, `--font-*`, `--space-*`, `--radius-*`, kích thước component (sidebar 240, header 64, button 32/38/44, input 40, table head 44/row 48, badge 24). Màu giữ palette hiện tại, ánh xạ vào token để đổi theme tập trung sau.
- Typography: Inter 400/500/600/700 (bỏ 800), body 14/22, page title 18/600, section label 12, mọi inline 10–11px nâng lên 12px, weight 800/900 → 700.
- Sidebar: 240px, item 40px / radius 8 / padding 10×12 / icon 18, bỏ gradient + glow; header 64px thẳng hàng logo; content padding 24px.
- Button: 38px mặc định, `.btn-sm` 32, `.btn-lg` 44, font 14/500 không uppercase, radius 8, bỏ hover lift + neon shadow; nút cùng hàng input tự cao 40px.
- Input/Select/Textarea: 40px, radius 8, padding 12, 14px (mono 13px), focus ring token, select có chevron thống nhất, hỗ trợ `.is-error` + `.ds-field-error`, readonly.
- Table: header 44px 13/600 màu phụ, row ≥48px, body 13px, hover token, bỏ zebra.
- Card: radius 10, border, bỏ shadow/gradient/translateY hover; folder card bỏ dải gradient.
- Badge: pill 24px 12/500; thêm `.ds-badge` + 5 biến thể success/info/warning/danger/neutral.
- Modal: radius 12, padding 24, viền trung tính, shadow thống nhất; confirm dialog đồng bộ.
- Toast: chữ trung tính + vạch trái theo trạng thái (ok/err/warn/info).
- Thêm state dùng chung: `.ds-empty*`, `.ds-skeleton`, `.ds-spinner`.
- Responsive: tablet auto-collapse 70px, mobile header 56 / padding 16, phone 12; touch target ≥40px.
- `prefers-reduced-motion` toàn cục; focus-visible theo token.

### Protection
- Backend / API / DB / auth / business logic: không đổi. Chỉ `admin.html` (presentation) + thư mục `UI-DESIGN-SYSTEM/`.
- Fix: `.content-area{min-width:0}` — flex item không còn bị bảng account (min-width 1280) đẩy tràn ngang, header/toolbar hết bị cắt ở màn 1440.
- Server Log: empty state tự động qua `#logEntries:empty` (icon + mô tả), tắt ngay khi JS render log.
- Verified: headless Edge — desktop dark/light 1440, tablet 900 (sidebar auto-collapse 70px), mobile 390 (drawer, header 56, padding 16).

## 2026-09-07 (lần 2) — Bố cục lại + đồng bộ nút + điểm nhấn viền chạy

### Changed
- Set Config: `<script id="ds-layout">` (presentation-only, chỉ DI CHUYỂN node, giữ nguyên id/onclick) gộp Status + Điều khiển thành 1 toolbar; chia 2 cột ≥1280px (trái: Khoá bật/tắt + Khoá dữ liệu · phải: Nội dung đăng bài, Proxy, API); <1280px về 1 cột.
- Account: thanh tạo thư mục thành toolbar card. Server Log: hàng lọc thành toolbar card, khoảng cách 12/16px.
- Button: success/danger/purple chuyển sang kiểu soft (nền nhạt + viền + chữ màu) đồng bộ với primary/ghost; nhóm nút gap 8px.

### Animation scope
- Target: `.ds-beam` — chỉ 3 nút: **Nạp lại** (Set Config), **Check Live** (Account), **Lưu cấu hình** (Bot Telegram).
- State: default/hover (infinite); disabled tắt; reduced-motion → viền tĩnh.
- Effect: Button Moving Border — Strong/Fast preset (conic-gradient + mask, 1500ms linear, Active Glow vừa-mạnh), màu = currentColor của nút (token), không hard-code.
- Other components unchanged ✓

## 2026-09-07 (lần 3) — Đồng bộ màu + hoàn thiện nút

### Color tokens
- Áp palette DESIGN-TOKENS.md làm token chính thức (vẫn là placeholder, đổi brand chỉ sửa block token trong `#ds-layer`): light primary #0078FF / hover #0066DD / active #005BC4 / light #EAF3FF, bg #F5F7FA, surface #FFFFFF, border #E5E7EB, text #111827 / #64748B / #94A3B8, success #16A34A, warning #D97706 (text-safe), danger #DC2626, info #0284C7. Dark: primary #3B8BFF, bg #0B0E14, surface #12161E, border #242B38, text #F1F5F9 / #A3AFC2 / #7C8AA0, success #22C55E, warning #F59E0B, danger #EF4444, info #38BDF8.
- Biến cũ `--accent/--accent2/--accent-soft/--green/--red/--yellow/--purple/--bg*/--card/--border*/--text*` được trỏ về token mới → toàn bộ inline style cũ tự đồng bộ. Tím (không có trong DS) → info.
- Quy tắc ngữ nghĩa: primary chỉ cho tương tác/CTA/active; nội dung = text-primary; label/sub-label = muted; màu trạng thái chỉ cho trạng thái. Bỏ accent ở chữ trong input/select, tiêu đề card, tiêu đề modal, giá trị status bar.
- Mọi nền nhạt (badge, soft button, KPI tile, bool-card đỏ/xanh, nav badge, method badge) dùng `color-mix` từ token, hết rgba hard-code. Toggle "tự xoá" bật = danger (đúng ngữ nghĩa nguy hiểm).

### Buttons
- Primary: elevation nhẹ (1px) + inner highlight; hover/active theo token 3 bậc. Ghost nền surface. Success/Danger/Info soft từ token.
- Nút chỉ có icon (⟳ ✕ ← …) tự nhận qua `#ds-layout` (kể cả nút render động, MutationObserver) → `.is-icon` vuông 38/32px, cao bằng input khi cùng hàng.
- Disabled không elevation, loading spinner theo màu chữ, gap icon–chữ 8px.

### Protection
- Backend / API / DB / logic không đổi. Chỉ `admin.html` (`#ds-layer`, `#ds-layout`) + CHANGELOG.

## 2026-09-07 (lần 4) — API Reference theo API-LAYOUTS/03 Compact Endpoint Catalog (+13 Master List)

### Lý do chọn mẫu
- Server có 122 endpoint / 14 nhóm, dùng nội bộ để tra cứu + gửi thử nhanh, không cần tài liệu dài → mẫu 03/13 (rail trái hẹp + catalog dày + detail panel) hợp hơn 01/11 (3 panel tài liệu) hay 04/14 (portal).

### Changed (presentation-only, `#ds-layout` di chuyển node, `buildApiList/runApi/filterApi` giữ nguyên)
- Rail trái 232px sticky: ô tìm kiếm (lọc theo path + mô tả, ẩn nhóm trống, phím `/` để focus), bộ lọc Phương thức / Nhóm dạng nav dọc có số endpoint mỗi mục (đọc `API_DEFS`, read-only).
- Main: toolbar (tiêu đề, pill tổng, gợi ý) + catalog một khối: header nhóm sticky, dòng 44px `method(56px) | path | mô tả | chevron`, dòng đang mở có vạch primary trái.
- Detail panel trong dòng: Request (URL + Send + Body) trái · Response (meta + kết quả, empty state) phải; ≤1100px xếp dọc; ≤900px rail thành chips cuộn ngang, ẩn mô tả.
- Trang API rộng tối đa 1360px.

### Protection
- Backend / API / logic không đổi. Chỉ `admin.html` (`#ds-layer` §19, `#ds-layout`) + CHANGELOG.

## 2026-09-09 — BIG UPDATE: skin v2 "Aurora" (user duyệt qua ảnh xem trước)

### Quy trình
- Dựng bản xem trước ở scratchpad + proxy port 3999/3998 (dữ liệu thật, không đụng server), chụp 8 ảnh, user duyệt rồi mới áp. Backup: `admin.html.bak-preV2-20260909-144736`.

### Changed
- **Font**: Plus Jakarta Sans (tiêu đề/nav/nút) + Inter (thân) + JetBrains Mono (số liệu). Bỏ weight 800.
- **Màu**: dark graphite #090B10 / surface #12161F + indigo #6D7CFF; light porcelain #F3F5FA + indigo #4F5BFF. Vẫn qua token nên đổi brand chỉ sửa §20.
- **Shell**: sidebar 256px + brand block "Admin Console", icon nav trong ô bo, chỉ báo active bên trái, footer trạng thái dạng card; header mờ (backdrop blur) + chip trạng thái có chấm.
- **Page header** mỗi trang: ô icon gradient + tiêu đề 22px + mô tả.
- Card bo 14px + shadow nhẹ, KPI số 28px, nút primary gradient + elevation, input nền chìm + focus ring 4px, modal/toast blur.

### §27 → §28 Fix sau khi user phản hồi
- Tiêu đề bị lặp 2 lần (thanh trên + page header) ở TẤT CẢ các trang. §27 ẩn `.content-title` nhưng để lại thanh trên trống + dải thừa phía trên nội dung.
- §28 (chốt): gộp icon + tiêu đề + mô tả VÀO thanh trên, bỏ hẳn `.ds-pagehead`. Đồng bộ bằng MutationObserver trên `#pageTitle` (goPage vẫn ghi textContent như cũ, không sửa code cũ). Nội dung bắt đầu ngay dưới header, tiết kiệm ~86px chiều dọc mỗi trang.

### Verify
- 8 trang không có lỗi console (Edge headless). Endpoint đọc: /get, /get/cofig, /acc/folders, /acc/trash/list, /acc/:folder/list, /api/names/countries, /api/ip-banner/list, /tipa, /get/control-nuoi đều 200.
- Backend / API / DB / logic không đổi.

### §29 Thu gọn thanh công cụ trong thư mục account
- `.acc-head-card` 72px → ~50px: padding 16→9/12, tiêu đề 20→15px, nút/ô nhập 38-40→32px, gap 12→8.
- `.acc-grid-wrap` max-height calc(100vh-208px) → calc(100vh-168px). Tổng cộng bảng hiện thêm ~68px (khoảng 1,5 dòng).
- Chỉ scope trong `#accInsideView`, các trang khác không đổi.

## 2026-09-09 — VÁ BẢO MẬT + SỬA LỖI SERVER (không phải UI)
File: `sever-config.js`. Backup: `sever-config.js.bak-proto-20260909-151649`. 13 vá, tất cả chỉ THÊM lớp bảo vệ.

- **Prototype pollution**: `ACC_FOLDERS`/`IMG_COLLECTIONS` chuyển sang `Object.create(null)`; thêm `RESERVED_KEY`/`isBadKey`; route `/acc/toggle-delete-after-fetch` thêm kiểm tra tên + `hasOwnProperty`. Lưu ý: `SAFE_ACC_FOLDER` KHÔNG chặn được `__proto__` vì cho phép gạch dưới.
- **Rò RAM hàng đợi Telegram**: `botFlushGroup` dọn hàng đợi TRƯỚC khi kiểm tra bot bật/tắt; thêm trần 500 ở chỗ push.
- **4 lời gọi name-service treo vĩnh viễn**: thêm `.on('timeout')` + `destroy()` cho generate/status/reset-used/reload.
- **Xoay vòng account trùng lặp**: thêm mốc mili giây `_ts`, xoá khỏi payload trả về nên định dạng cho điện thoại không đổi.

Kiểm chứng thực tế: tấn công `__proto__`/`constructor`/`prototype` đều bị chặn 400; bật/tắt bình thường vẫn chạy; 8 lần lấy liên tiếp cho R1 R2 R3 R4 R1 R2 R3 R4 (trước đây lặp); luồng thùng rác và khôi phục về đúng thư mục gốc còn nguyên; name-service trả kết quả bình thường; dữ liệu thật 11 thư mục nguyên vẹn.

## 2026-09-09 — VÁ ĐỢT 2 (server): mất dữ liệu + bảo mật
Backup: `sever-config.js.bak-batch2-20260909-153320`, `admin.html.bak-batch2-20260909-153320`. Thêm trần body: `sever-config.js.bak-bodylimit-*`.

- **Trần dung lượng gửi lên**: 2 GB → 300 MB cho data/lua/img; thêm chặn sớm theo `Content-Length` trong `readBody`/`readBodyRaw` (từ chối trước khi đọc byte nào).
- **Xoá nhầm bài đăng**: thêm `id` cố định cho mỗi bài (`newPostId()`, tự bù mã cho 16 bài cũ lúc khởi động); `/post-content/delete` ưu tiên `id`, vẫn nhận `index` cho client cũ; admin gửi kèm `id` ở 3 chỗ gọi.
- **Ghi file có thử lại**: 7 chỗ `fs.renameSync` → `atomicRename` (bài đăng, cấu hình chính, bot, Lua, ảnh, dữ liệu khoá, lưu file Lua).
- **Lưu file Lua báo sai lỗi**: tách khối bắt lỗi ghi đĩa khỏi lỗi JSON → trả 500 kèm mã lỗi thật thay vì 400 "JSON sai"; dọn file `.tmp` khi hỏng.
- **CSRF ở 6 route GET phá dữ liệu**: thêm `csrfBlocked()` dựa trên `Sec-Fetch-Dest`/`Sec-Fetch-Site`. Chặn thẻ nhúng chéo trang, vẫn cho admin `fetch()` và điện thoại (không gửi Sec-Fetch-*) chạy như cũ.
- **Chèn mã ở /tipa**: thêm `escAttr()`; chuyển sang `data-link` + `onclick="copy(this,this.dataset.link)"` thay vì nội suy thẳng vào `onclick`.

Kiểm chứng: bài thử dịch từ vị trí 16 → 4 sau 5 lần máy lấy bài, xoá theo mã vẫn trúng đúng bài; tấn công `<img>` vào 3 route clear đều 403 và proxy còn nguyên 11; điện thoại gọi `/api/proxy/next` vẫn 200; thẻ /tipa chỉ còn 3 thuộc tính thật, payload bị escape; lưu file Lua 157 KB không đổi nội dung, không để lại `.tmp`; gửi 350 MB bị cắt, server sống, RAM 8,5 MB.

## 2026-09-09 — VÁ ĐỢT 3 (server): hiệu năng
Backup: `sever-config.js.bak-batch3-20260909-190654`, `admin.html.bak-batch3-20260909-190654`.

- **Ghi file không còn đốt CPU**: vòng lặp `while (Date.now() < until) {}` → `Atomics.wait` (ngủ thật, nhường CPU). Lịch chờ lùi dần 5→10→20→40→80ms thay cho 5×40ms cố định. Thêm `atomicRenameAsync` dùng ở 2 route async (`/data/:key`, `/lua/save`) — hai chỗ này giờ không chặn event loop chút nào.
  - Đo được: cách cũ 200ms tường / **219ms CPU**; cách mới 239ms tường / **0ms CPU**. Trường hợp thường gặp (khoá nhả sau vài ms) chờ 5ms thay vì 40ms.
- **Đường lấy số lượng thùng rác**: thêm `GET /acc/trash/count` trả `{count}`; admin đổi badge Thùng rác sang gọi đường này. Từ **4,47 MB → 15 byte** (nhẹ hơn ~312.000 lần), không còn đẩy mật khẩu/cookie của 10.657 bản ghi ra trình duyệt.
- **Hai chỗ tải file rò handle**: `/lua/download/:filename` và `/img/:col/next` thêm `stream.on('error')` + `res.on('close', () => stream.destroy())` theo đúng mẫu 5 route tải khác. Không còn `.pipe(res)` trần nào trong file.

Kiểm chứng: `Atomics.wait` chạy đúng trên luồng chính Node; tải ảnh 200 OK trước và sau 10 lần ngắt giữa chừng, RAM 71 MB ổn định; dữ liệu 11 thư mục nguyên vẹn.

### Còn tồn đọng (đã báo, chưa vá)
URL mã hoá hỏng trả 500 kèm log `[handler] uncaught: URI malformed` (thiếu try/catch quanh `decodeURIComponent` trong `matchPath`); `/lua/zip` và `/img/:col/all` gom cả thư mục vào RAM; Pinterest không giới hạn tiến trình; `tgQueue` chưa có trần; `moveToTrash` tạo 1 hẹn giờ/account; `ipLastSend` không dọn; đọc token bằng `split('?token=')`.

## 2026-12-02 — Download ảnh nhiều nguồn + chống trùng 4 lớp
- **Backend:** thêm `image_fetcher.py` (Openverse, Wikimedia không cần key; Pexels/Pixabay/Unsplash cần key miễn phí; Pinterest Selenium cũ thành nguồn tuỳ chọn, mặc định tắt vì bị chặn headless). Chống trùng: mã ảnh theo nguồn → SHA-1 → dHash 64-bit (Hamming ≤ 7, chỉ mục 8 dải) → dHash lật ngang; lịch sử chung `images/img-seen.tsv`, khoá liên tiến trình. Trang đã lấy + ảnh để dành lưu `images/img-cursor.json`.
- **Phone API:** bỏ tự phát lại ảnh `_used` khi kho cạn (trả 503, bật lại được bằng `recycle_used`); tự tải nền khi kho < `low_watermark` (mặc định 300); chờ tới khi đủ ảnh thay vì chờ cả job xong.
- **Kho cũ:** lập chỉ mục 10.384 ảnh, tách 3.633 ảnh gần-trùng sang `images/pinterest_photos/_dupes/` (không xoá).
- **UI (`#ds-layer` §Pinterest):** chip thống kê theo nguồn, card "Nguồn ảnh & chống trùng" (chọn nguồn, nhập key, ngưỡng tự tải, công tắc phát lại), cột Nguồn trong bảng job. "Xoá tất cả" giữ lịch sử chống trùng.
- **Bổ sung cùng ngày — thêm trang + vượt giới hạn trang:** thêm nguồn Flickr (feed công khai theo tag, không key, làm mới mỗi 15 phút), Europeana (key miễn phí, chỉ ảnh `reusability=open`), Picsum (~1.000 ảnh chung, không theo từ khoá, mặc định tắt). Openverse chia 10 làn (khung ảnh × cỡ ảnh) → "vietnamese girl" 240 → ~810 ảnh. Từ khoá có dấu tự mở rộng: bỏ dấu + dịch tiếng Anh (bảng `VN_EN`). stdout Python ép UTF-8.


## 2026-12-08 — Quy trình Claude: nâng cấp toàn bộ UI và logo

- Bổ sung phạm vi bắt buộc làm mới logo/wordmark, mark thu gọn và favicon; đồng bộ brand label, alt/title, theme và breakpoint trên mọi page.
- Quy trình xác định giữ tên thương hiệu hiện có; không tự đổi tên sản phẩm.

- Ghi rõ ba cấu hình responsive bắt buộc: laptop 1366px, PC 1920px, phone 390px; tablet 1024px/768px là điểm chuyển tiếp phải rà soát.
- Bổ sung logic sắp xếp theo thiết bị: thứ bậc nội dung, lưới PC, bố cục gọn laptop, một cột phone, cách xử lý KPI/form/filter/bảng/modal và ưu tiên không ẩn chức năng.
- Bổ sung quy chuẩn audit font/cỡ chữ toàn bộ page, typography tokens, phân cấp font, tiếng Việt, fallback offline và ngưỡng chữ đọc được.
- Bổ sung logic layout riêng cho API Reference trên PC/laptop/phone, giữ nguyên API_DEFS và contract; không tự gửi request hoặc thử ghi dữ liệu thật.
