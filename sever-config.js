/**
 * Server Config Manager
 * Pure Node.js http — zero dependencies
 * Works on Windows / Linux / macOS
 *
 * Access via Cloudflare Tunnel (no NAT, auto HTTPS)
 * Admin UI : /admin_nguyenhoa
 * No login required — URL path is the only gate
 */

'use strict';

const http  = require('http');
const https = require('https');
const fs    = require('fs');
const path  = require('path');
const os    = require('os');
const zlib  = require('zlib');
const { spawn } = require('child_process');
const net   = require('net');
const portRegistry = require('./runtime-ports');
// ── Server Log (inline — gộp từ server-log.js, giữ nguyên API) ───────────────
const serverLog = (function () {
  'use strict';
  const MAX_LOGS = 5000;
  const logs = [];
  const stats = { live: 0, die: 0, spam: 0, other: 0 };
  const ipLastSend = Object.create(null); // 🛡 key là IP client → không cho chạm Object.prototype

  function slNowVN() {
    const d = new Date(Date.now() + 7 * 3600000);
    const pad = n => String(n).padStart(2, '0');
    return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  }
  function slCleanIP(ip) {
    if (!ip) return '0.0.0.0';
    return String(ip).replace(/^::ffff:/, '').trim();
  }
  // 🛡 Chỉ ký tự hợp lệ của IPv4/IPv6. Chặn TỪ GỐC key độc như "__proto__" đi vào map[ip] của
  // getDevices() — từng ghi được Object.prototype.count = NaN cho cả tiến trình.
  const SL_IP_OK = /^[0-9a-fA-F:.]{3,45}$/;
  // Dùng chung chuẩn với getClientIP (khai báo phía dưới, chỉ gọi lúc chạy nên không vướng TDZ)
  function slIsLoopback(req) {
    return isTrustedProxyAddr(req.socket?.remoteAddress);
  }
  // 🛡 X-Forwarded-For / CF-Connecting-IP là header CLIENT tự đặt được. Chỉ tin khi request tới
  // từ proxy nội bộ (cloudflared chạy trên localhost); máy LAN gọi thẳng thì lấy IP socket thật
  // → hết đường giả mạo IP trong log/Telegram và né rate-limit theo IP.
  function slClientIP(req) {
    const direct = slCleanIP(req.socket?.remoteAddress || '0.0.0.0');
    if (slIsLoopback(req)) {
      const cfRaw = req.headers['cf-connecting-ip'];
      if (cfRaw) { const v = slCleanIP(cfRaw); if (SL_IP_OK.test(v)) return v; }
      const xffRaw = req.headers['x-forwarded-for'];
      if (xffRaw) { const v = slCleanIP(String(xffRaw).split(',')[0]); if (SL_IP_OK.test(v)) return v; }
    }
    return SL_IP_OK.test(direct) ? direct : '0.0.0.0';
  }
  const LIVE_KEYWORDS = ['live', 'success', ' ok', 'done', 'thành công', 'thanh cong', 'passed'];
  const DIE_KEYWORDS  = ['die', 'checkpoint', 'fail', 'error', 'lỗi', 'locked', 'disabled', 'banned'];
  const SPAM_KEYWORDS = ['spam', 'rate limit', 'blocked', 'temporarily', 'tạm khóa', 'tam khoa', 'restrict'];
  function detectStatus(content) {
    const lower = content.toLowerCase();
    for (const kw of SPAM_KEYWORDS) if (lower.includes(kw)) return 'SPAM';
    for (const kw of DIE_KEYWORDS)  if (lower.includes(kw)) return 'DIE';
    for (const kw of LIVE_KEYWORDS) if (lower.includes(kw)) return 'LIVE';
    return 'OTHER';
  }
  function statusEmoji(status) {
    if (status === 'LIVE') return '🟢';
    if (status === 'DIE')  return '🔴';
    if (status === 'SPAM') return '🟡';
    return '⚪';
  }
  function addLog(req, device, content) {
    const ip = slClientIP(req);
    // 🛡 content có thể là số/null/object từ client → detectStatus gọi .toLowerCase() ném lỗi.
    const text = String(content == null ? '' : content);
    const status = detectStatus(text);
    const time = slNowVN();
    const entry = {
      time,
      device: String(device || 'unknown').trim(),
      content: text.trim(),
      ip,
      status
    };
    logs.unshift(entry);
    if (logs.length > MAX_LOGS) logs.length = MAX_LOGS;
    if (status === 'LIVE') stats.live++;
    else if (status === 'DIE') stats.die++;
    else if (status === 'SPAM') stats.spam++;
    else stats.other++;
    return entry;
  }
  function canSendTelegram(ip) {
    const now = Date.now();
    const last = ipLastSend[ip] || 0;
    if (now - last < 1000) return false;
    ipLastSend[ip] = now;
    return true;
  }
  function buildTelegramMsg(entry) {
    const emoji = statusEmoji(entry.status);
    return [
      `${emoji} *${entry.status}*`,
      `📱 DEVICE: ${entry.device}`,
      `🌐 IP: ${entry.ip}`,
      `📝 TEXT: ${entry.content}`,
      `🕒 TIME: ${entry.time}`
    ].join('\n');
  }
  function getLogs(opts = {}) {
    let result = logs;
    if (opts.ip) result = result.filter(l => l.ip === opts.ip);
    if (opts.device) result = result.filter(l => l.device.toLowerCase().includes(opts.device.toLowerCase()));
    if (opts.status) result = result.filter(l => l.status === opts.status.toUpperCase());
    const limit = Math.min(parseInt(opts.limit) || 500, MAX_LOGS);
    return result.slice(0, limit);
  }
  function getDevices() {
    // 🛡 PROTOTYPE POLLUTION: map[ip] với ip="__proto__" (client tự khai qua X-Forwarded-For)
    // từng làm `if (!map[ip])` thấy Object.prototype là truthy rồi `map[ip].count++` ghi thẳng
    // Object.prototype.count = NaN cho TOÀN BỘ tiến trình. null-prototype triệt tận gốc.
    const map = Object.create(null);
    for (const l of logs) {
      if (!map[l.ip]) map[l.ip] = { ip: l.ip, device: l.device, count: 0, last: l.time, live: 0, die: 0, spam: 0 };
      map[l.ip].count++;
      if (l.status === 'LIVE') map[l.ip].live++;
      else if (l.status === 'DIE') map[l.ip].die++;
      else if (l.status === 'SPAM') map[l.ip].spam++;
    }
    return Object.values(map).sort((a, b) => b.count - a.count);
  }
  function clearLogs() {
    logs.length = 0;
    stats.live = 0; stats.die = 0; stats.spam = 0; stats.other = 0;
  }
  function getStats() {
    return {
      total: logs.length,
      devices: getDevices().length,
      max: MAX_LOGS,
      live: stats.live,
      die: stats.die,
      spam: stats.spam,
      other: stats.other
    };
  }
  return { addLog, getLogs, getDevices, clearLogs, getStats, canSendTelegram, buildTelegramMsg, detectStatus };
})();
let serverLogTelegramEnabled = false; // Mặc định OFF — mỗi lần update/restart server, Server Log KHÔNG gửi Telegram cho tới khi bật thủ công

// ── IP Banner (inline) — helper (DATA_DIR-dependent phần init đặt sau) ────────
let ipBannerList = [];
function isValidIP(ip) {
  if (!ip || typeof ip !== 'string') return false;
  const m = ip.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  return m.slice(1).every(o => { const n = +o; return n >= 0 && n <= 255; });
}
function ipBannerNowVN() {
  const d = new Date(Date.now() + 7 * 3600000);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

// ── UID Get Cookie (inline) — helper (DATA_DIR-dependent phần init đặt sau) ───
let uidCookieList = [];
function isValidUID(uid) {
  if (!uid || typeof uid !== 'string') return false;
  return /^\d{5,25}$/.test(uid.trim());
}

// ── UID DIE 282 (inline) — helper (DATA_DIR-dependent phần init đặt sau) ──────
let uidDie282List = [];
let uidDie282Config = { autoRemove: false };

// ─── ZIP builder (zero-dep, store mode — không nén, nhanh) ───────────────────
function buildZip(files) {
  // files: [{ name: string, data: Buffer }]
  const entries = [];
  let offset = 0;
  // DOS date/time từ thời gian hiện tại
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  // Local file headers + data
  for (const f of files) {
    const nameB = Buffer.from(f.name, 'utf8');
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);   // local sig
    header.writeUInt16LE(20, 4);           // version needed
    header.writeUInt16LE(0, 6);            // flags
    header.writeUInt16LE(0, 8);            // compression: store
    header.writeUInt16LE(dosTime, 10);     // mod time
    header.writeUInt16LE(dosDate, 12);     // mod date
    const crc = crc32(f.data);
    header.writeUInt32LE(crc, 14);         // crc32
    header.writeUInt32LE(f.data.length, 18); // compressed size
    header.writeUInt32LE(f.data.length, 22); // uncompressed size
    header.writeUInt16LE(nameB.length, 26);  // name length
    header.writeUInt16LE(0, 28);             // extra length
    entries.push({ nameB, data: f.data, crc, offset, header });
    offset += 30 + nameB.length + f.data.length;
  }
  // Central directory
  const cdBufs = [];
  for (const e of entries) {
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);      // central sig
    cd.writeUInt16LE(20, 4);              // version made by
    cd.writeUInt16LE(20, 6);              // version needed
    cd.writeUInt16LE(0, 8);               // flags
    cd.writeUInt16LE(0, 10);              // compression: store
    cd.writeUInt16LE(dosTime, 12);        // mod time
    cd.writeUInt16LE(dosDate, 14);        // mod date
    cd.writeUInt32LE(e.crc, 16);          // crc32
    cd.writeUInt32LE(e.data.length, 20);  // compressed
    cd.writeUInt32LE(e.data.length, 24);  // uncompressed
    cd.writeUInt16LE(e.nameB.length, 28); // name length
    cd.writeUInt16LE(0, 30);              // extra
    cd.writeUInt16LE(0, 32);              // comment
    cd.writeUInt16LE(0, 34);              // disk start
    cd.writeUInt16LE(0, 36);              // internal attr
    cd.writeUInt32LE(0, 38);              // external attr
    cd.writeUInt32LE(e.offset, 42);       // local header offset
    cdBufs.push(cd, e.nameB);
  }
  const cdData = Buffer.concat(cdBufs);
  // End of central directory
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);               // disk
  eocd.writeUInt16LE(0, 6);               // cd disk
  eocd.writeUInt16LE(entries.length, 8);   // entries on disk
  eocd.writeUInt16LE(entries.length, 10);  // total entries
  eocd.writeUInt32LE(cdData.length, 12);   // cd size
  eocd.writeUInt32LE(offset, 16);          // cd offset
  eocd.writeUInt16LE(0, 20);              // comment length
  // Combine all
  const parts = [];
  for (const e of entries) { parts.push(e.header, e.nameB, e.data); }
  parts.push(cdData, eocd);
  return Buffer.concat(parts);
}
// CRC32 table
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c;
}
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// ─── Config ───────────────────────────────────────────────────────────────────
const PORT       = 3001;
const ADMIN_PATH = '/admin_nguyenhoa';
const DATA_DIR   = path.join(__dirname, 'data');
const CFG_FILE   = path.join(DATA_DIR, 'config.json');
const BOT_FILE   = path.join(__dirname, 'bot', 'bot-config.json');
const LUA_DIR    = path.join(__dirname, 'lua');
const LUA_CFG    = path.join(LUA_DIR, 'lua-config.json');
const IMG_DIR    = path.join(__dirname, 'images');
const IMG_CFG    = path.join(IMG_DIR, 'img-config.json');
const ACC_DIR    = path.join(__dirname, 'accounts');
const PROXY_FILE = path.join(DATA_DIR, 'proxy-list.json');
const IP_BANNER_FILE = path.join(DATA_DIR, 'ip-banner.json');
function loadIpBanner() {
  const raw = safeParseOrBackup(IP_BANNER_FILE, []);
  if (Array.isArray(raw)) ipBannerList = raw.filter(x => x && isValidIP(x.ip));
}
function saveIpBanner() { safeAtomicSave(IP_BANNER_FILE, ipBannerList, { refuseEmpty: true }); }

const UID_COOKIE_FILE = path.join(DATA_DIR, 'uid-get-cookie.json');
function loadUidCookie() {
  const raw = safeParseOrBackup(UID_COOKIE_FILE, []);
  if (Array.isArray(raw)) uidCookieList = raw.filter(x => x && isValidUID(String(x.uid)));
}
function saveUidCookie() { safeAtomicSave(UID_COOKIE_FILE, uidCookieList, { refuseEmpty: true }); }

const UID_DIE282_FILE = path.join(DATA_DIR, 'uid-die-282.json');
const UID_DIE282_CFG_FILE = path.join(DATA_DIR, 'uid-die-282-config.json');
function loadUidDie282() {
  const raw = safeParseOrBackup(UID_DIE282_FILE, []);
  if (Array.isArray(raw)) uidDie282List = raw.filter(x => x && isValidUID(String(x.uid)));
  const c = safeParseOrBackup(UID_DIE282_CFG_FILE, null);
  if (c && typeof c === 'object') uidDie282Config = { autoRemove: !!c.autoRemove };
}
function saveUidDie282() { safeAtomicSave(UID_DIE282_FILE, uidDie282List, { refuseEmpty: true }); }
function saveUidDie282Config() { safeAtomicSave(UID_DIE282_CFG_FILE, uidDie282Config); }

// Body limits
const MAX_BODY_DATA  = 300 * 1024 * 1024;      // 300 MB — trần cứng, tránh 1 request làm hết RAM
const MAX_BODY_SMALL =       256 * 1024;       // 256 KB — POST /import
// 🛡 DoS RAM: readBodyRaw() buffer TOÀN BỘ body vào RAM rồi mới parse. Trần 300MB cũ cho phép
// vài request song song là hết RAM tiến trình. Hạ về mức bám thực tế (đo trên đĩa: file lua lớn
// nhất 157KB, ảnh lớn nhất 686KB) — vẫn dư hàng chục lần, không client nào bị ảnh hưởng.
const MAX_BODY_LUA   =  20 * 1024 * 1024;      // 20 MB
const MAX_BODY_IMG   =  64 * 1024 * 1024;      // 64 MB — upload nhiều ảnh 1 lượt vẫn thoải mái
// 🛡 Trần cho /acc/:folder/put multipart — trước đây KHÔNG có trần nào, stream thẳng xuống đĩa
// tới khi đầy ổ C (kéo theo mất data vì mọi safeAtomicSave sẽ ENOSPC). .adbk lớn nhất thực tế
// 178MB → 400MB dư gấp đôi cho request nhiều file.
const MAX_BODY_ACC   = 400 * 1024 * 1024;      // 400 MB

// 🛡 Windows hay EPERM/EBUSY khi renameSync (antivirus/indexer khóa file tạm thời) →
// save bị mất. Retry vài lần (khóa thường nhả sau vài chục ms). Trả true nếu thành công.
// 🛡 Escape đầy đủ cho nội dung nhúng vào HTML/thuộc tính. Bản cũ chỉ khử nháy đơn trong khi
// thuộc tính bọc bằng nháy KÉP → thoát ra được và chèn mã chạy trên mọi máy mở trang.
// 🛡 Chặn CSRF cho route GET có tác dụng phá dữ liệu. Trình duyệt LUÔN gửi Sec-Fetch-*:
//   <img src=...> chéo trang  → dest=image,  site=cross-site  → CHẶN
//   fetch() từ trang admin     → dest=empty,  site=same-origin → cho qua
//   gõ thẳng URL vào trình duyệt → dest=document, site=none     → cho qua
//   điện thoại / script (không gửi Sec-Fetch-*)                 → cho qua như cũ
function csrfBlocked(req, res) {
  const dest = String(req.headers['sec-fetch-dest'] || '').toLowerCase();
  const site = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (!dest && !site) return false;
  if (dest && dest !== 'empty' && dest !== 'document') {
    jsonErr(req, res, 403, 'Lệnh này không được phép gọi từ thẻ nhúng của trang khác');
    return true;
  }
  if (site && site !== 'same-origin' && site !== 'none') {
    jsonErr(req, res, 403, 'Lệnh này không được phép gọi từ nguồn khác');
    return true;
  }
  return false;
}

function escAttr(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// 🛡 Ngủ KHÔNG đốt CPU. Vòng lặp `while (Date.now() < until) {}` cũ vừa chiếm trọn một nhân
// vừa chặn event loop; Atomics.wait cho luồng ngủ thật sự, nhường CPU cho việc khác.
const _sleepBuf = new Int32Array(new SharedArrayBuffer(4));
function sleepSync(ms) {
  try { Atomics.wait(_sleepBuf, 0, 0, ms); }
  catch (_) { const until = Date.now() + ms; while (Date.now() < until) {} } // dự phòng
}
// Lùi dần 5→10→20→40→80ms (xấu nhất 155ms thay vì 200ms). Khoá của antivirus thường nhả sau
// vài ms nên lần thử đầu 5ms đã ăn, thay vì luôn phải chờ đủ 40ms như bản cũ.
const RENAME_WAITS = [5, 10, 20, 40, 80];
function atomicRename(tmp, target) {
  for (let i = 0; i <= RENAME_WAITS.length; i++) {
    try { fs.renameSync(tmp, target); return true; }
    catch (e) {
      if ((e.code === 'EPERM' || e.code === 'EBUSY' || e.code === 'EACCES') && i < RENAME_WAITS.length) {
        sleepSync(RENAME_WAITS[i]);
        continue;
      }
      throw e;
    }
  }
  return false;
}

// Bản BẤT ĐỒNG BỘ — dùng ở route đã là async, không chặn event loop chút nào.
async function atomicRenameAsync(tmp, target) {
  for (let i = 0; i <= RENAME_WAITS.length; i++) {
    try { fs.renameSync(tmp, target); return true; }
    catch (e) {
      if ((e.code === 'EPERM' || e.code === 'EBUSY' || e.code === 'EACCES') && i < RENAME_WAITS.length) {
        await new Promise(r => setTimeout(r, RENAME_WAITS[i]));
        continue;
      }
      throw e;
    }
  }
  return false;
}

// ─── GHI BỀN chống mất điện (2026-11-30) ───
// writeFileSync + rename KHÔNG fsync: NTFS có thể commit rename trước data → mất điện/crash để lại
// file toàn byte 0 (đã xảy ra với trash.json 10/9/2026 → 11.685 thư mục thùng rác mồ côi ~203GB).
// writeDurableSync: ghi tmp + fsync (đo ~1.5ms/345KB). commitWithBak: giữ bản cũ thành <file>.bak
// bằng HARD LINK (không copy, không tốn dung lượng) rồi mới rename tmp → file.
function writeDurableSync(tmp, str) {
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, str); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function commitWithBak(tmp, target) {
  try {
    if (fs.existsSync(target) && fs.statSync(target).size > 2) {
      const bak = target + '.bak';
      try { fs.unlinkSync(bak); } catch (_) {}
      try { fs.linkSync(target, bak); } catch (_) { try { fs.copyFileSync(target, bak); } catch (_) {} }
    }
  } catch (_) {}
  return atomicRename(tmp, target);
}
// File chính hỏng → thử <file>.bak. Parse được → chép đè lại file chính, trả data; không → undefined.
function loadFromBak(file, tag) {
  const bak = file + '.bak';
  try {
    if (!fs.existsSync(bak)) return undefined;
    const data = JSON.parse(fs.readFileSync(bak, 'utf8'));
    try { const t = file + '.tmp'; writeDurableSync(t, JSON.stringify(data)); atomicRename(t, file); } catch (_) {}
    console.error('[load] ♻ ' + (tag || path.basename(file)) + ' hỏng → đã khôi phục từ .bak');
    return data;
  } catch (_) { return undefined; }
}

// 🛡 SAFE LOAD/SAVE — backup .corrupt-* khi parse fail, REFUSE empty save khi disk có data.
// Áp dụng cho mọi state file JSON để tránh silent data loss.
function safeParseOrBackup(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    try {
      const bk = file + '.corrupt-' + Date.now();
      fs.renameSync(file, bk);
      console.error('[load] CORRUPT ' + path.basename(file) + ' → ' + path.basename(bk) + ' err=' + e.message);
    } catch (_) { console.error('[load] CORRUPT ' + path.basename(file) + ': ' + e.message); }
    const fromBak = loadFromBak(file);
    return fromBak !== undefined ? fromBak : fallback;
  }
}
function safeAtomicSave(file, data, opts) {
  try {
    opts = opts || {};
    // REFUSE empty save khi disk có data đáng kể (chống wipe sau parse fail / bug)
    if (opts.refuseEmpty && fs.existsSync(file)) {
      const isEmpty = Array.isArray(data) ? data.length === 0
                    : (data && typeof data === 'object') ? Object.keys(data).length === 0
                    : !data;
      if (isEmpty) {
        const st = fs.statSync(file);
        if (st.size > (opts.minDiskBytes || 200)) {
          console.error('[save] 🛑 REFUSE ' + path.basename(file) + ' — RAM empty, disk ' + st.size + ' bytes');
          return false;
        }
      }
    }
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = file + '.tmp';
    writeDurableSync(tmp, JSON.stringify(data)); // compact + fsync chống file toàn byte 0 khi mất điện
    commitWithBak(tmp, file);
    return true;
  } catch (e) { console.error('[save] ' + path.basename(file) + ': ' + e.message); return false; }
}

// 🛡 SECURITY — safe path join chống path traversal (.. escape).
// Sau khi join, resolve và verify path nằm TRONG base. Trả null nếu không an toàn.
function safeJoin(base, ...parts) {
  for (const p of parts) {
    if (typeof p !== 'string' || !p.length) return null;
    if (p.includes('\0')) return null;
    if (p === '.' || p === '..' || p.includes('/') || p.includes('\\')) return null;
  }
  const resolved = path.resolve(base, ...parts);
  const baseResolved = path.resolve(base);
  if (!resolved.startsWith(baseResolved + path.sep) && resolved !== baseResolved) return null;
  return resolved;
}

// Rate limit — POST only (GET is unrestricted for maxping clients)
const RATE_WINDOW     = 60_000;
const RATE_LIMIT_POST = 120;  // 120 POST/phút per IP — đủ thoải mái, chặn spam

// ─── Dirs ─────────────────────────────────────────────────────────────────────
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(LUA_DIR))  fs.mkdirSync(LUA_DIR,  { recursive: true });
if (!fs.existsSync(IMG_DIR))  fs.mkdirSync(IMG_DIR,  { recursive: true });
if (!fs.existsSync(ACC_DIR))  fs.mkdirSync(ACC_DIR,  { recursive: true });

// ─── Local IP (terminal display only) ────────────────────────────────────────
function getLocalIP() {
  for (const ifaces of Object.values(os.networkInterfaces()))
    for (const i of ifaces)
      if (i.family === 'IPv4' && !i.internal) return i.address;
  return '127.0.0.1';
}

// ─── Get real client IP ───────────────────────────────────────────────────────
// Khi dùng Cloudflare Tunnel: cloudflared chạy local, req đến từ 127.0.0.1
// Cloudflare đính kèm IP thực của visitor vào header CF-Connecting-IP
// Đây là header do Cloudflare server thêm vào — không thể bị fake bởi client
// 🛡 Địa chỉ được phép KHAI HỘ IP client. cloudflared chạy NGAY TRÊN MÁY NÀY nên nó tới từ
// loopback (khi --url http://localhost:3001) hoặc từ chính IP LAN của máy (khi --url http://<LAN_IP>:3001).
// Máy khác trong LAN có IP khác → không bao giờ lọt vào danh sách này.
const LOCAL_IP_CACHED = getLocalIP();
function isTrustedProxyAddr(ra) {
  ra = String(ra || '');
  if (ra === '127.0.0.1' || ra === '::1' || ra === '::ffff:127.0.0.1') return true;
  return ra === LOCAL_IP_CACHED || ra === '::ffff:' + LOCAL_IP_CACHED;
}
const IP_CHARS_OK = /^[0-9a-fA-F:.]{3,45}$/;

function getClientIP(req) {
  // 🛡 CF-Connecting-IP chỉ là HEADER — BẤT KỲ client nào cũng tự đặt được. Bản cũ tin vô điều
  // kiện, mà giá trị này lại là khoá của rate limiter → chỉ cần đổi header mỗi request là né
  // sạch mọi giới hạn (đã PoC: 130/130 request lọt, thay vì 120 + 10×429). Đồng thời bơm được
  // hàng triệu khoá rác vào map RATE_POST.
  // Nay chỉ tin khi request thực sự tới từ proxy nội bộ; còn lại dùng IP socket thật.
  const ra = req.socket?.remoteAddress || '0.0.0.0';
  if (isTrustedProxyAddr(ra)) {
    const cfIP = req.headers['cf-connecting-ip'];
    if (cfIP) {
      const v = String(cfIP).split(',')[0].trim();
      if (IP_CHARS_OK.test(v)) return v;
    }
  }
  return ra;
}

// ─── Key definitions ──────────────────────────────────────────────────────────
const CONFIG_KEYS = [
  'like_newfeed', 'like_uid', 'share_newfeed', 'share_uid',
  'follow_uid', 'comment_newfeed', 'comment_uid', 'like_page_id',
  'follow_page_id', 'like_group_id', 'join_group_id',
  'watch_video', 'watch_reel', 'surf_newfeed', 'upload_avt'
];
const NUMERIC_KEYS = new Set(['like_newfeed', 'share_newfeed', 'surf_newfeed']);
const DATA_KEYS    = new Set([
  'like_uid', 'comment_newfeed', 'share_uid', 'follow_uid',
  'comment_uid', 'like_page_id', 'follow_page_id', 'like_group_id',
  'join_group_id', 'watch_video', 'watch_reel'
]);
const SAFE_ID = /^[\w\-]{1,64}$/;

// backup_server: base URL ghép vào file download links khi GET account
const BACKUP_SERVER_FILE = path.join(DATA_DIR, 'backup-server.txt');
let BACKUP_SERVER = '';
try { if (fs.existsSync(BACKUP_SERVER_FILE)) BACKUP_SERVER = fs.readFileSync(BACKUP_SERVER_FILE, 'utf8').trim(); } catch(_){}

// mail_server: loại mail server (gmail / hotmail)
const MAIL_SERVER_FILE = path.join(DATA_DIR, 'mail-server.txt');
let MAIL_SERVER = 'gmail';
try { if (fs.existsSync(MAIL_SERVER_FILE)) MAIL_SERVER = fs.readFileSync(MAIL_SERVER_FILE, 'utf8').trim() || 'gmail'; } catch(_){}

// changer_mail: bật/tắt feature đổi mail tự động khi reg
const CHANGER_MAIL_FILE = path.join(DATA_DIR, 'changer-mail.txt');
let CHANGER_MAIL = false;
try { if (fs.existsSync(CHANGER_MAIL_FILE)) CHANGER_MAIL = fs.readFileSync(CHANGER_MAIL_FILE, 'utf8').trim() === '1'; } catch(_){}

// control_nuoi: bật/tắt chức năng nuôi {labels:{key:label}, values:{key:bool}}
const CONTROL_NUOI_FILE = path.join(DATA_DIR, 'control-nuoi.json');
let CONTROL_NUOI = {labels:{}, values:{}};
try {
  if (fs.existsSync(CONTROL_NUOI_FILE)) {
    const raw = JSON.parse(fs.readFileSync(CONTROL_NUOI_FILE, 'utf8'));
    if (raw.labels) { CONTROL_NUOI = raw; }
    else { // migrate từ format cũ {key: bool}
      const labels = {}, values = {};
      for (const [k,v] of Object.entries(raw)) { labels[k] = k; values[k] = !!v; }
      CONTROL_NUOI = {labels, values};
    }
  }
} catch(_){}
// seed mặc định nếu chưa có gì
if (!Object.keys(CONTROL_NUOI.labels).length) {
  const defaults = ['Đăng bài','Add Friends Thông báo','Bật chế độ chuyên nghiệp','Upload Avatar','Tương tác Video','Tương tác Page'];
  for (const lb of defaults) { const k = lb.toLowerCase().replace(/\s+/g,'_'); CONTROL_NUOI.labels[k] = lb; CONTROL_NUOI.values[k] = false; }
}
function saveControlNuoi(){ fs.writeFileSync(CONTROL_NUOI_FILE, JSON.stringify(CONTROL_NUOI, null, 2), 'utf8'); }

// tipa_links: danh sách link download TIPA
const TIPA_LINK_FILE = path.join(DATA_DIR, 'tipa-links.json');
let TIPA_LINKS = [];
try { if (fs.existsSync(TIPA_LINK_FILE)) TIPA_LINKS = JSON.parse(fs.readFileSync(TIPA_LINK_FILE, 'utf8')); } catch(_){}
if (!Array.isArray(TIPA_LINKS)) TIPA_LINKS = [];
function saveTipaLinks(){ fs.writeFileSync(TIPA_LINK_FILE, JSON.stringify(TIPA_LINKS), 'utf8'); }

// ─── Nội dung đăng bài (xoay vòng) ───────────────────────────────────────────
const POST_CONTENT_FILE = path.join(DATA_DIR, 'post-content.json');
let POST_CONTENTS = []; // [{ content, updated_at }]
try { if (fs.existsSync(POST_CONTENT_FILE)) POST_CONTENTS = JSON.parse(fs.readFileSync(POST_CONTENT_FILE, 'utf8')); } catch(_){}
if (!Array.isArray(POST_CONTENTS)) POST_CONTENTS = [];
// 🛡 Mã cố định cho mỗi bài. Trước đây xoá theo VỊ TRÍ, mà /get/post-content/next đảo thứ tự
// mảng mỗi lần điện thoại lấy bài → admin bấm xoá bài số 3 có thể xoá trúng bài khác.
function newPostId() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
{
  let daBu = false;
  for (const p of POST_CONTENTS) if (p && !p.id) { p.id = newPostId(); daBu = true; }
  if (daBu) { try { savePostContents(); } catch (_) {} }
}

function savePostContents() {
  try {
    const tmp = POST_CONTENT_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(POST_CONTENTS)); // compact
    atomicRename(tmp, POST_CONTENT_FILE);
  } catch(e) { console.error('[post-content] save error:', e.message); }
}

// ─── In-memory cache ──────────────────────────────────────────────────────────
let CONFIG        = {};
let DATA_CACHE    = {};
let FULL_CFG_JSON = '';
// Pre-built response caches (Buffer) — tránh rebuild mỗi request
let CACHED_CONFIG_RES = null;  // Buffer cho /get/cofig
let CACHED_DATA_RES   = {};    // { key: Buffer } cho /get/:key
let CACHED_LOGO       = null;  // Buffer cho /logo.png

function loadConfig() {
  try {
    if (fs.existsSync(CFG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8'));
      CONFIG = {};
      for (const key of CONFIG_KEYS) {
        const v = parsed[key];
        CONFIG[key] = (typeof v === 'number' && isFinite(v)) ? v : 0;
      }
    } else {
      CONFIG = {
        like_newfeed: 1, like_uid: 1, share_newfeed: 1, share_uid: 1,
        follow_uid: 0, comment_newfeed: 0, comment_uid: 1, like_page_id: 0,
        follow_page_id: 1, like_group_id: 1, join_group_id: 0,
        watch_video: 1, watch_reel: 0, surf_newfeed: 5
      };
      saveConfigToDisk();
    }
  } catch (e) { console.error('[config] Load error:', e.message); CONFIG = {}; }
}

function saveConfigToDisk() {
  try {
    const tmp = CFG_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(CONFIG, null, 2));
    atomicRename(tmp, CFG_FILE);
  } catch (e) { console.error('[config] Save error:', e.message); }
}

function loadDataFiles() {
  for (const key of DATA_KEYS) {
    const file = path.join(DATA_DIR, `${key}.txt`);
    try {
      if (fs.existsSync(file)) {
        const lines = fs.readFileSync(file, 'utf8')
          .split('\n').map(l => l.trim())
          .filter(l => l.length > 0 && SAFE_ID.test(l));
        DATA_CACHE[key] = lines.length > 0 ? lines : null;
      } else { DATA_CACHE[key] = null; }
    } catch (e) {
      console.error(`[data] Load error ${key}:`, e.message);
      DATA_CACHE[key] = null;
    }
  }
}

function buildJSONCache() {
  const out = {};
  for (const key of CONFIG_KEYS) {
    const val = CONFIG[key] ?? 0;
    if (NUMERIC_KEYS.has(key))   out[key] = typeof val === 'number' ? val : 0;
    else if (DATA_KEYS.has(key)) out[key] = val === 1 ? (DATA_CACHE[key] ?? null) : null;
    else                         out[key] = val === 1 ? 1 : 0;
  }
  FULL_CFG_JSON = JSON.stringify(out);
  // Pre-build /get/cofig response
  const cfgOut = {};
  for (const key of CONFIG_KEYS) {
    const val = CONFIG[key] ?? 0;
    if (NUMERIC_KEYS.has(key)) {
      cfgOut[key] = typeof val === 'number' ? val : 0;
    } else if (DATA_KEYS.has(key)) {
      const isOn = val === 1;
      cfgOut[key] = { status: isOn, data: isOn ? `/get/${key}` : null };
    } else {
      cfgOut[key] = { status: val === 1 };
    }
  }
  CACHED_CONFIG_RES = Buffer.from(JSON.stringify(cfgOut));
  // Pre-build /get/:key responses
  for (const key of DATA_KEYS) {
    const data = DATA_CACHE[key];
    CACHED_DATA_RES[key] = data ? Buffer.from(JSON.stringify(data)) : null;
  }
}

// ─── Rate limiter (POST only) ─────────────────────────────────────────────────
const RATE_POST = new Map();

function postRateCheck(ip) {
  const now = Date.now();
  let e = RATE_POST.get(ip);
  if (!e || now > e.reset) {
    // 🛡 Quét sớm khi map to bất thường (đợt quét định kỳ 5 phút là quá thưa nếu bị bơm khoá rác).
    if (RATE_POST.size > 20000) { for (const [k, v] of RATE_POST) if (now > v.reset) RATE_POST.delete(k); }
    RATE_POST.set(ip, { count: 1, reset: now + RATE_WINDOW });
    return true;
  }
  e.count++;
  return e.count <= RATE_LIMIT_POST;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of RATE_POST) if (now > v.reset) RATE_POST.delete(k);
}, 300_000).unref();

// 🛡 Bucket RIÊNG cho endpoint máy gọi liên tục (server-log, bot data): vẫn chặn spam nhưng
// ngưỡng cao hơn nhiều để không bóp nghẹt log hợp lệ của cả dàn điện thoại. Map riêng để một
// máy log nhiều KHÔNG ăn mất hạn mức upload /acc/put của chính nó.
const RATE_POST_HI  = new Map();
const RATE_LIMIT_HI = 600;   // 10 request/giây/IP
function postRateCheckHi(ip) {
  const now = Date.now();
  let e = RATE_POST_HI.get(ip);
  if (!e || now > e.reset) {
    if (RATE_POST_HI.size > 20000) { for (const [k, v] of RATE_POST_HI) if (now > v.reset) RATE_POST_HI.delete(k); }
    RATE_POST_HI.set(ip, { count: 1, reset: now + RATE_WINDOW });
    return true;
  }
  e.count++;
  return e.count <= RATE_LIMIT_HI;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of RATE_POST_HI) if (now > v.reset) RATE_POST_HI.delete(k);
}, 300_000).unref();

// ─── HTTP helpers ─────────────────────────────────────────────────────────────
// CSP — soạn theo ĐÚNG tài nguyên admin.html thực sự dùng, không nới rộng cho "dễ chạy":
//   fonts.googleapis.com (stylesheet) + fonts.gstatic.com (file font) là 2 host ngoài DUY NHẤT.
//   Ảnh chỉ từ /logo.png và /img/:col/view/* → 'self' là đủ.
//   API gọi qua `const API = window.location.origin` → connect-src 'self' là đủ.
// 'unsafe-inline' cho script/style là BẮT BUỘC ở giai đoạn này: admin.html là 1 file với
// <script>/<style> inline + ~40 handler onclick=. Bỏ được nó phải tách file & bỏ inline handler
// (đổi lớn, dễ regression) — ghi rõ ở REMAINING ISSUES thay vì im lặng.
// Các directive còn lại vẫn chặn thật: chèn <base>, <object>, form lạ, nhúng iframe, tải JS ngoài.
const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

function setSecHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Powered-By', 'none');
  res.setHeader('Content-Security-Policy', CSP_POLICY);
  // Không rò URL nội bộ (kèm token trên query của /lua/download) sang site ngoài qua Referer.
  res.setHeader('Referrer-Policy', 'no-referrer');
  // Tắt hẳn các API trình duyệt project không dùng.
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
  // KHÔNG set Strict-Transport-Security: server chạy HTTP trần trong LAN. HSTS chỉ có hiệu lực
  // trên kết nối HTTPS, và nếu lỡ dính vào domain tunnel sẽ ép HTTPS vĩnh viễn cho domain đó →
  // rủi ro tự khoá mình mà không đổi lại gì. TLS đã do Cloudflare Tunnel đảm nhiệm ở lớp ngoài.
}

// CORS — chỉ cho phép LAN và Cloudflare tunnel origins
const ALLOWED_ORIGINS = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|[a-z0-9\-]+\.trycloudflare\.com|[a-z0-9\-]+\.cloudflareaccess\.com)(:\d+)?$/;

function setCORS(req, res) {
  const origin = req.headers['origin'] || '';
  if (!origin) return;
  if (ALLOWED_ORIGINS.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
}

function jsonOK(req, res, data) {
  setSecHeaders(res); setCORS(req, res);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const body = typeof data === 'string' ? data : JSON.stringify(data);
  // Chỉ gzip cho browser (có sec-fetch hoặc referer), không gzip cho phone/script
  const ae = (req.headers['accept-encoding'] || '');
  const isBrowser = !!(req.headers['sec-fetch-mode'] || req.headers['referer']);
  if (isBrowser && ae.includes('gzip') && body.length > 1024) {
    const gz = zlib.gzipSync(body);
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', gz.length);
    res.writeHead(200);
    res.end(gz);
  } else {
    res.writeHead(200);
    res.end(body);
  }
}

function jsonErr(req, res, status, msg) {
  // Bọc try/catch: đường upload bị ngắt giờ reject → route gọi jsonErr trên socket ĐÃ CHẾT.
  // setHeader/writeHead sau khi res kết thúc sẽ ném ERR_STREAM_WRITE_AFTER_END; nuốt tại đây
  // để không đẩy lên global handler mỗi lần một phone rớt wifi giữa lúc đẩy .adbk.
  try {
    if (res.writableEnded || res.headersSent) return;
    setSecHeaders(res); setCORS(req, res);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.writeHead(status);
    res.end(JSON.stringify({ status: 'error', message: msg }));
  } catch (_) {}
}

// Đổi lỗi kỹ thuật sang câu tiếng Việt cho NGƯỜI DÙNG đọc.
// Trước đây `jsonErr(..., e.message)` ném thẳng nguyên văn của V8 lên toast, kiểu
// "Expected property name or '}' in JSON at position 1" — vừa khó hiểu vừa lộ nội bộ.
// Nguyên văn vẫn ghi vào log server để còn debug được.
function viErr(e, fallback) {
  const raw = (e && e.message) || String(e || '');
  console.error('[api] ' + raw);
  if (/JSON|Unexpected token|Expected |Unterminated/i.test(raw)) return 'Dữ liệu gửi lên không đúng định dạng JSON';
  if (/ENOENT|no such file/i.test(raw))            return 'Không tìm thấy file';
  if (/EACCES|EPERM/i.test(raw))                   return 'Không có quyền truy cập file';
  if (/ENOSPC/i.test(raw))                         return 'Ổ đĩa đã đầy';
  if (/ETIMEDOUT|ECONNRESET|ECONNREFUSED|socket hang up|aborted|ngắt/i.test(raw))
                                                   return 'Kết nối bị gián đoạn, thử lại';
  return fallback || 'Thao tác thất bại';
}

// ─── Body reader ──────────────────────────────────────────────────────────────
function readBody(req, res, maxBytes) {
  return new Promise((resolve, reject) => {
    // 🛡 Chặn TRƯỚC khi đọc: client khai báo kích thước vượt trần thì cắt ngay,
    // không tốn băng thông và không phình RAM. Client giấu Content-Length vẫn bị
    // vòng kiểm tra bên dưới cắt khi vượt ngưỡng.
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > maxBytes) {
      req.destroy();
      res.setHeader('Content-Type', 'application/json');
      res.writeHead(413);
      res.end(JSON.stringify({
        status: 'error',
        message: `Nội dung vượt quá giới hạn ${Math.round(maxBytes / 1024 / 1024)}MB`
      }));
      reject(new Error('TOO_LARGE'));
      return;
    }
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        req.destroy();
        res.setHeader('Content-Type', 'application/json');
        res.writeHead(413);
        res.end(JSON.stringify({
          status: 'error',
          message: `Nội dung vượt quá giới hạn ${Math.round(maxBytes / 1024 / 1024)}MB`
        }));
        reject(new Error('TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end',   () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// Body reader — trả Buffer (cho binary: ảnh, file)
function readBodyRaw(req, res, maxBytes) {
  return new Promise((resolve, reject) => {
    // 🛡 Chặn TRƯỚC khi đọc: client khai báo kích thước vượt trần thì cắt ngay,
    // không tốn băng thông và không phình RAM. Client giấu Content-Length vẫn bị
    // vòng kiểm tra bên dưới cắt khi vượt ngưỡng.
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > maxBytes) {
      req.destroy();
      res.setHeader('Content-Type', 'application/json');
      res.writeHead(413);
      res.end(JSON.stringify({
        status: 'error',
        message: `Nội dung vượt quá giới hạn ${Math.round(maxBytes / 1024 / 1024)}MB`
      }));
      reject(new Error('TOO_LARGE'));
      return;
    }
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        req.destroy();
        res.setHeader('Content-Type', 'application/json');
        res.writeHead(413);
        res.end(JSON.stringify({
          status: 'error',
          message: `Nội dung vượt quá giới hạn ${Math.round(maxBytes / 1024 / 1024)}MB`
        }));
        reject(new Error('TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end',   () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// ─── Data parser ──────────────────────────────────────────────────────────────
function parseDataBody(body) {
  body = body.trim();
  if (body.startsWith('{') || body.startsWith('[')) {
    try {
      const p = JSON.parse(body);
      const a = Array.isArray(p) ? p
              : (p.data && Array.isArray(p.data)) ? p.data : null;
      if (a) return a.map(String).map(s => s.trim()).filter(s => SAFE_ID.test(s));
    } catch (_) {}
  }
  return body.split('\n').map(l => l.trim()).filter(l => l && SAFE_ID.test(l));
}

// 🛡 decode KHÔNG ném lỗi: URL méo ("%", "%E0%A4%A") làm decodeURIComponent ném URIError,
// lọt ra ngoài handler và trả 500 kèm log rác. Trả nguyên văn để route tự xử lý tiếp.
function safeDecodeURI(v) {
  const raw = String(v == null ? '' : v);
  try { return decodeURIComponent(raw); } catch (_) { return raw; }
}

// ─── Route matching ───────────────────────────────────────────────────────────
function matchPath(pattern, url) {
  const pp = pattern.split('/'), up = url.split('/');
  if (pp.length !== up.length) return null;
  // 🛡 params KHÔNG kế thừa Object.prototype: m.<tên> không bao giờ trỏ nhầm vào thuộc tính có sẵn.
  const params = Object.create(null);
  for (let i = 0; i < pp.length; i++) {
    if (pp[i].startsWith(':')) {
      // 🛡 URL méo ("/get/%") làm decodeURIComponent ném URIError → trước đây lọt ra ngoài
      // handler và trả 500. Coi như không khớp route → rơi xuống 404 đúng nghĩa.
      let v;
      try { v = decodeURIComponent(up[i]); } catch (_) { return null; }
      params[pp[i].slice(1)] = v;
    }
    else if (pp[i] !== up[i]) return null;
  }
  return params;
}

// ═════════════════════════════════════════════════════════════════════════════
// BOT TELEGRAM — port từ C:\NODEJS\BOT-TELE (zero-dep, dùng https thay axios)
// ═════════════════════════════════════════════════════════════════════════════

// Default bot config
let BOT_CFG = {
  token:         '',
  group_id:      '',
  user_id:       '',
  cost_per_acc:  1500,
  price_per_live: 3000,
  enabled:       false
};

function loadBotConfig() {
  try {
    if (fs.existsSync(BOT_FILE)) {
      const p = JSON.parse(fs.readFileSync(BOT_FILE, 'utf8'));
      BOT_CFG = { ...BOT_CFG, ...p };
    } else {
      saveBotConfig();
    }
  } catch (e) { console.error('[bot] load error:', e.message); }
}
function saveBotConfig() {
  try {
    const tmp = BOT_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(BOT_CFG, null, 2));
    atomicRename(tmp, BOT_FILE);
  } catch (e) { console.error('[bot] save error:', e.message); }
}

// Telegram sendMessage qua https (không cần node-telegram-bot-api)
function tgApiSend(chatId, text) {
  return new Promise((resolve, reject) => {
    if (!BOT_CFG.token || !chatId) return reject(new Error('NO_TOKEN_OR_CHAT'));
    const payload = JSON.stringify({
      chat_id: String(chatId),
      text,
      parse_mode: 'Markdown'
    });
    const opts = {
      hostname: 'api.telegram.org',
      path: `/bot${BOT_CFG.token}/sendMessage`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      },
      timeout: 15000
    };
    const req = https.request(opts, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const j = JSON.parse(data);
          if (j.ok) resolve(j);
          else reject(new Error(j.description || 'TG_FAILED'));
        } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('TG_TIMEOUT')); });
    req.write(payload);
    req.end();
  });
}

// ─── Bot state ────────────────────────────────────────────────────────────────
const BOT_REPORT_INTERVAL = 60 * 60 * 1000;     // 1h
const BOT_GROUP_FLUSH_MS  = 30 * 1000;          // 30s
const BOT_HISTORY_MS      = 24 * 60 * 60 * 1000;

let botLive = 0, botDie = 0, botSpam = 0;
let botHistory = [];   // { type, ts }
let botGroupBatch = [];

// TG queue (chống 429)
const tgQueue = [];
const TG_QUEUE_MAX = 500;
let tgDropped = 0;
let tgBusy = false;
function tgSend(chatId, text) {
  return new Promise(resolve => {
    // 🛡 Trần hàng đợi: Telegram chậm/không phản hồi (mỗi tin chặn tới 16s) + nhiều IP cùng log
    // → hàng đợi phình vô hạn trong RAM, tin tới trễ hàng giờ. Đầy → bỏ tin CŨ NHẤT.
    if (tgQueue.length >= TG_QUEUE_MAX) {
      const drop = tgQueue.splice(0, tgQueue.length - TG_QUEUE_MAX + 1);
      for (const x of drop) { try { x.resolve(); } catch (_) {} }
      tgDropped += drop.length;
      if (tgDropped % 100 < drop.length) console.error('[TG] hàng đợi đầy, đã bỏ ' + tgDropped + ' tin cũ');
    }
    tgQueue.push({ chatId, text, resolve });
    if (!tgBusy) tgFlush();
  });
}
async function tgFlush() {
  if (tgBusy) return;
  tgBusy = true;
  while (tgQueue.length > 0) {
    const { chatId, text, resolve } = tgQueue.shift();
    try {
      await tgApiSend(chatId, text);
    } catch (e) {
      console.error(`[TG] send fail ${chatId}:`, e.message);
    }
    resolve();
    if (tgQueue.length > 0) await new Promise(r => setTimeout(r, 1000));
  }
  tgBusy = false;
}

// ─── Helpers (format) ─────────────────────────────────────────────────────────
function nowVN() {
  const d = new Date(Date.now() + 7 * 3600000);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth()+1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}
function fmtVND(n) {
  const abs = Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (n < 0 ? '-' : '+') + abs + 'đ';
}
function fmtNum(n) {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
function buildBar(rate) {
  const filled = Math.round((rate / 100) * 10);
  const block  = rate >= 80 ? '🟩' : rate >= 50 ? '🟨' : '🟥';
  return block.repeat(filled) + '⬜'.repeat(10 - filled);
}
const colorEmoji = r => r >= 80 ? '🟢' : r >= 50 ? '🟡' : '🔴';
const statusText = r => r >= 80 ? 'STABLE' : r >= 50 ? 'NORMAL' : 'LOW';

function buildCheckMsg(text, clientIP, device) {
  const upper = text.toUpperCase();
  const now   = nowVN();
  const textIP = (text.match(/(\d{1,3}(?:\.\d{1,3}){3})/) || [])[1];
  const ip = clientIP || textIP || '—';
  const dev = device || '—';
  let status = null, emoji = '';
  if (upper.includes('SPAM'))      { status = 'SPAM'; emoji = '🟡'; }
  else if (upper.includes('LIVE')) { status = 'LIVE'; emoji = '🟢'; }
  else if (upper.includes('DIE'))  { status = 'DIE';  emoji = '🔴'; }
  if (!status) return null;
  const uidMatch = text.match(/(?:\d{1,3}(?:\.\d{1,3}){3}):(\d+)/) || text.match(/(\d{10,20})/);
  const uid = uidMatch ? uidMatch[1] : '—';
  // Có email trong text → hiện dòng Mail gọn; không có → giữ dòng TEXT để không mất thông tin
  const mailMatch = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  const infoLine = mailMatch ? `📧 MAIL: \`${mailMatch[0]}\`` : `📝 TEXT: ${text}`;
  return `${emoji} *${status}*\n📱 DEVICE: \`${dev}\`\n🌐 IP: \`${ip}\`\n🆔 UID: \`${uid}\`\n${infoLine}\n🕐 TIME: ${now}`;
}

function botUpdateData(text, clientIP, device) {
  const upper = (text || '').toUpperCase();
  const isLive = upper.includes('LIVE');
  const isDie  = upper.includes('DIE');
  const isSpam = upper.includes('SPAM');
  if (!isLive && !isDie && !isSpam) return;
  const ts = Date.now();
  if      (isLive) { botLive++; botHistory.push({ type: 'live', ts }); }
  else if (isDie)  { botDie++;  botHistory.push({ type: 'die',  ts }); }
  else if (isSpam) { botSpam++; botHistory.push({ type: 'spam', ts }); }
  botHistory = botHistory.filter(h => h.ts >= ts - BOT_HISTORY_MS);
  const msg = buildCheckMsg(text, clientIP, device);
  if (msg) {
    botGroupBatch.push(msg);
    // 🛡 Trần cứng: chỗ này push cho mọi request, không phụ thuộc bot bật hay tắt.
    if (botGroupBatch.length > 500) botGroupBatch.splice(0, botGroupBatch.length - 500);
  }
}

function botCalc24h() {
  const cutoff = Date.now() - BOT_HISTORY_MS;
  const r = botHistory.filter(h => h.ts >= cutoff);
  const l = r.filter(h => h.type === 'live').length;
  const d = r.filter(h => h.type === 'die').length;
  const s = r.filter(h => h.type === 'spam').length;
  const rate = (l + d) > 0 ? (l / (l + d)) * 100 : 0;
  return { live: l, die: d, spam: s, rate };
}
function botCalcProfit(l, d, s) {
  return (l * BOT_CFG.price_per_live) - ((l + d + s) * BOT_CFG.cost_per_acc);
}
function buildDashboard() {
  const tot1h  = botLive + botDie + botSpam;
  const rate1h = tot1h > 0 ? (botLive / tot1h) * 100 : 0;
  const s24    = botCalc24h();
  const tot24  = s24.live + s24.die + s24.spam;
  const pf1h   = botCalcProfit(botLive, botDie, botSpam);
  const pf24   = botCalcProfit(s24.live, s24.die, s24.spam);
  const fmt    = n => String(n).padStart(4, ' ');
  const fmtPct = p => p.toFixed(1).padStart(5, ' ') + '%';
  return `📊 *SYSTEM DASHBOARD*
━━━━━━━━━━━━━━━━━━━━

${colorEmoji(rate1h)} *PERFORMANCE (1H)*
${buildBar(rate1h)}
\`${fmtPct(rate1h)}\`
🟢 LIVE  :${fmt(botLive)}
🔴 DIE   :${fmt(botDie)}
🟡 SPAM  :${fmt(botSpam)}
📦 TOTAL :${fmt(tot1h)}
${pf1h >= 0 ? '💰' : '🔻'} LN    : ${fmtVND(pf1h)}

${colorEmoji(s24.rate)} *PERFORMANCE (24H)*
${buildBar(s24.rate)}
\`${fmtPct(s24.rate)}\`
🟢 LIVE  :${fmt(s24.live)}
🔴 DIE   :${fmt(s24.die)}
🟡 SPAM  :${fmt(s24.spam)}
📦 TOTAL :${fmt(tot24)}
${pf24 >= 0 ? '💰' : '🔻'} LN    : ${fmtVND(pf24)}

━━━━━━━━━━━━━━━━━━━━
💵 *CHI PHÍ/ACC :* ${fmtNum(BOT_CFG.cost_per_acc)}đ
💲 *GIÁ LIVE    :* ${fmtNum(BOT_CFG.price_per_live)}đ
━━━━━━━━━━━━━━━━━━━━
⚡ *STATUS:* ${statusText(rate1h)}`;
}

async function botSendReport(force = false) {
  if (!BOT_CFG.enabled || !BOT_CFG.token || !BOT_CFG.user_id) return;
  if (!force && botLive + botDie + botSpam === 0) return;
  await tgSend(BOT_CFG.user_id, buildDashboard());
  botLive = botDie = botSpam = 0;
}
function botFlushGroup() {
  if (botGroupBatch.length === 0) return;
  // 🛡 Dọn hàng đợi TRƯỚC khi kiểm tra bot bật/tắt. Bản cũ thoát sớm khi bot tắt nên
  // splice() không bao giờ chạy → mảng phình vô hạn cho tới lúc hết RAM.
  const msgs = botGroupBatch.splice(0);
  if (!BOT_CFG.enabled || !BOT_CFG.token || !BOT_CFG.group_id) return;
  tgSend(BOT_CFG.group_id, msgs.join('\n\n'));
}

// ═════════════════════════════════════════════════════════════════════════════
// FILE LUA — upload / download / token auth
// ═════════════════════════════════════════════════════════════════════════════

let LUA_CONFIG = { token: '', files: [], run_lua: false };
// files: [{ name, size, uploaded, token_required }]

function loadLuaConfig() {
  try {
    if (fs.existsSync(LUA_CFG)) {
      LUA_CONFIG = JSON.parse(fs.readFileSync(LUA_CFG, 'utf8'));
      if (!LUA_CONFIG.token) LUA_CONFIG.token = '';
      if (!Array.isArray(LUA_CONFIG.files)) LUA_CONFIG.files = [];
      if (typeof LUA_CONFIG.run_lua !== 'boolean') LUA_CONFIG.run_lua = false;
    }
    saveLuaConfig(); // sync files list với disk
  } catch (e) { console.error('[lua] load error:', e.message); }
}

function saveLuaConfig() {
  try {
    // Sync files list with actual files on disk
    const onDisk = fs.existsSync(LUA_DIR)
      ? fs.readdirSync(LUA_DIR).filter(f => (f.endsWith('.lua') || f.endsWith('.txt') || f.endsWith('.json')) && f !== 'lua-config.json')
      : [];
    const existing = new Map(LUA_CONFIG.files.map(f => [f.name, f]));
    LUA_CONFIG.files = onDisk.map(name => {
      const stat = fs.statSync(path.join(LUA_DIR, name));
      const prev = existing.get(name);
      return {
        name,
        size: stat.size,
        uploaded: prev ? prev.uploaded : stat.mtimeMs,
        token_required: prev ? !!prev.token_required : true
      };
    });
    const tmp = LUA_CFG + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(LUA_CONFIG, null, 2));
    atomicRename(tmp, LUA_CFG);
  } catch (e) { console.error('[lua] save error:', e.message); }
}

const SAFE_LUA_NAME = /^[\w\-\.]{1,100}\.(lua|txt|json)$/;

// 🛡 So khớp token KHÔNG rò thời gian, và đọc token từ query ĐÚNG CHUẨN: bản cũ dùng
// req.url.split('?token=') nên chỉ thấy token khi nó là tham số ĐẦU TIÊN (?a=1&token=x thì trượt).
function safeEqualStr(a, b) {
  const A = Buffer.from(String(a), 'utf8'), B = Buffer.from(String(b), 'utf8');
  if (A.length !== B.length) return false;
  try { return require('crypto').timingSafeEqual(A, B); } catch (_) { return false; }
}
function luaTokenOK(req) {
  const want = String(LUA_CONFIG.token || '');
  if (!want) return true;   // chưa cấu hình token → giữ nguyên hành vi cũ: cho qua
  let qtoken = '';
  try { qtoken = String(require('url').parse(req.url, true).query.token || ''); } catch (_) {}
  const htoken = String(req.headers['x-lua-token'] || '');
  return safeEqualStr(qtoken, want) || safeEqualStr(htoken, want);
}

// Multipart parser — binary-safe, parse boundary-based form-data
function parseMultipart(buf, boundary) {
  const sep = Buffer.from('--' + boundary);
  const crlfcrlf = Buffer.from('\r\n\r\n');
  const crlf = Buffer.from('\r\n');
  const parts = [];
  let pos = 0;
  while (true) {
    const start = buf.indexOf(sep, pos);
    if (start === -1) break;
    const headerStart = start + sep.length;
    const headerEnd = buf.indexOf(crlfcrlf, headerStart);
    if (headerEnd === -1) break;
    const headerStr = buf.slice(headerStart, headerEnd).toString('utf8');
    const bodyStart = headerEnd + 4;
    const nextBound = buf.indexOf(sep, bodyStart);
    if (nextBound === -1) break;
    // Body: giữa header end và next boundary (trừ \r\n cuối)
    const bodyEnd = nextBound - crlf.length;
    const body = buf.slice(bodyStart, bodyEnd > bodyStart ? bodyEnd : bodyStart);
    const nameMatch = headerStr.match(/name="([^"]+)"/);
    const fileMatch = headerStr.match(/filename="([^"]+)"/);
    parts.push({
      name: nameMatch ? nameMatch[1] : '',
      filename: fileMatch ? fileMatch[1] : null,
      data: body,
      headers: headerStr
    });
    pos = nextBound;
  }
  return parts;
}

// ═════════════════════════════════════════════════════════════════════════════
// THƯ MỤC ẢNH — multi-collection: tạo nhiều thư mục theo tên
// Mỗi collection: folder riêng, API riêng, mode riêng (round-robin/random)
// ═════════════════════════════════════════════════════════════════════════════

const IMG_EXTS = new Set(['.jpg','.jpeg','.png','.gif','.webp','.bmp','.svg']);
const SAFE_IMG_NAME = /^[\w\-\.]{1,120}\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i;
const SAFE_COLLECTION = /^[a-zA-Z0-9_\-]{1,50}$/;
const IMG_MIME = {
  '.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png',
  '.gif':'image/gif','.webp':'image/webp','.bmp':'image/bmp','.svg':'image/svg+xml'
};

// IMG_CFG stores all collections
// { collections: { "avatar": { enabled, mode, files:[] }, "banner": {...} } }
let IMG_COLLECTIONS = Object.create(null); // 🛡 object không prototype: tên "__proto__" không còn trỏ vào Object.prototype
const imgRRCounters = Object.create(null); // round-robin counters per collection (null-prototype)

// 🛡 Tra cứu collection AN TOÀN — MỌI route /img/:col/* phải đi qua đây:
//   1. isBadKey       → chặn "__proto__" / "constructor" / "prototype" (SAFE_COLLECTION cho phép
//                       dấu gạch dưới nên KHÔNG tự chặn được các tên này)
//   2. hasOwnProperty → chỉ chấp nhận thuộc tính SỞ HỮU, không nhận thứ thừa kế từ prototype
function getImgCol(name) {
  if (isBadKey(name)) return null;
  if (!Object.prototype.hasOwnProperty.call(IMG_COLLECTIONS, name)) return null;
  return IMG_COLLECTIONS[name] || null;
}

function loadImgConfig() {
  try {
    if (fs.existsSync(IMG_CFG)) {
      const data = JSON.parse(fs.readFileSync(IMG_CFG, 'utf8'));
      // 🛡 PROTOTYPE POLLUTION: gán thẳng object của JSON.parse sẽ KHÔI PHỤC Object.prototype,
      // vô hiệu hoá lá chắn Object.create(null) ở dòng khai báo → IMG_COLLECTIONS["__proto__"]
      // lại trỏ vào Object.prototype và mọi route /img/:col/* ghi được vào prototype toàn tiến trình.
      IMG_COLLECTIONS = Object.assign(Object.create(null), data.collections || {});
    }
    // Sync all collections with disk
    syncAllCollections();
  } catch (e) { console.error('[img] load error:', e.message); }
}

function syncAllCollections() {
  // Also discover folders on disk that might not be in config
  if (fs.existsSync(IMG_DIR)) {
    const dirs = fs.readdirSync(IMG_DIR, { withFileTypes: true })
      .filter(d => d.isDirectory()).map(d => d.name);
    for (const name of dirs) {
      if (isBadKey(name)) continue; // 🛡 thư mục tên "__proto__" trên đĩa không được thành collection
      if (!getImgCol(name)) {
        IMG_COLLECTIONS[name] = { enabled: true, mode: 'round-robin', files: [] };
      }
    }
  }
  for (const name of Object.keys(IMG_COLLECTIONS)) {
    syncCollection(name);
  }
  saveImgConfig();
}

function syncCollection(name) {
  if (isBadKey(name)) return;              // 🛡 không đụng tới key dành riêng của JS
  const dir = safeJoin(IMG_DIR, name);     // 🛡 không cho tên collection thoát khỏi images/
  if (!dir) return;
  if (!fs.existsSync(dir)) { fs.mkdirSync(dir, { recursive: true }); }
  const col = getImgCol(name);
  if (!col) return;
  const onDisk = fs.readdirSync(dir).filter(f => IMG_EXTS.has(path.extname(f).toLowerCase()));
  const existing = new Map((col.files || []).map(f => [f.name, f]));
  col.files = onDisk.map(fname => {
    const stat = fs.statSync(path.join(dir, fname));
    const prev = existing.get(fname);
    return { name: fname, size: stat.size, uploaded: prev ? prev.uploaded : stat.mtimeMs };
  });
  if (!['round-robin','random'].includes(col.mode)) col.mode = 'round-robin';
  if (typeof col.enabled !== 'boolean') col.enabled = true;
}

function saveImgConfig() {
  try {
    const tmp = IMG_CFG + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ collections: IMG_COLLECTIONS })); // compact
    atomicRename(tmp, IMG_CFG);
  } catch (e) { console.error('[img] save error:', e.message); }
}

function getNextImage(colName) {
  const col = getImgCol(colName);
  if (!col || !col.files || col.files.length === 0) return null;
  if (col.mode === 'random') {
    return col.files[Math.floor(Math.random() * col.files.length)];
  }
  if (!imgRRCounters[colName]) imgRRCounters[colName] = 0;
  if (imgRRCounters[colName] >= col.files.length) imgRRCounters[colName] = 0;
  return col.files[imgRRCounters[colName]++];
}

// ═════════════════════════════════════════════════════════════════════════════
// CHECK FB UID — request Facebook graph API
// ═════════════════════════════════════════════════════════════════════════════
// 🚀 Shared keepAlive Agent: tái dùng kết nối TLS tới graph.facebook.com (nhanh hơn nhiều,
// giảm timeout/rate-limit) + cap maxSockets để không mở quá nhiều socket cùng lúc gây lỗi.
const fbCheckAgent = new https.Agent({ keepAlive: true, maxSockets: 64, maxFreeSockets: 32, timeout: 15000 });

// 1 lần gọi graph picture → 'live'|'die'|'net' ('net' = lỗi mạng/timeout/parse → để retry)
function _fbPicOnce(uid, timeoutMs) {
  return new Promise((resolve) => {
    const opts = {
      hostname: 'graph.facebook.com',
      path: `/${uid}/picture?redirect=false&type=large`,
      method: 'GET',
      timeout: timeoutMs,
      agent: fbCheckAgent
    };
    const req = https.request(opts, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const j = JSON.parse(data);
          if (j.error) return resolve(j.error.code === 100 ? 'die' : 'net'); // code 100 = không tồn tại → DIE; lỗi khác (rate limit) → retry
          if (j.data && j.data.url) {
            const u = j.data.url;
            if (u.includes('rsrc.php') || u.includes('static.xx.fbcdn.net')) return resolve('die'); // ảnh mặc định = DIE
            return resolve('live');                            // scontent → acc tồn tại = LIVE
          }
          return resolve('net');                               // không rõ → retry
        } catch (_) { resolve('net'); }                        // parse fail (HTML chặn/rate limit) → retry
      });
    });
    req.on('error', () => resolve('net'));
    req.on('timeout', () => { req.destroy(); resolve('net'); });
    req.end();
  });
}

// Trả TRI-STATE: 'live' | 'die' | 'skip'
//  • scontent.*.fbcdn.net          → LIVE   • rsrc.php / error code 100 → DIE
//  • lỗi mạng/timeout/rate-limit/parse fail (sau 2 lần thử) → SKIP (KHÔNG đánh die oan)
// Acc MỚI tạo luôn trả scontent ngay → không bị oan. Retry 1 lần khi 'net' để giảm skip oan,
// KHÔNG retry khi đã có live/die → vẫn nhanh.
async function checkFBUID(uid) {
  let r = await _fbPicOnce(uid, 7000);
  if (r === 'net') r = await _fbPicOnce(uid, 9000); // thử lại 1 lần nếu lỗi mạng/tạm thời
  return r === 'net' ? 'skip' : r;
}

// ═════════════════════════════════════════════════════════════════════════════
// FB CHECK V2 — /fb/check  (gom lô 50 UID/request, xác nhận DIE 2 lần, không đoán)
// ═════════════════════════════════════════════════════════════════════════════
// Tín hiệu đã đo thực tế (27/11/2026), endpoint công khai không cần token:
//   • /picture?ids=a,b,...&redirect=false  → tối đa 50 UID / 1 request
//   • url host scontent*.fbcdn.net          → acc TỒN TẠI           = LIVE
//   • url static.xx.fbcdn.net/rsrc.php gif  → acc khoá / bị xoá     = DIE
//   • error code 100 subcode 33 "Object with ID 'X' does not exist" → UID không tồn tại = DIE
//     ⚠ 1 UID không tồn tại làm HỎNG CẢ LÔ → bóc đúng UID được nêu tên ra rồi gửi lại phần còn lại.
//     ⚠ "Too many IDs" cũng là code 100 → KHÔNG được coi mọi code 100 là die.
// Nguyên tắc chống trả bừa:
//   1. Chỉ LIVE/DIE khi khớp ĐÚNG tín hiệu đã biết; mọi thứ lạ (rate-limit, HTML, host lạ,
//      thiếu key, lỗi mạng) → SKIP kèm reason, không bao giờ đoán.
//   2. Mọi DIE đều được xác nhận lại bằng request đơn riêng; lệch nhau → SKIP 'conflict'.
//   3. UID không có kết quả → thử lại 1 lần sau 400ms rồi mới SKIP.
// Tốc độ: nhiều request đồng thời từ các phone được GOM vào chung lô 50 (micro-batch 12ms),
// trùng UID đang chờ thì dùng chung 1 lần gọi, cache kết quả chắc chắn 60s.
const FBC = { BATCH: 50, FLUSH_MS: 12, MAX_PAR: 8, TIMEOUT: 8000, CACHE_MS: 60000, CACHE_MAX: 50000, QUEUE_MAX: 20000, REQ_MAX: 5000 };
const FBC_UID = /^[1-9]\d{0,19}$/;
const FBC_NOTE = {
  avatar: 'Acc đang hoạt động',
  locked_or_deleted: 'Acc bị khoá, dính checkpoint hoặc đã xoá',
  not_found: 'UID không tồn tại',
  conflict: 'Facebook trả kết quả không nhất quán, chưa kết luận',
  unconfirmed: 'Không xác nhận lại được kết quả DIE, chưa kết luận',
  fb_no_response: 'Facebook không phản hồi hoặc đang giới hạn, chưa kết luận'
};
const _fbcQueue = [];                       // UID chờ gửi
const _fbcWaiters = new Map();              // uid → [resolve] (gộp UID trùng đang chờ)
const _fbcCache = new Map();                // uid → { r, exp }
const _fbcStats = { since: Date.now(), checked: 0, live: 0, die: 0, skip: 0, cache_hit: 0, fb_requests: 0 };
let _fbcActive = 0, _fbcTimer = null;

// GET thô tới graph.facebook.com → { code, text } | null (lỗi mạng / timeout tổng)
function _fbcGet(p) {
  return new Promise((resolve) => {
    let done = false;
    const finish = v => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
    _fbcStats.fb_requests++;
    const req = https.request({ hostname: 'graph.facebook.com', path: p, method: 'GET', agent: fbCheckAgent, timeout: FBC.TIMEOUT }, res => {
      const chunks = []; let size = 0;
      res.on('data', c => { size += c.length; if (size > 2 * 1024 * 1024) { req.destroy(); finish(null); } else chunks.push(c); });
      res.on('end', () => finish({ code: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', () => finish(null));
    });
    const t = setTimeout(() => { req.destroy(); finish(null); }, FBC.TIMEOUT + 1000); // trần thời gian TỔNG
    req.on('error', () => finish(null));
    req.on('timeout', () => { req.destroy(); finish(null); });
    req.end();
  });
}

// Phân loại 1 object picture → {status, reason} | null (không nhận ra = không kết luận)
function _fbcClassify(d) {
  if (!d || typeof d !== 'object' || !d.data || typeof d.data.url !== 'string') return null;
  let u; try { u = new URL(d.data.url); } catch (_) { return null; }
  if (/^scontent[.-][a-z0-9.-]*\.fbcdn\.net$/i.test(u.hostname)) return { status: 'live', reason: 'avatar' };
  if (u.hostname === 'static.xx.fbcdn.net' && u.pathname.startsWith('/rsrc.php/')) return { status: 'die', reason: 'locked_or_deleted' };
  return null;
}

// Lỗi "UID X không tồn tại" → trả X; lỗi khác → null
function _fbcNotFoundId(j) {
  const e = j && j.error;
  if (!e || e.code !== 100 || e.error_subcode !== 33) return null;
  const m = /Object with ID '(\d+)' does not exist/.exec(String(e.message || ''));
  return m ? m[1] : null;
}

// Gọi lô ≤50 UID. Trả Map uid → {status, reason} chỉ cho UID có tín hiệu rõ ràng.
async function _fbcFetchBatch(uids) {
  const out = new Map();
  let pending = uids.slice();
  for (let round = 0; pending.length && round < 10; round++) {
    const r = await _fbcGet(`/picture?ids=${pending.join(',')}&redirect=false`);
    if (!r) break;
    let j; try { j = JSON.parse(r.text); } catch (_) { break; } // HTML chặn / rate-limit → không đoán
    if (j && j.error) {
      const bad = _fbcNotFoundId(j);
      if (bad && pending.includes(bad)) {
        out.set(bad, { status: 'die', reason: 'not_found' });
        pending = pending.filter(u => u !== bad);
        continue;
      }
      break; // lỗi khác → phần còn lại để thử lại / skip
    }
    for (const u of pending) { const c = _fbcClassify(j && j[u]); if (c) out.set(u, c); }
    pending = [];
  }
  return out;
}

// Xác nhận lại DIE bằng request đơn riêng
async function _fbcConfirmDie(uid) {
  const r = await _fbcGet(`/${uid}/picture?redirect=false`);
  if (!r) return null;
  let j; try { j = JSON.parse(r.text); } catch (_) { return null; }
  if (j && j.error) return _fbcNotFoundId(j) === uid ? { status: 'die', reason: 'not_found' } : null;
  return _fbcClassify(j);
}

async function _fbcResolve(uids) {
  const res = await _fbcFetchBatch(uids);
  const dies = [...res].filter(([, v]) => v.status === 'die').map(([k]) => k);
  await Promise.all(dies.map(async uid => {
    const c = await _fbcConfirmDie(uid);
    if (!c) res.set(uid, { status: 'skip', reason: 'unconfirmed' });
    else if (c.status !== 'die') res.set(uid, { status: 'skip', reason: 'conflict' });
  }));
  return res;
}

async function _fbcRunJob(chunk) {
  let res = new Map();
  try {
    res = await _fbcResolve(chunk);
    const left = chunk.filter(u => !res.has(u) || res.get(u).status === 'skip');
    if (left.length) {
      await new Promise(r => setTimeout(r, 400));
      const r2 = await _fbcResolve(left);
      for (const [k, v] of r2) if (v.status !== 'skip' || !res.has(k)) res.set(k, v);
    }
  } catch (e) { console.error('[fb-check] job lỗi: ' + (e && e.message)); }
  finally {
    const now = Date.now();
    for (const u of chunk) {
      const r = res.get(u) || { status: 'skip', reason: 'fb_no_response' };
      _fbcStats.checked++; _fbcStats[r.status]++;
      if (r.status !== 'skip') {
        _fbcCache.set(u, { r, exp: now + FBC.CACHE_MS });
        if (_fbcCache.size > FBC.CACHE_MAX) { let n = 0; for (const k of _fbcCache.keys()) { _fbcCache.delete(k); if (++n >= 1000) break; } }
      }
      const ws = _fbcWaiters.get(u) || [];
      _fbcWaiters.delete(u);
      for (const w of ws) w(r);
    }
  }
}

function _fbcPump(force) {
  while (_fbcActive < FBC.MAX_PAR && (_fbcQueue.length >= FBC.BATCH || (force && _fbcQueue.length))) {
    const chunk = _fbcQueue.splice(0, FBC.BATCH);
    _fbcActive++;
    _fbcRunJob(chunk).finally(() => { _fbcActive--; _fbcPump(true); });
  }
  if (_fbcQueue.length && !_fbcTimer && _fbcActive < FBC.MAX_PAR) {
    _fbcTimer = setTimeout(() => { _fbcTimer = null; _fbcPump(true); }, FBC.FLUSH_MS);
  }
}

// Check 1 UID (đã validate) → Promise<{status, reason, cached?}>
function fbcCheck(uid, fresh) {
  if (!fresh) {
    const c = _fbcCache.get(uid);
    if (c && c.exp > Date.now()) { _fbcStats.cache_hit++; return Promise.resolve(Object.assign({ cached: true }, c.r)); }
  }
  return new Promise(resolve => {
    const ws = _fbcWaiters.get(uid);
    if (ws) { ws.push(resolve); return; }
    _fbcWaiters.set(uid, [resolve]);
    _fbcQueue.push(uid);
    _fbcPump(false);
  });
}

// Tách UID từ input: JSON {uids:[..]} | [..] | text mỗi dòng 1 acc ("uid|pass|..." hoặc "mail:uid")
function fbcParseInput(body) {
  const s = String(body || '').trim();
  let items = null;
  if (s.startsWith('{') || s.startsWith('[')) {
    const j = JSON.parse(s);
    items = Array.isArray(j) ? j : (Array.isArray(j.uids) ? j.uids : null);
    if (!items) throw new Error('NO_UIDS');
    return { items: items.map(v => String(v == null ? '' : v).trim()), fresh: !Array.isArray(j) && !!j.fresh };
  }
  items = s.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
    const tok = l.split(/[|:;,\s]+/).find(t => /^\d{5,20}$/.test(t));
    return tok || l;
  });
  return { items, fresh: false };
}

async function fbcCheckMany(items, fresh) {
  const t0 = Date.now();
  const seen = new Set(), uids = [], invalid = [];
  for (const it of items) {
    if (!FBC_UID.test(it)) { if (invalid.length < 200) invalid.push(it.slice(0, 64)); continue; }
    if (!seen.has(it)) { seen.add(it); uids.push(it); }
  }
  const rs = await Promise.all(uids.map(u => fbcCheck(u, fresh)));
  const results = [], live_uids = [], die_uids = [], skip_uids = [];
  rs.forEach((r, i) => {
    const uid = uids[i];
    results.push({ uid, status: r.status, live: r.status === 'live', reason: r.reason, note: FBC_NOTE[r.reason] || '', cached: !!r.cached });
    (r.status === 'live' ? live_uids : r.status === 'die' ? die_uids : skip_uids).push(uid);
  });
  return { total: uids.length, live: live_uids.length, die: die_uids.length, skip: skip_uids.length,
           invalid, ms: Date.now() - t0, live_uids, die_uids, skip_uids, results };
}

// ═════════════════════════════════════════════════════════════════════════════
// QUẢN LÝ ACCOUNT — multi-folder, backup upload
// ═════════════════════════════════════════════════════════════════════════════
// acc-config.json: { folders: { "main": { accounts: [...] }, "backup": {...} } }
let ACC_FOLDERS = Object.create(null); // 🛡 object không prototype: chặn prototype pollution qua tên thư mục
const SAFE_ACC_FOLDER = /^[a-zA-Z0-9_\-]{1,50}$/;
// 🛡 Tên dành riêng của JavaScript. SAFE_ACC_FOLDER/SAFE_COLLECTION cho phép dấu gạch dưới nên
// KHÔNG chặn được "__proto__" — phải lọc riêng trước khi index vào ACC_FOLDERS/IMG_COLLECTIONS.
const RESERVED_KEY = /^(__proto__|constructor|prototype)$/;
function isBadKey(v) { return typeof v !== 'string' || RESERVED_KEY.test(v); }
const SAFE_BACKUP_NAME = /^[\w\-\.]{1,200}\.(zip|tar|gz|tar\.gz|adbk|ab|bak|json|txt)$/i;
// 🛡 uid đi thẳng vào path.join(ACC_DIR, folder, 'file', uid) (streamMultipart/getBackupFiles) và
// vào onclick="..." của admin → phải chặn path separator + nháy + ký tự điều khiển.
// Charset rộng rãi có chủ đích (số / email / mã tự đặt) để KHÔNG phá client cũ:
// 18.444 uid hiện có đều thuần số → nằm gọn trong tập này, không record nào bị từ chối.
// Thư mục NỘI BỘ trong accounts/ — không phải folder account, ẩn khỏi admin và server
// KHÔNG bao giờ ghi vào. Quy ước: tên bắt đầu bằng '_'. Tổng quát hoá ca '_trash' vốn
// đã được đặc cách sẵn, nay gộp thêm các bản backup thủ công (_backup-bug-*,
// _backup-phantom-*) — chúng chứa snapshot dạng '<folder>.accounts.json' mà loader không
// đọc, nên trước đây hiện lên admin thành folder 0 account trông như folder ma, đồng thời
// bị saveAccounts() ghi đè 'accounts.json' rỗng vào giữa thư mục backup.
function isInternalAccDir(name) { return String(name || '').startsWith('_'); }
const SAFE_ACC_UID = /^[A-Za-z0-9_@.\-]{1,128}$/;
function isSafeAccUid(u) {
  const s = String(u == null ? '' : u).trim();
  return !!s && s !== '.' && s !== '..' && !s.includes('..') && SAFE_ACC_UID.test(s);
}

// SAFE single-folder load — dùng cho cả startup loadAccounts + lazy load trong PUT
// Trả về true nếu load thành công (có data), false nếu file không tồn tại / corrupt.
function loadAccFolderFromDisk(name) {
  try {
    const jsonFile = path.join(ACC_DIR, name, 'accounts.json');
    if (!fs.existsSync(jsonFile)) return false;
    const txt = fs.readFileSync(jsonFile, 'utf8');
    let data;
    try { data = JSON.parse(txt); }
    catch (e) {
      // CORRUPT — KHÔNG được silent reset = []. Backup file + log loud → data còn cứu được.
      try {
        const backup = jsonFile + '.corrupt-' + Date.now();
        fs.renameSync(jsonFile, backup);
        console.error('[acc] CORRUPT accounts.json folder=' + name + ' → backed up to ' + path.basename(backup) + ' err=' + e.message);
      } catch (_) { console.error('[acc] CORRUPT accounts.json folder=' + name + ' (backup failed): ' + e.message); }
      data = loadFromBak(jsonFile, 'accounts.json folder=' + name);
      if (data === undefined) return false;
    }
    ACC_FOLDERS[name] = { accounts: Array.isArray(data) ? data : (data.accounts || []) };
    // Load folder config
    const cfgFile = path.join(ACC_DIR, name, 'config.json');
    if (fs.existsSync(cfgFile)) {
      try {
        const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
        ACC_FOLDERS[name].delete_after_fetch = !!cfg.delete_after_fetch;
      } catch (_) {}
    }
    if (ACC_FOLDERS[name].delete_after_fetch === undefined) ACC_FOLDERS[name].delete_after_fetch = false;
    return true;
  } catch (_) { return false; }
}

function loadAccounts() {
  try {
    if (!fs.existsSync(ACC_DIR)) fs.mkdirSync(ACC_DIR, { recursive: true });
    const dirs = fs.readdirSync(ACC_DIR, { withFileTypes: true })
      .filter(d => d.isDirectory() && !isInternalAccDir(d.name)).map(d => d.name);
    for (const name of dirs) {
      if (!loadAccFolderFromDisk(name)) {
        // File không tồn tại HOẶC corrupt (đã backup) → init empty
        ACC_FOLDERS[name] = { accounts: [], delete_after_fetch: false };
      }
    }
  } catch (_) { ACC_FOLDERS = Object.create(null); }
}

// Write queue per folder — ghi tuần tự, tránh corrupt khi 1000 phone gọi cùng lúc
const _accSaveQueue = {};  // { folderName: Promise }

function saveAccFolder(folderName, allowEmpty) {
  try {
    // ⚠ Thứ tự QUAN TRỌNG: kiểm tra folder còn tồn tại TRƯỚC khi mkdir.
    // Bản cũ mkdir trước rồi mới `if (!folder) return` → một save đã xếp hàng
    // (queueSaveAccFolder) mà chạy SAU khi folder vừa bị xoá sẽ tạo lại thư mục rỗng.
    // loadAccounts() lúc restart quét thấy thư mục đó → folder ma 0 account hiện trong admin.
    // Tái hiện được: xoá folder ngay sau một /put → thư mục sống lại.
    const folder = ACC_FOLDERS[folderName];
    if (!folder) return;
    const dir = path.join(ACC_DIR, folderName);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const jsonFile = path.join(dir, 'accounts.json');
    const ramCount = Array.isArray(folder.accounts) ? folder.accounts.length : 0;
    // 🛡 SAFETY NET: nếu RAM=0 record nhưng disk file có data (>200 bytes JSON) →
    // REFUSE save → tránh mất sạch data do bug ngầm còn sót.
    // allowEmpty=true: thao tác XÓA CÓ CHỦ Ý (consume delete_after_fetch acc cuối, delete/delete-all/
    // delete-by-status) → cho phép ghi rỗng hợp lệ (acc đã vào thùng rác, không mất data).
    if (!allowEmpty && ramCount === 0 && fs.existsSync(jsonFile)) {
      try {
        const st = fs.statSync(jsonFile);
        if (st.size > 200) {
          console.error('[acc] 🛑 REFUSE save folder=' + folderName + ' — RAM empty nhưng disk có ' + st.size + ' bytes. KHÔNG ghi đè (tránh mất data).');
          return;
        }
      } catch (_) {}
    }
    const tmp = jsonFile + '.tmp';
    writeDurableSync(tmp, JSON.stringify(folder.accounts || [])); // compact + fsync chống mất điện
    commitWithBak(tmp, jsonFile);
  } catch (e) { console.error('[acc] save error:', e.message); }
}

// Queue save — đảm bảo ghi tuần tự per folder, không đè nhau
function queueSaveAccFolder(folderName, allowEmpty) {
  const prev = _accSaveQueue[folderName] || Promise.resolve();
  _accSaveQueue[folderName] = prev.then(() => {
    return new Promise(resolve => {
      try { saveAccFolder(folderName, allowEmpty); } catch (_) {}
      resolve();
    });
  }).catch(() => {});
}

function saveAccFolderConfig(folderName) {
  try {
    // Cùng lỗi thứ tự như saveAccFolder — kiểm tra folder trước, mkdir sau.
    const folder = ACC_FOLDERS[folderName];
    if (!folder) return;
    const dir = path.join(ACC_DIR, folderName);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const cfgFile = path.join(dir, 'config.json');
    const tmp = cfgFile + '.tmp';
    writeDurableSync(tmp, JSON.stringify({ delete_after_fetch: !!folder.delete_after_fetch }, null, 2));
    atomicRename(tmp, cfgFile);
  } catch (e) { console.error('[acc] save config error:', e.message); }
}

function saveAccounts() {
  for (const name of Object.keys(ACC_FOLDERS)) saveAccFolder(name);
}

// ─── TRASH SYSTEM — lấy xong xóa → chuyển vào thùng rác, 30 ngày tự xóa ────
const ACC_TRASH_DIR = path.join(ACC_DIR, '_trash');
const ACC_TRASH_DAYS = 30;
let ACC_TRASH = []; // [{ folder, uid, account, files_dir, moved_at }]

function loadAccTrash() {
  try {
    if (!fs.existsSync(ACC_TRASH_DIR)) fs.mkdirSync(ACC_TRASH_DIR, { recursive: true });
    const f = path.join(ACC_TRASH_DIR, 'trash.json');
    if (!fs.existsSync(f)) return;
    try {
      const data = JSON.parse(fs.readFileSync(f, 'utf8'));
      ACC_TRASH = Array.isArray(data) ? data : [];
    } catch (e) {
      // 🛡 CORRUPT trash.json → backup file thay vì silent reset (mất data trash vĩnh viễn).
      try {
        const backup = f + '.corrupt-' + Date.now();
        fs.renameSync(f, backup);
        console.error('[acc-trash] CORRUPT trash.json → backed up to ' + path.basename(backup) + ' err=' + e.message);
      } catch (_) {}
      const fromBak = loadFromBak(f, 'trash.json');
      ACC_TRASH = Array.isArray(fromBak) ? fromBak : [];
    }
  } catch (_) { ACC_TRASH = []; }
}

// allowEmpty=true: thao tác LÀM RỖNG CÓ CHỦ Ý (delete-all / restore-all / xoá item cuối).
// Không có tham số này, REFUSE-empty bên dưới chặn nhầm → disk giữ nguyên data cũ → sau
// pm2 restart toàn bộ item "đã xoá vĩnh viễn" HỒI SINH (đã tái hiện được 100%).
// Đúng bằng pattern đã áp dụng cho saveAccFolder(folderName, allowEmpty) — nay đồng bộ cho trash.
function saveAccTrash(allowEmpty) {
  try {
    if (!fs.existsSync(ACC_TRASH_DIR)) fs.mkdirSync(ACC_TRASH_DIR, { recursive: true });
    const f = path.join(ACC_TRASH_DIR, 'trash.json');
    // 🛡 SAFETY NET: nếu RAM=[] mà disk file >200 bytes → REFUSE save (tránh wipe).
    if (!allowEmpty && (!ACC_TRASH || ACC_TRASH.length === 0) && fs.existsSync(f)) {
      try {
        const st = fs.statSync(f);
        if (st.size > 200) {
          console.error('[acc-trash] 🛑 REFUSE save — RAM empty nhưng disk có ' + st.size + ' bytes. KHÔNG ghi đè.');
          return;
        }
      } catch (_) {}
    }
    const tmp = f + '.tmp';
    writeDurableSync(tmp, JSON.stringify(ACC_TRASH)); // compact + fsync chống file toàn byte 0
    commitWithBak(tmp, f);
  } catch (e) { console.error('[acc-trash] save error:', e.message); }
}

// skipSave=true: caller đang loop hàng nghìn acc (delete-all / delete-by-status) và sẽ tự gọi
// saveAccTrash() MỘT lần sau vòng lặp. Không có nó, mỗi acc ghi lại TOÀN BỘ trash.json đang phình
// dần → xoá 6645 acc ≈ 6645 lần ghi ~0.5MB = vài GB I/O sync, server treo.
// Mặc định undefined = giữ nguyên hành vi cũ (ghi ngay) → mọi caller cũ không đổi.
function moveToTrash(folderName, uid, account, skipSave) {
  try {
    const trashId = folderName + '_' + uid + '_' + Date.now();
    // 🛡 srcDir đi vào fs.rmSync(recursive) ở timeout bên dưới. uid="..": srcDir trở thành
    // accounts/<folder> → XOÁ SẠCH CẢ FOLDER. Hiện upsertAccount đã chặn uid bẩn từ cổng vào
    // (đã quét 18.446 bản ghi: 0 uid bẩn) nhưng đường xoá đệ quy phải tự có rào của nó.
    const srcDir = safeJoin(ACC_DIR, folderName, 'file', uid);
    const dstDir = safeJoin(ACC_TRASH_DIR, 'files', trashId);
    if (!srcDir || !dstDir) {
      console.error('[acc-trash] ⚠ SECURITY bỏ qua move: đường dẫn không hợp lệ folder=' +
        JSON.stringify(String(folderName).slice(0, 64)) + ' uid=' + JSON.stringify(String(uid).slice(0, 64)));
      return;
    }
    // Copy files sang trash (giữ gốc cho phone kịp download)
    let movedAtMs = 0;
    if (fs.existsSync(srcDir)) {
      fs.mkdirSync(dstDir, { recursive: true });
      // ⚡ HARD LINK thay vì copy: _trash cùng ổ → tức thì, 0 byte thêm. Bản copy cũ chép đồng bộ
      // 37–120MB/acc → delete-all folder 500 acc = ~60GB copy, treo server nhiều phút + x2 dung lượng.
      // /put ghi file mới qua staging + rename (inode mới) nên không bao giờ sửa đè nội dung link.
      for (const f of fs.readdirSync(srcDir)) {
        const s = path.join(srcDir, f), d = path.join(dstDir, f);
        try { fs.linkSync(s, d); } catch (_) { fs.copyFileSync(s, d); }
      }
      movedAtMs = Date.now();
      // 🛡 RACE FIX: Xóa file gốc sau 60s — NHƯNG check mtime trước.
      // Nếu user re-add account UID này trong 60s, srcDir có file mới → KHÔNG xoá
      // (mtime của dir update khi có file thêm/xoá → so sánh với mốc movedAtMs).
      setTimeout(() => {
        try {
          if (!fs.existsSync(srcDir)) return;
          const st = fs.statSync(srcDir);
          if (st.mtimeMs > movedAtMs + 1000) {
            console.error('[acc-trash] SKIP delete srcDir folder=' + folderName + ' uid=' + uid + ' (re-add detected, mtime>moveTs)');
            return;
          }
          fs.rmSync(srcDir, { recursive: true, force: true });
        } catch(_){}
      }, 60000);
    }
    ACC_TRASH.push({
      folder: folderName,
      uid,
      account,
      trash_id: trashId,
      moved_at: nowVN(),
      expires_at: new Date(Date.now() + ACC_TRASH_DAYS * 86400000).toISOString()
    });
    if (!skipSave) saveAccTrash();
  } catch (e) { console.error('[acc-trash] move error:', e.message); }
}

function cleanupAccTrash() {
  try {
    const now = Date.now();
    const before = ACC_TRASH.length;
    ACC_TRASH = ACC_TRASH.filter(item => {
      const expires = new Date(item.expires_at).getTime();
      if (now >= expires) {
        // Xóa files backup vĩnh viễn
        // 🛡 rmSync đệ quy — trash_id phải qua safeJoin. Đường dẫn bẩn: KHÔNG xoá gì trên đĩa,
        // nhưng bản ghi đã quá hạn thì vẫn bỏ khỏi danh sách như cũ.
        const dir = safeJoin(ACC_TRASH_DIR, 'files', item.trash_id);
        if (!dir) console.error('[acc-trash] ⚠ bỏ qua xoá file, trash_id không hợp lệ: ' + JSON.stringify(String(item.trash_id).slice(0, 64)));
        else if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
        return false;
      }
      return true;
    });
    if (ACC_TRASH.length !== before) saveAccTrash(true); // hết hạn 30 ngày → rỗng hợp lệ
  } catch (e) { console.error('[acc-trash] cleanup error:', e.message); }
}

// Chạy cleanup mỗi 1 giờ
setInterval(cleanupAccTrash, 3600000);

// ─── TRASH như FOLDER chuẩn — helper (chỉ ĐỌC, ẩn khỏi admin UI) ───
// Cho phép call /acc/trash/:folder/* y như /acc/:folder/* nhưng trỏ vào thùng rác.
const _trashTs = x => Number(String(x.trash_id).split('_').pop()) || 0;
function trashItemsByFolder(folderName) {
  const items = folderName ? ACC_TRASH.filter(t => t.folder === folderName) : [...ACC_TRASH];
  return items.sort((a, b) => _trashTs(b) - _trashTs(a)); // mới nhất lên trên
}
function trashFindByUid(folderName, uid) {
  // 1 uid có thể bị xóa nhiều lần → trả bản MỚI NHẤT (list đã sort desc)
  return trashItemsByFolder(folderName).find(t =>
    String(t.uid) === String(uid) || String((t.account || {}).uid) === String(uid)) || null;
}
function trashFilesOf(trashId, urlBuilder) {
  const dir = path.join(ACC_TRASH_DIR, 'files', trashId);
  let files = [];
  try {
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) {
      try {
        const s = fs.statSync(path.join(dir, f));
        if (s.isFile()) files.push({ name: f, size: s.size, url: urlBuilder(f) });
      } catch (_) {}
    }
  } catch (_) {}
  return files;
}

// ─── Cache danh sách file thùng rác (write-once theo trash_id) ───
// File trong _trash/files/<trash_id>/ chỉ tạo 1 lần lúc moveToTrash, không đổi.
// Cache để /acc/trash/list khỏi stat lại disk mọi item mỗi request (~400ms → ~5ms).
// KHÔNG cần invalidate khi restore/delete: item bị gỡ khỏi ACC_TRASH nên list không trỏ tới nữa.
const _trashFilesCache = {}; // trash_id -> [{ name, size }]
function trashFilesCached(trashId) {
  const hit = _trashFilesCache[trashId];
  if (hit) return hit;
  const filesDir = path.join(ACC_TRASH_DIR, 'files', trashId);
  let files = [];
  if (fs.existsSync(filesDir)) {
    try {
      files = fs.readdirSync(filesDir).filter(f => {
        try { return fs.statSync(path.join(filesDir, f)).isFile(); } catch (_) { return false; }
      }).map(f => ({ name: f, size: fs.statSync(path.join(filesDir, f)).size }));
    } catch (_) {}
  }
  _trashFilesCache[trashId] = files;
  return files;
}
// Sweep mỗi 1 giờ: xoá entry cache của trash_id không còn trong ACC_TRASH (đã restore/delete/hết hạn).
setInterval(() => {
  try {
    const live = new Set(ACC_TRASH.map(t => t.trash_id));
    for (const k of Object.keys(_trashFilesCache)) if (!live.has(k)) delete _trashFilesCache[k];
  } catch (_) {}
}, 3600000).unref();

// ─── DỌN THƯ MỤC MỒ CÔI trong _trash/files (2026-11-30) ───
// cleanupAccTrash() chỉ duyệt mục CÓ trong trash.json. trash.json từng bị ghi hỏng → reset [] →
// thư mục file mất sổ theo dõi, không bao giờ hết hạn. Sweep này xoá thư mục KHÔNG có trong
// ACC_TRASH, tên đúng dạng trash_id (<folder>_<uid>_<13 số ms>), và CẢ mốc trong tên lẫn mtime
// đều quá ACC_TRASH_DAYS. Async từng thư mục → không chặn event loop.
let _trashOrphanSweeping = false;
async function sweepTrashOrphanDirs() {
  if (_trashOrphanSweeping) return null;
  _trashOrphanSweeping = true;
  const out = { scanned: 0, removed: 0, bytes: 0, errors: 0 };
  try {
    const base = path.join(ACC_TRASH_DIR, 'files');
    if (!fs.existsSync(base)) return out;
    const cutoff = Date.now() - ACC_TRASH_DAYS * 86400000;
    const ents = await fs.promises.readdir(base, { withFileTypes: true });
    for (const d of ents) {
      if (!d.isDirectory()) continue;
      out.scanned++;
      const m = /_(\d{13})$/.exec(d.name);
      if (!m || Number(m[1]) >= cutoff) continue;
      if (ACC_TRASH.some(t => t.trash_id === d.name)) continue; // đọc lại mỗi lần: ACC_TRASH có thể đổi giữa chừng
      const dir = safeJoin(ACC_TRASH_DIR, 'files', d.name);
      if (!dir) continue;
      try {
        const st = await fs.promises.stat(dir);
        if (st.mtimeMs >= cutoff) continue;
        let sz = 0;
        for (const f of await fs.promises.readdir(dir)) {
          try { sz += (await fs.promises.stat(path.join(dir, f))).size; } catch (_) {}
        }
        await fs.promises.rm(dir, { recursive: true, force: true });
        out.removed++; out.bytes += sz;
      } catch (_) { out.errors++; }
    }
    if (out.removed) console.log('[acc-trash] dọn ' + out.removed + ' thư mục mồ côi quá ' + ACC_TRASH_DAYS +
      ' ngày, giải phóng ' + (out.bytes / 1073741824).toFixed(2) + 'GB' + (out.errors ? ', lỗi ' + out.errors : ''));
  } catch (e) { console.error('[acc-trash] orphan sweep error:', e.message); }
  finally { _trashOrphanSweeping = false; }
  return out;
}
// Lần đầu 2 phút sau khởi động (kèm cleanupAccTrash — vốn phải chờ 1 giờ mới chạy lần đầu), rồi mỗi 6 giờ.
setTimeout(() => { cleanupAccTrash(); sweepTrashOrphanDirs(); }, 120000).unref();
setInterval(sweepTrashOrphanDirs, 6 * 3600000).unref();

function getAccFolder(name) {
  if (!ACC_FOLDERS[name]) return null;
  return ACC_FOLDERS[name];
}

function upsertAccount(folderName, data) {
  const folder = ACC_FOLDERS[folderName];
  if (!folder) return false;
  const uid = String(data.uid || '').trim();
  if (!uid) return false;
  // 🛡 Chặn uid độc TỪ GỐC (lưu 1 lần, đọc/ render nhiều nơi):
  //  - path traversal: uid vào path.join(...,'file',uid) khi upload file backup
  //  - stored XSS: uid được nội suy vào onclick="..." của admin.html
  // Trả false thay vì 400 cả request → 1 record rác không làm hỏng cả batch 100 acc của Check Live.
  if (!isSafeAccUid(uid)) {
    console.error('[acc] ⚠ SECURITY từ chối uid không hợp lệ folder=' + folderName + ' uid=' + JSON.stringify(uid.slice(0, 64)));
    return false;
  }
  const now = nowVN();
  if (!Array.isArray(folder.accounts)) folder.accounts = [];
  const idx = folder.accounts.findIndex(a => a.uid === uid);
  if (idx >= 0) {
    const acc = folder.accounts[idx];
    if (data.passwd !== undefined)   acc.passwd   = data.passwd;
    if (data.twofa !== undefined)    acc.twofa    = data.twofa;
    if (data['2fa'] !== undefined)   acc.twofa  = data['2fa'];
    if (data.towfa !== undefined)    acc.twofa  = data.towfa;
    if (data.cookie !== undefined)   acc.cookie   = data.cookie;
    if (data.token !== undefined)    acc.token    = data.token;
    if (data.mail !== undefined)     acc.mail     = data.mail;
    if (data.passmail !== undefined) acc.passmail = data.passmail;
    if (data.id_mail !== undefined)  acc.id_mail  = data.id_mail;
    if (data.token_mail !== undefined) acc.token_mail = data.token_mail;
    if (data.note !== undefined)     acc.note     = data.note;
    if (data.status !== undefined)   acc.status   = data.status;
    // Không cập nhật updated_at nếu chỉ update status
    const onlyStatus = Object.keys(data).filter(k=>k!=='uid').every(k=>k==='status');
    if (!onlyStatus) acc.updated_at = now;
  } else {
    // 🛡 CHỐNG PHANTOM/MẤT DATA: KHÔNG tạo acc MỚI từ update chỉ có status (không kèm credential).
    // Vd: trang cũ chưa load → Check Live mark die cho uid ĐÃ BỊ XOÁ → /put {uid,status:die}
    // → trước đây tạo shell rỗng (chỉ uid) "hồi sinh" acc đã xoá, mất sạch data. Giờ bỏ qua.
    const hasRealData = data.passwd || data.cookie || data.token || data.mail
      || data.twofa || data['2fa'] || data.towfa || data.passmail || data.id_mail || data.token_mail || data.note;
    if (!hasRealData) return false; // chỉ {uid,status} cho uid không tồn tại → KHÔNG tạo shell rỗng
    folder.accounts.push({
      uid, passwd: data.passwd||'', twofa: data.twofa||data['2fa']||data.towfa||'',
      cookie: data.cookie||'', token: data.token||'',
      mail: data.mail||'', passmail: data.passmail||'',
      id_mail: data.id_mail||'', token_mail: data.token_mail||'',
      // created_at: updated_at bị ghi đè mỗi lần GET/consume nên mất dấu ngày upload gốc —
      // chính vì vậy không truy được lần upload hỏng của 61591611652580. Chỉ set 1 lần, không đụng lại.
      note: data.note||'', status: data.status||'', created_at: now, updated_at: now
    });
  }
  return true;
}

// Backup files cache — tránh scan disk mỗi request
const backupCache = {};
const BACKUP_CACHE_TTL = 60000; // 60s

function getBackupFiles(folderName, uid) {
  if (!uid) return [];
  const cacheKey = `${folderName}/${uid}`;
  const cached = backupCache[cacheKey];
  if (cached && Date.now() - cached.ts < BACKUP_CACHE_TTL) return cached.files;

  // 🛡 PATH TRAVERSAL (đã PoC): uid tới THẲNG từ query ?uids= của /acc/:folder/files mà không
  // qua isSafeAccUid → "..%2F..%2F.." liệt kê được tên + dung lượng file của thư mục BẤT KỲ trên
  // ổ đĩa. safeJoin chặn mọi segment chứa dấu phân cách hoặc "..", nhưng vẫn cho qua uid lạ đời
  // của data cũ (không phá record nào đang có).
  const dir = safeJoin(ACC_DIR, folderName, 'file', uid);
  if (!dir) {
    backupCache[cacheKey] = { files: [], ts: Date.now() };
    return [];
  }
  let files = [];
  try {
    if (fs.existsSync(dir)) {
      const entries = fs.readdirSync(dir);
      for (const f of entries) {
        try {
          const s = fs.statSync(path.join(dir, f));
          if (s.isFile()) files.push({ name: f, size: s.size, url: `/acc/${encodeURIComponent(folderName)}/download/${encodeURIComponent(uid)}/${encodeURIComponent(f)}` });
        } catch(_) {}
      }
    }
  } catch(_) {}
  backupCache[cacheKey] = { files, ts: Date.now() };
  return files;
}
function invalidateBackupCache(folderName, uid) {
  delete backupCache[`${folderName}/${uid}`];
}
// 🛡 Chống leak RAM: backupCache chỉ ghi/đè khi đọc, entry hết TTL (và entry của uid
// đã bị xoá) không bao giờ tự biến mất → phình dần. Quét xoá entry quá hạn mỗi 60s.
setInterval(() => {
  const now = Date.now();
  for (const k of Object.keys(backupCache)) {
    const c = backupCache[k];
    if (!c || now - c.ts > BACKUP_CACHE_TTL) delete backupCache[k];
  }
}, BACKUP_CACHE_TTL).unref();

// Stream multipart — ghi file trực tiếp xuống disk, không buffer toàn bộ RAM
// ─── Upload multipart NGUYÊN TỬ ─────────────────────────────────────────────
// Bản cũ commit account NGAY khi parse xong part `data` (nằm đầu body) rồi mới ghi
// file (nằm cuối body). Hai việc đó độc lập nhau nên đứt mạng giữa chừng để lại 3
// trạng thái lệch: acc có trong RAM mà không có trên đĩa, .adbk cụt nằm lại, phone
// không nhận response. Đúng dấu vết của Hotmail-22-5/61591611652580: record đầy đủ,
// zero file, thư mục file/ không hề bị đụng tới.
//
// Bản này: MỌI part file ghi vào .pending/<stage>/ tạm; chỉ khi request kết thúc
// TRỌN VẸN mới upsertAccount + rename file vào file/<uid>/. Đứt giữa chừng → xoá
// sạch staging, reject → route trả 400 → cả 2 client lua đều retry (chúng check
// `code == 200 or 201`).
// Thêm: file part tới TRƯỚC part data cũng không mất nữa, vì lúc ghi tạm chưa cần uid.
const ACC_PENDING = '.pending';
let _uploadSeq = 0;

// Dọn staging mồ côi (server bị kill giữa lúc upload) — chạy 1 lần lúc khởi động.
function cleanupPendingUploads() {
  try {
    if (!fs.existsSync(ACC_DIR)) return;
    let n = 0;
    for (const d of fs.readdirSync(ACC_DIR, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const p = path.join(ACC_DIR, d.name, ACC_PENDING);
      if (fs.existsSync(p)) { fs.rmSync(p, { recursive: true, force: true }); n++; }
    }
    if (n) console.log('[acc] dọn ' + n + ' thư mục .pending mồ côi từ lần chạy trước');
  } catch (e) { console.error('[acc] cleanup pending error:', e.message); }
}

function streamMultipart(req, boundary, folderName, maxBytes) {
  return new Promise((resolve, reject) => {
    const sep = Buffer.from('--' + boundary);
    const crlfcrlf = Buffer.from('\r\n\r\n');
    let buf = Buffer.alloc(0);
    let dataJson = null, parsedData = null;      // parsedData: CHỈ giữ lại, KHÔNG upsert ở đây
    let inBody = false, currentFile = null, headerStr = '';

    // ── Staging ───────────────────────────────────────────────────────────────
    const stageDir = path.join(ACC_DIR, folderName, ACC_PENDING,
      process.pid + '-' + Date.now() + '-' + (++_uploadSeq));
    const staged = [];        // [{ fname, tmpPath }]
    const rejected = [];      // 🛡 tên file bị từ chối vì sai định dạng backup
    let received = 0;         // 🛡 tổng byte đã nhận — đối chiếu với maxBytes
    const streams = [];       // WriteStream đang mở — cần destroy khi abort
    const streamDone = [];    // Promise 'close' của từng stream
    let settled = false, writeFailed = false;

    function openStage(fname) {
      if (!fs.existsSync(stageDir)) fs.mkdirSync(stageDir, { recursive: true });
      // Tiền tố số thứ tự: 2 part cùng filename không đè nhau trên staging
      const tmpPath = path.join(stageDir, staged.length + '_' + fname);
      const ws = fs.createWriteStream(tmpPath);
      staged.push({ fname, tmpPath });
      streams.push(ws);
      streamDone.push(new Promise(res => {
        ws.on('close', res);
        ws.on('error', e => { writeFailed = true; console.error('[acc] lỗi ghi file tạm: ' + e.message); res(); });
      }));
      return ws;
    }

    function wipeStage() { try { fs.rmSync(stageDir, { recursive: true, force: true }); } catch (_) {} }

    function processChunk() {
      while (true) {
        if (!inBody) {
          const sepIdx = buf.indexOf(sep);
          if (sepIdx === -1) break;
          const headerEnd = buf.indexOf(crlfcrlf, sepIdx);
          if (headerEnd === -1) break;
          headerStr = buf.slice(sepIdx + sep.length, headerEnd).toString('utf8');
          buf = buf.slice(headerEnd + 4);

          const nameMatch = headerStr.match(/name="([^"]+)"/);
          const fileMatch = headerStr.match(/filename="([^"]+)"/);

          if (fileMatch && fileMatch[1]) {
            let fname = fileMatch[1].replace(/[^a-zA-Z0-9_\-\.]/g, '_');
            // Sanitize giữ lại dấu chấm → filename=".." sống sót → path.join(dir,'..') = thư mục
            // cha → createWriteStream ném EISDIR ngay trong req.on('data') (ngoài try/catch).
            if (fname === '.' || fname === '..' || fname.includes('..')) fname = '_' + fname.replace(/\./g, '_');
            // 🛡 SAFE_BACKUP_NAME được khai báo từ lâu nhưng KHÔNG chỗ nào dùng → route này nhận
            // file đuôi bất kỳ (.js, .bat, .html). Nay chỉ nhận đuôi backup thật. Đã đối chiếu
            // dữ liệu đang có: 18.478 file .adbk + 8 .tar đều khớp → không client nào bị ảnh hưởng.
            if (!SAFE_BACKUP_NAME.test(fname)) {
              rejected.push(fname.slice(0, 64));
              currentFile = null;      // nuốt phần thân part này, KHÔNG ghi ra đĩa
              inBody = true;
            } else {
              // Ghi tạm — KHÔNG cần biết uid ở thời điểm này (vá luôn ca file gửi trước data).
              currentFile = openStage(fname);
              inBody = true;
            }
          } else if (nameMatch && nameMatch[1] === 'data') {
            inBody = true;
            currentFile = 'data';
          } else {
            inBody = true;
            currentFile = null;
          }
        }

        if (inBody) {
          const nextSep = buf.indexOf(sep);
          if (nextSep === -1) {
            // Chưa thấy boundary tiếp → ghi phần đã có (giữ lại vài byte đề phòng)
            if (buf.length > sep.length + 4) {
              const safe = buf.slice(0, buf.length - sep.length - 4);
              if (currentFile && currentFile !== 'data') currentFile.write(safe);
              else if (currentFile === 'data') { if (!dataJson) dataJson = Buffer.alloc(0); dataJson = Buffer.concat([dataJson, safe]); }
              buf = buf.slice(safe.length);
            }
            break;
          } else {
            const bodyData = buf.slice(0, nextSep - 2); // trừ \r\n trước boundary
            if (currentFile && currentFile !== 'data') {
              currentFile.write(bodyData);
              currentFile.end();
            } else if (currentFile === 'data') {
              if (!dataJson) dataJson = Buffer.alloc(0);
              dataJson = Buffer.concat([dataJson, bodyData]);
              try { parsedData = JSON.parse(dataJson.toString('utf8')); } catch (_) {}
              dataJson = null;
            }
            buf = buf.slice(nextSep);
            inBody = false;
            currentFile = null;
          }
        }
      }
    }

    // ── Commit: chỉ chạy khi request đã kết thúc TRỌN VẸN ─────────────────────
    async function commit() {
      await Promise.all(streamDone);
      if (writeFailed) { wipeStage(); return reject(new Error('Ghi file tạm thất bại')); }

      let count = 0, uploaded = 0, skipped = 0, targetUid = '';
      const j = parsedData;
      if (j) {
        if (j.uid) {
          if (upsertAccount(folderName, j)) count = 1;
          targetUid = String(j.uid).trim();
        } else if (Array.isArray(j.accounts)) {
          for (const acc of j.accounts) { if (upsertAccount(folderName, acc)) count++; }
          if (j.accounts[0] && j.accounts[0].uid) targetUid = String(j.accounts[0].uid).trim();
        }
      }

      if (staged.length) {
        if (targetUid && isSafeAccUid(targetUid)) {
          const dir = path.join(ACC_DIR, folderName, 'file', targetUid);
          try {
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            for (const s of staged) {
              try { atomicRename(s.tmpPath, path.join(dir, s.fname)); uploaded++; }
              catch (e) { skipped++; console.error('[acc] không move được file backup: ' + e.message); }
            }
          } catch (e) { skipped = staged.length; console.error('[acc] không tạo được thư mục file: ' + e.message); }
        } else {
          // Trước đây im lặng vứt file mà vẫn trả status:true → phone tưởng xong.
          skipped = staged.length;
          console.error('[acc] ⚠ bỏ ' + skipped + ' file upload folder=' + folderName +
            ' — uid ' + (targetUid ? 'không hợp lệ: ' + JSON.stringify(targetUid.slice(0, 64)) : 'không có trong part `data`'));
        }
      }
      wipeStage();

      const out = { status: true, updated: count, uploaded,
        total: (ACC_FOLDERS[folderName] || { accounts: [] }).accounts.length };
      // Có file gửi lên mà không lưu được → nói thẳng để client biết mà retry.
      if (skipped) { out.skipped_files = skipped; out.warning = 'Có ' + skipped + ' file không lưu được'; }
      // 🛡 Nói thẳng khi file bị từ chối vì sai đuôi — không im lặng vứt như bản cũ.
      if (rejected.length) {
        out.rejected_files = rejected.length;
        out.warning = (out.warning ? out.warning + '; ' : '') +
          'Có ' + rejected.length + ' file bị từ chối vì sai định dạng backup';
        console.error('[acc] ⚠ từ chối ' + rejected.length + ' file sai đuôi folder=' + folderName +
          ' → ' + JSON.stringify(rejected.slice(0, 5)));
      }
      resolve(out);
    }

    // ── Huỷ: đứt kết nối / lỗi socket → không commit gì cả ────────────────────
    function abortAll(err) {
      if (settled) return;
      settled = true;
      for (const ws of streams) { try { ws.destroy(); } catch (_) {} }
      Promise.all(streamDone).catch(() => {}).then(() => {
        wipeStage();   // xoá sạch file cụt — không để rác .adbk lại như bản cũ
        console.error('[acc] upload bị ngắt giữa chừng folder=' + folderName +
          ' — huỷ toàn bộ, không tạo account, không giữ file (' + staged.length + ' file tạm đã xoá)');
        reject(err instanceof Error ? err : new Error('Upload bị ngắt giữa chừng'));
      });
    }

    req.on('data', chunk => {
      // 🛡 TRẦN DUNG LƯỢNG: trước đây route /put multipart KHÔNG có trần nào — một request ghi
      // thẳng xuống đĩa tới khi đầy ổ C (kéo theo mất data vì mọi save sẽ ENOSPC). abortAll()
      // xoá sạch staging nên không để lại file cụt.
      received += chunk.length;
      if (maxBytes && received > maxBytes) {
        abortAll(new Error('ACC_TOO_LARGE'));
        try { req.destroy(); } catch (_) {}
        return;
      }
      buf = Buffer.concat([buf, chunk]);
      try { processChunk(); } catch (e) { abortAll(e); }
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      // Flush phần còn lại của part cuối
      try {
        if (inBody && currentFile && currentFile !== 'data' && currentFile.writable) {
          const nextSep = buf.indexOf(sep);
          if (nextSep >= 2) currentFile.write(buf.slice(0, nextSep - 2));
          currentFile.end();
        } else if (inBody && currentFile === 'data') {
          const nextSep = buf.indexOf(sep);
          const bodyData = nextSep >= 2 ? buf.slice(0, nextSep - 2) : buf;
          if (!dataJson) dataJson = Buffer.alloc(0);
          dataJson = Buffer.concat([dataJson, bodyData]);
          try { parsedData = JSON.parse(dataJson.toString('utf8')); } catch (_) {}
        }
      } catch (_) {}
      commit().catch(e => { wipeStage(); reject(e); });
    });

    req.on('aborted', () => abortAll(new Error('Client huỷ upload')));
    req.on('error', e => abortAll(e));
    // 'close' bắn cả sau 'end' — cờ settled phân biệt kết thúc bình thường với đứt ngang.
    req.on('close', () => { if (!settled) abortAll(new Error('Kết nối đóng khi upload chưa xong')); });
  });
}

// ─── Init ─────────────────────────────────────────────────────────────────────
loadConfig();
loadDataFiles();
buildJSONCache();
loadBotConfig();
// ── Proxy Manager ────────────────────────────────────────────────────────────
let proxyList = [];
let proxyIndex = 0;
function loadProxyList() {
  const raw = safeParseOrBackup(PROXY_FILE, []);
  proxyList = Array.isArray(raw) ? raw : [];
}
function saveProxyList() { safeAtomicSave(PROXY_FILE, proxyList, { refuseEmpty: true }); }
loadProxyList();
loadIpBanner();
loadUidCookie();
loadUidDie282();
loadLuaConfig();
loadImgConfig();
loadAccounts();
loadAccTrash();
cleanupPendingUploads(); // xoá staging mồ côi nếu lần chạy trước bị kill giữa lúc upload

const ADMIN_HTML = fs.readFileSync(path.join(__dirname, 'admin.html'), 'utf8');
const ADMIN_BUF  = Buffer.from(ADMIN_HTML);
const ADMIN_GZ   = zlib.gzipSync(ADMIN_BUF, { level: 9 });
// ETag theo nội dung → browser revalidate (304) thay vì tải lại 76KB mỗi lần. Đổi file → ETag đổi → tự tươi.
const ADMIN_ETAG = '"' + require('crypto').createHash('sha1').update(ADMIN_GZ).digest('hex').slice(0, 16) + '"';
console.log(`[admin] HTML ${ADMIN_BUF.length} → gzip ${ADMIN_GZ.length} (${Math.round(ADMIN_GZ.length/ADMIN_BUF.length*100)}%) etag ${ADMIN_ETAG}`);
// Pre-cache logo
const LOGO_PATH = path.join(__dirname, 'logo.png');
if (fs.existsSync(LOGO_PATH)) CACHED_LOGO = fs.readFileSync(LOGO_PATH);

// ─── Pinterest Download — state (ngoài request handler) ──────────────────────
const PIN_SCRAPER   = path.join(__dirname, 'pinterest_scraper.py');
const PIN_IMAGES    = path.join(__dirname, 'images');
const PIN_PHOTOS    = path.join(PIN_IMAGES, 'pinterest_photos');
const PIN_USED      = path.join(PIN_PHOTOS, '_used');
const PIN_CFG_FILE  = path.join(__dirname, 'pinterest-config.json');

function pinReadCfg() {
  try { if (fs.existsSync(PIN_CFG_FILE)) return JSON.parse(fs.readFileSync(PIN_CFG_FILE, 'utf8')); } catch(_){}
  return {};
}
function pinWriteCfg(patch) {
  const cfg = { ...pinReadCfg(), ...patch };
  safeAtomicSave(PIN_CFG_FILE, cfg); // fsync + .bak (file chứa API key)
  return cfg;
}

// ─── Image Fetcher nhiều nguồn (2026-12-02) — image_fetcher.py ───
// Openverse + Wikimedia (không cần key) + Pexels/Pixabay/Unsplash (key miễn phí) + Pinterest Selenium (tuỳ chọn).
// Chống trùng 4 lớp dùng chung images/img-seen.tsv: key nguồn → sha1 → dHash → dHash lật.
const PIN_FETCHER    = path.join(__dirname, 'image_fetcher.py');
const PIN_DUPES      = path.join(PIN_PHOTOS, '_dupes');
const PIN_SEEN_FILE  = path.join(PIN_IMAGES, 'img-seen.tsv');
const PIN_SRC_ALL    = ['openverse', 'wikimedia', 'flickr', 'pexels', 'pixabay', 'unsplash', 'europeana', 'picsum', 'pinterest'];
const PIN_SRC_DEFAULT = ['openverse', 'wikimedia', 'flickr', 'pexels', 'pixabay', 'unsplash', 'europeana'];
const PIN_SRC_KEYED  = ['pexels', 'pixabay', 'unsplash', 'europeana'];
const PIN_SRC_PREFIX = { ov: 'openverse', wm: 'wikimedia', fl: 'flickr', px: 'pexels', pb: 'pixabay', us: 'unsplash', eu: 'europeana', ps: 'picsum', pin: 'pinterest' };
const PIN_IMG_RE     = /\.(jpg|jpeg|png|webp)$/i;
function pinSources(cfg) {
  const keys = cfg.api_keys || {};
  const want = Array.isArray(cfg.sources) && cfg.sources.length ? cfg.sources : PIN_SRC_DEFAULT;
  return want.filter(s => PIN_SRC_ALL.includes(s) && (!PIN_SRC_KEYED.includes(s) || keys[s]));
}
let _pinSeenCache = { mtime: 0, n: 0 };
function pinSeenCount() {
  try {
    const st = fs.statSync(PIN_SEEN_FILE);
    if (st.mtimeMs !== _pinSeenCache.mtime) {
      const buf = fs.readFileSync(PIN_SEEN_FILE);
      let n = 0; for (let i = 0; i < buf.length; i++) if (buf[i] === 10) n++;
      _pinSeenCache = { mtime: st.mtimeMs, n };
    }
    return _pinSeenCache.n;
  } catch (_) { return 0; }
}
// Lấy ảnh chưa dùng: rename sang _used TRƯỚC khi trả, chỉ nhận file rename thành công → file vừa bị
// lấy/xoá ở chỗ khác thì bỏ qua, chọn file khác (không trả lỗi, không trả trùng).
function pinClaim(files, count) {
  for (let i = files.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [files[i], files[j]] = [files[j], files[i]];
  }
  const got = [];
  for (const f of files) {
    if (got.length >= count) break;
    try { fs.renameSync(path.join(PIN_PHOTOS, f), path.join(PIN_USED, f)); got.push(f); } catch (_) {}
  }
  return got;
}
// Kho còn ít → tự tải bổ sung chạy NỀN (phone không phải chờ lúc kho cạn hẳn)
function pinMaybeRefill(remaining) {
  try {
    const cfg = pinReadCfg();
    const low = Number.isFinite(cfg.low_watermark) ? cfg.low_watermark : 300;
    if (remaining >= low || !(cfg.keywords || []).length || !fs.existsSync(PIN_FETCHER)) return;
    if (pinRunningIds().length) return;
    pinStartJob('', Math.min(Math.max(cfg.auto_count || 200, 20), 5000));
    console.log('[pin] kho còn ' + remaining + ' ảnh (< ' + low + ') → tự tải bổ sung');
  } catch (_) {}
}

// Helper: đợi 1 job hoàn thành (polling pinJobs), timeout ms
function pinWaitJob(jobId, timeoutMs) {
  return new Promise(resolve => {
    const start = Date.now();
    const iv = setInterval(() => {
      const job = pinJobs[jobId];
      if (!job || job.status !== 'running' || (Date.now() - start) > timeoutMs) {
        clearInterval(iv);
        resolve(job);
      }
    }, 1000);
  });
}

const PIN_PYTHON  = (() => {
  const candidates = ['python', 'python3'];
  const home = os.homedir();
  const drives = ['C:\\'];
  for (const d of drives) {
    try {
      const pyDir = path.join(home, 'AppData', 'Local', 'Programs', 'Python');
      if (fs.existsSync(pyDir)) {
        for (const sub of fs.readdirSync(pyDir)) {
          const p = path.join(pyDir, sub, 'python.exe');
          if (fs.existsSync(p)) candidates.unshift(p);
        }
      }
    } catch(_){}
    try {
      for (const sub of fs.readdirSync(d)) {
        if (/^Python\d/i.test(sub)) {
          const p = path.join(d, sub, 'python.exe');
          if (fs.existsSync(p)) candidates.unshift(p);
        }
      }
    } catch(_){}
  }
  return candidates[0];
})();
const pinJobs = {};  // jobId → { status, keyword, downloaded, total, startTime, outputDir, pid }
// 🛡 chống memory leak: cleanup job done/error >2h, mỗi 30 phút quét 1 lần
setInterval(() => {
  const cutoff = Date.now() - 2 * 3600 * 1000;
  for (const id of Object.keys(pinJobs)) {
    const j = pinJobs[id];
    if (j && (j.status === 'done' || j.status === 'error') && (j.startTime || 0) < cutoff) {
      delete pinJobs[id];
    }
  }
}, 30 * 60 * 1000);

// 🛡 /pinterest/api/photos là GET CÔNG KHAI: mỗi lần thiếu ảnh lại spawn 1 python rồi chờ 120s.
// Không giới hạn thì vài chục request song song là treo máy. Đếm job đang chạy để chặn.
const PIN_MAX_RUNNING = 2;
function pinRunningIds() {
  return Object.keys(pinJobs).filter(id => pinJobs[id] && pinJobs[id].status === 'running');
}

function pinGenId() {
  return Math.random().toString(36).substring(2, 8);
}

function pinStartJob(keyword, count) {
  const jobId = pinGenId();
  const outDir = PIN_PHOTOS;
  // keyword rỗng → trộn random MỌI từ khoá trong cấu hình; có image_fetcher.py → tải nhiều nguồn
  const cfg = pinReadCfg();
  const kws = keyword ? [keyword] : (cfg.keywords || []).filter(Boolean);
  const useFetcher = fs.existsSync(PIN_FETCHER);
  const sources = useFetcher ? pinSources(cfg) : ['pinterest'];
  const label = keyword || ('🎲 ' + kws.slice(0, 3).join(', ') + (kws.length > 3 ? ' …(+' + (kws.length - 3) + ')' : ''));

  pinJobs[jobId] = {
    status: 'running', keyword: label, downloaded: 0, total: count, sources,
    startTime: Date.now(), outputDir: outDir, pid: null, error: null, stats: null
  };

  const py = useFetcher
    ? spawn(PIN_PYTHON, [PIN_FETCHER, '--keywords', JSON.stringify(kws), '--count', String(count),
        '--output', outDir, '--sources', sources.join(',')], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    : spawn(PIN_PYTHON, [
    PIN_SCRAPER,
    '--keyword', keyword,
    '--count', String(count),
    '--output', outDir
  ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let stderrTail = '';
  py.stderr.on('data', c => { stderrTail = (stderrTail + c.toString()).slice(-600); });

  pinJobs[jobId].pid = py.pid;

  let stdoutBuf = '';
  py.stdout.on('data', chunk => {
    stdoutBuf += chunk.toString();
    const lines = stdoutBuf.split('\n');
    stdoutBuf = lines.pop();
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const prog = JSON.parse(trimmed);
        if (typeof prog.downloaded === 'number') pinJobs[jobId].downloaded = prog.downloaded;
        if (typeof prog.total === 'number')      pinJobs[jobId].total = prog.total;
        if (prog.stats) pinJobs[jobId].stats = prog.stats;
        if (prog.error) pinJobs[jobId].error = String(prog.error).slice(0, 200);
      } catch(_){}
    }
  });

  py.on('close', code => {
    const job = pinJobs[jobId];
    if (!job) return;
    if (code === 0 && (job.downloaded > 0 || !useFetcher)) {
      job.status = 'done';
    } else {
      job.status = 'error';
      if (code !== 0) {
        const last = stderrTail.trim().split('\n').pop() || '';
        job.error = /No module named/.test(stderrTail) ? 'Thiếu thư viện Python: ' + last.replace(/.*No module named /, '')
                  : 'Trình tải ảnh dừng với mã lỗi ' + code + (last ? ' — ' + last.slice(0, 160) : '');
      } else if (!job.error) {
        job.error = 'Không tải được ảnh mới: từ khoá đã hết ảnh mới hoặc nguồn đang bị giới hạn tốc độ';
      }
    }
  });

  py.on('error', err => {
    pinJobs[jobId].status = 'error';
    pinJobs[jobId].error  = err.code === 'ENOENT'
      ? 'Python không được cài đặt hoặc không có trong PATH'
      : err.message;
  });

  return jobId;
}

// ─── Server ───────────────────────────────────────────────────────────────────
const _httpHandler = async (req, res) => {
  const url    = req.url.split('?')[0];
  const method = req.method.toUpperCase();
  const ip     = getClientIP(req);

  // OPTIONS preflight
  if (method === 'OPTIONS') {
    setCORS(req, res); setSecHeaders(res);
    res.writeHead(204); res.end();
    return;
  }

  // ── Admin UI ─────────────────────────────────────────────────────────────
  // Phục vụ admin cho path chính VÀ mọi path con /admin_nguyenhoa/* (SPA route dạng /),
  // để F5 trên link dạng / không bị 404. ADDITIVE — không đụng API/logic cũ (không route nào nằm dưới path này).
  if (method === 'GET' && (url === ADMIN_PATH || url.startsWith(ADMIN_PATH + '/'))) {
    setSecHeaders(res);
    // Cache có revalidate: browser giữ bản cũ, chỉ hỏi ETag → 304 nếu chưa đổi (khỏi tải lại 76KB).
    res.setHeader('ETag', ADMIN_ETAG);
    res.setHeader('Cache-Control', 'no-cache'); // override 'no-store' của setSecHeaders cho RIÊNG trang admin
    if (req.headers['if-none-match'] === ADMIN_ETAG) { res.writeHead(304); res.end(); return; }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    const ae = (req.headers['accept-encoding'] || '');
    if (ae.includes('gzip')) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Length', ADMIN_GZ.length);
      res.writeHead(200);
      res.end(ADMIN_GZ);
    } else {
      res.setHeader('Content-Length', ADMIN_BUF.length);
      res.writeHead(200);
      res.end(ADMIN_BUF);
    }
    return;
  }

  // Serve logo (pre-cached Buffer)
  if (method === 'GET' && url === '/logo.png') {
    if (!CACHED_LOGO) return jsonErr(req, res, 404, 'Không tìm thấy');
    setSecHeaders(res);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Content-Length', CACHED_LOGO.length);
    res.writeHead(200);
    res.end(CACHED_LOGO);
    return;
  }

  // /admin cũ → 404 (ẩn)
  if (url === '/admin') return jsonErr(req, res, 404, 'Không tìm thấy');

  // ══════════════════════════════════════════════════════════════════════════
  // PUBLIC GET — không rate limit (maxping, polling liên tục OK)
  // ══════════════════════════════════════════════════════════════════════════

  if (method === 'GET' && url === '/get/cofig') {
    setSecHeaders(res); setCORS(req, res);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Length', CACHED_CONFIG_RES.length);
    res.writeHead(200);
    res.end(CACHED_CONFIG_RES);
    return;
  }

  if (method === 'GET' && url === '/get') {
    return jsonOK(req, res, {
      t: Math.floor(Date.now() / 1000),
      timezone: 'Asia/Ho_Chi_Minh',
      datetime: nowVN()
    });
  }

  if (method === 'GET' && url === '/get-data') {
    loadDataFiles(); buildJSONCache();
    return jsonOK(req, res, { status: 'ok' });
  }

  // GET /get/backup-server
  if (method === 'GET' && url === '/get/backup-server') {
    return jsonOK(req, res, { backup_server: BACKUP_SERVER });
  }

  // POST /set/backup-server — { backup_server: "http://..." }
  if (method === 'POST' && url === '/set/backup-server') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      BACKUP_SERVER = (j.backup_server || '').trim().replace(/\/+$/, '');
      fs.writeFileSync(BACKUP_SERVER_FILE, BACKUP_SERVER, 'utf8');
      return jsonOK(req, res, { status: 'ok', backup_server: BACKUP_SERVER });
    } catch(e) {
      if (e.message !== 'TOO_LARGE') return jsonErr(req, res, 400, viErr(e));
    }
    return;
  }

  // GET /get/mail-server
  if (method === 'GET' && url === '/get/mail-server') {
    return jsonOK(req, res, { mail_server: MAIL_SERVER });
  }

  // POST /set/mail-server — { mail_server: "gmail" | "hotmail" }
  if (method === 'POST' && url === '/set/mail-server') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      const val = (j.mail_server || '').trim().toLowerCase();
      if (val !== 'gmail' && val !== 'hotmail' && val !== 'phone') return jsonErr(req, res, 400, 'Chỉ nhận: gmail, hotmail hoặc phone');
      MAIL_SERVER = val;
      fs.writeFileSync(MAIL_SERVER_FILE, MAIL_SERVER, 'utf8');
      return jsonOK(req, res, { status: 'ok', mail_server: MAIL_SERVER });
    } catch(e) {
      if (e.message !== 'TOO_LARGE') return jsonErr(req, res, 400, viErr(e));
    }
    return;
  }

  // GET /get/changer-mail — trả trạng thái Changer mail (true/false)
  if (method === 'GET' && url === '/get/changer-mail') {
    return jsonOK(req, res, { changer_mail: CHANGER_MAIL });
  }
  // POST /set/changer-mail — { changer_mail: true|false }
  if (method === 'POST' && url === '/set/changer-mail') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      CHANGER_MAIL = !!j.changer_mail;
      fs.writeFileSync(CHANGER_MAIL_FILE, CHANGER_MAIL ? '1' : '0', 'utf8');
      return jsonOK(req, res, { status: 'ok', changer_mail: CHANGER_MAIL });
    } catch(e) {
      if (e.message !== 'TOO_LARGE') return jsonErr(req, res, 400, viErr(e));
    }
    return;
  }

  // GET /get/control-nuoi — trả trạng thái control nuôi
  if (method === 'GET' && url === '/get/control-nuoi') {
    return jsonOK(req, res, { labels: CONTROL_NUOI.labels, values: CONTROL_NUOI.values });
  }

  // POST /set/control-nuoi — { key: "dang_bai", value: true/false }
  if (method === 'POST' && url === '/set/control-nuoi') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      const key = (j.key || '').trim();
      if (!key || !CONTROL_NUOI.labels[key]) return jsonErr(req, res, 400, 'Key không tồn tại');
      CONTROL_NUOI.values[key] = !!j.value;
      saveControlNuoi();
      return jsonOK(req, res, { status: 'ok', labels: CONTROL_NUOI.labels, values: CONTROL_NUOI.values });
    } catch(e) {
      if (e.message !== 'TOO_LARGE') return jsonErr(req, res, 400, viErr(e));
    }
    return;
  }

  // POST /add/control-nuoi — { label: "Tên chức năng" }
  if (method === 'POST' && url === '/add/control-nuoi') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      const label = (j.label || '').trim();
      if (!label) return jsonErr(req, res, 400, 'Thiếu nhãn');
      const key = label.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ]/g, '');
      if (!key) return jsonErr(req, res, 400, 'Tên không hợp lệ');
      if (CONTROL_NUOI.labels[key]) return jsonErr(req, res, 400, 'Chức năng đã tồn tại');
      CONTROL_NUOI.labels[key] = label;
      CONTROL_NUOI.values[key] = false;
      saveControlNuoi();
      return jsonOK(req, res, { status: 'ok', labels: CONTROL_NUOI.labels, values: CONTROL_NUOI.values });
    } catch(e) {
      if (e.message !== 'TOO_LARGE') return jsonErr(req, res, 400, viErr(e));
    }
    return;
  }

  // POST /delete/control-nuoi — { key: "dang_bai" }
  if (method === 'POST' && url === '/delete/control-nuoi') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      const key = (j.key || '').trim();
      if (!key || !CONTROL_NUOI.labels[key]) return jsonErr(req, res, 400, 'Key không tồn tại');
      delete CONTROL_NUOI.labels[key];
      delete CONTROL_NUOI.values[key];
      saveControlNuoi();
      return jsonOK(req, res, { status: 'ok', labels: CONTROL_NUOI.labels, values: CONTROL_NUOI.values });
    } catch(e) {
      if (e.message !== 'TOO_LARGE') return jsonErr(req, res, 400, viErr(e));
    }
    return;
  }

  // GET /tipa — trang HTML cho phone, click link để copy
  if (method === 'GET' && url === '/tipa') {
    const items = TIPA_LINKS.map((lk, i) =>
      `<div class="item" data-link="${escAttr(lk)}" onclick="copy(this,this.dataset.link)">
        <span class="idx">#${i+1}</span>
        <span class="link">${escAttr(lk)}</span>
        <span class="tag">TAP TO COPY</span>
      </div>`
    ).join('');
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>TIPA Links</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{background:#0d1117;color:#e6edf3;font-family:-apple-system,system-ui,sans-serif;padding:16px}
h2{text-align:center;color:#58a6ff;margin-bottom:16px;font-size:18px}
.empty{text-align:center;color:#8b949e;margin-top:40px;font-size:14px}
.item{background:#161b22;border:1px solid #30363d;border-radius:10px;padding:12px;margin-bottom:10px;display:flex;align-items:center;gap:10px;cursor:pointer;transition:all .15s;-webkit-tap-highlight-color:transparent}
.item:active{background:#1f6feb33;border-color:#58a6ff}
.item.copied{border-color:#3fb950;background:#23863633}
.idx{color:#8b949e;font-size:12px;font-weight:700;min-width:28px}
.link{flex:1;font-size:12px;color:#58a6ff;word-break:break-all;font-family:monospace}
.tag{font-size:9px;color:#8b949e;font-weight:700;padding:3px 6px;border:1px solid #30363d;border-radius:4px;white-space:nowrap}
.item.copied .tag{color:#3fb950;border-color:#3fb950}
.count{text-align:center;color:#8b949e;font-size:12px;margin-bottom:12px}
</style></head><body>
<h2>TIPA Links</h2>
<div class="count">${TIPA_LINKS.length} link</div>
${TIPA_LINKS.length ? items : '<div class="empty">Chua co link nao</div>'}
<script>
function copy(el,text){
  if(navigator.clipboard){navigator.clipboard.writeText(text)}
  else{var t=document.createElement('textarea');t.value=text;document.body.appendChild(t);t.select();document.execCommand('copy');document.body.removeChild(t)}
  el.classList.add('copied');
  el.querySelector('.tag').textContent='COPIED!';
  setTimeout(function(){el.classList.remove('copied');el.querySelector('.tag').textContent='TAP TO COPY'},1500);
}
</script></body></html>`;
    // 🛡 Trang HTML duy nhất ngoài admin — trước đây bỏ qua setSecHeaders nên thiếu hẳn
    // CSP / nosniff / X-Frame-Options mà mọi response khác đều có.
    setSecHeaders(res);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.writeHead(200);
    res.end(html);
    return;
  }

  // GET /get/tipa-links — JSON cho admin
  if (method === 'GET' && url === '/get/tipa-links') {
    return jsonOK(req, res, { links: TIPA_LINKS });
  }

  // POST /add/tipa-link — { link: "https://..." } thêm 1 link
  if (method === 'POST' && url === '/add/tipa-link') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      const link = (j.link || '').trim();
      if (!link) return jsonErr(req, res, 400, 'Thiếu link');
      // 🛡 Trước đây push không giới hạn → spam vô hạn làm phình data/tipa-links.json.
      if (link.length > 2000) return jsonErr(req, res, 400, 'Link quá dài (tối đa 2000 ký tự)');
      if (TIPA_LINKS.length >= 500) return jsonErr(req, res, 400, 'Đã đạt tối đa 500 link — xoá bớt rồi thêm');
      TIPA_LINKS.push(link);
      saveTipaLinks();
      return jsonOK(req, res, { status: 'ok', links: TIPA_LINKS });
    } catch(e) {
      if (e.message !== 'TOO_LARGE') return jsonErr(req, res, 400, viErr(e));
    }
    return;
  }

  // POST /delete/tipa-link — { index: 0 } xóa link theo index
  if (method === 'POST' && url === '/delete/tipa-link') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      const idx = parseInt(j.index, 10);
      if (isNaN(idx) || idx < 0 || idx >= TIPA_LINKS.length) return jsonErr(req, res, 400, 'Vị trí không hợp lệ');
      TIPA_LINKS.splice(idx, 1);
      saveTipaLinks();
      return jsonOK(req, res, { status: 'ok', links: TIPA_LINKS });
    } catch(e) {
      if (e.message !== 'TOO_LARGE') return jsonErr(req, res, 400, viErr(e));
    }
    return;
  }

  // ── Nội dung đăng bài ──────────────────────────────────────────────────────
  // GET /get/post-content — danh sách tất cả bài viết
  if (method === 'GET' && url === '/get/post-content') {
    return jsonOK(req, res, { posts: POST_CONTENTS, total: POST_CONTENTS.length });
  }

  // GET /get/post-content/next — lấy bài cũ nhất (xoay vòng), đẩy lên đầu
  if (method === 'GET' && url === '/get/post-content/next') {
    if (POST_CONTENTS.length === 0) return jsonOK(req, res, { status: false, message: 'Chưa có bài viết nào' });
    // Lấy bài cuối (cũ nhất updated_at) → cập nhật → đẩy lên đầu
    const post = POST_CONTENTS.pop();
    post.updated_at = nowVN();
    POST_CONTENTS.unshift(post);
    savePostContents();
    return jsonOK(req, res, { status: true, content: post.content, index: 0, total: POST_CONTENTS.length });
  }

  // POST /post-content/add — thêm bài viết { content }
  if (method === 'POST' && url === '/post-content/add') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      const content = (j.content || '').trim();
      if (!content) return jsonErr(req, res, 400, 'Thiếu nội dung');
      // 🛡 Trước đây push không giới hạn → spam vô hạn làm phình data/post-content.json.
      if (content.length > 100000) return jsonErr(req, res, 400, 'Nội dung quá dài (tối đa 100.000 ký tự)');
      if (POST_CONTENTS.length >= 2000) return jsonErr(req, res, 400, 'Đã đạt tối đa 2000 bài — xoá bớt rồi thêm');
      POST_CONTENTS.push({ id: newPostId(), content, updated_at: nowVN() });
      savePostContents();
      return jsonOK(req, res, { status: 'ok', total: POST_CONTENTS.length });
    } catch(e) {
      if (e.message !== 'TOO_LARGE') return jsonErr(req, res, 400, viErr(e));
    }
    return;
  }

  // POST /post-content/delete — xóa bài viết { index }
  if (method === 'POST' && url === '/post-content/delete') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      // 🛡 Ưu tiên xoá theo mã (chính xác tuyệt đối dù mảng bị đảo thứ tự).
      // Vẫn nhận 'index' để client cũ chạy được như trước.
      if (typeof j.id === 'string' && j.id) {
        const byId = POST_CONTENTS.findIndex(p => p && p.id === j.id);
        if (byId < 0) return jsonErr(req, res, 404, 'Bài viết không còn tồn tại');
        POST_CONTENTS.splice(byId, 1);
        savePostContents();
        return jsonOK(req, res, { status: 'ok', total: POST_CONTENTS.length });
      }
      const idx = parseInt(j.index);
      if (isNaN(idx) || idx < 0 || idx >= POST_CONTENTS.length) return jsonErr(req, res, 400, 'Vị trí không hợp lệ');
      POST_CONTENTS.splice(idx, 1);
      savePostContents();
      return jsonOK(req, res, { status: 'ok', total: POST_CONTENTS.length });
    } catch(e) {
      if (e.message !== 'TOO_LARGE') return jsonErr(req, res, 400, viErr(e));
    }
    return;
  }

  {
    const m = matchPath('/get/:key', url);
    if (method === 'GET' && m) {
      const { key } = m;
      if (!DATA_KEYS.has(key)) return jsonOK(req, res, 'null');
      const buf = CACHED_DATA_RES[key];
      if (buf) {
        setSecHeaders(res); setCORS(req, res);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Length', buf.length);
        res.writeHead(200);
        res.end(buf);
        return;
      }
      return jsonOK(req, res, 'null');
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // POST — rate limited
  // ══════════════════════════════════════════════════════════════════════════

  if (method === 'POST' && url === '/import') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const inc  = JSON.parse(body);
      for (const key of CONFIG_KEYS) {
        if (inc[key] === undefined) continue;
        const v = inc[key];
        if (typeof v !== 'number' || !isFinite(v)) continue;
        CONFIG[key] = NUMERIC_KEYS.has(key)
          ? Math.max(0, Math.min(9999, Math.floor(v)))
          : (v === 1 ? 1 : 0);
      }
      saveConfigToDisk(); buildJSONCache();
      return jsonOK(req, res, { status: 'ok' });
    } catch (e) {
      if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON');
    }
    return;
  }

  {
    const m = matchPath('/data/:key', url);
    if (method === 'POST' && m) {
      const { key } = m;
      if (!DATA_KEYS.has(key)) return jsonErr(req, res, 404, 'Khoá không hợp lệ');
      if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
      try {
        const body  = await readBody(req, res, MAX_BODY_DATA);
        const lines = parseDataBody(body);
        if (lines.length > 5_000_000)
          return jsonErr(req, res, 400, 'Quá nhiều ID (tối đa 5.000.000)');
        const file = path.join(DATA_DIR, `${key}.txt`);
        const tmp  = file + '.tmp';
        fs.writeFileSync(tmp, lines.join('\n'));
        await atomicRenameAsync(tmp, file);
        DATA_CACHE[key] = lines.length > 0 ? lines : null;
        buildJSONCache();
        return jsonOK(req, res, { status: 'ok', count: lines.length });
      } catch (e) {
        if (e.message !== 'TOO_LARGE') {
          console.error(`[data] Write error ${key}:`, e.message);
          jsonErr(req, res, 500, 'Ghi file thất bại');
        }
      }
      return;
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // BOT TELEGRAM endpoints
  // ══════════════════════════════════════════════════════════════════════════

  // GET /bot/config — trả config (token masked)
  if (method === 'GET' && url === '/bot/config') {
    const tk = BOT_CFG.token || '';
    const masked = tk.length > 12 ? tk.slice(0, 6) + '…' + tk.slice(-4) : (tk ? '***' : '');
    return jsonOK(req, res, {
      token_masked:  masked,
      has_token:     !!tk,
      group_id:      BOT_CFG.group_id,
      user_id:       BOT_CFG.user_id,
      cost_per_acc:  BOT_CFG.cost_per_acc,
      price_per_live: BOT_CFG.price_per_live,
      enabled:       BOT_CFG.enabled
    });
  }

  // GET /bot/stats — số liệu live/die/spam
  if (method === 'GET' && url === '/bot/stats') {
    const s24 = botCalc24h();
    return jsonOK(req, res, {
      h1:  { live: botLive, die: botDie, spam: botSpam },
      h24: s24,
      profit_1h:  botCalcProfit(botLive, botDie, botSpam),
      profit_24h: botCalcProfit(s24.live, s24.die, s24.spam),
      enabled:    BOT_CFG.enabled
    });
  }

  // POST /bot/config — lưu token/chat/prices
  if (method === 'POST' && url === '/bot/config') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const inc  = JSON.parse(body);
      if (typeof inc.token === 'string' && inc.token.trim())
        BOT_CFG.token = inc.token.trim();
      if (typeof inc.group_id === 'string') BOT_CFG.group_id = inc.group_id.trim();
      if (typeof inc.user_id  === 'string') BOT_CFG.user_id  = inc.user_id.trim();
      if (typeof inc.cost_per_acc === 'number' && isFinite(inc.cost_per_acc))
        BOT_CFG.cost_per_acc = Math.max(0, Math.floor(inc.cost_per_acc));
      if (typeof inc.price_per_live === 'number' && isFinite(inc.price_per_live))
        BOT_CFG.price_per_live = Math.max(0, Math.floor(inc.price_per_live));
      if (typeof inc.enabled === 'boolean') BOT_CFG.enabled = inc.enabled;
      saveBotConfig();
      return jsonOK(req, res, { status: 'ok' });
    } catch (e) {
      if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON');
    }
    return;
  }

  // POST /bot/test — gửi thử 1 message tới user_id
  if (method === 'POST' && url === '/bot/test') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    if (!BOT_CFG.token)   return jsonErr(req, res, 400, 'Chưa có token');
    if (!BOT_CFG.user_id) return jsonErr(req, res, 400, 'Chưa có user_id');
    try {
      await tgApiSend(BOT_CFG.user_id,
        `✅ *BOT OK*\n🕐 ${nowVN()}\nToken hoạt động bình thường.`);
      return jsonOK(req, res, { status: 'ok' });
    } catch (e) {
      return jsonErr(req, res, 500, 'Telegram: ' + e.message);
    }
  }

  // POST /bot/report — ép gửi dashboard ngay
  if (method === 'POST' && url === '/bot/report') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    if (!BOT_CFG.token || !BOT_CFG.user_id)
      return jsonErr(req, res, 400, 'Thiếu token hoặc user_id');
    try {
      await tgApiSend(BOT_CFG.user_id, buildDashboard());
      return jsonOK(req, res, { status: 'ok' });
    } catch (e) {
      return jsonErr(req, res, 500, 'Telegram: ' + e.message);
    }
  }

  // POST /bot/data + /data — tương thích BOT-TELE cũ (port 3000 dùng /data)
  if (method === 'POST' && (url === '/bot/data' || url === '/data')) {
    if (!postRateCheckHi(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      if (typeof j.text !== 'string')
        return jsonOK(req, res, { status: false });
      botUpdateData(j.text, getClientIP(req), j.device || '');
      return jsonOK(req, res, { status: true });
    } catch (e) {
      if (e.message !== 'TOO_LARGE') jsonOK(req, res, { status: false });
    }
    return;
  }

  // ══════════════════════════════════════════════════════════════════════════
  // FILE LUA endpoints
  // ══════════════════════════════════════════════════════════════════════════

  // GET /lua/reload — scan lại folder lua, cập nhật file list
  if (method === 'GET' && url === '/lua/reload') {
    saveLuaConfig();
    if (LUA_CONFIG.files.length === 0) return jsonOK(req, res, { status: false, count: 0 });
    return jsonOK(req, res, { status: true, count: LUA_CONFIG.files.length });
  }

  // GET /lua/config — trả config (token masked) + file list
  if (method === 'GET' && url === '/lua/config') {
    const tk = LUA_CONFIG.token || '';
    const masked = tk.length > 8 ? tk.slice(0, 4) + '…' + tk.slice(-4) : (tk ? '***' : '');
    return jsonOK(req, res, {
      token_masked: masked,
      has_token: !!tk,
      run_lua: LUA_CONFIG.run_lua,
      files: LUA_CONFIG.files
    });
  }

  // GET /lua/token — trả token thật (admin only)
  if (method === 'GET' && url === '/lua/token') {
    return jsonOK(req, res, { token: LUA_CONFIG.token || '' });
  }

  // GET /lua/all — JSON tất cả link download
  if (method === 'GET' && url === '/lua/all') {
    if (LUA_CONFIG.files.length === 0) return jsonOK(req, res, { status: false, count: 0, files: [] });
    const tk = LUA_CONFIG.token || '';
    const list = LUA_CONFIG.files.map(f => {
      let dlUrl = `/lua/download/${encodeURIComponent(f.name)}`;
      if (f.token_required && tk) dlUrl += `?token=${encodeURIComponent(tk)}`;
      return { name: f.name, size: f.size, token_required: f.token_required, url: dlUrl };
    });
    return jsonOK(req, res, { status: true, count: list.length, files: list });
  }

  // GET /lua/zip — download ZIP tất cả file lua
  if (method === 'GET' && url === '/lua/zip') {
    if (LUA_CONFIG.files.length === 0) return jsonOK(req, res, { status: false, message: 'Thư mục đang trống' });
    // Check token nếu có
    if (!luaTokenOK(req)) return jsonErr(req, res, 403, 'Token sai hoặc chưa được cấu hình');
    const zipFiles = [];
    for (const f of LUA_CONFIG.files) {
      const fp = path.join(LUA_DIR, f.name);
      if (fs.existsSync(fp)) {
        zipFiles.push({ name: f.name, data: fs.readFileSync(fp) });
      }
    }
    if (zipFiles.length === 0) return jsonErr(req, res, 404, 'Không có file nào trên đĩa');
    const zipBuf = buildZip(zipFiles);
    setSecHeaders(res); setCORS(req, res);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="lua-files.zip"');
    res.setHeader('Content-Length', zipBuf.length);
    res.writeHead(200);
    res.end(zipBuf);
    return;
  }

  // GET /lua/run — trả trạng thái chạy lua
  if (method === 'GET' && url === '/lua/run') {
    return jsonOK(req, res, { status: LUA_CONFIG.run_lua });
  }

  // POST /lua/run — bật/tắt chạy lua { enabled: true/false }
  if (method === 'POST' && url === '/lua/run') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      if (typeof j.enabled === 'boolean') {
        LUA_CONFIG.run_lua = j.enabled;
        saveLuaConfig();
        return jsonOK(req, res, { status: LUA_CONFIG.run_lua });
      }
      return jsonErr(req, res, 400, 'Thiếu trường "enabled"');
    } catch (e) {
      if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON');
    }
    return;
  }

  // POST /lua/token — set download token
  if (method === 'POST' && url === '/lua/token') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      if (typeof j.token === 'string') {
        LUA_CONFIG.token = j.token.trim();
        saveLuaConfig();
        return jsonOK(req, res, { status: 'ok' });
      }
      return jsonErr(req, res, 400, 'Thiếu trường "token"');
    } catch (e) {
      if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON');
    }
    return;
  }

  // POST /lua/upload — upload file lua (multipart/form-data)
  if (method === 'POST' && url === '/lua/upload') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const rawBuf = await readBodyRaw(req, res, MAX_BODY_LUA);
      const ct = req.headers['content-type'] || '';
      const boundaryMatch = ct.match(/boundary=(.+)/i);
      if (!boundaryMatch) return jsonErr(req, res, 400, 'Thiếu boundary trong dữ liệu multipart');
      const parts = parseMultipart(rawBuf, boundaryMatch[1].trim());
      const filePart = parts.find(p => p.filename);
      if (!filePart || !filePart.filename) return jsonErr(req, res, 400, 'Không có file nào được gửi lên');
      // Sanitize filename — chỉ giữ ký tự an toàn
      let fname = filePart.filename.replace(/[^a-zA-Z0-9_\-\.]/g, '_');
      if (!SAFE_LUA_NAME.test(fname)) return jsonErr(req, res, 400, 'Tên file không hợp lệ');
      const dest = path.join(LUA_DIR, fname);
      fs.writeFileSync(dest, filePart.data);
      saveLuaConfig();
      return jsonOK(req, res, { status: 'ok', file: fname, size: filePart.data.length });
    } catch (e) {
      if (e.message !== 'TOO_LARGE') {
        console.error('[lua] upload error:', e.message);
        jsonErr(req, res, 500, 'Tải file lên thất bại');
      }
    }
    return;
  }

  // POST /lua/delete — xoá file lua
  if (method === 'POST' && url === '/lua/delete') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      if (typeof j.name !== 'string' || !SAFE_LUA_NAME.test(j.name))
        return jsonErr(req, res, 400, 'Tên file không hợp lệ');
      const fp = path.join(LUA_DIR, j.name);
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
      saveLuaConfig();
      return jsonOK(req, res, { status: 'ok' });
    } catch (e) {
      if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON');
    }
    return;
  }

  // POST /lua/toggle — bật/tắt token_required cho 1 file
  if (method === 'POST' && url === '/lua/toggle') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      const entry = LUA_CONFIG.files.find(f => f.name === j.name);
      if (!entry) return jsonErr(req, res, 404, 'Không tìm thấy file');
      entry.token_required = !!j.token_required;
      saveLuaConfig();
      return jsonOK(req, res, { status: 'ok' });
    } catch (e) {
      if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON');
    }
    return;
  }

  // GET /lua/read/:filename — đọc nội dung file (text)
  {
    const m = matchPath('/lua/read/:filename', url);
    if (method === 'GET' && m) {
      const fname = m.filename;
      if (!SAFE_LUA_NAME.test(fname)) return jsonErr(req, res, 400, 'Tên file không hợp lệ');
      const fp = path.join(LUA_DIR, fname);
      if (!fs.existsSync(fp)) return jsonErr(req, res, 404, 'Không tìm thấy file');
      const content = fs.readFileSync(fp, 'utf8');
      return jsonOK(req, res, { name: fname, size: content.length, content });
    }
  }

  // POST /lua/save/:filename — ghi/sửa nội dung file { content: "..." }
  {
    const m = matchPath('/lua/save/:filename', url);
    if (method === 'POST' && m) {
      if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
      const fname = m.filename;
      if (!SAFE_LUA_NAME.test(fname)) return jsonErr(req, res, 400, 'Tên file không hợp lệ');
      try {
        const body = await readBody(req, res, MAX_BODY_LUA);
        const j = JSON.parse(body);
        if (typeof j.content !== 'string') return jsonErr(req, res, 400, 'Thiếu nội dung');
        const fp = path.join(LUA_DIR, fname);
        const tmp = fp + '.tmp';
        // 🛡 Tách riêng lỗi GHI ĐĨA khỏi lỗi JSON. Bản cũ để chung một khối bắt lỗi nên khi
        // Defender khoá file tạm, người dùng thấy báo "JSON sai" và mất nội dung vừa gõ.
        try {
          fs.writeFileSync(tmp, j.content, 'utf8');
          await atomicRenameAsync(tmp, fp);
        } catch (werr) {
          try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
          console.error('[lua] ghi file lỗi:', fname, werr.code || werr.message);
          return jsonErr(req, res, 500, 'Không ghi được file (' + (werr.code || werr.message) + '). Nội dung chưa được lưu, hãy thử lại.');
        }
        saveLuaConfig();
        return jsonOK(req, res, { status: true, name: fname, size: j.content.length });
      } catch (e) {
        if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON');
      }
      return;
    }
  }

  // GET /lua/download/:filename — download file, check token nếu cần
  {
    const m = matchPath('/lua/download/:filename', url);
    if (method === 'GET' && m) {
      const fname = m.filename;
      if (!SAFE_LUA_NAME.test(fname)) return jsonErr(req, res, 400, 'Tên file không hợp lệ');
      const entry = LUA_CONFIG.files.find(f => f.name === fname);
      if (!entry) return jsonErr(req, res, 404, 'Không tìm thấy file');
      // Check token
      if (entry.token_required && !luaTokenOK(req)) {
        return jsonErr(req, res, 403, 'Token sai hoặc chưa được cấu hình');
      }
      const fp = path.join(LUA_DIR, fname);
      if (!fs.existsSync(fp)) return jsonErr(req, res, 404, 'Không tìm thấy file trên đĩa');
      const stat = fs.statSync(fp);
      setSecHeaders(res); setCORS(req, res);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      res.setHeader('Content-Length', stat.size);
      res.setHeader('Last-Modified', stat.mtime.toUTCString());
      res.writeHead(200);
      // 🛡 đóng file khi máy rớt mạng giữa chừng + bắt lỗi đọc (giống 5 route tải khác)
      const streamLua = fs.createReadStream(fp);
      streamLua.on('error', () => { try { res.end(); } catch (_) {} });
      res.on('close', () => streamLua.destroy());
      streamLua.pipe(res);
      return;
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // THƯ MỤC ẢNH — multi-collection: /img/:collection/...
  // ══════════════════════════════════════════════════════════════════════════

  // GET /img/collections — danh sách tất cả collections
  if (method === 'GET' && url === '/img/collections') {
    const list = Object.entries(IMG_COLLECTIONS).map(([name, col]) => ({
      name, enabled: col.enabled, mode: col.mode, count: col.files.length
    }));
    return jsonOK(req, res, { collections: list });
  }

  // POST /img/create — tạo collection mới { name }
  if (method === 'POST' && url === '/img/create') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      if (!j.name || isBadKey(j.name) || !SAFE_COLLECTION.test(j.name))
        return jsonErr(req, res, 400, 'Tên không hợp lệ (a-z, 0-9, _, -, max 50 ký tự)');
      if (getImgCol(j.name))
        return jsonErr(req, res, 400, 'Thư mục ảnh đã tồn tại');
      IMG_COLLECTIONS[j.name] = { enabled: true, mode: 'round-robin', files: [] };
      const dir = path.join(IMG_DIR, j.name);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      saveImgConfig();
      return jsonOK(req, res, { status: 'ok' });
    } catch (e) {
      if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON');
    }
    return;
  }

  // POST /img/delete-collection — xoá cả collection { name }
  if (method === 'POST' && url === '/img/delete-collection') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      if (!j.name || isBadKey(j.name) || !SAFE_COLLECTION.test(j.name))
        return jsonErr(req, res, 400, 'Tên không hợp lệ');
      // 🛡 rmSync đệ quy — đường dẫn PHẢI qua safeJoin (cùng lớp lỗi từng xoá cả project ở
      // /acc/delete-folder).
      const dir = safeJoin(IMG_DIR, j.name);
      if (!dir) return jsonErr(req, res, 400, 'Đường dẫn không hợp lệ');
      if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
      delete IMG_COLLECTIONS[j.name];
      delete imgRRCounters[j.name];
      saveImgConfig();
      return jsonOK(req, res, { status: 'ok' });
    } catch (e) {
      if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON');
    }
    return;
  }

  // GET /img/:col/config — config 1 collection
  {
    const m = matchPath('/img/:col/config', url);
    if (method === 'GET' && m) {
      const col = getImgCol(m.col);
      if (!col) return jsonErr(req, res, 404, 'Không tìm thấy thư mục ảnh');
      return jsonOK(req, res, { name: m.col, enabled: col.enabled, mode: col.mode, files: col.files });
    }
  }

  // POST /img/:col/config — update enabled/mode
  {
    const m = matchPath('/img/:col/config', url);
    if (method === 'POST' && m) {
      if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
      const col = getImgCol(m.col);
      if (!col) return jsonErr(req, res, 404, 'Không tìm thấy thư mục ảnh');
      try {
        const body = await readBody(req, res, MAX_BODY_SMALL);
        const j = JSON.parse(body);
        if (typeof j.enabled === 'boolean') col.enabled = j.enabled;
        if (j.mode === 'round-robin' || j.mode === 'random') col.mode = j.mode;
        saveImgConfig();
        return jsonOK(req, res, { status: 'ok' });
      } catch (e) {
        if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON');
      }
      return;
    }
  }

  // POST /img/:col/upload — upload ảnh vào collection
  {
    const m = matchPath('/img/:col/upload', url);
    if (method === 'POST' && m) {
      if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
      if (!getImgCol(m.col)) return jsonErr(req, res, 404, 'Không tìm thấy thư mục ảnh');
      try {
        const rawBuf = await readBodyRaw(req, res, MAX_BODY_IMG);
        const ct = req.headers['content-type'] || '';
        const boundaryMatch = ct.match(/boundary=(.+)/i);
        if (!boundaryMatch) return jsonErr(req, res, 400, 'Thiếu boundary trong dữ liệu multipart');
        const parts = parseMultipart(rawBuf, boundaryMatch[1].trim());
        let uploaded = 0;
        const dir = safeJoin(IMG_DIR, m.col);
        if (!dir) return jsonErr(req, res, 400, 'Đường dẫn không hợp lệ');
        for (const part of parts) {
          if (!part.filename) continue;
          let fname = part.filename.replace(/[^a-zA-Z0-9_\-\.]/g, '_');
          const ext = path.extname(fname).toLowerCase();
          if (!IMG_EXTS.has(ext)) continue;
          if (!SAFE_IMG_NAME.test(fname)) continue;
          fs.writeFileSync(path.join(dir, fname), part.data);
          uploaded++;
        }
        syncCollection(m.col); saveImgConfig();
        return jsonOK(req, res, { status: 'ok', uploaded });
      } catch (e) {
        if (e.message !== 'TOO_LARGE') jsonErr(req, res, 500, 'Tải file lên thất bại');
      }
      return;
    }
  }

  // POST /img/:col/delete — xoá 1 ảnh { name }
  {
    const m = matchPath('/img/:col/delete', url);
    if (method === 'POST' && m) {
      if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
      if (!getImgCol(m.col)) return jsonErr(req, res, 404, 'Không tìm thấy thư mục ảnh');
      try {
        const body = await readBody(req, res, MAX_BODY_SMALL);
        const j = JSON.parse(body);
        if (typeof j.name !== 'string' || !SAFE_IMG_NAME.test(j.name))
          return jsonErr(req, res, 400, 'Tên file không hợp lệ');
        const fp = safeJoin(IMG_DIR, m.col, j.name);
        if (!fp) return jsonErr(req, res, 400, 'Đường dẫn không hợp lệ');
        if (fs.existsSync(fp)) fs.unlinkSync(fp);
        syncCollection(m.col); saveImgConfig();
        return jsonOK(req, res, { status: 'ok' });
      } catch (e) {
        if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON');
      }
      return;
    }
  }

  // GET /img/:col/next — lấy ảnh tiếp theo (xoay vòng/random)
  {
    const m = matchPath('/img/:col/next', url);
    if (method === 'GET' && m) {
      const col = getImgCol(m.col);
      if (!col) return jsonErr(req, res, 404, 'Không tìm thấy thư mục ảnh');
      if (!col.enabled) return jsonErr(req, res, 403, 'Chức năng đang tắt');
      const img = getNextImage(m.col);
      if (!img) return jsonOK(req, res, { status: false, message: 'Không có ảnh nào' });
      const fp = safeJoin(IMG_DIR, m.col, img.name);
      if (!fp) return jsonErr(req, res, 400, 'Đường dẫn không hợp lệ');
      if (!fs.existsSync(fp)) return jsonErr(req, res, 404, 'File không còn tồn tại');
      const ext = path.extname(img.name).toLowerCase();
      setSecHeaders(res); setCORS(req, res);
      res.setHeader('Content-Type', IMG_MIME[ext] || 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Image-Name', img.name);
      res.setHeader('X-Image-Mode', col.mode);
      const stat = fs.statSync(fp);
      res.setHeader('Content-Length', stat.size);
      res.writeHead(200);
      // 🛡 đóng file khi máy rớt mạng giữa chừng + bắt lỗi đọc
      const streamImg = fs.createReadStream(fp);
      streamImg.on('error', () => { try { res.end(); } catch (_) {} });
      res.on('close', () => streamImg.destroy());
      streamImg.pipe(res);
      return;
    }
  }

  // GET /img/:col/view/:filename — xem 1 ảnh
  {
    const m = matchPath('/img/:col/view/:filename', url);
    if (method === 'GET' && m) {
      if (!SAFE_IMG_NAME.test(m.filename)) return jsonErr(req, res, 400, 'Tên file không hợp lệ');
      // 🛡 chặn path traversal: m.col phải là collection hợp lệ
      const fp = safeJoin(IMG_DIR, m.col, m.filename);
      if (!fp) return jsonErr(req, res, 400, 'Đường dẫn không hợp lệ');
      if (!fs.existsSync(fp)) return jsonErr(req, res, 404, 'Không tìm thấy');
      const ext = path.extname(m.filename).toLowerCase();
      setSecHeaders(res); setCORS(req, res);
      res.setHeader('Content-Type', IMG_MIME[ext] || 'application/octet-stream');
      const stat = fs.statSync(fp);
      res.setHeader('Content-Length', stat.size);
      res.writeHead(200);
      const stream = fs.createReadStream(fp);
      stream.on('error', () => { try { res.end(); } catch (_) {} });
      res.on('close', () => stream.destroy());
      stream.pipe(res);
      return;
    }
  }

  // GET /img/:col/all — download ZIP tất cả ảnh trong collection
  {
    const m = matchPath('/img/:col/all', url);
    if (method === 'GET' && m) {
      const col = getImgCol(m.col);
      if (!col) return jsonErr(req, res, 404, 'Không tìm thấy thư mục ảnh');
      if (col.files.length === 0) return jsonOK(req, res, { status: false, message: 'Thư mục đang trống' });
      const dir = safeJoin(IMG_DIR, m.col);
      if (!dir) return jsonErr(req, res, 400, 'Đường dẫn không hợp lệ');
      const zipFiles = [];
      for (const f of col.files) {
        const fp = path.join(dir, f.name);
        if (fs.existsSync(fp)) {
          zipFiles.push({ name: f.name, data: fs.readFileSync(fp) });
        }
      }
      if (zipFiles.length === 0) return jsonErr(req, res, 404, 'Không có file nào trên đĩa');
      const zipBuf = buildZip(zipFiles);
      setSecHeaders(res); setCORS(req, res);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${String(m.col).replace(/[\r\n"]/g, '_')}.zip"`);
      res.setHeader('Content-Length', zipBuf.length);
      res.writeHead(200);
      res.end(zipBuf);
      return;
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // QUẢN LÝ ACCOUNT — multi-folder endpoints
  // ══════════════════════════════════════════════════════════════════════════

  // GET /acc/folders — danh sách folders
  if (method === 'GET' && url === '/acc/folders') {
    const list = Object.entries(ACC_FOLDERS).filter(([name]) => !isInternalAccDir(name)).map(([name, f]) => ({
      name, count: (f.accounts||[]).length, delete_after_fetch: !!f.delete_after_fetch
    }));
    return jsonOK(req, res, { folders: list });
  }

  // POST /acc/create-folder — tạo folder { name }
  if (method === 'POST' && url === '/acc/create-folder') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      if (!j.name || isBadKey(j.name) || !SAFE_ACC_FOLDER.test(j.name)) return jsonErr(req, res, 400, 'Tên không hợp lệ');
      // Chặn tạo tên bắt đầu bằng '_' — sẽ bị coi là thư mục nội bộ và biến mất khỏi UI.
      // Báo lỗi rõ ràng còn hơn để user tạo xong rồi không thấy đâu.
      if (isInternalAccDir(j.name)) return jsonErr(req, res, 400, 'Tên không được bắt đầu bằng dấu _ (dành cho thư mục nội bộ)');
      if (ACC_FOLDERS[j.name]) return jsonErr(req, res, 400, 'Folder đã tồn tại');
      ACC_FOLDERS[j.name] = { accounts: [], delete_after_fetch: false };
      const dir = path.join(ACC_DIR, j.name);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      saveAccounts();
      saveAccFolderConfig(j.name);
      return jsonOK(req, res, { status: true });
    } catch (e) { if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON'); }
    return;
  }

  // POST /acc/toggle-delete-after-fetch — bật/tắt xóa account sau khi lấy data { name, enabled }
  if (method === 'POST' && url === '/acc/toggle-delete-after-fetch') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      if (!j.name) return jsonErr(req, res, 400, 'Thiếu tên');
      if (isBadKey(j.name) || !SAFE_ACC_FOLDER.test(j.name)) return jsonErr(req, res, 400, 'Tên thư mục không hợp lệ');
      if (!Object.prototype.hasOwnProperty.call(ACC_FOLDERS, j.name)) return jsonErr(req, res, 404, 'Không tìm thấy thư mục');
      ACC_FOLDERS[j.name].delete_after_fetch = !!j.enabled;
      saveAccFolderConfig(j.name);
      return jsonOK(req, res, { status: true, delete_after_fetch: ACC_FOLDERS[j.name].delete_after_fetch });
    } catch (e) { if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON'); }
    return;
  }

  // POST /acc/delete-folder — xoá folder + data + files { name }
  if (method === 'POST' && url === '/acc/delete-folder') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      // 🛡 CATASTROPHIC FIX: validate folder name + safeJoin + verify folder tồn tại trong RAM
      // Trước đây POST {name:"../"} → rmSync xoá toàn bộ WEB-CONFIG (sever-config.js, admin.html, ...).
      if (!j.name || isBadKey(j.name) || !SAFE_ACC_FOLDER.test(j.name)) return jsonErr(req, res, 400, 'Tên không hợp lệ');
      if (!Object.prototype.hasOwnProperty.call(ACC_FOLDERS, j.name)) return jsonErr(req, res, 404, 'Folder không tồn tại');
      const dir = safeJoin(ACC_DIR, j.name);
      if (!dir) return jsonErr(req, res, 400, 'Đường dẫn không hợp lệ');
      if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
      delete ACC_FOLDERS[j.name];
      saveAccounts();
      return jsonOK(req, res, { status: true });
    } catch (e) { if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON'); }
    return;
  }

  // ── THÙNG RÁC ACCOUNT (phải đặt TRƯỚC /acc/:folder/* để không bị match nhầm)

  // GET /acc/trash/list — xem thùng rác
  // GET /acc/trash/count — chỉ trả số lượng. Trang Account trước đây gọi /acc/trash/list
  // (4,3 MB gồm mật khẩu + cookie của cả chục nghìn bản ghi) chỉ để hiện một con số.
  if (method === 'GET' && url === '/acc/trash/count') {
    return jsonOK(req, res, { count: ACC_TRASH.length });
  }

  if (method === 'GET' && url === '/acc/trash/list') {
    const trashWithFiles = ACC_TRASH.map(t => ({ ...t, files: trashFilesCached(t.trash_id) }));
    // Sort mới nhất lên trên — dùng timestamp đuôi trash_id (folder_uid_<Date.now()>)
    trashWithFiles.sort((a, b) => {
      const ta = Number(String(a.trash_id).split('_').pop()) || 0;
      const tb = Number(String(b.trash_id).split('_').pop()) || 0;
      return tb - ta;
    });
    return jsonOK(req, res, { trash: trashWithFiles, total: trashWithFiles.length });
  }

  // GET /acc/trash/export — export TXT download (giống /acc/:folder/export)
  // ?folder=<tên> để lọc 1 folder, không có = tất cả. Mới nhất nằm trên.
  if (method === 'GET' && url.split('?')[0] === '/acc/trash/export') {
    const qs = require('url').parse(req.url, true).query;
    const folder = qs.folder || '';
    let items = folder ? ACC_TRASH.filter(t => t.folder === folder) : [...ACC_TRASH];
    items.sort((a, b) => {
      const ta = Number(String(a.trash_id).split('_').pop()) || 0;
      const tb = Number(String(b.trash_id).split('_').pop()) || 0;
      return tb - ta;
    });
    const lines = items.map(t => {
      const a = t.account || {};
      return [a.uid, a.passwd, a.twofa, a.cookie, a.token, a.mail, a.passmail, a.note].filter(v => v).join('|');
    });
    setSecHeaders(res); setCORS(req, res);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="trash${folder ? '_' + folder : ''}.txt"`);
    res.writeHead(200);
    res.end(lines.join('\n'));
    return;
  }

  // GET /acc/trash/list.json — trả raw data thùng rác dạng JSON (giống /acc/:folder/list)
  // ?folder=<tên> để lọc. Mới nhất nằm trên. Dùng để call lấy data account đã xóa.
  if (method === 'GET' && url.split('?')[0] === '/acc/trash/list.json') {
    const qs = require('url').parse(req.url, true).query;
    const folder = qs.folder || '';
    let items = folder ? ACC_TRASH.filter(t => t.folder === folder) : [...ACC_TRASH];
    items.sort((a, b) => {
      const ta = Number(String(a.trash_id).split('_').pop()) || 0;
      const tb = Number(String(b.trash_id).split('_').pop()) || 0;
      return tb - ta;
    });
    const accounts = items.map(t => ({ ...(t.account || {}), folder: t.folder, trash_id: t.trash_id, moved_at: t.moved_at }));
    return jsonOK(req, res, { folder: folder || 'all', count: accounts.length, accounts });
  }

  // GET /acc/trash/get          — lấy account MỚI NHẤT trong thùng rác (giống /acc/:folder/get)
  // GET /acc/trash/get/:trash_id — lấy đúng 1 item theo trash_id
  // Trả { status:true, account:{...}, files:[...] } y như folder gốc. ?folder= để lọc.
  {
    const mGet = matchPath('/acc/trash/get/:trash_id', url) || (url === '/acc/trash/get' ? {} : null);
    if (method === 'GET' && mGet) {
      const qs = require('url').parse(req.url, true).query;
      const folder = qs.folder || '';
      let item;
      if (mGet.trash_id) {
        item = ACC_TRASH.find(t => t.trash_id === mGet.trash_id);
        if (!item) return jsonOK(req, res, { status: false, message: 'Không tìm thấy mã trash_id' });
      } else {
        const pool = folder ? ACC_TRASH.filter(t => t.folder === folder) : ACC_TRASH;
        if (!pool.length) return jsonOK(req, res, { status: false, message: 'Thùng rác trống' });
        const ts = x => Number(String(x.trash_id).split('_').pop()) || 0;
        item = pool.reduce((newest, cur) => ts(cur) > ts(newest) ? cur : newest, pool[0]);
      }
      const dir = path.join(ACC_TRASH_DIR, 'files', item.trash_id);
      let files = [];
      try {
        if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) {
          try {
            const s = fs.statSync(path.join(dir, f));
            if (s.isFile()) files.push({ name: f, size: s.size, url: `/acc/trash/download/${encodeURIComponent(item.trash_id)}/${encodeURIComponent(f)}` });
          } catch(_){}
        }
      } catch(_){}
      return jsonOK(req, res, { status: true, account: { ...item.account, folder: item.folder, trash_id: item.trash_id, moved_at: item.moved_at }, files });
    }
  }

  // GET /acc/trash/download/:trash_id/:file — download file của account trong thùng rác
  {
    const m = matchPath('/acc/trash/download/:trash_id/:file', url);
    if (method === 'GET' && m) {
      const fp = safeJoin(ACC_TRASH_DIR, 'files', m.trash_id, m.file);
      if (!fp) return jsonErr(req, res, 400, 'Đường dẫn không hợp lệ');
      if (!fs.existsSync(fp)) return jsonErr(req, res, 404, 'Không tìm thấy file');
      setSecHeaders(res); setCORS(req, res);
      res.setHeader('Content-Type', 'application/octet-stream');
      const safeName = String(m.file).replace(/[\r\n"]/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      const stat = fs.statSync(fp);
      res.setHeader('Content-Length', stat.size);
      res.writeHead(200);
      const stream = fs.createReadStream(fp);
      stream.on('error', () => { try { res.end(); } catch (_) {} });
      res.on('close', () => stream.destroy());
      stream.pipe(res);
      return;
    }
  }

  // ══ TRASH GỘP CHUNG — call theo UID, KHÔNG cần biết folder gốc ════════════════
  // Acc đã vào thùng rác thì coi như 1 rổ chung. uid trùng nhiều folder → bản MỚI NHẤT.

  // GET /acc/trash/uid/:uid — lấy account theo UID (giống /acc/:folder/uid/:uid nhưng bỏ folder)
  {
    const m = matchPath('/acc/trash/uid/:uid', url);
    if (method === 'GET' && m) {
      const item = trashFindByUid('', m.uid);
      if (!item) return jsonOK(req, res, { status: false, message: 'Không tìm thấy UID' });
      const uid = (item.account || {}).uid || item.uid;
      const files = trashFilesOf(item.trash_id, f => `/acc/trash/uid/${encodeURIComponent(uid)}/download/${encodeURIComponent(f)}`);
      return jsonOK(req, res, { status: true, account: { ...item.account, uid, folder: item.folder, trash_id: item.trash_id, moved_at: item.moved_at }, files });
    }
  }

  // GET /acc/trash/uid/:uid/download/:file — tải file theo UID, không cần folder gốc
  {
    const m = matchPath('/acc/trash/uid/:uid/download/:file', url);
    if (method === 'GET' && m) {
      const item = trashFindByUid('', m.uid);
      if (!item) return jsonErr(req, res, 404, 'UID không có trong thùng rác');
      const fp = safeJoin(ACC_TRASH_DIR, 'files', item.trash_id, m.file);
      if (!fp) return jsonErr(req, res, 400, 'Đường dẫn không hợp lệ');
      if (!fs.existsSync(fp)) return jsonErr(req, res, 404, 'Không tìm thấy file');
      setSecHeaders(res); setCORS(req, res);
      res.setHeader('Content-Type', 'application/octet-stream');
      const safeName = String(m.file).replace(/[\r\n"]/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      const stat = fs.statSync(fp);
      res.setHeader('Content-Length', stat.size);
      res.writeHead(200);
      const stream = fs.createReadStream(fp);
      stream.on('error', () => { try { res.end(); } catch (_) {} });
      res.on('close', () => stream.destroy());
      stream.pipe(res);
      return;
    }
  }

  // ══ TRASH theo CHUẨN FOLDER GỐC — /acc/trash/:folder/* ══════════════════════
  // Call y như /acc/:folder/* nhưng trỏ vào thùng rác. CHỈ ĐỌC (không tiêu thụ).
  // Folder ảo này KHÔNG hiện trên admin UI. uid trùng → lấy bản mới nhất.

  // GET /acc/trash/:folder/list — list accounts trong trash của folder (giống /acc/:folder/list)
  {
    const m = matchPath('/acc/trash/:folder/list', url);
    if (method === 'GET' && m) {
      const accounts = trashItemsByFolder(m.folder).map(t => {
        const uid = (t.account || {}).uid || t.uid;
        return { ...(t.account || {}), uid, trash_id: t.trash_id, moved_at: t.moved_at,
          files: trashFilesOf(t.trash_id, f => `/acc/trash/${encodeURIComponent(m.folder)}/download/${encodeURIComponent(uid)}/${encodeURIComponent(f)}`) };
      });
      return jsonOK(req, res, { folder: m.folder, count: accounts.length, accounts });
    }
  }

  // GET /acc/trash/:folder/get  &  /acc/trash/:folder/get/:uid (giống /acc/:folder/get)
  {
    const m = matchPath('/acc/trash/:folder/get/:uid', url) || matchPath('/acc/trash/:folder/get', url);
    if (method === 'GET' && m) {
      const item = m.uid ? trashFindByUid(m.folder, m.uid) : trashItemsByFolder(m.folder)[0];
      if (!item) return jsonOK(req, res, { status: false, message: m.uid ? 'UID not found' : 'Thùng rác trống' });
      const uid = (item.account || {}).uid || item.uid;
      const files = trashFilesOf(item.trash_id, f => `/acc/trash/${encodeURIComponent(m.folder)}/download/${encodeURIComponent(uid)}/${encodeURIComponent(f)}`);
      return jsonOK(req, res, { status: true, account: { ...item.account, uid, trash_id: item.trash_id, moved_at: item.moved_at }, files });
    }
  }

  // GET /acc/trash/:folder/export — export TXT (giống /acc/:folder/export)
  {
    const m = matchPath('/acc/trash/:folder/export', url);
    if (method === 'GET' && m) {
      const lines = trashItemsByFolder(m.folder).map(t => {
        const a = t.account || {};
        return [a.uid, a.passwd, a.twofa, a.cookie, a.token, a.mail, a.passmail, a.note].filter(v => v).join('|');
      });
      setSecHeaders(res); setCORS(req, res);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${String(m.folder).replace(/[\r\n"]/g, '_')}_trash.txt"`);
      res.writeHead(200);
      res.end(lines.join('\n'));
      return;
    }
  }

  // GET /acc/trash/:folder/download/:uid/:file (giống /acc/:folder/download/:uid/:file)
  {
    const m = matchPath('/acc/trash/:folder/download/:uid/:file', url);
    if (method === 'GET' && m) {
      const item = trashFindByUid(m.folder, m.uid);
      if (!item) return jsonErr(req, res, 404, 'UID không có trong thùng rác');
      const fp = safeJoin(ACC_TRASH_DIR, 'files', item.trash_id, m.file);
      if (!fp) return jsonErr(req, res, 400, 'Đường dẫn không hợp lệ');
      if (!fs.existsSync(fp)) return jsonErr(req, res, 404, 'Không tìm thấy file');
      setSecHeaders(res); setCORS(req, res);
      res.setHeader('Content-Type', 'application/octet-stream');
      const safeName = String(m.file).replace(/[\r\n"]/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      const stat = fs.statSync(fp);
      res.setHeader('Content-Length', stat.size);
      res.writeHead(200);
      const stream = fs.createReadStream(fp);
      stream.on('error', () => { try { res.end(); } catch (_) {} });
      res.on('close', () => stream.destroy());
      stream.pipe(res);
      return;
    }
  }

  // POST /acc/trash/restore — khôi phục account từ thùng rác { trash_id }
  if (method === 'POST' && url === '/acc/trash/restore') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      if (!j.trash_id) return jsonErr(req, res, 400, 'Thiếu mã trash_id');
      const idx = ACC_TRASH.findIndex(t => t.trash_id === j.trash_id);
      if (idx < 0) return jsonErr(req, res, 404, 'Không tìm thấy trong thùng rác');
      const item = ACC_TRASH[idx];
      // 🛡 item.folder tới từ trash.json (dữ liệu cũ, có thể chứa tên bẩn) → validate như mọi
      // đường ghi khác trước khi path.join.
      if (!SAFE_ACC_FOLDER.test(String(item.folder || ''))) return jsonErr(req, res, 400, 'Folder trong thùng rác không hợp lệ');
      if (!ACC_FOLDERS[item.folder]) {
        // 🛡 LAZY-LOAD DISK trước khi init empty — đây là lớp defense đã có ở /acc/:folder/put
        // nhưng 2 route restore bị bỏ sót: folder có data trên disk mà vắng trong RAM sẽ bị
        // saveAccFolder() ghi đè bằng ĐÚNG record vừa restore. Lưới REFUSE-empty KHÔNG cứu được
        // ca này vì ramCount >= 1 nên guard không kích hoạt.
        if (!loadAccFolderFromDisk(item.folder)) {
          ACC_FOLDERS[item.folder] = { accounts: [], delete_after_fetch: false };
          const dir = path.join(ACC_DIR, item.folder);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        }
      }
      const f = ACC_FOLDERS[item.folder];
      if (!f.accounts.find(a => a.uid === item.uid)) f.accounts.push(item.account);
      // 🛡 trash_id / uid tới từ trash.json (dữ liệu cũ) → qua safeJoin trước khi ghi/xoá đệ quy.
      const trashFilesDir = safeJoin(ACC_TRASH_DIR, 'files', item.trash_id);
      const restoreDir = safeJoin(ACC_DIR, item.folder, 'file', item.uid);
      if (!trashFilesDir || !restoreDir) return jsonErr(req, res, 400, 'Đường dẫn trong thùng rác không hợp lệ');
      if (fs.existsSync(trashFilesDir)) {
        fs.mkdirSync(restoreDir, { recursive: true });
        for (const fname of fs.readdirSync(trashFilesDir)) {
          fs.renameSync(path.join(trashFilesDir, fname), path.join(restoreDir, fname));
        }
        fs.rmSync(trashFilesDir, { recursive: true, force: true });
      }
      ACC_TRASH.splice(idx, 1);
      saveAccTrash(true); // restore item cuối → rỗng hợp lệ
      saveAccFolder(item.folder);
      return jsonOK(req, res, { status: true, restored: item.uid, folder: item.folder });
    } catch (e) { if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON'); }
    return;
  }

  // POST /acc/trash/restore-all — khôi phục theo folder hoặc tất cả { folder: "" = all }
  if (method === 'POST' && url === '/acc/trash/restore-all') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      const folder = (j.folder || '').trim();
      const toRestore = folder ? ACC_TRASH.filter(t => t.folder === folder) : [...ACC_TRASH];
      let restored = 0;
      const foldersChanged = new Set();
      for (const item of toRestore) {
        // 🛡 Cùng lỗ hổng như /acc/trash/restore: thiếu lazy-load → ghi đè folder trên disk.
        // Thêm cả delete_after_fetch: bản cũ tạo { accounts: [] } thiếu field này → folder đang
        // bật delete_after_fetch bị TẮT NGẦM trong RAM (config.json trên disk vẫn true → lệch).
        if (!SAFE_ACC_FOLDER.test(String(item.folder || ''))) continue;
        if (!ACC_FOLDERS[item.folder] && !loadAccFolderFromDisk(item.folder)) {
          ACC_FOLDERS[item.folder] = { accounts: [], delete_after_fetch: false };
        }
        const f = ACC_FOLDERS[item.folder];
        if (!f.accounts.find(a => a.uid === item.uid)) f.accounts.push(item.account);
        const trashFilesDir = safeJoin(ACC_TRASH_DIR, 'files', item.trash_id);
        const restoreDir = safeJoin(ACC_DIR, item.folder, 'file', item.uid);
        if (!trashFilesDir || !restoreDir) {   // 🛡 bản ghi bẩn → bỏ qua, không phá bản ghi khác
          console.error('[acc-trash] ⚠ bỏ qua restore bản ghi có đường dẫn không hợp lệ: ' +
            JSON.stringify(String(item.trash_id).slice(0, 64)));
          continue;
        }
        if (fs.existsSync(trashFilesDir)) {
          fs.mkdirSync(restoreDir, { recursive: true });
          for (const fname of fs.readdirSync(trashFilesDir)) {
            try { fs.renameSync(path.join(trashFilesDir, fname), path.join(restoreDir, fname)); } catch(_){}
          }
          try { fs.rmSync(trashFilesDir, { recursive: true, force: true }); } catch(_){}
        }
        foldersChanged.add(item.folder);
        restored++;
      }
      if (folder) {
        ACC_TRASH = ACC_TRASH.filter(t => t.folder !== folder);
      } else {
        ACC_TRASH = [];
      }
      saveAccTrash(true); // restore-all → rỗng hợp lệ
      for (const fn of foldersChanged) saveAccFolder(fn);
      return jsonOK(req, res, { status: true, restored });
    } catch (e) { if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON'); }
    return;
  }

  // POST /acc/trash/delete-all — xóa vĩnh viễn theo folder hoặc tất cả { folder: "" = all }
  if (method === 'POST' && url === '/acc/trash/delete-all') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      const folder = (j.folder || '').trim();
      const toDelete = folder ? ACC_TRASH.filter(t => t.folder === folder) : [...ACC_TRASH];
      for (const item of toDelete) {
        const dir = safeJoin(ACC_TRASH_DIR, 'files', item.trash_id); // 🛡 rmSync đệ quy
        if (dir && fs.existsSync(dir)) try { fs.rmSync(dir, { recursive: true, force: true }); } catch(_){}
      }
      if (folder) {
        ACC_TRASH = ACC_TRASH.filter(t => t.folder !== folder);
      } else {
        ACC_TRASH = [];
      }
      saveAccTrash(true); // delete-all → rỗng hợp lệ
      return jsonOK(req, res, { status: true, deleted: toDelete.length });
    } catch (e) { if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON'); }
    return;
  }

  // POST /acc/trash/delete — xóa vĩnh viễn 1 item khỏi thùng rác { trash_id }
  if (method === 'POST' && url === '/acc/trash/delete') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      if (!j.trash_id) return jsonErr(req, res, 400, 'Thiếu mã trash_id');
      const idx = ACC_TRASH.findIndex(t => t.trash_id === j.trash_id);
      if (idx < 0) return jsonErr(req, res, 404, 'Không tìm thấy');
      const item = ACC_TRASH[idx];
      const dir = safeJoin(ACC_TRASH_DIR, 'files', item.trash_id); // 🛡 rmSync đệ quy
      if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
      ACC_TRASH.splice(idx, 1);
      saveAccTrash(true); // xoá item cuối → rỗng hợp lệ
      return jsonOK(req, res, { status: true });
    } catch (e) { if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON'); }
    return;
  }

  // GET /acc/:folder/export — export TXT download
  {
    const m = matchPath('/acc/:folder/export', url);
    if (method === 'GET' && m) {
      const f = getAccFolder(m.folder);
      if (!f) return jsonErr(req, res, 404, 'Không tìm thấy thư mục');
      const lines = f.accounts.map(a =>
        [a.uid, a.passwd, a.twofa, a.cookie, a.token, a.mail, a.passmail, a.note].filter(v => v).join('|')
      );
      setSecHeaders(res); setCORS(req, res);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${String(m.folder).replace(/[\r\n"]/g, '_')}.txt"`);
      res.writeHead(200);
      res.end(lines.join('\n'));
      return;
    }
  }

  // GET /acc/:folder/list — danh sách accounts (admin)
  // ?files=1 để include file info (chậm hơn), mặc định không scan files
  {
    const m = matchPath('/acc/:folder/list', url);
    if (method === 'GET' && m) {
      const f = getAccFolder(m.folder);
      if (!f) return jsonErr(req, res, 404, 'Không tìm thấy thư mục');
      const qs = require('url').parse(req.url, true).query;
      const wantFiles = qs.files === '1';
      let accsResult;
      if (wantFiles) {
        const fileDir = path.join(ACC_DIR, m.folder, 'file');
        let fileDirs = Object.create(null); // 🛡 tên thư mục trên đĩa → không cho chạm Object.prototype
        try {
          if (fs.existsSync(fileDir)) {
            for (const uid of fs.readdirSync(fileDir)) {
              const ck = `${m.folder}/${uid}`;
              const cached = backupCache[ck];
              if (cached && Date.now() - cached.ts < BACKUP_CACHE_TTL) { fileDirs[uid] = cached.files; continue; }
              const uidDir = path.join(fileDir, uid);
              try {
                const files = fs.readdirSync(uidDir).filter(fn => { try { return fs.statSync(path.join(uidDir, fn)).isFile(); } catch(_){ return false; } })
                  .map(fn => { const s = fs.statSync(path.join(uidDir, fn)); return { name: fn, size: s.size, url: `/acc/${encodeURIComponent(m.folder)}/download/${encodeURIComponent(uid)}/${encodeURIComponent(fn)}` }; });
                fileDirs[uid] = files; backupCache[ck] = { files, ts: Date.now() };
              } catch(_){ fileDirs[uid] = []; }
            }
          }
        } catch(_){}
        accsResult = f.accounts.map(a => ({ ...a, files: fileDirs[a.uid] || [] }));
      } else {
        accsResult = f.accounts;
      }
      return jsonOK(req, res, { folder: m.folder, count: f.accounts.length, accounts: accsResult });
    }
  }

  // GET /acc/:folder/files?uids=a,b,c — file backup CHỈ cho các uid này (lazy-load theo trang).
  // Tránh ?files=1 quét disk CẢ folder (vài nghìn uid → cả giây). Chỉ quét ≤200 uid của trang đang xem.
  {
    const m = matchPath('/acc/:folder/files', url);
    if (method === 'GET' && m) {
      const f = getAccFolder(m.folder);
      if (!f) return jsonErr(req, res, 404, 'Không tìm thấy thư mục');
      const qs = require('url').parse(req.url, true).query;
      const uids = String(qs.uids || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 200);
      const files = Object.create(null); // 🛡 key uid do client gửi → không cho chạm Object.prototype
      for (const uid of uids) files[uid] = getBackupFiles(m.folder, uid); // có cache 60s
      return jsonOK(req, res, { files });
    }
  }

  // GET /acc/:folder/uid/:uid — lấy 1 account + files
  {
    const m = matchPath('/acc/:folder/uid/:uid', url);
    if (method === 'GET' && m) {
      const f = getAccFolder(m.folder);
      if (!f) return jsonErr(req, res, 404, 'Không tìm thấy thư mục');
      const acc = f.accounts.find(a => a.uid === m.uid);
      if (!acc) return jsonOK(req, res, { status: false, message: 'Không tìm thấy UID' });
      // Update timestamp trong RAM (không ghi disk — chỉ là cosmetic)
      acc.updated_at = nowVN();
      const files = getBackupFiles(m.folder, m.uid);
      const result = { status: true, account: { ...acc }, files };
      // Nếu bật delete_after_fetch → chuyển account vào thùng rác, 30 ngày tự xóa
      if (f.delete_after_fetch) {
        f.accounts = f.accounts.filter(a => a.uid !== m.uid);
        moveToTrash(m.folder, m.uid, result.account);
        queueSaveAccFolder(m.folder, true); // consume có chủ ý → cho ghi rỗng (acc đã vào thùng rác)
      }
      return jsonOK(req, res, result);
    }
  }

  // GET /acc/:folder/get — lấy account đầu tiên (không cần UID)
  // GET /acc/:folder/get/:uid — lấy account theo UID
  // Nếu bật delete_after_fetch → chuyển vào thùng rác sau khi trả
  {
    const m = matchPath('/acc/:folder/get', url) || matchPath('/acc/:folder/get/:uid', url);
    if (method === 'GET' && m) {
      const f = getAccFolder(m.folder);
      if (!f) return jsonErr(req, res, 404, 'Không tìm thấy thư mục');
      if (!f.accounts || f.accounts.length === 0) return jsonOK(req, res, { status: false, message: 'Không có account nào' });

      let acc;
      if (m.uid) {
        acc = f.accounts.find(a => a.uid === m.uid);
        if (!acc) return jsonOK(req, res, { status: false, message: 'Không tìm thấy UID' });
      } else {
        // Lấy account có updated_at CŨ NHẤT (lâu chưa động tới nhất)
        const parseVN = s => {
          const p = (s||'').split(/[\/ :]/); // dd/mm/yyyy hh:mm:ss
          return p.length>=3 ? new Date(p[2],p[1]-1,p[0],p[3]||0,p[4]||0,p[5]||0).getTime() : 0;
        };
        // 🛡 updated_at chỉ tới GIÂY → nhiều máy gọi trong cùng một giây nhận trùng account.
        // Ưu tiên mốc mili giây _ts nếu có; account cũ chưa có _ts thì vẫn dùng updated_at như trước.
        const lastUsed = a => (typeof a._ts === 'number' ? a._ts : parseVN(a.updated_at));
        acc = f.accounts.reduce((oldest, cur) =>
          lastUsed(cur) < lastUsed(oldest) ? cur : oldest
        , f.accounts[0]);
      }

      acc.updated_at = nowVN();
      acc._ts = Date.now(); // 🛡 mốc mili giây cho vòng xoay; không gửi ra ngoài (xoá ở bản trả về)
      const files = getBackupFiles(m.folder, acc.uid);
      const result = { status: true, account: { ...acc }, files };
      delete result.account._ts; // giữ nguyên định dạng trả về cho điện thoại

      if (f.delete_after_fetch) {
        f.accounts = f.accounts.filter(a => a.uid !== acc.uid);
        moveToTrash(m.folder, acc.uid, result.account);
      } else {
        // Đẩy acc vừa get lên đầu mảng (trang đầu của admin)
        f.accounts = f.accounts.filter(a => a.uid !== acc.uid);
        f.accounts.unshift(acc);
      }
      queueSaveAccFolder(m.folder, f.delete_after_fetch); // consume acc cuối → cho ghi rỗng
      return jsonOK(req, res, result);
    }
  }

  // POST /acc/:folder/put — upsert data + upload files
  // Multipart: stream file xuống disk (không buffer RAM)
  // JSON: parse body bình thường
  {
    const m = matchPath('/acc/:folder/put', url);
    if (method === 'POST' && m) {
      if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
      // 🛡 CRITICAL — PATH TRAVERSAL. matchPath() decodeURIComponent từng segment, nên
      // POST /acc/..%2F..%2Fevil/put → m.folder = "../../evil" → mkdirSync + writeFileSync
      // ghi file RA NGOÀI project (đã PoC: tạo được C:\NODEJS\_pentest_escape\accounts.json).
      // Cùng lớp lỗ hổng đã vá ở /acc/delete-folder nhưng route này bị bỏ sót.
      // Validate y hệt create-folder/delete-folder → mọi route ghi đều thống nhất.
      if (isBadKey(m.folder) || !SAFE_ACC_FOLDER.test(m.folder)) return jsonErr(req, res, 400, 'Tên folder không hợp lệ');
      // Không cho /put tự tạo lại thư mục nội bộ (_trash, _backup-*) — đó là kho backup,
      // server không được ghi account vào đó. Không client lua nào dùng tên bắt đầu bằng '_'.
      if (isInternalAccDir(m.folder)) return jsonErr(req, res, 400, 'Không thể ghi vào thư mục nội bộ');
      if (!ACC_FOLDERS[m.folder]) {
        // FIX bug nghiêm trọng: TRƯỚC khi init empty, thử load từ disk.
        // Nếu file accounts.json tồn tại + parse được → dùng data có sẵn (tránh ghi skeleton đè).
        // Chỉ init empty nếu folder thực sự mới (file không tồn tại / corrupt đã backup).
        if (!loadAccFolderFromDisk(m.folder)) {
          ACC_FOLDERS[m.folder] = { accounts: [], delete_after_fetch: false };
          const dir = path.join(ACC_DIR, m.folder);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        }
      }
      const ct = req.headers['content-type'] || '';
      try {
        if (ct.includes('multipart')) {
          // Stream multipart — parse boundary, stream files trực tiếp
          const boundaryMatch = ct.match(/boundary=(.+)/i);
          if (!boundaryMatch) return jsonErr(req, res, 400, 'Thiếu boundary trong dữ liệu multipart');
          // 🛡 Cắt SỚM theo Content-Length khai báo: không tốn băng thông, không tạo staging.
          // Client giấu Content-Length vẫn bị bộ đếm trong streamMultipart cắt khi vượt ngưỡng.
          if (Number(req.headers['content-length'] || 0) > MAX_BODY_ACC) {
            jsonErr(req, res, 413, 'File tải lên vượt quá giới hạn ' + Math.round(MAX_BODY_ACC / 1048576) + 'MB');
            try { req.destroy(); } catch (_) {}
            return;
          }
          const result = await streamMultipart(req, boundaryMatch[1].trim(), m.folder, MAX_BODY_ACC);
          queueSaveAccFolder(m.folder); // PERF: chỉ ghi folder đang đụng (saveAccounts ghi CẢ 13 folder / 3.6MB = 37ms block)
          return jsonOK(req, res, result);
        } else {
          // JSON only
          const body = await readBody(req, res, MAX_BODY_SMALL * 4);
          const j = JSON.parse(body);
          let count = 0;
          if (Array.isArray(j.accounts)) {
            for (const acc of j.accounts) { if (upsertAccount(m.folder, acc)) count++; }
          } else if (j.uid) {
            if (upsertAccount(m.folder, j)) count = 1;
          } else { return jsonErr(req, res, 400, 'Thiếu UID'); }
          queueSaveAccFolder(m.folder); // PERF: chỉ ghi folder đang đụng, và đi qua write-queue như các route khác
          return jsonOK(req, res, { status: true, updated: count, total: ACC_FOLDERS[m.folder].accounts.length });
        }
      } catch (e) {
        // 🛡 Vượt trần PHẢI trả 413 rõ ràng — im lặng như nhánh 'TOO_LARGE' sẽ để client treo chờ.
        if (e.message === 'ACC_TOO_LARGE')
          return jsonErr(req, res, 413, 'File tải lên vượt quá giới hạn ' + Math.round(MAX_BODY_ACC / 1048576) + 'MB');
        if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, viErr(e));
      }
      return;
    }
  }

  // POST /acc/:folder/delete — xoá 1 account → thùng rác { uid }
  {
    const m = matchPath('/acc/:folder/delete', url);
    if (method === 'POST' && m) {
      if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
      if (!ACC_FOLDERS[m.folder]) return jsonErr(req, res, 404, 'Không tìm thấy thư mục');
      try {
        const body = await readBody(req, res, MAX_BODY_SMALL);
        const j = JSON.parse(body);
        if (!j.uid) return jsonErr(req, res, 400, 'Thiếu UID');
        const f = ACC_FOLDERS[m.folder];
        const uid = String(j.uid);
        const acc = f.accounts.find(a => a.uid === uid);
        if (acc) moveToTrash(m.folder, uid, {...acc});
        f.accounts = f.accounts.filter(a => a.uid !== uid);
        queueSaveAccFolder(m.folder, true); // xóa có chủ ý → cho ghi rỗng nếu là acc cuối
        return jsonOK(req, res, { status: true, deleted: acc ? 1 : 0 });
      } catch (e) { if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON'); }
      return;
    }
  }

  // POST /acc/:folder/delete-all — xoá tất cả accounts → thùng rác
  {
    const m = matchPath('/acc/:folder/delete-all', url);
    if (method === 'POST' && m) {
      if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
      const f = getAccFolder(m.folder);
      if (!f) return jsonErr(req, res, 404, 'Không tìm thấy thư mục');
      const count = f.accounts.length;
      for (const acc of f.accounts) moveToTrash(m.folder, acc.uid, {...acc}, true);
      if (count) saveAccTrash(); // PERF: ghi trash 1 lần sau loop, không phải mỗi acc
      f.accounts = [];
      queueSaveAccFolder(m.folder, true); // xóa tất cả có chủ ý → cho ghi rỗng
      return jsonOK(req, res, { status: true, deleted: count });
    }
  }

  // POST /acc/:folder/delete-by-status — xoá tất cả accounts theo status (vd "die")
  // Body: { status: "die" } — move các record có status đó vào thùng rác
  {
    const m = matchPath('/acc/:folder/delete-by-status', url);
    if (method === 'POST' && m) {
      if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
      const f = getAccFolder(m.folder);
      if (!f) return jsonErr(req, res, 404, 'Không tìm thấy thư mục');
      try {
        const body = await readBody(req, res, MAX_BODY_SMALL);
        const j = JSON.parse(body);
        const status = String(j.status || '').toLowerCase().trim();
        if (!status) return jsonErr(req, res, 400, 'Thiếu trạng thái');
        const targets = f.accounts.filter(a => String(a.status || '').toLowerCase() === status);
        for (const acc of targets) moveToTrash(m.folder, acc.uid, { ...acc }, true); if (targets.length) saveAccTrash(); // PERF: ghi trash 1 lần sau loop
        f.accounts = f.accounts.filter(a => String(a.status || '').toLowerCase() !== status);
        queueSaveAccFolder(m.folder, true); // xóa theo status có chủ ý → cho ghi rỗng nếu hết acc
        return jsonOK(req, res, { status: true, deleted: targets.length, status_filter: status, remaining: f.accounts.length });
      } catch (e) { if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON'); }
      return;
    }
  }

  // GET /acc/:folder/download/:uid/:file — download file của account
  {
    const m = matchPath('/acc/:folder/download/:uid/:file', url);
    if (method === 'GET' && m) {
      // 🛡 chặn path traversal: validate từng segment + canonical path check
      const fp = safeJoin(ACC_DIR, m.folder, 'file', m.uid, m.file);
      if (!fp) return jsonErr(req, res, 400, 'Đường dẫn không hợp lệ');
      if (!fs.existsSync(fp)) return jsonErr(req, res, 404, 'Không tìm thấy file');
      setSecHeaders(res); setCORS(req, res);
      res.setHeader('Content-Type', 'application/octet-stream');
      // sanitize Content-Disposition filename (tránh CRLF injection)
      const safeName = String(m.file).replace(/[\r\n"]/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      const stat = fs.statSync(fp);
      res.setHeader('Content-Length', stat.size);
      res.writeHead(200);
      const stream = fs.createReadStream(fp);
      stream.on('error', () => { try { res.end(); } catch (_) {} });
      res.on('close', () => stream.destroy());
      stream.pipe(res);
      return;
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // CHECK UID — kiểm tra FB UID live/die
  // ══════════════════════════════════════════════════════════════════════════

  // GET /check/uid/:uid — check 1 UID
  {
    const m = matchPath('/check/uid/:uid', url);
    if (method === 'GET' && m) {
      const uid = m.uid;
      if (!/^\d{1,}$/.test(uid)) return jsonErr(req, res, 400, 'UID không hợp lệ');
      const status = await checkFBUID(uid);
      return jsonOK(req, res, { uid, live: status === 'live', status });
    }
  }

  // POST /check/batch — check nhiều UID 1 lần { uids: ["123","456"] }
  if (method === 'POST' && url === '/check/batch') {
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      if (!Array.isArray(j.uids)) return jsonErr(req, res, 400, 'Thiếu danh sách uids');
      const uids = j.uids.filter(u => /^\d{1,}$/.test(String(u))).slice(0, 100);
      const results = await Promise.all(uids.map(async uid => {
        const status = await checkFBUID(String(uid));
        return { uid: String(uid), live: status === 'live', status };
      }));
      return jsonOK(req, res, { results });
    } catch (e) {
      if (e.message !== 'TOO_LARGE') jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON');
    }
    return;
  }

  // ── FB CHECK V2 ───────────────────────────────────────────────────────────
  // GET  /fb/check/:uid               → 1 UID      (?fresh=1 bỏ qua cache)
  // GET  /fb/check?uids=1,2,3         → nhiều UID  (?fresh=1)
  // POST /fb/check  {uids:[..],fresh} | [..] | text mỗi dòng 1 acc  → tối đa 5000 UID
  // GET  /fb/check-stats              → thống kê
  if (method === 'GET' && url === '/fb/check-stats') {
    return jsonOK(req, res, Object.assign({}, _fbcStats, { queue: _fbcQueue.length, active: _fbcActive, cache: _fbcCache.size }));
  }
  {
    const m = matchPath('/fb/check/:uid', url);
    if (method === 'GET' && m) {
      const uid = String(m.uid || '').trim();
      if (!FBC_UID.test(uid)) return jsonErr(req, res, 400, 'UID không hợp lệ (chỉ gồm chữ số)');
      if (_fbcQueue.length > FBC.QUEUE_MAX) return jsonErr(req, res, 503, 'Máy chủ đang bận, thử lại sau ít giây');
      const sp1 = new URL('http://x' + req.url).searchParams;
      const r = await fbcCheck(uid, sp1.get('fresh') === '1');
      // Check 1 UID: chỉ trả live|die; chưa kết luận được (skip) → báo error, KHÔNG đoán
      if (r.status === 'skip') return jsonErr(req, res, 503, FBC_NOTE[r.reason] || 'Chưa kết luận được, thử lại sau');
      if (sp1.get('detail') !== '1') return jsonOK(req, res, { uid, status: r.status, message: FBC_NOTE[r.reason] || '' }); // gọn mặc định
      return jsonOK(req, res, { uid, status: r.status, live: r.status === 'live', reason: r.reason, note: FBC_NOTE[r.reason] || '', cached: !!r.cached });
    }
  }
  if (url === '/fb/check' && (method === 'GET' || method === 'POST')) {
    let input;
    try {
      if (method === 'GET') {
        const sp = new URL('http://x' + req.url).searchParams;
        input = { items: String(sp.get('uids') || '').split(/[,\s]+/).map(s => s.trim()).filter(Boolean), fresh: sp.get('fresh') === '1' };
      } else {
        input = fbcParseInput(await readBody(req, res, MAX_BODY_SMALL));
      }
    } catch (e) {
      if (e.message === 'TOO_LARGE') return;
      return jsonErr(req, res, 400, e.message === 'NO_UIDS' ? 'Thiếu danh sách uids' : 'Dữ liệu gửi lên không đúng định dạng');
    }
    if (!input.items.length) return jsonErr(req, res, 400, 'Thiếu danh sách uids');
    if (input.items.length > FBC.REQ_MAX) return jsonErr(req, res, 400, `Tối đa ${FBC.REQ_MAX} UID mỗi lần`);
    if (_fbcQueue.length > FBC.QUEUE_MAX) return jsonErr(req, res, 503, 'Máy chủ đang bận, thử lại sau ít giây');
    const out = await fbcCheckMany(input.items, input.fresh);
    if (new URL('http://x' + req.url).searchParams.get('detail') === '1') return jsonOK(req, res, out);
    // Gọn mặc định: chỉ 3 danh sách; "invalid" chỉ xuất hiện khi có dòng sai
    const slim = { live: out.live_uids, die: out.die_uids, skip: out.skip_uids };
    if (out.invalid.length) slim.invalid = out.invalid;
    slim.message = `${out.live} acc đang hoạt động, ${out.die} acc die (khoá/checkpoint/xoá/không tồn tại)` +
      (out.skip ? `, ${out.skip} acc chưa kết luận được, check lại sau` : '') +
      (out.invalid.length ? `, ${out.invalid.length} dòng không phải UID` : '');
    return jsonOK(req, res, slim);
  }

  // ══════════════════════════════════════════════════════════════════════════
  // PINTEREST DOWNLOAD — API endpoints (state ở ngoài handler)
  // ══════════════════════════════════════════════════════════════════════════

  // POST /pinterest/start — bắt đầu download job
  if (method === 'POST' && url === '/pinterest/start') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      const keyword = (j.keyword || '').trim();
      const count   = Math.min(Math.max(parseInt(j.count) || 20, 1), 2000);
      // Bỏ trống từ khoá → trộn random mọi từ khoá đã lưu (cần image_fetcher.py)
      if (!keyword && !(fs.existsSync(PIN_FETCHER) && (pinReadCfg().keywords || []).length))
        return jsonErr(req, res, 400, 'Thiếu từ khoá (hoặc lưu danh sách từ khoá mặc định để tải random)');
      if (!fs.existsSync(PIN_FETCHER) && !fs.existsSync(PIN_SCRAPER)) return jsonErr(req, res, 500, 'Thiếu file image_fetcher.py');
      if (pinRunningIds().length >= PIN_MAX_RUNNING)
        return jsonErr(req, res, 429, 'Đang có tiến trình tải ảnh chạy, chờ xong rồi thử lại');
      const jobId = pinStartJob(keyword, count);
      return jsonOK(req, res, { status: 'ok', jobId, keyword, count });
    } catch(e) {
      if (e.message !== 'TOO_LARGE') return jsonErr(req, res, 400, viErr(e));
    }
    return;
  }

  // GET /pinterest/jobs — danh sách tất cả jobs
  if (method === 'GET' && url === '/pinterest/jobs') {
    const list = Object.entries(pinJobs).map(([id, j]) => ({
      jobId: id, keyword: j.keyword, downloaded: j.downloaded, total: j.total,
      status: j.status, startTime: j.startTime, error: j.error, sources: j.sources, stats: j.stats
    }));
    return jsonOK(req, res, { jobs: list });
  }

  // GET /pinterest/job/:id — tiến độ 1 job
  {
    const pinJobMatch = url.match(/^\/pinterest\/job\/([a-z0-9]+)$/);
    if (method === 'GET' && pinJobMatch) {
      const job = pinJobs[pinJobMatch[1]];
      if (!job) return jsonErr(req, res, 404, 'Tác vụ không tồn tại');
      return jsonOK(req, res, {
        jobId: pinJobMatch[1], keyword: job.keyword,
        downloaded: job.downloaded, total: job.total,
        status: job.status, error: job.error, sources: job.sources, stats: job.stats
      });
    }
  }

  // GET /pinterest/images — liệt kê ảnh trong folder chung
  if (method === 'GET' && url === '/pinterest/images') {
    if (!fs.existsSync(PIN_PHOTOS)) return jsonOK(req, res, { images: [], count: 0 });
    const files = fs.readdirSync(PIN_PHOTOS).filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f)).sort();
    const usedCount = fs.existsSync(PIN_USED)
      ? fs.readdirSync(PIN_USED).filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f)).length
      : 0;
    const by_source = {};
    for (const f of files) {
      const p = f.split('_')[0];
      const s = PIN_SRC_PREFIX[p] || 'cũ';
      by_source[s] = (by_source[s] || 0) + 1;
    }
    let dupes = 0;
    try { dupes = fs.readdirSync(PIN_DUPES).filter(f => PIN_IMG_RE.test(f)).length; } catch (_) {}
    return jsonOK(req, res, { images: files, count: files.length, used_count: usedCount,
      by_source, dupes_count: dupes, seen_count: pinSeenCount() });
  }

  // POST /pinterest/clear — xoá toàn bộ ảnh + cache hash/URL
  if (method === 'POST' && url === '/pinterest/clear') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      let deleted = 0;
      // Xoá ảnh trong folder chính
      if (fs.existsSync(PIN_PHOTOS)) {
        for (const f of fs.readdirSync(PIN_PHOTOS)) {
          const fp = path.join(PIN_PHOTOS, f);
          try {
            if (fs.statSync(fp).isFile() && /\.(jpg|jpeg|png|webp)$/i.test(f)) {
              fs.unlinkSync(fp);
              deleted++;
            }
          } catch(_){}
        }
      }
      // Xoá ảnh trong _used
      if (fs.existsSync(PIN_USED)) {
        for (const f of fs.readdirSync(PIN_USED)) {
          const fp = path.join(PIN_USED, f);
          try {
            if (fs.statSync(fp).isFile() && /\.(jpg|jpeg|png|webp)$/i.test(f)) {
              fs.unlinkSync(fp);
              deleted++;
            }
          } catch(_){}
        }
      }
      // Xoá ảnh trong _dupes (ảnh gần-trùng đã tách)
      try {
        for (const f of fs.readdirSync(PIN_DUPES)) {
          try { if (PIN_IMG_RE.test(f)) { fs.unlinkSync(path.join(PIN_DUPES, f)); deleted++; } } catch (_) {}
        }
      } catch (_) {}
      // LỊCH SỬ CHỐNG TRÙNG: mặc định GIỮ (xoá ảnh xong tải lại cũng không ra ảnh cũ).
      // Chỉ xoá khi gửi { reset_history: true }.
      let body = {};
      try { body = JSON.parse(await readBody(req, res, MAX_BODY_SMALL) || '{}') || {}; } catch (_) {}
      if (body.reset_history === true) {
        for (const n of ['pinterest-used-urls.txt', 'pinterest-used-hashes.txt', 'img-seen.tsv', 'img-cursor.json']) {
          try { fs.unlinkSync(path.join(PIN_IMAGES, n)); } catch (_) {}
        }
      }
      return jsonOK(req, res, { status: 'ok', deleted, history_reset: body.reset_history === true });
    } catch(e) {
      return jsonErr(req, res, 500, viErr(e));
    }
  }

  // GET /pinterest/file/:filename — serve 1 ảnh binary
  {
    const pinFileMatch = url.match(/^\/pinterest\/file\/([^\/]+)$/);
    if (method === 'GET' && pinFileMatch) {
      const fname = safeDecodeURI(pinFileMatch[1]);
      if (fname.includes('..')) return jsonErr(req, res, 400, 'Đường dẫn không hợp lệ');
      let filePath = path.join(PIN_PHOTOS, fname);
      if (!fs.existsSync(filePath)) filePath = path.join(PIN_USED, fname);
      if (!fs.existsSync(filePath)) return jsonErr(req, res, 404, 'Không tìm thấy file');
      const ext = path.extname(fname).toLowerCase();
      const mime = {'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp'}[ext] || 'application/octet-stream';
      setSecHeaders(res); setCORS(req, res);
      res.setHeader('Content-Type', mime);
      const buf = fs.readFileSync(filePath);
      res.setHeader('Content-Length', buf.length);
      res.writeHead(200);
      res.end(buf);
      return;
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // PINTEREST — PHONE API (cho thiết bị bên ngoài lấy ảnh)
  // GET /pinterest/api/photos?count=1&keyword=...
  //   → Không có ảnh → tự động download rồi trả
  //   → count=1: trả thẳng ảnh binary
  //   → count>1: trả JSON danh sách URL
  //   → ảnh được chuyển sang _used sau khi trả (không trùng lần sau)
  // ══════════════════════════════════════════════════════════════════════════

  // GET /pinterest/config — đọc cấu hình Pinterest
  if (method === 'GET' && url === '/pinterest/config') {
    const cfg = pinReadCfg();
    const keys = cfg.api_keys || {};
    return jsonOK(req, res, {
      keywords: cfg.keywords || [],
      auto_count: cfg.auto_count || 20,
      sources: Array.isArray(cfg.sources) && cfg.sources.length ? cfg.sources : PIN_SRC_DEFAULT,
      sources_all: PIN_SRC_ALL,
      sources_active: pinSources(cfg),
      has_keys: Object.fromEntries(PIN_SRC_KEYED.map(s => [s, !!keys[s]])), // KHÔNG trả key thật
      recycle_used: !!cfg.recycle_used,
      low_watermark: Number.isFinite(cfg.low_watermark) ? cfg.low_watermark : 300
    });
  }

  // POST /pinterest/config — lưu cấu hình Pinterest
  if (method === 'POST' && url === '/pinterest/config') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      const patch = {};
      if (j.keywords !== undefined) patch.keywords = j.keywords;
      if (j.auto_count !== undefined) patch.auto_count = j.auto_count;
      if (Array.isArray(j.sources)) patch.sources = j.sources.filter(s => PIN_SRC_ALL.includes(s));
      if (j.recycle_used !== undefined) patch.recycle_used = !!j.recycle_used;
      if (j.low_watermark !== undefined) patch.low_watermark = Math.min(Math.max(parseInt(j.low_watermark) || 0, 0), 100000);
      if (j.api_keys && typeof j.api_keys === 'object') {
        const keys = { ...(pinReadCfg().api_keys || {}) };
        for (const s of PIN_SRC_KEYED) {
          const v = j.api_keys[s];
          if (typeof v !== 'string') continue;             // không gửi → giữ key cũ
          if (v.trim()) keys[s] = v.trim().slice(0, 200); else delete keys[s]; // chuỗi rỗng → xoá key
        }
        patch.api_keys = keys;
      }
      pinWriteCfg(patch);
      return jsonOK(req, res, { status: 'ok' });
    } catch(e) {
      if (e.message !== 'TOO_LARGE') return jsonErr(req, res, 400, viErr(e));
    }
    return;
  }

  if (method === 'GET' && url.startsWith('/pinterest/api/photos')) {
    try {
      const params = new URL('http://x' + req.url).searchParams;
      const count = Math.min(Math.max(parseInt(params.get('count')) || 1, 1), 100);

      if (!fs.existsSync(PIN_PHOTOS)) fs.mkdirSync(PIN_PHOTOS, { recursive: true });
      if (!fs.existsSync(PIN_USED)) fs.mkdirSync(PIN_USED, { recursive: true });

      // Đọc ảnh chưa dùng
      let files = fs.readdirSync(PIN_PHOTOS).filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f));

      // Không đủ ảnh → tự động download
      if (files.length < count) {
        const cfg = pinReadCfg();
        // Keyword: param > random từ config > fallback
        let keyword = (params.get('keyword') || '').trim();
        const hasFetcher = fs.existsSync(PIN_FETCHER);
        if (!keyword && !hasFetcher) {
          const kws = cfg.keywords || [];
          if (kws.length > 0) keyword = kws[Math.floor(Math.random() * kws.length)];
        }
        // Có image_fetcher → keyword rỗng = trộn random MỌI từ khoá đã lưu
        if (!keyword && !(hasFetcher && (cfg.keywords || []).length))
          return jsonErr(req, res, 400, 'Không có ảnh và chưa cấu hình từ khoá mặc định');

        const dlCount = Math.min(Math.max(cfg.auto_count || 20, count), 5000);
        if (hasFetcher || fs.existsSync(PIN_SCRAPER)) {
          // 🛡 Đã có job đang chạy → BÁM theo job đó thay vì spawn thêm python.
          const running = pinRunningIds();
          const jobId = running.length ? running[0] : pinStartJob(keyword, dlCount);
          // Đợi tới khi kho ĐỦ ảnh cho request này (ảnh được ghi dần) hoặc job xong, tối đa 120 giây
          const t0 = Date.now();
          while (Date.now() - t0 < 120000) {
            const j = pinJobs[jobId];
            if (!j || j.status !== 'running') break;
            try { if (fs.readdirSync(PIN_PHOTOS).filter(f => PIN_IMG_RE.test(f)).length >= count) break; } catch (_) {}
            await new Promise(r => setTimeout(r, 1000));
          }
          // Đọc lại file
          files = fs.readdirSync(PIN_PHOTOS).filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f));
        }
        // 🛡 Chống trùng: KHÔNG tái sử dụng ảnh đã phát (bản cũ tự chuyển _used về kho → phone nhận ảnh trùng).
        // Chỉ recycle khi bật recycle_used trong cấu hình.
        if (files.length === 0 && !cfg.recycle_used) {
          return jsonErr(req, res, 503, 'Kho ảnh đã hết ảnh mới, đang tải thêm — thử lại sau ít phút');
        }
        if (files.length === 0) {
          // Recycle: chuyển ảnh từ _used về lại folder chính
          try {
            const usedFiles = fs.readdirSync(PIN_USED).filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f));
            for (const uf of usedFiles) {
              try { fs.renameSync(path.join(PIN_USED, uf), path.join(PIN_PHOTOS, uf)); } catch(_){}
            }
            files = fs.readdirSync(PIN_PHOTOS).filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f));
          } catch(_){}
          if (files.length === 0) {
            return jsonErr(req, res, 404, 'Không có ảnh — hãy download từ admin trước');
          }
        }
      }

      // Random + CLAIM NGUYÊN TỬ: rename sang _used trước khi trả (2 phone cùng lúc không nhận trùng)
      const picked = pinClaim(files, count);
      if (!picked.length) return jsonErr(req, res, 503, 'Kho ảnh đã hết ảnh mới, đang tải thêm — thử lại sau ít phút');
      pinMaybeRefill(files.length - picked.length);

      // count=1 → trả thẳng binary
      if (picked.length === 1 && count === 1) {
        const fname = picked[0];
        const filePath = path.join(PIN_USED, fname); // đã claim sang _used
        const ext = path.extname(fname).toLowerCase();
        const mime = {'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp'}[ext] || 'image/jpeg';
        setSecHeaders(res); setCORS(req, res);
        res.setHeader('Content-Type', mime);
        res.setHeader('Content-Disposition', 'inline; filename="' + String(fname).replace(/[\r\n"]/g, '_') + '"');
        const buf = fs.readFileSync(filePath);
        res.setHeader('Content-Length', buf.length);
        res.writeHead(200);
        res.end(buf);
        return;
      }

      // count>1 → trả JSON danh sách URL
      const baseUrl = (req.headers['x-forwarded-proto'] || 'http') + '://' + (req.headers.host || 'localhost');
      const photoList = picked.map(f => ({
        filename: f,
        url: baseUrl + '/pinterest/file/' + encodeURIComponent(f)
      }));

      return jsonOK(req, res, { count: photoList.length, photos: photoList });
    } catch(e) {
      return jsonErr(req, res, 500, viErr(e));
    }
  }

  // ── NAME GENERATOR ────────────────────────────────────────────────────────
  if (method === 'GET' && url === '/api/names') {
    setCORS(req, res);
    const qs = require('url').parse(req.url, true).query;
    const n = qs.n || '1';
    let country = qs.country || 'auto';
    const clientIP = getClientIP(req);
    const cfCode = (req.headers['cf-ipcountry'] || '').trim();
    const pyUrl = `http://127.0.0.1:9124/generate?n=${encodeURIComponent(n)}&country=${encodeURIComponent(country)}&ip=${encodeURIComponent(clientIP)}&cf_code=${encodeURIComponent(cfCode)}`;
    try {
      const pyData = await new Promise((resolve, reject) => {
        const rqGen = http.get(pyUrl, { timeout: 10000 }, pyRes => {
          let d = '';
          pyRes.on('data', c => d += c);
          pyRes.on('end', () => { try { resolve(JSON.parse(d)); } catch(e) { reject(e); } });
        });
        rqGen.on('error', reject);
        // 🛡 Option timeout chỉ PHÁT event, không tự huỷ request → thiếu dòng dưới thì treo mãi.
        rqGen.on('timeout', () => { rqGen.destroy(); reject(new Error('NAMEGEN_TIMEOUT')); });
      });
      return jsonOK(req, res, pyData.names || []);
    } catch(e) {
      return jsonErr(req, res, 502, 'Dịch vụ tạo tên không phản hồi');
    }
  }
  if (method === 'GET' && url === '/api/names/status') {
    setCORS(req, res);
    try {
      const d = await new Promise((resolve, reject) => {
        const rqStatus = http.get('http://127.0.0.1:9124/status', { timeout: 5000 }, r => {
          let b = ''; r.on('data', c => b += c);
          r.on('end', () => { try { resolve(JSON.parse(b)); } catch(e) { reject(e); } });
        });
        rqStatus.on('error', reject);
        rqStatus.on('timeout', () => { rqStatus.destroy(); reject(new Error('NAMEGEN_TIMEOUT')); });
      });
      return jsonOK(req, res, d);
    } catch(e) {
      return jsonOK(req, res, { status: 'offline', generated: 0, used: 0 });
    }
  }
  // Kho tên theo quốc gia: sức chứa / đã phát / còn lại (generator v2)
  if (method === 'GET' && url === '/api/names/stats') {
    setCORS(req, res);
    try {
      const d = await new Promise((resolve, reject) => {
        const rqStats = http.get('http://127.0.0.1:9124/stats', { timeout: 15000 }, r => {
          let b = ''; r.on('data', c => b += c);
          r.on('end', () => { try { resolve(JSON.parse(b)); } catch(e) { reject(e); } });
        });
        rqStats.on('error', reject);
        rqStats.on('timeout', () => { rqStats.destroy(); reject(new Error('NAMEGEN_TIMEOUT')); });
      });
      return jsonOK(req, res, d);
    } catch(e) {
      return jsonErr(req, res, 502, 'Dịch vụ tạo tên không phản hồi');
    }
  }
  if (method === 'GET' && url === '/api/names/countries') {
    setCORS(req, res);
    try {
      const mapFile = path.join(__dirname, 'name-service', 'country_map.json');
      const map = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
      const seen = new Set();
      const countries = [];
      for (const [name, info] of Object.entries(map)) {
        if (!seen.has(info.file)) { seen.add(info.file); countries.push({ name, code: info.code, region: info.region }); }
      }
      countries.sort((a, b) => a.name.localeCompare(b.name));
      return jsonOK(req, res, countries);
    } catch(e) {
      return jsonErr(req, res, 500, viErr(e));
    }
  }
  if (method === 'GET' && url === '/api/names/reset-used') {
    setCORS(req, res);
    try {
      const d = await new Promise((resolve, reject) => {
        const rqReset = http.get('http://127.0.0.1:9124/reset-used', { timeout: 5000 }, r => {
          let b = ''; r.on('data', c => b += c);
          r.on('end', () => { try { resolve(JSON.parse(b)); } catch(e) { reject(e); } });
        });
        rqReset.on('error', reject);
        rqReset.on('timeout', () => { rqReset.destroy(); reject(new Error('NAMEGEN_TIMEOUT')); });
      });
      return jsonOK(req, res, d);
    } catch(e) {
      return jsonErr(req, res, 502, 'Dịch vụ tạo tên không phản hồi');
    }
  }
  if (method === 'GET' && url === '/api/names/reload') {
    setCORS(req, res);
    try {
      const d = await new Promise((resolve, reject) => {
        const rqReload = http.get('http://127.0.0.1:9124/reload', { timeout: 5000 }, r => {
          let b = ''; r.on('data', c => b += c);
          r.on('end', () => { try { resolve(JSON.parse(b)); } catch(e) { reject(e); } });
        });
        rqReload.on('error', reject);
        rqReload.on('timeout', () => { rqReload.destroy(); reject(new Error('NAMEGEN_TIMEOUT')); });
      });
      return jsonOK(req, res, d);
    } catch(e) {
      return jsonErr(req, res, 502, 'Dịch vụ tạo tên không phản hồi');
    }
  }

  // ── SERVER LOG ──────────────────────────────────────────────────────────────
  if (method === 'POST' && url === '/api/server-log') {
    // 🛡 Bucket ngưỡng CAO (600/phút/IP): vẫn chặn được bão log nhưng dàn điện thoại log bình
    // thường không bao giờ chạm tới, và không ăn mất hạn mức upload của chính máy đó.
    if (!postRateCheckHi(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    setCORS(req, res);
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      const entry = serverLog.addLog(req, j.device, j.content);
      // Send to Telegram group if enabled + toggle ON + rate limit OK
      if (serverLogTelegramEnabled && BOT_CFG.enabled && BOT_CFG.token && BOT_CFG.group_id && entry.status !== 'OTHER') {
        if (serverLog.canSendTelegram(entry.ip)) {
          tgSend(BOT_CFG.group_id, serverLog.buildTelegramMsg(entry));
        }
      }
      return jsonOK(req, res, { status: true, entry });
    } catch(e) { return jsonErr(req, res, 400, viErr(e)); }
  }
  if (method === 'GET' && url.startsWith('/api/server-log')) {
    setCORS(req, res);
    const qs = require('url').parse(req.url, true).query;
    if (url === '/api/server-log/devices') {
      return jsonOK(req, res, serverLog.getDevices());
    }
    if (url === '/api/server-log/stats') {
      return jsonOK(req, res, { ...serverLog.getStats(), telegram: serverLogTelegramEnabled });
    }
    if (url === '/api/server-log/toggle-telegram') {
      if (csrfBlocked(req, res)) return;
      serverLogTelegramEnabled = !serverLogTelegramEnabled;
      return jsonOK(req, res, { status: true, telegram: serverLogTelegramEnabled });
    }
    if (url === '/api/server-log/clear') {
      if (csrfBlocked(req, res)) return;
      serverLog.clearLogs();
      return jsonOK(req, res, { status: true });
    }
    // GET /api/server-log?ip=x&device=x&limit=x
    return jsonOK(req, res, serverLog.getLogs({ ip: qs.ip, device: qs.device, limit: qs.limit }));
  }

  // ── PROXY MANAGER ────────────────────────────────────────────────────────
  if (method === 'GET' && url === '/api/proxy/next') {
    setCORS(req, res);
    if (proxyList.length === 0) return jsonOK(req, res, { proxy: null, total: 0 });
    if (proxyIndex >= proxyList.length) proxyIndex = 0;
    const proxy = proxyList[proxyIndex++];
    return jsonOK(req, res, { proxy, index: proxyIndex, total: proxyList.length });
  }
  if (method === 'GET' && url === '/api/proxy/list') {
    setCORS(req, res);
    return jsonOK(req, res, { proxies: proxyList, total: proxyList.length, index: proxyIndex });
  }
  if (method === 'POST' && url === '/api/proxy/save') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    setCORS(req, res);
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL * 4);
      const j = JSON.parse(body);
      proxyList = (j.proxies || []).map(p => String(p).trim()).filter(Boolean).slice(0, 20000); // 🛡 trần số dòng
      proxyIndex = 0;
      saveProxyList();
      return jsonOK(req, res, { status: true, total: proxyList.length });
    } catch(e) { return jsonErr(req, res, 400, viErr(e)); }
  }
  if (method === 'GET' && url === '/api/proxy/clear') {
    if (csrfBlocked(req, res)) return;
    setCORS(req, res);
    proxyList = []; proxyIndex = 0; saveProxyList();
    return jsonOK(req, res, { status: true, total: 0 });
  }

  // ── IP BANNER ─────────────────────────────────────────────────────────────
  // POST /api/ip-banner/add — body text/plain, mỗi dòng 1 IP
  if (method === 'POST' && url === '/api/ip-banner/add') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    setCORS(req, res);
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const lines = String(body || '').trim().split(/[\r\n]+/).map(s => s.trim()).filter(Boolean);
      const now = ipBannerNowVN();
      // Dedup input: IP hợp lệ, bỏ trùng trong cùng lần up
      const incoming = [];
      const seen = new Set();
      for (const ip of lines) {
        if (!isValidIP(ip) || seen.has(ip)) continue;
        seen.add(ip);
        incoming.push(ip);
      }
      // Map IP đang có để check trùng với data cũ
      const map = new Map(ipBannerList.map(x => [x.ip, x]));
      let added = 0, refreshed = 0;
      for (const ip of incoming) {
        const old = map.get(ip);
        if (old) { old.time = now; refreshed++; }              // trùng → refresh time
        else { map.set(ip, { ip, time: now }); added++; }      // mới → thêm
      }
      // Rebuild list: IP vừa up lên đầu, dedup tuyệt đối, giữ phần còn lại
      const upSet = new Set(incoming);
      const rest = ipBannerList.filter(x => !upSet.has(x.ip));
      ipBannerList = incoming.map(ip => map.get(ip)).concat(rest);
      if (added > 0 || refreshed > 0) saveIpBanner();
      return jsonOK(req, res, { status: true, added, refreshed, total: ipBannerList.length });
    } catch (e) {
      if (e.message !== 'TOO_LARGE') return jsonErr(req, res, 400, 'Nội dung gửi lên không hợp lệ');
      return;
    }
  }
  // GET /api/ip-banner/list
  if (method === 'GET' && url === '/api/ip-banner/list') {
    setCORS(req, res);
    return jsonOK(req, res, { status: true, total: ipBannerList.length, list: ipBannerList });
  }
  // DELETE /api/ip-banner/remove/:ip  (cũng nhận GET cho phone/lua dễ gọi)
  {
    const m = matchPath('/api/ip-banner/remove/:ip', url);
    if ((method === 'DELETE' || method === 'GET') && m) {
      // 🛡 CSRF: route GET có tác dụng XOÁ — trang lạ nhúng <img src=".../remove/1.2.3.4"> là
      // xoá được entry. csrfBlocked() vẫn cho phone/script (không gửi Sec-Fetch-*) đi qua.
      if (method === 'GET' && csrfBlocked(req, res)) return;
      setCORS(req, res);
      const ip = safeDecodeURI(m.ip).trim();
      const before = ipBannerList.length;
      ipBannerList = ipBannerList.filter(x => x.ip !== ip);
      if (ipBannerList.length !== before) saveIpBanner();
      return jsonOK(req, res, { status: true, removed: before - ipBannerList.length, total: ipBannerList.length });
    }
  }
  // GET /api/ip-banner/clear — xóa toàn bộ
  if (method === 'GET' && url === '/api/ip-banner/clear') {
    if (csrfBlocked(req, res)) return;
    setCORS(req, res);
    ipBannerList = []; saveIpBanner();
    return jsonOK(req, res, { status: true, total: 0 });
  }

  // ── UID GET COOKIE ────────────────────────────────────────────────────────
  // POST /api/uid-get-cookie/add — body text/plain, mỗi dòng 1 UID
  if (method === 'POST' && url === '/api/uid-get-cookie/add') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    setCORS(req, res);
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const lines = String(body || '').trim().split(/[\r\n]+/).map(s => s.trim()).filter(Boolean);
      const now = ipBannerNowVN();
      const incoming = [];
      const seen = new Set();
      for (const uid of lines) {
        if (!isValidUID(uid) || seen.has(uid)) continue;
        seen.add(uid);
        incoming.push(uid);
      }
      const map = new Map(uidCookieList.map(x => [x.uid, x]));
      let added = 0, refreshed = 0;
      for (const uid of incoming) {
        const old = map.get(uid);
        if (old) { old.time = now; refreshed++; }
        else { map.set(uid, { uid, time: now }); added++; }
      }
      const upSet = new Set(incoming);
      const rest = uidCookieList.filter(x => !upSet.has(x.uid));
      uidCookieList = incoming.map(uid => map.get(uid)).concat(rest);
      if (added > 0 || refreshed > 0) saveUidCookie();
      return jsonOK(req, res, { status: true, added, refreshed, total: uidCookieList.length });
    } catch (e) {
      if (e.message !== 'TOO_LARGE') return jsonErr(req, res, 400, 'Nội dung gửi lên không hợp lệ');
      return;
    }
  }
  // GET /api/uid-get-cookie/list
  if (method === 'GET' && url === '/api/uid-get-cookie/list') {
    setCORS(req, res);
    return jsonOK(req, res, { status: true, total: uidCookieList.length, list: uidCookieList });
  }
  // DELETE|GET /api/uid-get-cookie/remove/:uid
  {
    const m = matchPath('/api/uid-get-cookie/remove/:uid', url);
    if ((method === 'DELETE' || method === 'GET') && m) {
      if (method === 'GET' && csrfBlocked(req, res)) return; // 🛡 CSRF: GET có tác dụng xoá
      setCORS(req, res);
      const uid = safeDecodeURI(m.uid).trim();
      const before = uidCookieList.length;
      uidCookieList = uidCookieList.filter(x => x.uid !== uid);
      const removed = before - uidCookieList.length;
      if (removed) saveUidCookie();
      return jsonOK(req, res, { success: removed > 0, removed: uid, total: uidCookieList.length });
    }
  }
  // GET /api/uid-get-cookie/clear
  if (method === 'GET' && url === '/api/uid-get-cookie/clear') {
    if (csrfBlocked(req, res)) return;
    setCORS(req, res);
    uidCookieList = []; saveUidCookie();
    return jsonOK(req, res, { status: true, total: 0 });
  }

  // ── UID DIE 282 ───────────────────────────────────────────────────────────
  // POST /api/uid-die-282/add — body text/plain, mỗi dòng 1 UID
  if (method === 'POST' && url === '/api/uid-die-282/add') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    setCORS(req, res);
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const lines = String(body || '').trim().split(/[\r\n]+/).map(s => s.trim()).filter(Boolean);
      const now = ipBannerNowVN();
      const incoming = [];
      const seen = new Set();
      for (const uid of lines) {
        if (!isValidUID(uid) || seen.has(uid)) continue;
        seen.add(uid);
        incoming.push(uid);
      }
      const map = new Map(uidDie282List.map(x => [x.uid, x]));
      let added = 0, refreshed = 0;
      for (const uid of incoming) {
        const old = map.get(uid);
        if (old) { old.time = now; refreshed++; }
        else { map.set(uid, { uid, time: now }); added++; }
      }
      const upSet = new Set(incoming);
      const rest = uidDie282List.filter(x => !upSet.has(x.uid));
      uidDie282List = incoming.map(uid => map.get(uid)).concat(rest);
      if (added > 0 || refreshed > 0) saveUidDie282();
      return jsonOK(req, res, { status: true, added, refreshed, total: uidDie282List.length });
    } catch (e) {
      if (e.message !== 'TOO_LARGE') return jsonErr(req, res, 400, 'Nội dung gửi lên không hợp lệ');
      return;
    }
  }
  // GET /api/uid-die-282/list
  if (method === 'GET' && url === '/api/uid-die-282/list') {
    setCORS(req, res);
    return jsonOK(req, res, { status: true, total: uidDie282List.length, list: uidDie282List });
  }
  // GET /api/uid-die-282/config — lấy config
  if (method === 'GET' && url === '/api/uid-die-282/config') {
    setCORS(req, res);
    return jsonOK(req, res, { autoRemove: !!uidDie282Config.autoRemove });
  }
  // POST /api/uid-die-282/config — set config { autoRemove: true/false }
  if (method === 'POST' && url === '/api/uid-die-282/config') {
    if (!postRateCheck(ip)) return jsonErr(req, res, 429, 'Gửi quá nhiều yêu cầu, chờ một lát rồi thử lại');
    setCORS(req, res);
    try {
      const body = await readBody(req, res, MAX_BODY_SMALL);
      const j = JSON.parse(body);
      uidDie282Config = { autoRemove: !!j.autoRemove };
      saveUidDie282Config();
      return jsonOK(req, res, { autoRemove: uidDie282Config.autoRemove });
    } catch (e) { return jsonErr(req, res, 400, 'Dữ liệu gửi lên không đúng định dạng JSON'); }
  }
  // GET /api/uid-die-282/get — lấy 1 UID (đầu list); autoRemove → xóa luôn
  if (method === 'GET' && url === '/api/uid-die-282/get') {
    setCORS(req, res);
    if (uidDie282List.length === 0) return jsonOK(req, res, { success: false, message: 'Danh sách đang trống' });
    const item = uidDie282List[0];
    if (uidDie282Config.autoRemove) {
      uidDie282List = uidDie282List.slice(1);
      saveUidDie282();
    }
    return jsonOK(req, res, { success: true, uid: item.uid, total: uidDie282List.length });
  }
  // DELETE|GET /api/uid-die-282/remove/:uid
  {
    const m = matchPath('/api/uid-die-282/remove/:uid', url);
    if ((method === 'DELETE' || method === 'GET') && m) {
      if (method === 'GET' && csrfBlocked(req, res)) return; // 🛡 CSRF: GET có tác dụng xoá
      setCORS(req, res);
      const uid = safeDecodeURI(m.uid).trim();
      const before = uidDie282List.length;
      uidDie282List = uidDie282List.filter(x => x.uid !== uid);
      const removed = before - uidDie282List.length;
      if (removed) saveUidDie282();
      return jsonOK(req, res, { success: removed > 0, removed: uid, total: uidDie282List.length });
    }
  }
  // GET /api/uid-die-282/clear
  if (method === 'GET' && url === '/api/uid-die-282/clear') {
    if (csrfBlocked(req, res)) return;
    setCORS(req, res);
    uidDie282List = []; saveUidDie282();
    return jsonOK(req, res, { status: true, total: 0 });
  }

  jsonErr(req, res, 404, 'Không tìm thấy');
};

// 🛡 Bọc handler: mọi lỗi sót → trả 500 (không treo connection, không crash). Thêm-mới, không đổi logic.
const server = http.createServer((req, res) => {
  Promise.resolve(_httpHandler(req, res)).catch(err => {
    console.error('[handler] uncaught:', (err && err.message) || err);
    try { if (!res.headersSent) { res.writeHead(500); res.end('{"status":"error","message":"Internal error"}'); } } catch (_) {}
  });
});

// 🛡 Global error handlers: 1 lỗi sót KHÔNG được giết cả server (Node 15+ crash khi unhandledRejection).
// PM2 vẫn restart nếu chết, nhưng tránh downtime + mất request đang chạy.
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', (reason && reason.stack) || reason);
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', (err && err.stack) || err);
  // KHÔNG process.exit — giữ server sống; lỗi đã log để soi sau.
});

// ── Name Generator Process ────────────────────────────────────────────────────
(function startNameGen() {
  const script = path.join(__dirname, 'name-service', 'generator.js');
  if (!fs.existsSync(script)) return;
  let restartCount = 0;       // 🛡 chống crash loop: exponential backoff
  function launch() {
    const startedAt = Date.now();
    const child = spawn(process.execPath, [script], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    child.stdout.on('data', d => process.stdout.write(d));
    child.stderr.on('data', d => {
      const msg = d.toString().trim();
      if (msg) console.error('[NameGen]', msg);
    });
    child.on('close', code => {
      const aliveMs = Date.now() - startedAt;
      // Nếu chạy được >2 phút coi như stable → reset count
      if (aliveMs > 120000) restartCount = 0;
      else restartCount++;
      // Exponential backoff: 3s → 6s → 12s → 24s → ... cap 5 phút
      const delay = Math.min(300000, 3000 * Math.pow(2, Math.min(restartCount, 7)));
      if (restartCount > 10) {
        console.error(`[NameGen] crash loop (${restartCount} restarts), pausing 5 phút...`);
      } else {
        console.error(`[NameGen] exited (code=${code}), restart #${restartCount} in ${Math.round(delay/1000)}s`);
      }
      setTimeout(launch, delay);
    });
  }
  launch();
})();

// Bot intervals
setInterval(() => botSendReport(false), BOT_REPORT_INTERVAL);
setInterval(botFlushGroup, BOT_GROUP_FLUSH_MS);
// Cleanup botHistory cũ hơn 24h mỗi 30 phút
setInterval(() => {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  botHistory = botHistory.filter(h => h.ts >= cutoff);
}, 30 * 60 * 1000);

// Cleanup IP Banner cũ hơn 24h — chạy mỗi 30 phút + 1 lần lúc start
function ipBannerCleanup() {
  // time format: "YYYY-MM-DD HH:MM:SS" (giờ VN = UTC+7)
  const epoch = t => {
    const m = String(t || '').match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
    if (!m) return 0;
    return Date.UTC(+m[1], +m[2]-1, +m[3], +m[4], +m[5], +m[6]) - 7 * 3600000;
  };
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const before = ipBannerList.length;
  ipBannerList = ipBannerList.filter(x => {
    const e = epoch(x.time);
    return e === 0 || e >= cutoff; // giữ entry không parse được để tránh mất nhầm
  });
  if (ipBannerList.length !== before) saveIpBanner();
}
setInterval(ipBannerCleanup, 30 * 60 * 1000);
ipBannerCleanup();

// ─── Start ────────────────────────────────────────────────────────────────────
// Ghi cổng thực tế ra runtime/ports.json cho Server Manager đọc. Chỉ quan sát,
// không đụng vào listen: đăng ký TRƯỚC khi listen để bắt được sự kiện
// 'listening' đầu tiên, và mọi lỗi bên trong đều bị nuốt.
portRegistry.track(server, 'http');

server.listen(PORT, '0.0.0.0', () => {
  // Lắng nghe 0.0.0.0 → mở cho cả LAN + cloudflared
  // → Thiết bị cùng mạng Wi-Fi/LAN truy cập qua http://<LAN_IP>:PORT
  // → cloudflared vẫn kết nối bình thường qua 127.0.0.1
  const ip = getLocalIP();
  console.log('');
  console.log('  ✅ Server Config Manager');
  console.log(`  Local   : http://127.0.0.1:${PORT}`);
  console.log(`  LAN     : http://${ip}:${PORT}`);
  console.log(`  Admin   : http://${ip}:${PORT}${ADMIN_PATH}`);
  console.log('');
  console.log('  Bước tiếp theo — chạy Cloudflare Tunnel (tuỳ chọn):');
  console.log(`  cloudflared tunnel --url http://localhost:${PORT}`);
  console.log('');
  console.log('  ⚠ Nhớ mở Firewall Windows cho Node.js (port ' + PORT + ' TCP Inbound)');
  console.log('');
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE')
    console.error(`[error] Port ${PORT} đang bị dùng — đổi PORT trong server.js`);
  else
    console.error('[error]', err.message);
  process.exit(1);
});

// 🚀 FIX LAG localhost: trên Windows "localhost" phân giải ::1 (IPv6) TRƯỚC, nhưng server
// chính chỉ nghe IPv4 (0.0.0.0) → mỗi kết nối qua localhost timeout ~200ms rồi mới fallback
// 127.0.0.1 (mọi fetch của admin UI bị +200ms). Thêm 1 listener IPv6 loopback DÙNG CHUNG
// handler để localhost kết nối tức thì. KHÔNG đụng listener IPv4 gốc (LAN/cloudflared/127.0.0.1
// giữ nguyên byte-for-byte). Nếu máy không có IPv6 → listen lỗi, bắt và bỏ qua, server chính OK.
try {
  const _reqHandler = server.listeners('request')[0];
  const server6 = http.createServer(_reqHandler);
  server6.on('error', e => console.error('[ipv6] listen ::1 bỏ qua:', e.message));
  // Cùng số cổng nhưng khác họ địa chỉ, và có máy không có IPv6 nên listener
  // này được phép hỏng. Registry ghi riêng để phân biệt "3001 IPv4 đang chạy,
  // IPv6 không lên" với "3001 chết hẳn".
  portRegistry.track(server6, 'http', 'ipv6-loopback');
  server6.listen(PORT, '::1', () => console.log(`  Local6  : http://[::1]:${PORT} (fix lag localhost)`));
} catch (e) { console.error('[ipv6] setup bỏ qua:', e.message); }
