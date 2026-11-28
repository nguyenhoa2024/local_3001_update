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
