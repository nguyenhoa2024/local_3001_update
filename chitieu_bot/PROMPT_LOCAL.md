# Telegram Bot Quản Lý Chi Tiêu — Local Server

Build Telegram bot quản lý chi tiêu bằng Python (`python-telegram-bot` v22+), chạy trên **server local Windows** qua **pm2**.

---

## ⚠️ QUY TẮC THAY ĐỔI CODE (ĐỌC TRƯỚC TIÊN)

**KHÔNG sửa code đang chạy trên server, CHỈ ADD thêm.**

Khi `bot.py` đã deploy + pm2 đang `online`:

- ✅ Thêm tính năng mới (function mới, button mới, command mới)
- ✅ Fix lỗi cụ thể được báo (chỉ touch chỗ lỗi)
- ✅ Sửa file spec/prompt (`PROMPT_LOCAL.md`)
- ❌ Refactor / clean up logic cũ
- ❌ Đổi tên biến / di chuyển function
- ❌ "Tối ưu" code đang chạy ngon
- ❌ Thay format dữ liệu trong `data.json` (sẽ phá tương thích)

Lý do: state working hiện tại đã được test thực tế, mọi thay đổi không cần thiết = risk tạo regression. Khi không chắc chắn 1 sửa đổi có an toàn không → **hỏi trước, đừng tự ý**.

---

## 🎯 Mục tiêu

- Bot chạy ổn định 100% trên server local (Windows)
- Auto restart khi crash (qua `pm2`)
- Không lỗi UTF-8
- Không Conflict
- UI emoji đẹp
- Build trên VSCode, restart pm2 chạy luôn

---

## 📁 Cấu trúc thư mục

```
c:\NODEJS\WEB-CONFIG\chitieu_bot\
├── bot.py
├── token_chitieu.txt   # token từ BotFather
├── data.json           # tạo tự động khi user lưu khoản đầu tiên
└── PROMPT_LOCAL.md     # file spec này
```

---

## 🚨 Token (bắt buộc)

```python
TOKEN_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "token_chitieu.txt")
TOKEN = open(TOKEN_PATH).read().strip()
```

- KHÔNG hardcode trong source
- Token hiện tại: bot `@chitieuhoa_bot`

---

## 🚀 Deploy bằng pm2 (Windows)

### Start:
```bash
pm2 start "C:\Users\PCs\AppData\Local\Programs\Python\Python313\python.exe" --name chitieu-bot -- -u "c:/NODEJS/WEB-CONFIG/chitieu_bot/bot.py"
```

### Lệnh thường dùng:
```bash
# Xem log live
pm2 logs chitieu-bot

# Restart sau khi sửa code
pm2 restart chitieu-bot

# Stop
pm2 stop chitieu-bot

# Save process list (auto-restart khi reboot)
pm2 save
```

---

## 🚫 Fix Conflict

- Khi start dùng `drop_pending_updates=True`
- pm2 đảm bảo CHỈ 1 instance chạy
- Nếu lỗi "Conflict" → có instance khác (máy khác) đang dùng cùng token → tắt bên kia trước

---

## 💻 Tech Stack

- Python 3.13 (path: `C:\Users\PCs\AppData\Local\Programs\Python\Python313\python.exe`)
- `python-telegram-bot` v22.7 (async, v20+ API)
- `openpyxl` (xuất Excel)
- pm2 (process manager)

---

## 🔥 UTF-8 trên Windows

Bắt buộc đầu file:
```python
import sys, os, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace", line_buffering=True)
sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace", line_buffering=True)
```

Và dùng `asyncio.WindowsSelectorEventLoopPolicy()` trong main.

---

## 💰 Parse tiền

| Input | Số tiền |
|-------|---------|
| `50k` | 50.000 |
| `1tr` | 1.000.000 |
| `1tr5` | 1.500.000 |
| `2tr25` | 2.250.000 |

---

## 📊 Dashboard (UI)

```
📊 QUẢN LÝ CHI TIÊU

👤 Tên
🆔 ID
⏰ Giờ + ngày
────────────
💸 Hôm nay: ...
📅 Tháng:   ...
📆 Năm:     ...
────────────
📌 15 Chi tiêu gần nhất:
HH:MM | xxx | note
...
```

---

## 💰 Nhập chi tiêu

- Nhập nhiều dòng, mỗi dòng 1 khoản: `<số tiền> <ghi chú>`
- KHÔNG thoát mode sau khi lưu

**Thông báo khi user click 💰 Nhập chi tiêu:**

```
💰 Đang đợi nhập số tiền đã chi
Mỗi lần 1 dòng, có thể nhập nhiều dòng 1 lần...

Ví dụ:
50k cafe
1tr5 ăn
2tr25 mua sắm
```

---

## ↩️ Hoàn tác

- Undo cả batch vừa nhập

---

## 🗑️ Xoá

- Có confirm: ✅ Xác nhận xoá / ❌ Huỷ

---

## 📥 Excel

- Xuất `.xlsx` (openpyxl); thiếu → fallback `.csv`
- File tạm lưu vào temp dir
- Cột: Giờ, Ngày, Số tiền, Số tiền (đẹp), Ghi chú
- Hàng cuối: TỔNG ĐÃ CHI — bold + nền vàng nhạt
- Sort theo thời gian tăng dần (cũ → mới)

---

## 👤 Multi user

- Mỗi `user_id` lưu riêng
- Không trộn dữ liệu

---

## 📁 Data

```
c:\NODEJS\WEB-CONFIG\chitieu_bot\data.json
```

Format:
```json
{
  "<user_id>": [
    { "amount": 50000, "note": "cafe", "time": "08:30:00", "date": "2026-05-03", "display": "03/05/2026", "ts": 1714694400.0 }
  ]
}
```

---

## 🧠 Handle logic — thứ tự xử lý

1. **Button / command** (ưu tiên)
2. **Confirm state**
3. **Add mode**

---

## 🐛 Troubleshooting

| Lỗi | Nguyên nhân | Fix |
|-----|-------------|-----|
| `Conflict: terminated by other getUpdates` | có instance khác đang chạy | tắt instance kia; check máy khác cùng token |
| `charmap codec can't encode` | stdout không UTF-8 | đã fix bằng `io.TextIOWrapper` đầu file |
| Bot không nhận message | conflict hoặc network | `pm2 restart chitieu-bot` |
| `ModuleNotFoundError` | thiếu lib | `python -m pip install python-telegram-bot openpyxl` |

---

## 🎯 Kết quả mong đợi

- `pm2 list` → `chitieu-bot` status `online`
- `pm2 logs chitieu-bot` → thấy `Bot running...` + `USER: xxx`
- Telegram chat: `/start` → keyboard 6 nút emoji
- Bot crash → pm2 tự restart
- Không Conflict (chỉ 1 instance qua pm2)
