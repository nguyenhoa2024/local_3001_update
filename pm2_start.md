# 🚀 PM2 — Lệnh chạy thủ công (sever-config)

> App chính: **sever-config** (port 3001) · Name gen: process con tự spawn (port 9124)
> Thư mục: `C:\NODEJS\WEB-CONFIG`

---

## ⭐ Hay dùng nhất

```bash
# Restart sau khi sửa code (BẮT BUỘC — admin.html cache trong RAM)
pm2 restart sever-config

# Xem trạng thái tất cả app
pm2 list

# Xem log realtime (Ctrl+C để thoát)
pm2 logs sever-config

# Xem log lỗi 40 dòng gần nhất (không stream)
pm2 logs sever-config --lines 40 --nostream --err
```

> ⚠️ Sau `pm2 restart`, nhớ **Ctrl+Shift+R** trên trình duyệt để nạp admin.html mới.

---

## ▶️ Start / Stop / Restart

```bash
pm2 restart sever-config      # khởi động lại
pm2 stop sever-config         # dừng (không xoá khỏi list)
pm2 start sever-config        # chạy lại sau khi stop
pm2 reload sever-config       # reload mượt (0 downtime)
pm2 delete sever-config       # xoá khỏi PM2 (cần start lại bằng file)

# Start lần đầu từ file (nếu chưa có trong list)
pm2 start sever-config.js --name sever-config
```

---

## 📋 Log & Theo dõi

```bash
pm2 logs sever-config                          # log realtime
pm2 logs sever-config --lines 100 --nostream   # 100 dòng gần nhất
pm2 logs sever-config --err                    # chỉ log lỗi
pm2 flush sever-config                         # xoá sạch log cũ
pm2 monit                                      # dashboard CPU/RAM realtime
pm2 show sever-config                          # chi tiết 1 app (uptime, restart, path…)
```

---

## 🔍 Kiểm tra nhanh (khi nghi lỗi)

```bash
# Check cú pháp TRƯỚC khi restart (tránh crash)
node --check sever-config.js

# Xem có process trùng chiếm port 3001 không (pitfall hay gặp)
netstat -ano | findstr :3001

# Test server còn sống
curl http://127.0.0.1:3001/api/server-log/stats
```

---

## 💾 Lưu / Khôi phục cấu hình PM2

```bash
pm2 save                 # lưu danh sách app hiện tại (tự chạy lại khi reboot)
pm2 resurrect            # khôi phục danh sách đã save
pm2 startup              # cài PM2 tự chạy khi khởi động Windows
```

---

## 🛠 Bảo trì

```bash
pm2 update               # đồng bộ daemon PM2 (khi báo "in-memory out-of-date")
pm2 restart all          # restart TẤT CẢ app (cẩn thận — cả shopkey, bot…)
```

---

## ⚡ Quy trình chuẩn sau khi sửa code

```bash
node --check sever-config.js && pm2 restart sever-config && pm2 logs sever-config --lines 10 --nostream
```

Rồi **Ctrl+Shift+R** trên trình duyệt.
