# Quy trình Claude: hoàn thiện toàn bộ UI WEB-CONFIG

## Mục tiêu

Rà soát, sửa lỗi hiển thị và chuẩn hóa **toàn bộ giao diện đang có** trong `web-config` theo hướng dashboard SaaS chuyên nghiệp, rõ ràng, nhanh thao tác và dùng tốt trên desktop, tablet, điện thoại. Không dừng ở trang Tổng quan hoặc một màn hình riêng lẻ.

## Visual reference bắt buộc

Bốn ảnh concept trong `UI-DESIGN-SYSTEM/references/` là chuẩn hình ảnh để triển khai, không chỉ là gợi ý chung. Hãy đối chiếu từng page với ảnh tương ứng và bám sát shell, tỷ lệ, thứ bậc nội dung, khoảng cách, dạng card/bảng, cách đặt điều khiển và phong cách logo:

- `ui-concept-01-overview-config.png`: Tổng quan, Cấu hình hệ thống, Bot Telegram, File Lua.
- `ui-concept-02-accounts-media-check.png`: Quản lý Account, Thư mục Ảnh, Tải ảnh đa nguồn, Check UID.
- `ui-concept-03-reg-tipa-control-name.png`: Setting REG, Load Link TIPA, Control Nuôi, Quản lý Name.
- `ui-concept-04-log-api.png`: Server Log, API Reference.

Mục tiêu là khớp hình ảnh gần nhất có thể trong giới hạn nội dung thật của sản phẩm. Giữ cùng sidebar navy, content sáng, accent xanh dương tiết chế, grid gọn, đường viền nhẹ, typography rõ và logo/wordmark nhất quán. Không tự đổi sang visual theme khác hoặc tạo mỗi page một phong cách riêng.

Ảnh concept có dữ liệu minh họa và một số nhãn/chức năng mẫu do công cụ tạo ảnh đề xuất. Chỉ dùng chúng làm reference về bố cục/visual; không sao chép IP, số liệu, lịch sử, tính năng, menu hoặc API không tồn tại trong source. Nội dung và thao tác cuối cùng phải lấy từ UI/API thật hiện có.

## Phạm vi UI cần bao phủ

WEB-CONFIG hiện phục vụ giao diện quản trị chính từ `admin.html` tại `/admin_nguyenhoa`; chưa thấy file HTML giao diện độc lập nào khác trong thư mục này. Phải kiểm tra đầy đủ từng trang và trạng thái con trong SPA:

1. Tổng quan (`overview`)
2. Cấu hình hệ thống (`main`): trạng thái, khoá bật/tắt, khoá dữ liệu, nội dung bài đăng, proxy
3. Bot Telegram (`bot`)
4. File Lua (`lua`)
5. Quản lý Account (`acc`): danh sách thư mục, bảng account, thêm/sửa hàng loạt, thùng rác, backup
6. Thư mục Ảnh (`img`)
7. Tải ảnh nhiều nguồn (`pinterest`)
8. Check UID (`check`)
9. Setting REG (`reg`)
10. Load Link TIPA (`tipa`)
11. Control Nuôi (`control`)
12. Quản lý Name (`name`)
13. Server Log (`log`)
14. API Reference (`api`)

Kiểm tra các dialog, dropdown, bộ lọc, bảng, form nhập liệu, trạng thái tải/rỗng/lỗi, route trực tiếp và các trạng thái được mở từ từng trang. Nếu tìm thấy UI được phục vụ động hoặc nhúng từ nơi khác, ghi rõ nguồn và đưa vào phạm vi thay vì bỏ qua.

## Tài liệu bắt buộc đọc trước khi sửa

- `UI-DESIGN-SYSTEM/MASTER_PROMPT.md`
- `UI-DESIGN-SYSTEM/DESIGN-TOKENS.md`
- `UI-DESIGN-SYSTEM/COMPONENTS.md`
- `UI-DESIGN-SYSTEM/ANIMATIONS.md`
- `UI-DESIGN-SYSTEM/CHANGELOG.md`
- `README.md` và các tài liệu audit UI liên quan

Tuân thủ Design System hiện có: modern SaaS, màu qua token, typography dễ đọc tiếng Việt, component dùng chung, responsive, focus/accessibility đầy đủ. Không tự chọn màu thương hiệu mới; palette hiện tại vẫn là token có thể thay sau.

## Yêu cầu riêng cho logo và nhận diện

Logo hiện tại là một phần của sản phẩm, cần được rà soát và nâng cấp trong cùng đợt UI; không chỉ đổi kích thước hoặc thêm hiệu ứng.

- Kiểm tra `logo.png`, tên sản phẩm hiện dùng (ví dụ `Pury Farm`), alt/title, favicon và mọi vị trí có brand text/icon. Chọn một tên hiển thị nhất quán theo nhận diện đã có; không tự đổi tên sản phẩm.
- Thiết kế lại mark/wordmark gọn, dễ nhận ra, chuyên nghiệp và phù hợp công cụ quản trị server. Ưu tiên giữ lại motif hiện hữu nếu nó còn nhận diện được; tránh logo chung chung, chi tiết vụn, gradient/neon và chữ khó đọc ở kích thước nhỏ.
- Tạo các biến thể cần thiết từ cùng một thiết kế: wordmark ngang cho sidebar mở, mark vuông cho sidebar thu gọn/mobile, favicon/app icon. Không dùng các logo khác nhau giữa các page.
- Ưu tiên SVG sạch, sắc nét, nhẹ và hỗ trợ theme; nếu cần raster thì dùng nền trong suốt, đủ độ phân giải và lưu trong repo. Không phụ thuộc dịch vụ tải ảnh bên ngoài.
- Chuẩn hóa một brand component/reference duy nhất cho sidebar/header và các vị trí dùng chung. Cập nhật `alt`, accessible name, `<title>` và favicon cùng lúc; không để sót logo cũ hoặc tên thương hiệu không khớp.
- Rà soát logo trên sidebar sáng/tối, nền sáng/tối, sidebar thu gọn, mobile và kích thước favicon; kiểm tra khoảng trống an toàn, tỷ lệ, độ tương phản và không méo/cắt.
- Nếu đổi tên thương hiệu hoặc motif làm mất nhận diện, dừng ở phương án đề xuất và nêu rõ lựa chọn cần chủ sản phẩm chốt; có thể tiếp tục chuẩn hóa kỹ thuật và các page độc lập trong lúc chờ.

## Quy chuẩn cỡ chữ và font

Rà soát và sửa typography trên **tất cả page, modal, form, bảng và trạng thái**, không chỉ đặt lại font ở `body`.

- Chuẩn hóa ba vai trò qua Design Tokens: font tiêu đề/display, font nội dung UI và font monospace cho IP, key, token, UID, endpoint, log và số kỹ thuật. Ưu tiên hệ đã có trong project (Plus Jakarta Sans cho tiêu đề, Inter cho nội dung, JetBrains Mono cho kỹ thuật) nếu hiển thị tiếng Việt tốt; không tự thêm font/dependency mới.
- Có fallback rõ ràng về system font; không để layout phụ thuộc Google Fonts hoặc Internet. Không nhúng font không rõ giấy phép.
- Chốt thang chữ dùng chung: page title 22–24px desktop / 20px phone; heading khu vực 16–18px; card/form title 14–16px; body 14–15px; label và table body 13–14px; metadata 12px; KPI 26–32px theo độ quan trọng. Dùng line-height đủ thoáng, tối thiểu 1.4 cho nội dung.
- Không để chữ nội dung, tên điều khiển hoặc giá trị quan trọng dưới 13px. Chỉ metadata phụ, timestamp hoặc chuỗi kỹ thuật dày mới dùng 12px; không giảm cỡ chữ để ép vừa layout.
- Thiết lập trọng lượng chữ nhất quán (400/500/600/700), tránh tiêu đề quá đậm hoặc dùng quá nhiều weight. Số liệu KPI có thể dùng display/monospace theo token; body không dùng monospace.
- Rà toàn bộ inline `font-size`, CSS override và style cũ gây lệch cỡ chữ giữa page. Chuyển giá trị chung về token; giữ ngoại lệ chỉ khi có lý do UI cụ thể.
- Kiểm tra tiếng Việt có đầy đủ dấu, dấu câu, ký tự số/kỹ thuật, dark/light mode, zoom trình duyệt và wrap trên laptop, PC, phone. Không cắt chữ, chồng dòng hoặc đổi chiều cao nút/bảng bất thường.

## Giới hạn bắt buộc

Chỉ sửa presentation/UI và tài liệu Design System cần thiết. Giữ nguyên:

- Backend, routes, endpoint, HTTP method, payload và response API.
- Auth, CSP, CORS, firewall, bảo mật, giới hạn truy cập và xử lý dữ liệu.
- Cấu trúc dữ liệu, thuật toán, lưu trữ, state nghiệp vụ và cách vận hành server.
- ID/selector, tên field, event handler, tham số route và hành vi đang được JavaScript hoặc API sử dụng.

Có thể đổi bố cục DOM khi cần, nhưng phải giữ nguyên contract UI–API và các ID/handler mà script hiện tại tham chiếu. Không thêm dependency/build framework chỉ để trang trí. Không tạo số liệu, lịch sử hoạt động hoặc trạng thái dịch vụ giả. Không thực hiện thao tác API có thể xóa/sửa dữ liệu thật trong lúc kiểm tra.

## Các bước thực hiện

### 1. Khảo sát và lập bản đồ

- Đọc toàn bộ danh sách route/page, cấu trúc `admin.html`, các script khởi tạo, event handler và điểm nối API của từng màn hình.
- Lập ma trận page × component × trạng thái × breakpoint để không bỏ sót trang con.
- Ghi lại vấn đề cụ thể: tràn ngang, cắt nội dung, chữ khó đọc, điều hướng rối, form/table không nhất quán, trạng thái thiếu, thao tác khó trên cảm ứng.
- Kiểm kê logo/brand ở sidebar, header, page title, favicon, metadata và asset; ghi rõ tên sản phẩm hiện dùng và các vị trí không đồng nhất.
- Xác nhận chỉ những UI được server phục vụ; JSON/API thuần không tự biến thành UI.

### 2. Chốt hệ thống giao diện chung

- Dùng một bộ token cho màu, chữ, spacing, radius, border, kích thước điều khiển và focus.
- Chốt một hệ nhận diện dùng chung: logo/wordmark, mark thu gọn, favicon, tên hiển thị, alt text và vị trí đặt; mọi page dùng chung asset/reference.
- Chốt typography tokens trước khi chỉnh page; không đặt font/cỡ chữ rời rạc theo từng màn hình.
- Chuẩn hóa sidebar, header, page heading, card, button, input, select, table, badge, modal, toast, empty/loading/error state.
- Dùng icon cùng một hệ thống SVG hiện có; tránh emoji làm icon chính và tránh ký hiệu không nhất quán.
- Bỏ gradient, glow, shadow, animation và card lồng nhau nếu không phục vụ trạng thái hoặc thao tác cụ thể.
- Dùng màu trạng thái kèm nhãn/chấm/biểu tượng; không biểu đạt chỉ bằng màu.

### 3. Sửa toàn bộ page theo thứ tự

Làm shell (sidebar, header, page title) trước, sau đó Tổng quan, Cấu hình, Account, Server Log, Bot, Lua, Ảnh/Pinterest, REG/TIPA/Control, Name/Check UID, API Reference. Sau mỗi page, cập nhật ma trận để chứng minh đã xử lý cả nội dung chính lẫn trạng thái con.

Ưu tiên thao tác quản trị thực tế: phân cấp thông tin rõ, hành động chính dễ tìm, nút nguy hiểm tách biệt, bảng có toolbar/filter dễ hiểu, key/IP/token trình bày monospace, nội dung dài có vùng cuộn hợp lý. Không thu nhỏ chữ để nhét thêm thông tin.

#### Quy tắc riêng cho trang API Reference

- Giữ luồng dễ hiểu: tìm kiếm/lọc → chọn endpoint (method + path + mô tả) → xem request → chủ động gửi → xem response/status. Tìm kiếm và lọc không được lẫn với nút gửi request.
- **PC:** giữ danh mục endpoint/filter ở rail gọn bên trái; vùng chi tiết bên phải. Khi đủ chỗ, Request và Response nằm cạnh nhau; path/method và status luôn nhìn thấy.
- **Laptop:** thu gọn rail/filter để ưu tiên catalog và chi tiết đang chọn; Request/Response được xếp cạnh nhau chỉ khi còn đủ độ rộng, nếu không thì xếp dọc.
- **Phone:** tìm kiếm/filter ở đầu trang, catalog thành danh sách một cột; khi chọn endpoint, hiển thị chi tiết theo thứ tự Request rồi Response. Code/JSON chỉ cuộn trong vùng riêng; nút Send và trạng thái response luôn dễ tìm.
- Không tự gửi request khi tải trang hoặc đổi endpoint. Khi rà UI, chỉ dùng API đọc an toàn hoặc dữ liệu giả lập; không gửi request có thể tạo/xóa/sửa dữ liệu production.
- Chỉ đổi cách trình bày. Giữ nguyên `API_DEFS`, method, path, headers, payload, cách gọi và response parsing; không sửa API/server để khớp UI.

### 4. Responsive và accessibility

Phải hoàn thiện và kiểm tra một giao diện responsive thống nhất trên đủ ba thiết bị mục tiêu; không tạo ba phiên bản UI tách rời:

- **Laptop:** 1366×768 (bổ sung 1440×900 nếu có thể).
- **PC / màn hình lớn:** 1920×1080 (kiểm tra thêm 1440px để tránh vùng nội dung quá rộng).
- **Phone:** 390×844; kiểm tra thêm 360px cho điện thoại màn nhỏ.
- **Điểm chuyển tiếp tablet:** 1024×768 và 768×1024 để bắt lỗi khi đổi từ desktop sang mobile.

Ở mỗi khung nhìn, kiểm tra ít nhất trang Tổng quan, sidebar/header, một trang bảng dữ liệu, một form cấu hình và modal. Sau đó lướt toàn bộ page để phát hiện tràn/cắt nội dung riêng từng trang:

#### Logic sắp xếp bố cục theo thiết bị

Giữ cùng một thứ tự nội dung và cùng một bộ component; thay đổi số cột, độ rộng và cách mở điều khiển theo không gian. Không chỉ scale nhỏ toàn bộ desktop UI xuống phone.

- **Thứ tự chung trên mọi page:** tiêu đề + mô tả ngắn → trạng thái/phạm vi hiện tại → hành động chính → bộ lọc/điều khiển → vùng dữ liệu hoặc form → thông tin phụ. Đưa thao tác nguy hiểm ra khỏi nhóm hành động chính.
- **PC 1920×1080:** sidebar đầy đủ; vùng nội dung căn giữa và có max-width để không kéo bảng/card quá xa. Dùng lưới 3–4 cột cho KPI khi có đủ dữ liệu; chia 2 cột cho các panel độc lập như trạng thái và lối tắt; form dài vẫn nhóm theo ngữ nghĩa.
- **Laptop 1366×768:** giữ sidebar nếu đủ chỗ, giảm padding/gap hợp lý và ưu tiên nội dung chính. KPI thường 2–4 cột tùy độ rộng thực; panel phụ xuống dưới khi hai cột làm nội dung chật. Giữ các hành động đầu trang trong tầm nhìn, tránh header/toolbar chiếm quá nhiều chiều cao.
- **Phone 390×844:** sidebar thành drawer; header gọn; nội dung xếp một cột theo thứ tự ưu tiên. KPI tối đa 2 cột nếu nhãn và số vẫn đọc rõ, nếu không thì một cột. Form xếp dọc, nút chính đủ rộng/dễ chạm; bộ lọc chuyển thành hàng cuộn hoặc vùng mở bộ lọc; bảng rộng cuộn ngang trong container riêng. Modal thành khung gần toàn màn hình/bottom sheet có vùng cuộn, không cắt nút xác nhận.
- **Account, Server Log, API Reference:** ưu tiên giữ ngữ cảnh tên bản ghi/endpoint và thao tác liên quan khi cuộn; toolbar và filter không được đẩy vùng dữ liệu khỏi màn hình. Không bỏ cột/chức năng trên phone; chỉ được đổi cách trình bày nếu vẫn truy cập được đầy đủ.
- **Mọi kích thước:** dùng CSS Grid/Flex với min-width/minmax hợp lý; nội dung dài wrap hoặc cuộn tại đúng container. Không tạo khoảng trắng lớn, cột quá hẹp, card lồng card, hoặc buộc người dùng cuộn ngang cả trang.

- Không tràn ngang ngoài vùng bảng có chủ đích; không cắt nút, tiêu đề, badge, form hoặc menu.
- Sidebar có cách mở/đóng rõ trên điện thoại; bảng rộng được cuộn trong vùng riêng.
- Nút cảm ứng đủ lớn, form có label, icon-only button có accessible name, trạng thái focus nhìn thấy được.
- Nội dung tiếng Việt đầy đủ dấu; hỗ trợ keyboard và `prefers-reduced-motion`.

### 5. Kiểm tra trước khi kết thúc

- Mở mọi page ở desktop/tablet/mobile; kiểm tra ảnh chụp hoặc preview và sửa các lỗi nhìn thấy được.
- Kiểm tra Console và luồng UI không phá request hiện có. Chỉ dùng endpoint đọc hoặc dữ liệu giả lập an toàn; không gọi thao tác tạo/xóa/sửa dữ liệu production để thử giao diện.
- Kiểm tra route gốc, route con trực tiếp/F5, dark/light mode nếu có, modal, filter, table scroll, loading/empty/error state.
- Đối chiếu diff để chắc chắn thay đổi chỉ nằm trong UI/tài liệu; ghi rõ nếu không thể kiểm tra một trạng thái vì thiếu dữ liệu hoặc quyền.
- Không chạy migration, không cài dependency, không restart PM2 hoặc deploy production nếu chưa được yêu cầu riêng.

## Đầu ra bắt buộc

1. Hoàn thiện toàn bộ UI trong phạm vi, không chỉ đề xuất hoặc mockup.
2. Hoàn thiện logo/wordmark cùng các biến thể cần dùng; loại bỏ mọi logo cũ hoặc brand label lệch nhau trong UI.
3. Cập nhật `UI-DESIGN-SYSTEM/CHANGELOG.md` với page/component/logo asset đã thay đổi.
4. Báo cáo ma trận các page đã xử lý, các breakpoint đã xem, logo variants đã tạo, vấn đề còn lại và cách xác nhận API/backend không đổi.
5. Tạo commit trên nhánh làm việc với thông điệp `ui: standardize all admin pages` (hoặc mô tả chính xác hơn nếu nhiều đợt).
6. Không merge vào `main`, không deploy production nếu chưa được yêu cầu.

## Ghi chú runtime

`sever-config.js` đọc `admin.html` vào bộ nhớ khi khởi động và tạo response cache. Sau khi thay UI, môi trường dev cần reload tiến trình để xem đúng file mới. Việc restart PM2 trên server production là bước deploy riêng, chỉ thực hiện khi được yêu cầu.
