# UI/UX DESIGN SYSTEM — ANIMATION & EFFECTS

## 1. MỤC TIÊU

Animation là một phần của UI Design System nhưng **KHÔNG tự động áp dụng cho mọi component**.

Mặc định Button / Card / Device / Menu ở trạng thái bình thường chỉ có interaction nhẹ.

**User chỉ định element nào → chỉ element đó được áp dụng animation.** Không tự mở rộng scope.

---

## 2. EFFECT TYPES

### A. Animated Gradient Border / Border Beam

Ánh sáng/gradient **chạy quanh border**.

Tên chuẩn:
- Animated Border
- Border Beam
- Animated Gradient Border
- Moving Border
- Active Glow

Khi user nói:
- "Cho nút này chạy viền"
- "Cho nút Remote chạy màu viền"
- "Cho viền màu chạy quanh nút"
- "Viền chạy quanh card"
- "Border beam"

→ hiểu là **Animated Gradient Border + Active Glow**, áp dụng đúng target được chỉ định.

### B. Neon Pulse / Pulsing Glow

Viền/glow **sáng lên → giảm xuống → sáng lên**, tạo hiệu ứng nhấp nháy theo nhịp.

Tên chuẩn:
- Neon Pulse
- Pulsing Glow

Dùng cho Live / Online / Alert / Important Notification hoặc element cụ thể mà user chỉ định.

Khi user nói:
- "Cho nó nhấp nháy"
- "Cho viền neon nhấp nháy"
- "Cho card này pulse"
- "Pulsing glow"

→ hiểu là **Neon Pulse / Pulsing Glow**, áp dụng đúng target.

### C. Static Glow

Glow cố định, không animation.

### D. Blink

Opacity/brightness thay đổi rõ rệt theo chu kỳ. Chỉ dùng khi user thực sự yêu cầu "blink" hoặc nhấp nháy mạnh.

Không dùng Blink mặc định cho UI thương mại.

---

## 3. COLOR IS SEPARATE FROM ANIMATION

**Màu KHÔNG được khóa cứng trong Animation System. User sẽ chọn màu sau.**

Animation chỉ định:
- effect
- movement
- timing
- easing
- intensity
- state

Không tự ý chọn cyan, blue, purple, pink hoặc màu neon khác nếu user chưa chỉ định.

Nếu user chỉ nói:
> "Cho nút Remote chạy viền"

→ thêm animation nhưng **giữ màu/token hiện tại**.

Nếu user nói:
> "Cho nút Remote chạy viền màu tím"

→ dùng màu tím theo token/theme; nếu chưa có token phù hợp thì đề xuất thêm token, không hard-code riêng một page.

Mục tiêu là sau này user có thể đổi màu toàn hệ thống mà không phải sửa animation logic.

---

## 4. BUTTON MOVING BORDER — PRESET MẠNH, NHANH, MƯỢT

Đây là preset dành riêng cho trường hợp user yêu cầu **màu chạy quanh viền của một Button**.

### Visual

- Border animation phải **nhìn rõ và nổi bật**.
- Dải màu/gradient chạy quanh toàn bộ chu vi button.
- Màu chuyển động phải đủ đậm để nhận biết ngay, nhưng không làm mất chữ.
- Active Glow đi cùng border, tập trung sát mép button.
- Glow có thể mạnh hơn preset thông thường vì user đã yêu cầu hiệu ứng viền nổi bật.
- Không dùng flash trắng toàn nút.
- Không làm thay đổi màu/chữ bên trong button ngoài mức glow cần thiết.

### Speed

Mặc định cho **Button Moving Border**:

```text
Duration: 1200ms – 1800ms
Default: 1500ms
Iteration: infinite khi user yêu cầu chạy liên tục
```

Đây là tốc độ **nhanh hơn Animated Border thông thường**, nhưng vẫn phải đọc được hướng chuyển động và không gây giật.

Nếu user nói:
- "chạy nhanh"
- "viền chạy nhanh"
- "màu chạy nhanh"

→ ưu tiên khoảng **1000ms – 1300ms**.

Nếu user không nói tốc độ:
→ dùng mặc định **1500ms**.

### Smoothness

Ưu tiên:

```text
easing: linear
```

Gradient phải chuyển động liên tục, **không dừng ở từng góc**, không giật, không đổi tốc độ đột ngột.

Không dùng `ease-in-out` cho chuyển động chạy vòng liên tục vì có thể tạo cảm giác chậm ở đầu/cuối chu kỳ.

### Border intensity

```text
Border visual intensity: Strong
Glow intensity: Medium → Strong
```

Hiệu ứng phải nổi bật hơn border thông thường.

Tuy nhiên:

- Không che text.
- Không gây chói toàn màn hình.
- Không tạo halo quá rộng.
- Không làm thay đổi layout.

### Recommended implementation

Ưu tiên các kỹ thuật presentation layer như:

```text
pseudo-element
conic-gradient
linear-gradient
mask / masking
background-position
transform
opacity
```

Có thể sử dụng một lớp pseudo-element nằm phía sau button và một lớp background bên trong để tạo border động.

Không thay đổi logic button chỉ để tạo hiệu ứng.

---

## 5. STATE SYSTEM

Interactive component có thể có:

```text
Default
Hover
Focus
Active
Selected
Loading
Disabled
```

Animation phải gắn với state cụ thể.

Ví dụ:

```text
Selected + Animated Border
Selected + Neon Pulse
Hover + Static Glow
```

Không tự suy diễn state nếu user chưa yêu cầu.

---

## 6. SCOPE RULE — CỰC KỲ QUAN TRỌNG

**User chỉ định component nào → chỉ component đó animation.**

Ví dụ:

```text
User:
"Cho nút Remote chạy viền"

Remote → Animated Border
Other buttons → unchanged
```

```text
User:
"Cho nút Remote chạy màu viền đậm, nhanh, mượt"

Remote → Strong Moving Border + Active Glow
Speed → 1200–1500ms
Other buttons → unchanged
```

```text
User:
"Cho card Device đang chọn nhấp nháy"

Selected Device Card → Neon Pulse
Other cards → unchanged
```

```text
User:
"Cho tất cả button chạy viền"

All buttons → Animated Border
```

Không được biến yêu cầu cục bộ thành global animation.

Nếu phạm vi chưa rõ, chỉ áp dụng cho component đang được nói tới, không tự áp dụng toàn project.

---

## 7. VISUAL SPECIFICATION

### Standard Animated Border

```text
Border: 1px–2px
Duration: 2s–4s
Default: 3s
Easing: linear
```

### Button Moving Border — Strong/Fast preset

```text
Border: 1px–2px
Duration: 1.2s–1.8s
Default: 1.5s
Easing: linear
Intensity: strong
Glow: medium–strong
```

### Neon Pulse

```text
Duration: 2s–3s
Default: 2.5s
Easing: ease-in-out
```

### Glow

Glow phải tập trung sát border.

Với Button Moving Border, glow được phép rõ hơn preset thông thường nhưng vẫn phải giữ khả năng đọc text.

---

## 8. INFINITE ANIMATION

Không mặc định cho mọi component.

`infinite` chỉ dùng khi:
- User yêu cầu chạy liên tục.
- Component đang ở trạng thái cần attention.
- Selected/Live/Alert cần feedback liên tục.

Không để hàng chục/hàng trăm component chạy infinite cùng lúc nếu không cần.

---

## 9. HOVER

Hover mặc định chỉ cần:
- border highlight nhẹ
- background thay đổi nhẹ
- shadow nhẹ
- transform rất nhỏ nếu phù hợp

**Không tự bật Animated Border hoặc Neon Pulse khi hover.**

Nếu user yêu cầu "hover chạy viền" thì chỉ áp dụng animation trong trạng thái hover và dừng khi rời hover.

---

## 10. SELECTED

Selected state phải rõ ngay cả khi animation bị tắt.

Animation chỉ là lớp visual feedback bổ sung.

Phải có border/background/indicator tĩnh để xác định selected.

---

## 11. FOCUS

Keyboard focus phải luôn nhìn thấy.

Không để animation che mất focus indicator.

Accessibility có ưu tiên cao hơn animation.

---

## 12. LOADING

Không dùng Animated Border thay cho Loading.

Nếu button đang request:

```text
Button → Loading state
```

phải có spinner/loading indicator phù hợp.

Nếu user đồng thời yêu cầu border animation khi loading, animation không được che spinner hoặc làm người dùng hiểu nhầm rằng request đã hoàn tất.

---

## 13. DISABLED

Disabled **không chạy animation**.

Không phản hồi hover/active như component bình thường.

---

## 14. NO LAYOUT SHIFT

Animation không được làm thay đổi:
- width
- height
- padding
- margin
- vị trí element

Có thể dùng:
- pseudo-element
- background layer
- mask
- conic-gradient
- linear-gradient
- CSS animation

Tùy stack hiện tại.

---

## 15. PERFORMANCE

Ưu tiên animation bằng:
- transform
- opacity
- pseudo-elements
- background techniques phù hợp

Hạn chế animation layout properties như width/height/top/left/margin/padding.

Dashboard có nhiều Device Card:
- Chỉ animation component được yêu cầu hoặc component đang selected/attention.
- Không animation đồng thời hàng chục/hàng trăm component nếu không cần.
- Không gây lag trên mobile.

Button Moving Border phải ưu tiên cảm giác **smooth 60fps** khi stack/browser cho phép.

---

## 16. REDUCED MOTION

Phải hỗ trợ:

```text
prefers-reduced-motion: reduce
```

Khi bật:
- Tắt hoặc giảm animation.
- Giữ border/glow tĩnh nếu cần.
- Giữ Selected/Focus/Alert information.

---

## 17. COMMAND LANGUAGE MAPPING

AI phải hiểu:

```text
"Cho nút này chạy viền"
"Cho nút Remote chạy màu viền"
"Viền chạy quanh nút"
"Animated border"
"Border beam"
```

→ Animated Gradient Border + Active Glow.

```text
"Cho nút này chạy màu viền đậm"
"Cho viền chạy đậm"
"Cho nút này chạy viền nhanh mượt"
"Màu chạy quanh viền nhanh"
```

→ **Button Moving Border — Strong/Fast preset**:
- strong border visibility
- medium/strong glow
- default 1500ms
- linear
- smooth continuous motion
- scope đúng target

```text
"Cho nút này nhấp nháy"
"Cho viền neon nhấp nháy"
"Cho card này pulse"
"Pulsing glow"
```

→ Neon Pulse / Pulsing Glow.

```text
"Cho tất cả button chạy viền"
```

→ mới được phép áp dụng global.

---

## 18. MOTION TOKENS

```text
motion.duration.fast     = 150ms
motion.duration.normal   = 250ms
motion.duration.slow     = 400ms
motion.duration.border   = 3000ms
motion.duration.pulse    = 2500ms

motion.duration.button-border = 1500ms
motion.duration.button-border-fast = 1200ms

motion.easing.standard   = ease
motion.easing.linear     = linear
motion.easing.pulse      = ease-in-out
```

Không hard-code duration tùy tiện nếu token đã đáp ứng.

---

## 19. NO LOGIC CHANGES

Animation chỉ là presentation change.

Không được thay đổi:
- API
- event logic
- request/response
- backend
- database
- business logic
- authentication
- WebSocket
- port
- data flow

Nếu animation có thể thực hiện bằng CSS/presentation layer, ưu tiên cách đó.

---

## 20. ACCEPTANCE CHECKLIST

```text
[ ] Đúng component được chỉ định
[ ] Đúng effect type
[ ] Đúng state
[ ] Không animation ngoài scope
[ ] Không tự chọn màu nếu user chưa chọn
[ ] Border đủ đậm nếu user yêu cầu strong
[ ] Tốc độ đúng preset
[ ] Chuyển động liên tục, nhanh, mượt
[ ] Không làm đổi kích thước
[ ] Không layout shift
[ ] Không phá hover/focus
[ ] Selected vẫn rõ khi animation tắt
[ ] Reduced motion được hỗ trợ
[ ] Không gây lag
[ ] Không sửa API/backend/logic
[ ] Responsive đúng
```
