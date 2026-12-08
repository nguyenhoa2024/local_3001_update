/**
 * Name Generator Service — pure Node.js
 *
 * v2 (2026-11-28): chống trùng bằng HOÁN VỊ GIẢ NGẪU NHIÊN thay cho random + retry.
 *   - Mỗi dataset = tập tổ hợp (template × family × middle × given), đánh số 0..N-1.
 *   - Một hoán vị Feistel (seed ngẫu nhiên, lưu ở name-state.json) xáo thứ tự 0..N-1;
 *     con trỏ `cursor` chạy tuần tự trên hoán vị → mỗi tổ hợp ra ĐÚNG 1 LẦN, thứ tự
 *     trông ngẫu nhiên, O(1)/tên, không retry, không "cạn sớm" như random cũ.
 *   - used.txt + Set vẫn giữ làm lưới an toàn: tên trùng chuỗi (giữa các nước, hoặc
 *     do bỏ dấu tiếng Việt, hoặc từ lịch sử cũ) bị bỏ qua.
 *   - Dataset có `templates` (vd tách nam/nữ cho họ có giống: Nga, Séc, Ba Lan...)
 *     → không sinh "Anna Ivanov". Dataset cũ chỉ có family/given vẫn chạy như trước.
 */

'use strict';
const fs     = require('fs');
const path   = require('path');
const http   = require('http');
const url    = require('url');
const crypto = require('crypto');

const PORT       = 9124;
const BASE_DIR   = __dirname;
const DATA_DIR   = path.join(BASE_DIR, 'data');
const USED_FILE  = path.join(BASE_DIR, 'used.txt');
const STATE_FILE = path.join(BASE_DIR, 'name-state.json');
const MAP_FILE   = path.join(BASE_DIR, 'country_map.json');
const FALLBACK_COUNTRY = 'United States';

// ── Caches ──────────────────────────────────────────────────────────────────
let   country_cache = Object.create(null);  // fileKey -> compiled dataset
const used_names = new Set();
const ip_country_cache = Object.create(null);
const stats = { generated: 0, used: 0 };

// ── Country Map ─────────────────────────────────────────────────────────────
let COUNTRY_MAP = {};
let NAME_LOOKUP = Object.create(null);  // lower(name) | upper(code) -> canonical name
let CODE_TO_COUNTRY = Object.create(null);
function loadCountryMap() {
  COUNTRY_MAP = JSON.parse(fs.readFileSync(MAP_FILE, 'utf8'));
  NAME_LOOKUP = Object.create(null);
  CODE_TO_COUNTRY = Object.create(null);
  for (const [name, info] of Object.entries(COUNTRY_MAP)) {
    NAME_LOOKUP[name.toLowerCase()] = name;
    const code = String(info.code || '').toUpperCase();
    if (code && !CODE_TO_COUNTRY[code]) CODE_TO_COUNTRY[code] = name; // entry đầu tiên thắng (South Korea trước Korea)
  }
}
loadCountryMap();
function canonicalCountry(input) {
  if (!input) return null;
  const s = String(input).trim();
  return NAME_LOOKUP[s.toLowerCase()] || CODE_TO_COUNTRY[s.toUpperCase()] || null;
}

// ── used.txt ────────────────────────────────────────────────────────────────
function loadUsed() {
  if (fs.existsSync(USED_FILE)) {
    for (const line of fs.readFileSync(USED_FILE, 'utf8').split('\n')) {
      const t = line.trim();
      if (t) used_names.add(t);
    }
  }
  stats.used = used_names.size;
}
loadUsed();
function saveUsedBatch(names) {
  fs.appendFileSync(USED_FILE, names.join('\n') + '\n', 'utf8');
}

// ── State (seed + cursor mỗi dataset) ───────────────────────────────────────
let STATE = Object.create(null);
try {
  if (fs.existsSync(STATE_FILE)) {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    for (const k of Object.keys(raw)) if (raw[k] && typeof raw[k] === 'object') STATE[k] = raw[k];
  }
} catch (e) { console.error('[NameGen] name-state.json hỏng, tạo mới:', e.message); }

let stateTimer = null;
function saveStateSoon() {
  if (stateTimer) return;
  stateTimer = setTimeout(() => { stateTimer = null; saveStateNow(); }, 800);
}
function saveStateNow() {
  const tmp = STATE_FILE + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(STATE), 'utf8');
    for (let i = 0; i < 5; i++) {
      try { fs.renameSync(tmp, STATE_FILE); return; }
      catch (e) { if (e.code !== 'EPERM' && e.code !== 'EBUSY' || i === 4) throw e; }
    }
  } catch (e) { console.error('[NameGen] save state lỗi:', e.message); }
}

// ── Feistel permutation trên [0, N) (cycle-walking) ─────────────────────────
function mix32(x) {
  x = (x ^ (x >>> 16)) >>> 0; x = Math.imul(x, 0x7feb352d) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0; x = Math.imul(x, 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}
function makePerm(N, seed) {
  if (N <= 2) return i => i;
  let bits = Math.ceil(Math.log2(N));
  if (bits % 2) bits++;
  const h = bits / 2, half = 2 ** h, mask = half - 1;
  const keys = [];
  let s = seed >>> 0;
  for (let r = 0; r < 6; r++) { s = mix32(s + 0x9e3779b9 + r); keys.push(s); }
  function feistel(x) {
    let L = Math.floor(x / half), R = x & mask;
    for (const k of keys) { const t = R; R = (L ^ (mix32((R ^ k) >>> 0) & mask)) & mask; L = t; }
    return L * half + R;
  }
  return i => { let x = feistel(i); while (x >= N) x = feistel(x); return x; };
}

// ── Bỏ dấu tiếng Việt ───────────────────────────────────────────────────────
function removeVnTones(str) {
  return String(str)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D');
}

// Thứ tự hiển thị "A|B": họ trước với các nước Đông Á / Hungary / Campuchia
const FAMILY_FIRST = new Set(['jp', 'kr', 'cn', 'kh', 'hu']);
function formatName(type, f, m, g) {
  if (type === 'vn') return removeVnTones(m ? `${f}|${m} ${g}` : `${f}|${g}`);
  if (FAMILY_FIRST.has(type)) return `${f}|${g}`;
  return `${g}|${f}`;
}

// ── Dataset loader + compile ────────────────────────────────────────────────
function fnv(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16);
}
const arr = a => Array.isArray(a) ? a.filter(x => typeof x === 'string' && x.trim()) : [];

function loadDataset(countryInput) {
  const name = canonicalCountry(countryInput);
  if (!name) return null;
  const info = COUNTRY_MAP[name];
  const fileKey = info.region + '/' + info.file;
  if (country_cache[fileKey]) return country_cache[fileKey];

  const filePath = path.join(DATA_DIR, info.region, info.file + '.json');
  if (!fs.existsSync(filePath)) return null;
  const rawText = fs.readFileSync(filePath, 'utf8');
  const raw = JSON.parse(rawText);

  const srcT = Array.isArray(raw.templates) && raw.templates.length
    ? raw.templates
    : [{ family: raw.family, middle: raw.middle, given: raw.given }];
  const templates = [];
  let total = 0;
  for (const t of srcT) {
    const family = arr(t.family), given = arr(t.given), middle = arr(t.middle);
    if (!family.length || !given.length) continue;
    const size = family.length * given.length * (middle.length || 1);
    templates.push({ family, given, middle, start: total, size });
    total += size;
  }
  if (!total) return null;

  const ds = { key: fileKey, country: name, type: raw.type || 'eu', templates, total, sig: total + ':' + fnv(rawText) };
  // State: đổi dataset (sig khác) → seed mới, cursor về 0 (used Set vẫn chặn trùng)
  let st = STATE[fileKey];
  if (!st || st.sig !== ds.sig || typeof st.cursor !== 'number') {
    st = STATE[fileKey] = { sig: ds.sig, seed: crypto.randomBytes(4).readUInt32LE(0), cursor: 0 };
    saveStateSoon();
  }
  ds.state = st;
  ds.perm = makePerm(total, st.seed);
  country_cache[fileKey] = ds;
  return ds;
}

function decode(ds, idx) {
  let t = ds.templates[0];
  for (const x of ds.templates) { if (idx >= x.start && idx < x.start + x.size) { t = x; break; } }
  let local = idx - t.start;
  const g = t.given[local % t.given.length]; local = Math.floor(local / t.given.length);
  const f = t.family[local % t.family.length]; local = Math.floor(local / t.family.length);
  const m = t.middle.length ? t.middle[local % t.middle.length] : '';
  return formatName(ds.type, f, m, g);
}

// Lấy tối đa n tên chưa dùng từ 1 dataset. Giới hạn số bước quét mỗi lần gọi để
// 1 request không bị treo khi gặp đoạn dài toàn tên cũ đã dùng.
function takeFrom(ds, n) {
  const out = [];
  const st = ds.state;
  let budget = Math.max(n * 200, 300000);
  while (out.length < n && st.cursor < ds.total && budget-- > 0) {
    const name = decode(ds, ds.perm(st.cursor));
    st.cursor++;
    if (!used_names.has(name)) { used_names.add(name); out.push(name); }
  }
  if (out.length || budget <= 0) saveStateSoon();
  return out;
}
const isExhausted = ds => ds.state.cursor >= ds.total;

function commit(results) {
  if (!results.length) return;
  saveUsedBatch(results);
  stats.generated += results.length;
  stats.used = used_names.size;
}

function generateNames(countryName, n) {
  let ds = loadDataset(countryName);
  if (!ds) ds = loadDataset(FALLBACK_COUNTRY);
  if (!ds) return { names: [], country: null, exhausted: true };
  const names = takeFrom(ds, n);
  commit(names);
  return { names, country: ds.country, exhausted: isExhausted(ds), remaining: ds.total - ds.state.cursor };
}

// ── AUTO: round-robin mọi country (trừ Vietnam), bỏ nước đã cạn ──────────────
let AUTO_COUNTRIES = [];
function buildAutoCountries() {
  const seen = new Set(), list = [];
  for (const [name, meta] of Object.entries(COUNTRY_MAP)) {
    if (name.toLowerCase() === 'vietnam') continue;
    const fileKey = meta.region + '/' + meta.file;
    if (seen.has(fileKey)) continue;
    if (!fs.existsSync(path.join(DATA_DIR, meta.region, meta.file + '.json'))) continue;
    seen.add(fileKey);
    list.push(name);
  }
  // xáo thứ tự vòng để các lần khởi động không luôn bắt đầu từ cùng 1 nước
  for (let i = list.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [list[i], list[j]] = [list[j], list[i]]; }
  AUTO_COUNTRIES = list;
}
buildAutoCountries();
let autoRotateIdx = 0;
function generateAutoNames(n) {
  const results = [], usedCountries = [];
  let misses = 0;
  while (results.length < n && AUTO_COUNTRIES.length && misses < AUTO_COUNTRIES.length) {
    const country = AUTO_COUNTRIES[autoRotateIdx % AUTO_COUNTRIES.length];
    autoRotateIdx = (autoRotateIdx + 1) % AUTO_COUNTRIES.length;
    const ds = loadDataset(country);
    const got = ds ? takeFrom(ds, 1) : [];
    if (got.length) { results.push(got[0]); usedCountries.push(ds.country); misses = 0; }
    else misses++;
  }
  commit(results);
  return { names: results, countries: usedCountries };
}

// ── Thống kê kho tên theo quốc gia ──────────────────────────────────────────
function datasetStats() {
  const seen = new Set(), rows = [];
  for (const [name, meta] of Object.entries(COUNTRY_MAP)) {
    const fileKey = meta.region + '/' + meta.file;
    if (seen.has(fileKey)) continue;
    seen.add(fileKey);
    let ds = null;
    try { ds = loadDataset(name); } catch (e) { console.error('[NameGen] dataset lỗi', fileKey, e.message); }
    if (!ds) { rows.push({ name, code: meta.code, region: meta.region, capacity: 0, served: 0, remaining: 0, missing: true }); continue; }
    rows.push({
      name, code: meta.code, region: meta.region, type: ds.type,
      family: new Set(ds.templates.flatMap(t => t.family)).size,
      given: new Set(ds.templates.flatMap(t => t.given)).size,
      capacity: ds.total, served: ds.state.cursor, remaining: ds.total - ds.state.cursor,
    });
  }
  return rows;
}

// ── IP Geolocation (giữ nguyên, hiện auto không dùng) ───────────────────────
function resolveCountryFromIP(ip) {
  return new Promise(resolve => {
    if (!ip || ip === '127.0.0.1' || ip === '::1' || ip === '0.0.0.0') return resolve(FALLBACK_COUNTRY);
    const cached = ip_country_cache[ip];
    if (cached && Date.now() - cached.ts < 3600000) return resolve(cached.country);
    http.get(`http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,country`, { timeout: 3000 }, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => {
        try {
          const data = JSON.parse(d);
          if (data.status === 'success') {
            const country = data.country || FALLBACK_COUNTRY;
            ip_country_cache[ip] = { country, ts: Date.now() };
            return resolve(country);
          }
        } catch (_) {}
        resolve(FALLBACK_COUNTRY);
      });
    }).on('error', () => resolve(FALLBACK_COUNTRY));
  });
}

// ── HTTP Server ─────────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  try {
    const parsed = url.parse(req.url, true);
    const p = parsed.pathname;
    const q = parsed.query;

    if (p === '/generate') {
      const n = Math.max(1, Math.min(parseInt(q.n) || 1, 1000));
      const country = String(q.country || 'auto');
      if (country === 'auto') {
        const r = generateAutoNames(n);
        return jsonRes(res, 200, { names: r.names, country: 'auto', countries: r.countries, count: r.names.length });
      }
      const r = generateNames(country, n);
      return jsonRes(res, 200, { names: r.names, country: r.country || country, count: r.names.length, exhausted: r.exhausted, remaining: r.remaining });
    }

    if (p === '/status') {
      return jsonRes(res, 200, {
        status: 'running',
        generated: stats.generated,
        used: stats.used,
        countries: Object.keys(COUNTRY_MAP).length,
        cached_countries: Object.values(country_cache).map(d => d.country),
        cached_ips: Object.keys(ip_country_cache).length,
      });
    }

    if (p === '/stats') {
      const rows = datasetStats();
      const sum = k => rows.reduce((a, r) => a + (r[k] || 0), 0);
      return jsonRes(res, 200, { status: 'running', used: stats.used, generated: stats.generated,
        capacity: sum('capacity'), served: sum('served'), remaining: sum('remaining'), datasets: rows });
    }

    if (p === '/reset-used') {
      used_names.clear();
      stats.used = 0;
      if (fs.existsSync(USED_FILE)) fs.writeFileSync(USED_FILE, '', 'utf8');
      // seed mới + cursor 0 cho mọi dataset → vòng phát mới, thứ tự khác vòng trước
      STATE = Object.create(null);
      country_cache = Object.create(null);
      saveStateNow();
      return jsonRes(res, 200, { status: true, message: 'Used names reset' });
    }

    if (p === '/reload') {
      loadCountryMap();
      country_cache = Object.create(null);   // state (cursor) giữ nguyên nếu dataset không đổi
      buildAutoCountries();
      return jsonRes(res, 200, { status: true, message: 'Dataset cache cleared', countries: Object.keys(COUNTRY_MAP).length });
    }

    jsonRes(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error('[NameGen] handler lỗi:', e && e.stack || e);
    if (!res.headersSent) jsonRes(res, 500, { error: 'internal' });
  }
});

function jsonRes(res, code, data) {
  const body = Buffer.from(JSON.stringify(data), 'utf8');
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length });
  res.end(body);
}

process.on('exit', () => { if (stateTimer) { clearTimeout(stateTimer); saveStateNow(); } });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { if (stateTimer) saveStateNow(); process.exit(0); });

// Tiến trình này do sever-config.js spawn ra, nên nó là một PID riêng ghi vào
// CÙNG file runtime/ports.json. Registry trộn theo PID nên hai bên không đè
// nhau - xem ghi chú trong runtime-ports.js.
if (require.main === module) {
  require('../runtime-ports').track(server, 'http');
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`[NameGen] Running on 127.0.0.1:${PORT}`);
  });
}

module.exports = { makePerm, loadDataset, takeFrom, generateNames, generateAutoNames, datasetStats, _server: server };
