# -*- coding: utf-8 -*-
import sys, os, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace", line_buffering=True)
sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace", line_buffering=True)

import json, time, tempfile
from datetime import datetime, timedelta, timezone
from logging import getLogger, CRITICAL

getLogger("httpx").setLevel(CRITICAL)
getLogger("telegram").setLevel(CRITICAL)

# ── TOKEN ─────────────────────────────────────────────────────────────────────
TOKEN_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "token_chitieu.txt")
TOKEN = open(TOKEN_PATH).read().strip()

# ── DATA ──────────────────────────────────────────────────────────────────────
DATA_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data.json")

def load_data():
    if os.path.exists(DATA_PATH):
        with open(DATA_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    return {}

def save_data(data):
    tmp = DATA_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, DATA_PATH)

# ── PARSE TIỀN ────────────────────────────────────────────────────────────────
def parse_money(text):
    text = text.strip().lower().replace(",", "").replace(".", "")
    if "tr" in text:
        parts = text.split("tr")
        left = int(parts[0]) if parts[0] else 0
        right = parts[1] if len(parts) > 1 else ""
        if right:
            if len(right) == 1:
                right_val = int(right) * 100000
            elif len(right) == 2:
                right_val = int(right) * 10000
            elif len(right) == 3:
                right_val = int(right) * 1000
            else:
                right_val = int(right)
        else:
            right_val = 0
        return left * 1000000 + right_val
    elif text.endswith("k"):
        return int(text[:-1]) * 1000
    else:
        return int(text)

def fmt_money(amount):
    return "{:,.0f}".format(amount).replace(",", ".")

# ── STATE ─────────────────────────────────────────────────────────────────────
user_states = {}

def get_state(uid):
    uid = str(uid)
    if uid not in user_states:
        user_states[uid] = {"mode": None, "last_batch": [], "delete_target": None}
    return user_states[uid]

# ── TELEGRAM (v20+) ──────────────────────────────────────────────────────────
from telegram import Update, ReplyKeyboardMarkup, KeyboardButton
from telegram.ext import Application, CommandHandler, MessageHandler, filters, ContextTypes

MAIN_KEYBOARD = ReplyKeyboardMarkup(
    [
        [KeyboardButton("📊 Dashboard"), KeyboardButton("💰 Nhập chi tiêu")],
        [KeyboardButton("↩️ Hoàn tác"), KeyboardButton("🗑️ Xoá")],
        [KeyboardButton("📥 Excel"), KeyboardButton("📆 Tháng này")],
    ],
    resize_keyboard=True
)

VN_TZ = timezone(timedelta(hours=7))

def now_vn():
    return datetime.now(VN_TZ)

# ── DASHBOARD ─────────────────────────────────────────────────────────────────
def build_dashboard(uid, user_name):
    data = load_data()
    entries = data.get(str(uid), [])
    now = now_vn()
    today_str = now.strftime("%Y-%m-%d")
    month_str = now.strftime("%Y-%m")
    year_str = now.strftime("%Y")

    today_total = sum(e["amount"] for e in entries if e["date"] == today_str)
    month_total = sum(e["amount"] for e in entries if e["date"].startswith(month_str))
    year_total = sum(e["amount"] for e in entries if e["date"].startswith(year_str))

    recent = sorted(entries, key=lambda e: e.get("ts", 0), reverse=True)[:15]
    recent_lines = []
    for e in recent:
        t = e.get("time", "??:??")[:5]
        amt = fmt_money(e["amount"])
        note = e.get("note", "")
        recent_lines.append(f"{t} | {amt} | {note}")

    time_str = now.strftime("%H:%M %d/%m/%Y")

    text = f"""📊 QUẢN LÝ CHI TIÊU

👤 {user_name}
🆔 {uid}
⏰ {time_str}
────────────
💸 Hôm nay: {fmt_money(today_total)}đ
📅 Tháng:   {fmt_money(month_total)}đ
📆 Năm:     {fmt_money(year_total)}đ
────────────
📌 15 Chi tiêu gần nhất:"""

    if recent_lines:
        text += "\n" + "\n".join(recent_lines)
    else:
        text += "\n(chưa có)"

    return text

# ── HANDLERS ──────────────────────────────────────────────────────────────────
async def cmd_start(update: Update, context: ContextTypes.DEFAULT_TYPE):
    uid = update.effective_user.id
    name = update.effective_user.first_name or "User"
    state = get_state(uid)
    state["mode"] = None
    await update.message.reply_text(build_dashboard(uid, name), reply_markup=MAIN_KEYBOARD)

async def handle_message(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not update.message or not update.message.text:
        return
    uid = update.effective_user.id
    name = update.effective_user.first_name or "User"
    text = update.message.text.strip()
    state = get_state(uid)

    print("USER:", uid, text)

    # ── BUTTONS ───────────────────────────────────────────────────────────────
    if text == "📊 Dashboard":
        state["mode"] = None
        await update.message.reply_text(build_dashboard(uid, name), reply_markup=MAIN_KEYBOARD)
        return

    if text == "💰 Nhập chi tiêu":
        state["mode"] = "add"
        await update.message.reply_text(
            "💰 Đang đợi nhập số tiền đã chi\n"
            "Mỗi lần 1 dòng, có thể nhập nhiều dòng 1 lần...\n\n"
            "Ví dụ:\n50k cafe\n1tr5 ăn\n2tr25 mua sắm",
            reply_markup=MAIN_KEYBOARD
        )
        return

    if text == "↩️ Hoàn tác":
        state["mode"] = None
        last = state.get("last_batch", [])
        if not last:
            await update.message.reply_text("❌ Không có gì để hoàn tác", reply_markup=MAIN_KEYBOARD)
            return
        data = load_data()
        user_data = data.get(str(uid), [])
        ts_set = set(e["ts"] for e in last)
        data[str(uid)] = [e for e in user_data if e["ts"] not in ts_set]
        save_data(data)
        state["last_batch"] = []
        await update.message.reply_text(f"↩️ Đã hoàn tác {len(last)} khoản", reply_markup=MAIN_KEYBOARD)
        return

    if text == "🗑️ Xoá":
        state["mode"] = None
        data = load_data()
        user_data = data.get(str(uid), [])
        if not user_data:
            await update.message.reply_text("❌ Không có dữ liệu để xoá", reply_markup=MAIN_KEYBOARD)
            return
        state["mode"] = "delete_confirm"
        total = fmt_money(sum(e["amount"] for e in user_data))
        await update.message.reply_text(
            f"🗑️ Xoá TẤT CẢ dữ liệu chi tiêu?\n"
            f"Tổng: {total}đ ({len(user_data)} khoản)\n\n"
            f"Gửi ✅ để xác nhận, ❌ để huỷ",
            reply_markup=ReplyKeyboardMarkup(
                [[KeyboardButton("✅ Xác nhận xoá"), KeyboardButton("❌ Huỷ")]],
                resize_keyboard=True
            )
        )
        return

    if text == "📥 Excel":
        state["mode"] = None
        await export_excel(update, uid)
        return

    if text == "📆 Tháng này":
        state["mode"] = None
        await show_month(update, uid, name)
        return

    # ── CONFIRM STATE ─────────────────────────────────────────────────────────
    if state["mode"] == "delete_confirm":
        if text == "✅ Xác nhận xoá":
            data = load_data()
            data[str(uid)] = []
            save_data(data)
            state["mode"] = None
            state["last_batch"] = []
            await update.message.reply_text("✅ Đã xoá tất cả dữ liệu", reply_markup=MAIN_KEYBOARD)
        else:
            state["mode"] = None
            await update.message.reply_text("❌ Đã huỷ", reply_markup=MAIN_KEYBOARD)
        return

    # ── ADD MODE ──────────────────────────────────────────────────────────────
    if state["mode"] == "add":
        lines = text.split("\n")
        added = []
        errors = []
        now = now_vn()

        for line in lines:
            line = line.strip()
            if not line:
                continue
            parts = line.split(None, 1)
            if not parts:
                continue
            try:
                amount = parse_money(parts[0])
                if amount <= 0:
                    raise ValueError
            except (ValueError, IndexError):
                errors.append(line)
                continue

            note = parts[1] if len(parts) > 1 else ""
            entry = {
                "amount": amount,
                "note": note,
                "time": now.strftime("%H:%M:%S"),
                "date": now.strftime("%Y-%m-%d"),
                "display": now.strftime("%d/%m/%Y"),
                "ts": time.time()
            }
            added.append(entry)
            time.sleep(0.01)

        if added:
            data = load_data()
            if str(uid) not in data:
                data[str(uid)] = []
            data[str(uid)].extend(added)
            save_data(data)
            state["last_batch"] = added

            result = "✅ Đã lưu:\n"
            for e in added:
                result += f"  {fmt_money(e['amount'])}đ — {e['note']}\n"
            if errors:
                result += f"\n❌ Lỗi {len(errors)} dòng: " + ", ".join(errors)

            today_str = now.strftime("%Y-%m-%d")
            all_entries = data[str(uid)]
            today_total = sum(e["amount"] for e in all_entries if e["date"] == today_str)
            result += f"\n\n💸 Tổng hôm nay: {fmt_money(today_total)}đ"

            await update.message.reply_text(result, reply_markup=MAIN_KEYBOARD)
        elif errors:
            await update.message.reply_text(
                "❌ Không hiểu:\n" + "\n".join(errors) + "\n\nVí dụ: 50k cafe",
                reply_markup=MAIN_KEYBOARD
            )
        return

    # ── DEFAULT ───────────────────────────────────────────────────────────────
    await update.message.reply_text(
        "Bấm 💰 Nhập chi tiêu để nhập chi tiêu\nHoặc 📊 Dashboard để xem tổng quan",
        reply_markup=MAIN_KEYBOARD
    )

# ── EXCEL EXPORT ──────────────────────────────────────────────────────────────
async def export_excel(update, uid):
    data = load_data()
    entries = data.get(str(uid), [])
    if not entries:
        await update.message.reply_text("❌ Chưa có dữ liệu", reply_markup=MAIN_KEYBOARD)
        return

    entries_sorted = sorted(entries, key=lambda e: e.get("ts", 0))

    try:
        from openpyxl import Workbook
        from openpyxl.styles import Font, PatternFill

        wb = Workbook()
        ws = wb.active
        ws.title = "Chi tiêu"

        headers = ["Giờ", "Ngày", "Số tiền", "Số tiền (đẹp)", "Ghi chú"]
        for col, h in enumerate(headers, 1):
            cell = ws.cell(row=1, column=col, value=h)
            cell.font = Font(bold=True)

        for i, e in enumerate(entries_sorted, 2):
            ws.cell(row=i, column=1, value=e.get("time", ""))
            ws.cell(row=i, column=2, value=e.get("display", ""))
            ws.cell(row=i, column=3, value=e["amount"])
            ws.cell(row=i, column=4, value=fmt_money(e["amount"]) + "đ")
            ws.cell(row=i, column=5, value=e.get("note", ""))

        total_row = len(entries_sorted) + 2
        total = sum(e["amount"] for e in entries_sorted)
        ws.cell(row=total_row, column=3, value=total)
        ws.cell(row=total_row, column=4, value=f"TỔNG: {fmt_money(total)}đ")
        for col in range(1, 6):
            cell = ws.cell(row=total_row, column=col)
            cell.font = Font(bold=True)
            cell.fill = PatternFill(start_color="FFFFCC", end_color="FFFFCC", fill_type="solid")

        for col in ws.columns:
            max_len = max(len(str(cell.value or "")) for cell in col) + 2
            ws.column_dimensions[col[0].column_letter].width = max_len

        filepath = os.path.join(tempfile.gettempdir(), f"chitieu_{uid}.xlsx")
        wb.save(filepath)
        await update.message.reply_document(
            document=open(filepath, "rb"),
            filename=f"chitieu_{uid}.xlsx",
            caption="📥 File chi tiêu của bạn"
        )

    except ImportError:
        import csv
        filepath = os.path.join(tempfile.gettempdir(), f"chitieu_{uid}.csv")
        with open(filepath, "w", encoding="utf-8-sig", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(["Giờ", "Ngày", "Số tiền", "Số tiền (đẹp)", "Ghi chú"])
            for e in entries_sorted:
                writer.writerow([e.get("time",""), e.get("display",""), e["amount"], fmt_money(e["amount"])+"đ", e.get("note","")])
            writer.writerow(["", "", sum(e["amount"] for e in entries_sorted), f"TỔNG: {fmt_money(sum(e['amount'] for e in entries_sorted))}đ", ""])
        await update.message.reply_document(
            document=open(filepath, "rb"),
            filename=f"chitieu_{uid}.csv",
            caption="📥 File chi tiêu (CSV)"
        )

# ── THÁNG NÀY ────────────────────────────────────────────────────────────────
async def show_month(update, uid, name):
    data = load_data()
    entries = data.get(str(uid), [])
    now = now_vn()
    month_str = now.strftime("%Y-%m")
    month_entries = [e for e in entries if e["date"].startswith(month_str)]
    month_entries.sort(key=lambda e: e.get("ts", 0), reverse=True)

    total = sum(e["amount"] for e in month_entries)

    text = f"📆 CHI TIÊU THÁNG {now.strftime('%m/%Y')}\n"
    text += f"────────────\n"
    text += f"💸 Tổng: {fmt_money(total)}đ ({len(month_entries)} khoản)\n"
    text += f"────────────\n"

    days = {}
    for e in month_entries:
        d = e.get("display", e["date"])
        if d not in days:
            days[d] = []
        days[d].append(e)

    for day, items in days.items():
        day_total = sum(e["amount"] for e in items)
        text += f"\n📅 {day} — {fmt_money(day_total)}đ\n"
        for e in items:
            t = e.get("time", "??:??")[:5]
            text += f"  {t} | {fmt_money(e['amount'])} | {e.get('note','')}\n"

    if not month_entries:
        text += "\n(chưa có chi tiêu tháng này)"

    await update.message.reply_text(text, reply_markup=MAIN_KEYBOARD)

# ── MAIN ──────────────────────────────────────────────────────────────────────
async def error_handler(update, context):
    print("ERROR:", context.error)

def main():
    import asyncio
    import sys
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

    app = Application.builder().token(TOKEN).build()

    app.add_handler(CommandHandler("start", cmd_start))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, handle_message))
    app.add_error_handler(error_handler)

    print("Bot running...", flush=True)
    app.run_polling(drop_pending_updates=True)

if __name__ == "__main__":
    main()
