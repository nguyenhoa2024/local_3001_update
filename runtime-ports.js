/**
 * Port registry — ghi ra runtime/ports.json những cổng THỰC SỰ đang listen.
 *
 * Sinh ra để một Server Manager trung tâm sau này đọc được: project nào, PID
 * nào, cổng nào, còn sống hay không. Không đụng vào business logic, không cấp
 * cổng, không đổi cổng, không quyết định gì thay server.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * VÌ SAO ĐỌC `server.address()` CHỨ KHÔNG ĐỌC BIẾN PORT
 *
 * Biến `PORT` chỉ là ý định. Server có thể chưa listen được (cổng bị chiếm,
 * quyền, IPv6 không có), hoặc listen ra cổng khác khi truyền 0. Registry mà ghi
 * theo ý định thì Server Manager đọc được một con số không tương ứng với thực
 * tế — tệ hơn là không có gì. Nên mọi mục ở đây đều lấy từ `server.address()`
 * và chỉ ghi SAU khi sự kiện 'listening' đã bắn.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * VÌ SAO PHẢI TRỘN THEO PID
 *
 * Một project có thể có nhiều tiến trình Node cùng ghi vào MỘT file (yêu cầu:
 * một project một registry). Ở đây `sever-config.js` tự spawn
 * `name-service/generator.js` thành tiến trình con — hai tiến trình, hai cổng.
 * Nếu mỗi bên ghi đè cả file thì bên viết sau xoá mất bên viết trước.
 *
 * Nên mỗi lần ghi là: đọc file cũ → thay đúng khối của PID mình → dọn những
 * PID đã chết → ghi lại. Ghi qua file tạm rồi rename để Server Manager không
 * bao giờ đọc phải file dở dang.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * NGUYÊN TẮC: KHÔNG BAO GIỜ LÀM CHẾT SERVER
 *
 * Registry là việc phụ. Mọi thao tác đĩa đều bọc try/catch và nuốt lỗi — mất
 * một lần ghi chỉ mất một dòng trạng thái, còn ném lỗi ra thì giết cả server
 * đang phục vụ thật.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const PROJECT = process.env.PORT_REGISTRY_PROJECT || 'WEB-CONFIG';
const DIR = path.join(__dirname, 'runtime');
const FILE = path.join(DIR, 'ports.json');

/** Những listener của CHÍNH tiến trình này. Khoá: id nội bộ. */
const cua_toi = new Map();
let dem = 0;

/** Tên pm2 nếu có — giúp Server Manager nối registry với `pm2 list`. */
const TEN_PM2 = process.env.name || process.env.PM2_APP_NAME || null;

function doc() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (e) {
    return null;
  }
}

/** PID này còn sống không? Dùng để dọn khối của tiến trình đã chết. */
function con_song(pid) {
  if (!pid || pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM = tiến trình tồn tại nhưng khác quyền → vẫn coi là sống.
    return e && e.code === 'EPERM';
  }
}

function ghi(trang_thai_tien_trinh) {
  try {
    fs.mkdirSync(DIR, { recursive: true });

    const cu = doc();
    const khac = (cu && Array.isArray(cu.processes) ? cu.processes : [])
      .filter((p) => p && p.pid !== process.pid)
      .filter((p) => con_song(p.pid));

    const cua_minh = {
      pid: process.pid,
      name: TEN_PM2,
      script: path.basename(process.argv[1] || ''),
      status: trang_thai_tien_trinh,
      startedAt: BAT_DAU,
      updatedAt: new Date().toISOString(),
      ports: Array.from(cua_toi.values()).map((x) => ({
        port: x.port,
        protocol: x.protocol,
        address: x.address,
        family: x.family,
        status: x.status,
        note: x.note,
      })),
    };

    const processes = khac.concat([cua_minh]);

    // Mảng phẳng cho Server Manager: chỉ những cổng ĐANG listen, gộp mọi tiến
    // trình, sắp theo số cổng. Đây là thứ cần đọc trong 99% trường hợp; phần
    // `processes` ở trên chỉ dùng khi cần truy nguyên.
    const phang = [];
    for (const p of processes) {
      for (const c of p.ports || []) {
        if (c.status === 'listening') {
          phang.push({
            port: c.port,
            protocol: c.protocol,
            address: c.address,
            status: c.status,
            pid: p.pid,
            name: p.name,
          });
        }
      }
    }
    phang.sort((a, b) => a.port - b.port);

    const ra = {
      project: PROJECT,
      status: phang.length ? 'running' : 'stopped',
      updatedAt: new Date().toISOString(),
      ports: phang,
      processes,
    };

    // Ghi file tạm rồi rename: rename là thao tác nguyên tử trên cùng ổ đĩa,
    // nên Server Manager không bao giờ đọc phải file viết dở.
    const tam = FILE + '.' + process.pid + '.tmp';
    fs.writeFileSync(tam, JSON.stringify(ra, null, 2) + '\n');
    fs.renameSync(tam, FILE);
  } catch (e) {
    // Nuốt: xem ghi chú đầu file.
  }
}

const BAT_DAU = new Date().toISOString();

/**
 * Theo dõi một server. Gọi TRƯỚC hoặc SAU `listen()` đều được.
 *
 * @param {import('net').Server} server  server http/https/net/dgram-wrapper
 * @param {string} protocol             'http' | 'https' | 'websocket' | 'tcp' | 'udp'
 * @param {string} [ghi_chu]            nhãn tuỳ ý, ví dụ 'ipv6-loopback'
 */
function track(server, protocol, ghi_chu) {
  try {
    const id = ++dem;
    cua_toi.set(id, {
      port: null,
      protocol: protocol || 'tcp',
      address: null,
      family: null,
      status: 'pending',
      note: ghi_chu || undefined,
    });

    const len = () => {
      try {
        const a = server.address();
        if (!a) return;
        const m = cua_toi.get(id);
        if (!m) return;
        // `a` là object với server TCP, là string với unix socket.
        m.port = typeof a === 'object' ? a.port : null;
        m.address = typeof a === 'object' ? a.address : String(a);
        m.family = typeof a === 'object' ? a.family : null;
        m.status = 'listening';
        ghi('running');
      } catch (e) {}
    };

    const dong = () => {
      try {
        const m = cua_toi.get(id);
        if (m) m.status = 'closed';
        ghi('running');
      } catch (e) {}
    };

    server.on('listening', len);
    server.on('close', dong);
    // Listen hỏng (EADDRINUSE, không có IPv6...) thì phải rời trạng thái
    // 'pending', nếu không Server Manager tưởng đang chờ mãi.
    server.on('error', () => {
      try {
        const m = cua_toi.get(id);
        if (m && m.status !== 'listening') m.status = 'failed';
        ghi('running');
      } catch (e) {}
    });

    // Đăng ký sau khi server đã listen rồi thì 'listening' không bắn lại nữa.
    if (server.listening) len();
    else ghi('running');
    return id;
  } catch (e) {
    return null;
  }
}

/** Đánh dấu mọi cổng của tiến trình này là đã đóng. */
function shutdown(ly_do) {
  try {
    for (const m of cua_toi.values()) m.status = 'closed';
    ghi('stopped');
  } catch (e) {}
}

// Dọn registry khi tắt bình thường.
//
// ⚠ CÁI BẪY: gắn listener cho SIGTERM/SIGINT sẽ VÔ HIỆU HOÁ hành vi tắt mặc
// định của Node. Nếu chỉ ghi file rồi không làm gì nữa thì tiến trình sống
// tiếp, `pm2 stop` treo tới lúc hết hạn rồi bắn SIGKILL — tức registry đã làm
// đổi cách pm2 vận hành, đúng thứ không được phép.
//
// Nên: dùng `once` (chạy xong là listener tự gỡ), rồi đếm lại. Còn listener
// khác nghĩa là app có luồng tắt riêng — để yên cho nó làm. Không còn ai nghĩa
// là listener của registry chính là thứ đã chặn mặc định — phải tự tắt.
//
// Mã thoát 128+signo là quy ước POSIX cho "chết vì tín hiệu", để pm2 và shell
// đọc đúng nguyên nhân thay vì tưởng tắt sạch.
const SO_HIEU = { SIGINT: 2, SIGTERM: 15, SIGHUP: 1, SIGBREAK: 21 };

let da_gan = false;
function gan_tin_hieu() {
  if (da_gan) return;
  da_gan = true;
  for (const sig of Object.keys(SO_HIEU)) {
    try {
      process.once(sig, () => {
        shutdown(sig);
        if (process.listenerCount(sig) === 0) process.exit(128 + SO_HIEU[sig]);
      });
    } catch (e) {}
  }
  // Chốt chặn cuối cho những đường thoát khác (lỗi, process.exit của app).
  // Chỉ được dùng thao tác ĐỒNG BỘ trong 'exit' — writeFileSync thoả điều đó.
  try {
    process.once('exit', () => shutdown('exit'));
  } catch (e) {}

  // ── Windows ────────────────────────────────────────────────────────────────
  // Windows không có tín hiệu POSIX thật. `pm2 stop` (và cả `kill`) ở đây là
  // TerminateProcess — kết liễu cứng, KHÔNG chạy handler nào ở trên. Đã đo:
  // tiến trình thử nhận SIGTERM rồi thoát mà registry không kịp ghi.
  //
  // pm2 có đường tắt mềm riêng cho Windows: gửi message 'shutdown' thay vì tín
  // hiệu, bật bằng `shutdown_with_message: true` trong ecosystem. Gắn sẵn ở đây
  // để nếu sau này bật thì tự chạy; chưa bật thì listener này không bao giờ
  // kêu và cũng không tốn gì.
  //
  // Chưa bật thì registry vẫn đúng, chỉ là muộn hơn: mọi mục đều mang `pid`, và
  // lần ghi kế tiếp của bất kỳ tiến trình nào cũng dọn sạch PID đã chết
  // (xem `con_song`). Server Manager đọc file nên kiểm `pid` để biết còn sống.
  try {
    process.on('message', (msg) => {
      if (msg === 'shutdown' || (msg && msg.type === 'shutdown')) shutdown('shutdown');
    });
  } catch (e) {}
}
gan_tin_hieu();

module.exports = { track, shutdown, FILE, PROJECT };
