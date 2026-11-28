> # QUY TẮC TUYỆT ĐỐI — CHỈ THÊM MỚI, KHÔNG SỬA CODE CŨ
>
> **Yêu cầu này có mức ưu tiên cao nhất và ghi đè mọi chỉ dẫn khác trong tài liệu nếu có xung đột.**
>
> 1. Claude chỉ được **tạo file/thư mục mới** để bổ sung tính năng. Không được chỉnh sửa, format, rename, move, delete, overwrite hoặc refactor bất kỳ file nào đã tồn tại trong server.
> 2. Lệnh cấm áp dụng cho **tất cả** file hiện có, không chỉ `sever-config.js` và `sever-log.js`: entry point, router, middleware, controller, service, config, package.json, lockfile, test, script, tài liệu và mọi file khác.
> 3. Không thay đổi dù chỉ một dòng code, import, route registration, config, package manifest, lockfile hay script có sẵn. Không chạy formatter hoặc codemod lên source cũ.
> 4. Chỉ được thêm module mới, adapter mới, test mới và tài liệu mới. Không được sửa file cũ để đăng ký module.
> 5. **Nếu server hiện tại không có cơ chế tự động phát hiện/nạp plugin hoặc extension hook sẵn có**, Claude phải dừng tại điểm tích hợp, báo rõ tính năng chưa thể được kích hoạt chỉ bằng file mới và đưa ra lựa chọn. Tuyệt đối không tự thêm một dòng require/import/route vào entry point hoặc sửa bất kỳ file cũ nào.
> 6. Nếu cần dependency mới mà việc cài đặt sẽ sửa `package.json` hoặc lockfile hiện có, không được tự cài. Trước tiên kiểm tra có thể dùng dependency sẵn có hoặc thư viện built-in không; nếu không thể, dừng và xin phép riêng.
> 7. Không được ghi đè file mới nếu file đó đã tồn tại từ trước khi bắt đầu. Kiểm tra tên/path trước khi tạo; nếu có xung đột thì dừng và báo.
> 8. Trước khi làm, lập danh sách toàn bộ file hiện có và trạng thái Git. Sau khi làm, so sánh Git diff để chứng minh không có file cũ nào bị thay đổi. Chỉ chấp nhận các file mới được thêm (untracked/new files) trong phạm vi được phép.
> 9. Nếu phát hiện bất kỳ file cũ nào bị thay đổi ngoài ý muốn, dừng ngay. Không tự reset, checkout, restore hoặc ghi đè để che giấu thay đổi; báo chính xác file và diff để người dùng quyết định.
> 10. Không được tuyên bố tích hợp hoàn chỉnh nếu module mới chưa có cách nạp mà không sửa code cũ. Ghi rõ trạng thái: `ADDED_BUT_NOT_ACTIVATED` nếu mới tạo module nhưng chưa có hook tự động.
>
> **Định nghĩa “chỉ update thêm tính năng”: chỉ bổ sung file mới; không sửa bất kỳ code hoặc file hiện có nào của server. Bảo toàn tuyệt đối source hiện tại quan trọng hơn việc hoàn thành tích hợp.**
>
> ---
>
# Quy trình Claude Code — Vision OCR & tối ưu NodeJS Server

> Tài liệu điều phối công việc. Claude Code phải đọc file này trước khi thực hiện cập nhật server.
> 
> **Ngày cập nhật:** 2026-11-28  
> **Repository tài liệu:** `nguyenhoa2024/local_3001_update`  
> **Source server duy nhất:** `C:\NODEJS\WEB-CONFIG`

## 1. Phạm vi và ranh giới dự án

- Chỉ được audit, build, sửa và kiểm thử source tại `C:\NODEJS\WEB-CONFIG`.
- Repository này dùng để lưu quy trình, kế hoạch, tài liệu và báo cáo triển khai. Không được mặc định đây là repository chứa source server.
- Không liên quan, không đọc, không sao chép và không tham chiếu bất kỳ source nào ở `C:\ALL_CODE_BUIL_PC\BypassProxy` hoặc dự án khác.
- Không tạo server mới thay thế server hiện tại.
- Xác nhận thư mục hiện tại trước khi chạy bất kỳ lệnh sửa file, cài package hay Git nào.

## 2. Mục tiêu triển khai

Bổ sung module độc lập **Vision OCR + AI Vision Deep Analysis** cho XXTouch Lua; đồng thời tối ưu đường truyền ảnh và tài nguyên server.

Môi trường mục tiêu để benchmark (không phải lời khẳng định năng lực đã đạt):
- 8 CPU cores.
- 16 GB RAM.
- Tối đa mục tiêu 100 thiết bị iPhone mô phỏng gửi ảnh đồng thời.
- OCR chạy local trên server.
- AI Vision chạy qua Cloud API.
- Chế độ kết hợp OCR + AI Vision, phân tích sâu khi cần.

Không được báo đạt 100 thiết bị nếu chưa chạy bài test có đo tải và lưu kết quả.

## 3. Quy tắc bảo vệ source hiện tại

1. Không viết lại server từ đầu.
2. Không thay đổi hành vi/API cũ hoặc port hiện tại.
3. Không xóa, di chuyển hay đổi tên file hiện có khi chưa có lý do kỹ thuật được chứng minh.
4. Không tự ý sửa logic hoặc nội dung hiện có trong `sever-config.js` và `sever-log.js`. Mặc định coi hai file này là read-only. Nếu tích hợp bắt buộc cần điểm đăng ký, trước tiên tìm cơ chế module/plugin hiện có. Nếu thật sự không thể tích hợp mà không sửa một trong hai file, dừng và báo cáo phương án tối thiểu; không tự ý sửa.
5. Không tự ý restart hoặc thay đổi production.
6. Không ghi đè thay đổi chưa commit của người dùng.
7. Không force push, không reset --hard, không clean -fd, không xóa dữ liệu người dùng.
8. Không đưa API key, token, mật khẩu, file .env, screenshot hoặc dữ liệu riêng tư vào Git.
9. Không thêm dependency trùng chức năng trước khi kiểm tra package hiện có và khả năng tương thích Node.js.
10. Mọi giả định phải được ghi rõ; không giả lập kết quả test hoặc benchmark.

## 4. Giai đoạn A — Audit trước khi sửa

Làm việc tại `C:\NODEJS\WEB-CONFIG`.

Kiểm tra:
- package.json/lockfile, phiên bản Node.js và scripts.
- Entry point, framework HTTP, cách đăng ký router và middleware.
- Authentication, authorization, rate limit, upload handling.
- API hiện có và hợp đồng request/response.
- Logging, error handling, process lifecycle.
- Cache, queue, worker, database và nơi lưu file.
- Luồng Buffer/stream, xử lý ảnh, timer, listener, Promise và tài nguyên native.
- Event Loop blocking, CPU/RAM, External Memory, ArrayBuffers.
- Cấu hình deploy và cách chạy test hiện có.

Trước khi thay đổi:
- Chạy `git status`, ghi nhận branch và diff.
- Không stash hoặc tự xử lý thay đổi của người dùng nếu chưa được yêu cầu.
- Xác minh đúng source path.
- Không sửa file ở giai đoạn audit.

Tạo `VISION_AUDIT.md` gồm kiến trúc hiện tại, API đang có, dependency, rủi ro hiệu năng, khả năng tích hợp, file dự kiến thêm/sửa và kế hoạch test.

## 5. Giai đoạn B — Thiết kế module Vision

Ưu tiên module độc lập, điều chỉnh theo quy ước repository hiện có. Cấu trúc tham khảo:

```text
modules/vision/
  index.js
  vision.router.js
  vision.controller.js
  vision.service.js
  vision.queue.js
  vision.validator.js
  vision.normalizer.js
  vision.errors.js
  engines/
    ocr.engine.js
    ai.engine.js
  utils/
    image.js
    coordinates.js
```

Tách các trách nhiệm:
- Router/controller: HTTP contract, auth, validation và status code.
- Service: điều phối nghiệp vụ phân tích.
- OCR engine: adapter OCR local.
- AI engine: adapter Cloud Vision, timeout và lỗi provider.
- Queue: bounded queue, concurrency, backpressure, cancellation nếu hỗ trợ.
- Normalizer: schema kết quả ổn định cho Lua.
- Image utilities: kiểm tra định dạng, orientation, resize và cleanup.

Không khóa chặt module vào một OCR vendor trước khi benchmark và xác minh tương thích Windows/Node hiện tại. Ưu tiên adapter để thay engine mà không đổi API.

## 6. Giai đoạn C — API contract

Prefix đề xuất: `/api/v1/vision`. Chỉ đăng ký qua cơ chế router hiện tại; không làm thay đổi API cũ.

| Method | Endpoint | Mục đích |
|---|---|---|
| POST | `/analyze` | Nhận ảnh, tạo job phân tích OCR + AI |
| GET | `/jobs/:id` | Lấy trạng thái/kết quả job |
| GET | `/health` | Tình trạng module và engine |
| POST | `/ocr` | OCR-only để chẩn đoán |
| POST | `/compare` | So sánh hai ảnh nếu có use case rõ ràng |

### POST /analyze

- Multipart upload dạng stream, không yêu cầu Base64.
- Metadata tùy chọn: `device_id`, `task_id`, `language`, `expected_screen`, `mode=deep`.
- Xác thực theo cơ chế API key hiện có hoặc middleware chuyên biệt; không tạo cơ chế yếu hơn.
- Trả job ID nhanh sau khi nhận hợp lệ; xử lý bất đồng bộ.

Ví dụ response nhận job:

```json
{
  "success": true,
  "job_id": "vision_example",
  "status": "queued"
}
```

Trạng thái job tối thiểu: `queued`, `processing`, `completed`, `failed`, `expired`.

### Schema kết quả chuẩn

```json
{
  "success": true,
  "job_id": "vision_example",
  "status": "completed",
  "result": {
    "screen": {
      "name": "unknown",
      "confidence": 0
    },
    "image": {
      "width": 1170,
      "height": 2532,
      "orientation": "portrait"
    },
    "ocr": {
      "items": [
        {
          "text": "Example text",
          "x": 10,
          "y": 20,
          "width": 100,
          "height": 30,
          "confidence": 0.9
        }
      ]
    },
    "ui": {
      "elements": []
    },
    "errors": [],
    "analysis": {
      "status": "uncertain",
      "cause": null,
      "evidence": [],
      "recommendation": null
    },
    "suggested_action": {
      "type": "none",
      "reason": "Insufficient evidence"
    }
  }
}
```

Quy ước:
- Tọa độ OCR luôn theo pixel ảnh gốc, gốc tọa độ góc trên bên trái.
- Phải trả kích thước ảnh gốc để Lua quy đổi sang hệ tọa độ thiết bị.
- Không nhầm tọa độ ảnh đã resize với tọa độ ảnh gốc.
- Confidence nằm trong khoảng 0..1 và phải phản ánh engine; không tự bịa.
- AI chỉ được kết luận điều có bằng chứng trong ảnh/OCR. Khi thiếu bằng chứng, dùng `uncertain` hoặc `unknown`.
- Không trả nội dung bí mật hoặc thông tin nhạy cảm không cần thiết trong log.

## 7. Giai đoạn D — Pipeline hiệu năng và chống memory leak

### Upload và ảnh
- Dùng streaming multipart với giới hạn dung lượng, số file, field và thời gian upload.
- Kiểm tra MIME/signature thực tế, không tin mỗi phần mở rộng.
- Lưu file tạm an toàn với tên ngẫu nhiên; không dùng tên file người gửi làm path.
- Đóng stream và xóa file tạm trong `finally` cho cả success/failure/cancel.
- Giới hạn pixel/dimensions để chống ảnh nén nhỏ nhưng giải mã thành ảnh khổng lồ.
- Chỉ tạo bản resize cần thiết; tránh nhiều bản Buffer/copy.
- Không lưu ảnh trong RAM hoặc cache kết quả vô thời hạn.

### Queue và concurrency
- Bounded queue có giới hạn pending, concurrency, thời gian chờ và chính sách overload.
- Khi đầy, trả lỗi có cấu trúc như `VISION_QUEUE_FULL` và retry hint; không nhận vô hạn.
- Phân biệt giới hạn OCR CPU và AI Cloud I/O.
- Không tạo worker/process cho từng request.
- OCR CPU-intensive chạy ở worker/process phù hợp engine; không block Event Loop.
- AI Cloud có semaphore/concurrency cap, timeout và quota.
- Retry chỉ cho lỗi transient, số lần giới hạn và có backoff/jitter; không retry lỗi validation/auth.
- Có circuit breaker cho provider AI; OCR vẫn có thể trả kết quả khi AI không khả dụng.
- Deduplication chỉ dùng khi có fingerprint và scope phù hợp; không trả kết quả của thiết bị/ngữ cảnh khác một cách sai lệch.

### Cache và lưu trữ
- Cache phải có TTL và giới hạn số entry/byte; không chỉ giới hạn số key nếu giá trị lớn.
- Job/result có TTL và cleanup định kỳ; cleanup không được giữ reference đến Buffer.
- Nếu chạy nhiều process/instance, xác định rõ job store dùng chung hay chỉ local; không giả vờ job local có thể đọc từ instance khác.
- Không ghi ảnh gốc vào log.

### Giám sát
Theo dõi:
- RSS, heapUsed, heapTotal, external, arrayBuffers.
- CPU/process utilization, Event Loop delay.
- Queue pending/active/rejected.
- OCR/AI latency P50/P95, error rate, timeout.
- Số file tạm và dung lượng storage.
- Job lifecycle và cleanup failures.

Không tự restart chỉ vì một lần RSS tăng. Phân biệt working set, native memory, cache có giới hạn và leak qua xu hướng sau khi tải giảm/GC.

## 8. Giai đoạn E — XXTouch Lua Client

Tạo tài liệu và thư viện mẫu `VisionClient.lua` phù hợp với runtime XXTouch thực tế.

API mong muốn:
- `Vision.analyze(imagePath, options)`
- `Vision.getJob(jobId)`
- `Vision.wait(jobId, timeout)`
- `Vision.findText(result, text)`
- `Vision.getTextPosition(result, text)`
- `Vision.hasError(result)`
- `Vision.getErrorType(result)`

Trước khi viết, kiểm tra API HTTP, multipart, file I/O và JSON parser mà XXTouch thực sự hỗ trợ. Không mặc định API AutoTouch tương thích XXTouch.

Client:
- Upload file trực tiếp nếu API hỗ trợ, tránh Base64.
- HTTP timeout, retry có giới hạn và poll interval tăng dần.
- Không poll dồn dập; có tổng timeout.
- Giải phóng dữ liệu/file tạm sau upload.
- Kiểm tra response và xử lý JSON lỗi/mất kết nối.
- Có ví dụ end-to-end và mô tả hệ tọa độ.

## 9. Giai đoạn F — Test và benchmark

Tận dụng test framework hiện có. Thêm test tối thiểu:
1. PNG/JPEG/WEBP hợp lệ.
2. File hỏng, MIME giả, kích thước/dimensions vượt giới hạn.
3. Thiếu/sai API key.
4. Queue đầy và backpressure.
5. OCR timeout/failure.
6. AI provider timeout/429/5xx/unavailable.
7. Circuit breaker và fallback OCR-only.
8. Client ngắt kết nối giữa upload.
9. Cleanup khi success/failure/cancel.
10. Job hết TTL.
11. Hai thiết bị không đọc nhầm job/result của nhau.
12. Tọa độ được map đúng từ ảnh đã resize về ảnh gốc.
13. Regression test tất cả API cũ trọng yếu.
14. Nhiều job liên tục và soak test.

Benchmark mục tiêu:
- PC/test environment tương đương 8 cores, 16 GB RAM nếu có.
- 100 client mô phỏng; ghi rõ số lượng virtual clients, tốc độ gửi ảnh, kích thước ảnh, tỷ lệ OCR/AI, thời lượng và môi trường.
- Benchmark OCR local riêng với AI Cloud riêng và pipeline đầy đủ.
- Nếu không có AI key/quota thì mock ở test tích hợp; phải ghi rõ benchmark đó không đại diện latency/chi phí AI thật.
- Chạy soak test tối thiểu 30 phút nếu môi trường cho phép.

Báo cáo số liệu đo được: throughput, P50/P95/P99 latency, success/error/timeout, peak và steady-state RSS/heap/external, CPU, Event Loop delay, queue depth. Không được đặt ngưỡng RAM tùy tiện rồi tuyên bố pass; phải ghi baseline, tải và giới hạn môi trường. Kiểm tra bộ nhớ sau khi tải hạ xuống để nhận diện leak.

## 10. Giai đoạn G — Triển khai an toàn

Trước mọi thay đổi:
- Xác nhận đang ở `C:\NODEJS\WEB-CONFIG`.
- `git status`, branch và diff.
- Tạo branch làm việc nếu source đang được quản lý bằng Git và working tree cho phép.
- Không xóa/ghi đè thay đổi của người dùng.

Sau thay đổi:
- Chạy syntax/lint/test/build scripts hiện có.
- Kiểm tra diff từng file.
- Xác nhận file được bảo vệ không bị sửa.
- Chạy regression và benchmark.
- Nếu test fail, sửa và chạy lại; ghi rõ phần chưa thể test.
- Không restart production; chỉ hướng dẫn triển khai sau khi được phép.

Git:
- Chỉ commit file liên quan.
- Kiểm tra staged diff và secret scan trước commit.
- Không force push.
- Push branch riêng nếu remote/quyền đã cấu hình.
- Không tự merge vào branch production.
- Nếu source server không có Git remote, không tự gán repository tài liệu này làm remote source.

## 11. Giai đoạn H — Báo cáo bắt buộc

Tạo trong source server hoặc thư mục docs phù hợp:
- `VISION_AUDIT.md`
- `VISION_IMPLEMENTATION.md`
- `VISION_PERFORMANCE_REPORT.md`
- `VISION_API_REFERENCE.md`
- `VISION_DEPLOYMENT.md`

Báo cáo phải ghi:
- File thêm/sửa và lý do.
- Dependency thêm và lý do.
- API contract.
- Cách cấu hình OCR/AI và tên biến môi trường (không ghi giá trị bí mật).
- Cách gọi từ XXTouch.
- Test đã chạy và kết quả thực.
- Benchmark, môi trường, tải và số liệu.
- Những phần chưa kiểm chứng.
- Commit, branch, push status nếu có.
- Cách rollback.

## 12. Lệnh bắt đầu cho Claude Code

1. Đọc toàn bộ tài liệu này.
2. Xác nhận source path `C:\NODEJS\WEB-CONFIG`.
3. Chỉ thực hiện Giai đoạn A (audit), không sửa source.
4. Xuất `VISION_AUDIT.md` và danh sách kế hoạch thay đổi.
5. Trình bày rõ những điểm nào cần sửa file tích hợp và cách bảo vệ API cũ.
6. Chỉ tiếp tục code sau khi người dùng xác nhận kế hoạch audit.

**Không coi việc đọc tài liệu này là quyền triển khai production, xóa dữ liệu, thay đổi hai file được bảo vệ hoặc push thẳng vào branch production.**


---

# QUY TRÌNH BỔ SUNG — TỐI ƯU UI LOCAL:3011 VÀ ĐỒNG BỘ XXTOUCH

> Phần này bổ sung cho nhiệm vụ Vision OCR. Nó **không thay thế** quy tắc ADD-ONLY ở đầu tài liệu. Chỉ được thêm file mới; tuyệt đối không sửa bất kỳ file server/UI hiện có nào.

## 13. Mục tiêu UI và đồng bộ thiết bị

Server hiện tại đang được build/chạy local trên port **3011**.

Base URL dùng để audit/test local:
- Trên cùng máy PC: `http://127.0.0.1:3011`.
- Từ iPhone/XXTouch trong cùng LAN: dùng địa chỉ LAN thực tế của PC, ví dụ `http://<PC-LAN-IP>:3011`; không được đoán IP.
- Không tự đổi port 3011, không tự mở port ra Internet, không thay đổi firewall/router.
- Trước khi test, xác minh tiến trình nào đang listen port 3011 và route/UI hiện tại thực sự được phục vụ từ đâu.

Mục tiêu:
- Tối ưu trải nghiệm UI trên desktop/laptop và màn hình nhỏ.
- Đồng bộ trạng thái thiết bị XXTouch với UI gần thời gian thực.
- Hiển thị trạng thái kết nối, hoạt động, ảnh/log gần nhất, tiến trình Vision job và lỗi có cấu trúc.
- Có khả năng reconnect sau mất mạng mà không tạo trạng thái sai hoặc gửi lệnh trùng.
- Không làm ảnh hưởng UI, API hoặc tác vụ server đang chạy.

## 14. UI audit — chỉ đọc, không sửa

Trước tiên audit UI đang có:
- Xác định framework UI, entry/static assets, routing và cơ chế nạp extension/plugin.
- Xác định UI hiện đang truy cập qua port 3011 hay port khác; xác minh bằng source và runtime.
- Kiểm tra các trang, menu, component, CSS, responsive breakpoints và API calls.
- Đo kích thước bundle, số request, ảnh/tài nguyên lớn, render lặp, polling và event listener.
- Kiểm tra lỗi console/network, loading state, empty state, error state.
- Đánh giá layout trên desktop/laptop, tablet và mobile.
- Xác định cơ chế realtime hiện có: WebSocket, Socket.IO, SSE hoặc polling.
- Kiểm tra authentication, session, CSRF/CORS và phân quyền trước khi thiết kế giao diện điều khiển thiết bị.

Tạo báo cáo mới `UI_XTOUCH_AUDIT.md`. Giai đoạn audit không sửa bất kỳ file nào.

## 15. Quy tắc thiết kế UI theo ADD-ONLY

Chỉ tạo UI extension mới trong thư mục mới, ví dụ:

```text
extensions/
  xtouch-ui/
    index.html
    app.js
    styles.css
    components/
    services/
    README.md
```

Đây chỉ là cấu trúc tham khảo; phải theo kiến trúc thật sau khi audit.

- Không chỉnh sửa HTML/CSS/JS hiện có.
- Không thay theme, layout, menu hoặc component gốc.
- Không sửa package.json, lockfile, build config hoặc static server config.
- Không chạy formatter/codemod trên UI cũ.
- Không ghi đè file có sẵn.
- Ưu tiên CSS namespace riêng, tránh selector toàn cục và tránh đụng tên class/id.
- Không nạp thư viện mới nếu cần thay package manifest/lockfile.
- Chỉ tích hợp UI extension qua cơ chế plugin/extension/autoload đã có sẵn.
- Nếu không có hook nạp extension sẵn, chỉ tạo bản UI extension độc lập để preview/test riêng; ghi trạng thái `ADDED_BUT_NOT_ACTIVATED`. Không sửa entry point hoặc file static routing để ép nạp.

UI cần có các khu vực nếu extension hook cho phép:
1. Device overview: tổng số thiết bị, online/offline, last seen.
2. Device list: device_id, trạng thái, phiên bản client, thời điểm heartbeat.
3. Device detail: thông tin kết nối và hoạt động gần nhất.
4. Vision jobs: queued/processing/completed/failed, thời gian xử lý.
5. Screenshot/log viewer: chỉ hiển thị dữ liệu được phép, có giới hạn dung lượng và không lưu ảnh vô hạn.
6. Event timeline: sự kiện theo thời gian, có lọc theo thiết bị/job.
7. Connection health: trạng thái kết nối realtime, thời điểm đồng bộ cuối.
8. Error state: thông báo dễ hiểu, mã lỗi và thao tác khắc phục.

Tiêu chuẩn UI:
- Responsive, không tràn ngang ở độ rộng màn hình phổ biến.
- Có loading, empty, offline, error và retry states.
- Không render lại toàn bộ bảng khi chỉ một thiết bị đổi trạng thái.
- Danh sách dài dùng pagination hoặc virtualization nếu phù hợp.
- Debounce tìm kiếm/lọc; không tạo polling dày.
- Giới hạn số screenshot/log hiển thị và giải phóng object URL/blob nếu có.
- Tránh animation nặng, shadow/filter quá mức và cập nhật DOM liên tục.
- Có keyboard focus, nhãn truy cập và độ tương phản đủ dùng.
- Không đưa secret/token vào HTML, localStorage hoặc console log.

## 16. Thiết kế giao thức đồng bộ XXTouch ↔ Server ↔ UI

Trước khi code, xác định giao thức hiện có. Ưu tiên tái sử dụng giao thức/endpoint hiện hữu mà không sửa code cũ.

Nếu có realtime channel:
- Tái sử dụng WebSocket/Socket.IO/SSE hiện có và đúng cơ chế xác thực.
- Không tạo kết nối riêng cho mỗi component UI.
- Dùng một connection manager dùng chung trong extension.
- Có heartbeat, reconnect với exponential backoff + jitter.
- Có sequence number/event_id để phát hiện event trùng hoặc đến sai thứ tự.
- Có snapshot/resync sau reconnect để khôi phục trạng thái.

Nếu không có realtime channel:
- Dùng polling có điều kiện từ extension/client mới, với interval hợp lý, backoff khi lỗi và không poll khi tab ẩn nếu không cần.
- Không tự ý thêm route vào server cũ.
- Nếu muốn có API/WebSocket mới mà không có plugin hook/autoload, dừng và báo cáo vì ADD-ONLY không cho phép sửa entry point/router hiện hữu.

### Device identity và heartbeat

Mỗi thiết bị dùng một `device_id` ổn định, không dùng số điện thoại, Apple ID hoặc dữ liệu cá nhân làm ID.

Heartbeat đề xuất có:
- `device_id`
- `client_version`
- `sequence`
- `timestamp`
- `status`
- `capabilities` (nếu cần)

Không gửi heartbeat quá dày. Xác định online/offline bằng ngưỡng dựa trên chu kỳ heartbeat thực tế và ghi rõ ngưỡng trong tài liệu.

### Event envelope thống nhất

Ví dụ schema minh họa:

```json
{
  "event_id": "evt_example",
  "event_type": "device.status",
  "device_id": "device_001",
  "sequence": 42,
  "timestamp": "2026-11-28T13:00:00+07:00",
  "schema_version": 1,
  "payload": {
    "status": "online"
  }
}
```

Event types có thể gồm:
- `device.online`
- `device.offline`
- `device.heartbeat`
- `device.status`
- `vision.job.created`
- `vision.job.updated`
- `vision.job.completed`
- `vision.job.failed`
- `device.log`
- `device.screenshot.available`

Quy tắc:
- Có schema_version để nâng cấp tương thích.
- Xử lý event idempotent theo event_id/sequence.
- Không tin timestamp client tuyệt đối; server ghi received_at riêng.
- Không broadcast dữ liệu của thiết bị này sang phiên người dùng không có quyền.
- Không broadcast API key, cookie, password, token hoặc dữ liệu nhạy cảm.
- Payload log phải giới hạn độ dài và loại bỏ secret trước khi hiển thị/lưu.
- Ảnh screenshot dùng file reference có quyền truy cập và TTL; không broadcast Base64 ảnh lớn qua realtime channel.

## 17. Đồng bộ lệnh UI xuống XXTouch

Nếu UI có thao tác gửi lệnh đến thiết bị, phải triển khai theo mô hình command/ack an toàn, chỉ khi server đã có extension hook phù hợp.

Command tối thiểu:
- `command_id` duy nhất.
- `device_id` đích.
- `command_type` allowlist.
- `payload` đã validate theo schema.
- `created_at`, `expires_at`.
- `requested_by` lấy từ session đã xác thực.

Client XXTouch phản hồi:
- `command_id`
- `status`: accepted/running/completed/failed/rejected/expired.
- `sequence`
- `result_code` và thông báo đã lọc secret.

Bắt buộc:
- Authentication và authorization theo từng device/nhóm thiết bị.
- Allowlist command; không thực thi shell/Lua tùy ý từ UI.
- Có xác nhận cho thao tác có tác động lớn.
- Command có TTL, chống replay và idempotency.
- Có ACK, timeout, retry có giới hạn; không gửi lặp lệnh không idempotent.
- Mặc định chỉ hiển thị/giám sát; không tự ý bật remote-control nếu người dùng chưa yêu cầu.
- Không coi việc UI hiển thị “sent” là lệnh đã chạy; chỉ hiển thị thành công sau ACK phù hợp.

## 18. Local 3011 — kiểm thử UI và đồng bộ

Claude phải xác minh local runtime:
1. Xác nhận source path `C:\NODEJS\WEB-CONFIG`.
2. Xác nhận server đang listen port 3011; nếu không chạy, không tự ý start/restart tiến trình không rõ nguồn gốc.
3. Xác định base URL và endpoint thực tế từ source/runtime.
4. Test từ PC bằng `127.0.0.1:3011`.
5. Test từ thiết bị trong LAN bằng PC LAN IP chỉ sau khi xác minh IP và server bind address.
6. Không tự mở firewall hoặc public port.
7. Kiểm tra auth/CORS/origin; không dùng wildcard credentials.
8. Test UI refresh, reconnect, tab sleep/resume và server restart trong môi trường test được cho phép.
9. Kiểm tra không nhân đôi socket, listener, timer hoặc polling sau khi mount/unmount/reconnect.
10. Test đồng thời nhiều thiết bị giả lập và event đến sai thứ tự/trùng lặp.

Nếu không thể kết nối iPhone thật trong môi trường hiện tại, ghi rõ đã test mock/simulator và chưa xác nhận end-to-end trên thiết bị thật.

## 19. Hiệu năng UI và đồng bộ

Đo và tối ưu:
- Initial page load và bundle size.
- Số HTTP requests và payload size.
- UI render/update latency.
- Số WebSocket connections.
- Event throughput và event queue depth.
- Poll frequency và response size.
- Memory usage theo thời gian khi danh sách thiết bị/sự kiện tăng.
- Cleanup listener/timer/subscription khi component unmount.
- Screenshot preview memory và object URL lifecycle.

Không dùng một connection per device per widget. Trên dashboard, một connection manager nên phân phối event cho nhiều view. Nếu polling, dùng batch endpoint có sẵn hoặc polling theo cursor; không tạo nhiều vòng lặp độc lập cho từng widget.

Bài test đề xuất:
- 1, 10, 30, 100 thiết bị mô phỏng.
- Heartbeat/event liên tục trong ít nhất 30 phút nếu môi trường cho phép.
- Ngắt mạng và reconnect.
- Duplicate/out-of-order events.
- Mở/đóng UI nhiều lần để tìm listener/timer leak.
- Danh sách sự kiện lớn và screenshot preview.
- Ghi rõ số liệu thực tế, không tuyên bố đạt nếu chưa đo.

## 20. Báo cáo UI và XTouch

Tạo file mới, không ghi đè file đã tồn tại:
- `UI_XTOUCH_AUDIT.md`
- `UI_XTOUCH_DESIGN.md`
- `UI_XTOUCH_IMPLEMENTATION.md`
- `UI_XTOUCH_TEST_REPORT.md`
- `UI_XTOUCH_API_REFERENCE.md`

Báo cáo phải ghi:
- UI framework và cách serve UI hiện tại.
- Xác nhận port 3011 và base URL đã kiểm chứng.
- Cơ chế extension/autoload có sẵn hay không.
- Các file mới được thêm.
- Không có file cũ bị sửa (kèm kết quả Git diff/status).
- Cơ chế realtime/polling được dùng và lý do.
- Device identity, heartbeat, event schema, ACK và reconnect.
- Kết quả test desktop/mobile và XXTouch thật hay simulator.
- Các phần chưa kích hoạt do thiếu hook hoặc quyền.

## 21. Lệnh Claude Code cho nhiệm vụ UI

1. Đọc toàn bộ tài liệu, đặc biệt quy tắc ADD-ONLY.
2. Xác nhận source duy nhất `C:\NODEJS\WEB-CONFIG`.
3. Xác minh server local port 3011 và UI hiện tại.
4. Chỉ audit, không sửa file ở lượt đầu.
5. Tạo báo cáo audit mới `UI_XTOUCH_AUDIT.md` nếu file chưa tồn tại; nếu đã tồn tại, không ghi đè và báo xung đột.
6. Đề xuất UI extension và giao thức đồng bộ XXTouch.
7. Chỉ tạo file mới sau khi người dùng duyệt kế hoạch.
8. Nếu không có extension/autoload hook, dừng ở trạng thái `ADDED_BUT_NOT_ACTIVATED`; không sửa bất kỳ file cũ nào để kích hoạt.

**Ưu tiên tuyệt đối: giữ nguyên toàn bộ file server/UI hiện tại. Tính năng UI và đồng bộ chỉ được thêm theo cơ chế mở rộng có sẵn; không có hook thì phải dừng và báo cáo, không tự sửa code cũ.**
