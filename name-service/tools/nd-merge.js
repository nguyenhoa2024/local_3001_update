// Gộp danh sách tên THẬT xếp theo độ phổ biến (philipperemy/name-dataset, Apache-2.0,
// trích ra nd.json bằng extract.py) vào dataset name-service đã build.
// usage: node nd-merge.js <nd.json> <dataDirIn(country_map + data/)> <outDir>
'use strict';
const fs = require('fs'), path = require('path');
const [ND_FILE, IN, OUT] = process.argv.slice(2);
const ND = JSON.parse(fs.readFileSync(ND_FILE, 'utf8'));
const map = JSON.parse(fs.readFileSync(path.join(IN, 'country_map.json'), 'utf8'));

const TOP_FIRST = 1500, TOP_LAST = 2000;
// Ký tự có dấu hợp lệ theo ngôn ngữ (ngoài A-Z); nước không có trong bảng → chỉ ASCII
const FR_ACC = 'àâäçéèêëîïôöùûüÿœæ', ES_ACC = 'áéíóúñü', PT_ACC = 'áâãàçéêíóôõúü', DE_ACC = 'äöüß';
const ACCENTS = {
  FR: FR_ACC, BE: FR_ACC + 'ëïöü', CH: FR_ACC + DE_ACC, CA: FR_ACC, DE: DE_ACC, AT: DE_ACC,
  ES: ES_ACC + 'çàèòï', MX: ES_ACC, AR: ES_ACC, CO: ES_ACC, CL: ES_ACC, PE: ES_ACC, PH: ES_ACC,
  PT: PT_ACC, BR: PT_ACC, IT: 'àèéìíòóù', PL: 'ąćęłńóśźż', CZ: 'áčďéěíňóřšťúůýž', HU: 'áéíóöőúüű',
  TR: 'çğıöşüâî', MD: 'ăâîșțşţ', HR: 'čćđšž', RS: 'čćđšž', NO: 'æøåéö', DK: 'æøåéö', SE: 'åäöé', FI: 'äöå',
  NL: 'éëïöü', ZA: 'êëéèôû', SG: '', IE: 'áéíóú',
};
// Ngưỡng tỉ lệ người mang tên ở nước này (loại tên của cộng đồng nhập cư); top 300 luôn giữ
const LANG_GROUP = new Set(['US','GB','IE','CA','ZA','NG','GH','ES','MX','AR','CO','CL','PE','PT','BR','FR','BE','CH','DE','AT','NL','SE','NO','DK','FI','HR','RS','MD','IT','PH','SG','MY','ID','IN','BD']);
const ARAB_CC = new Set(['SA','AE','KW','QA','OM','BH','YE','IQ','JO','SY','LB','EG']);
function minShare(cc) { if (ARAB_CC.has(cc)) return 0.01; if (cc === 'HK') return 0.25; if (cc === 'JP' || cc === 'KR') return 0.5; return LANG_GROUP.has(cc) ? 0.03 : 0.08; }
// Nước có nguồn nhiều biệt danh → chỉ lấy phần đầu bảng xếp hạng
const NOISY = new Set(['PL','CZ','RU','EG','IQ','SY','JO','LB','YE','SA','OM','BH','AE','HK','HU','KH','ET','MA','DZ','TN','SG','BD','MY','NG','GH','IR']);
const depth = cc => NOISY.has(cc) ? { nF: 700, nL: 1000, maxF: 1600, maxL: 2200 } : { nF: TOP_FIRST, nL: TOP_LAST, maxF: 3200, maxL: 3800 };
const KEEP_TOP = cc => (cc === 'HK' || cc === 'SG') ? 60 : 150;
const KUNYA = /^(ابو|أبو|ام|أم|بو)( |$)|^(ابو|أبو)/;
const KR_COMPOUND = new Set(['남궁','황보','제갈','선우','독고','사공','서문','동방']);

// Chữ viết của từng dataset (khớp data đang có). Mặc định Latin.
const SCRIPT = {
  RU: 'Cyrl', IL: 'Hebr', GR: 'Grek', GE: 'Geor', KR: 'Hang', JP: 'Hani', CN: 'Hani', TW: 'Hani', IR: 'Arab',
  SA: 'Arab', AE: 'Arab', KW: 'Arab', QA: 'Arab', OM: 'Arab', BH: 'Arab', YE: 'Arab', IQ: 'Arab', JO: 'Arab', SY: 'Arab', LB: 'Arab', EG: 'Arab',
};
const SCRIPT_RE = {
  Latn: /^[\p{Script=Latin}'’\- ]+$/u, Cyrl: /^[\p{Script=Cyrillic}\- ]+$/u, Hebr: /^[\p{Script=Hebrew}'\- ]+$/u,
  Grek: /^[\p{Script=Greek} ]+$/u, Geor: /^[\p{Script=Georgian}\- ]+$/u, Hang: /^\p{Script=Hangul}+$/u,
  Hani: /^\p{Script=Han}+$/u, Arab: /^[\p{Script=Arabic} ]+$/u,
};
// Nước dùng tên cha/ông làm họ → không lọc "họ trùng tên riêng"
const PATRONYMIC = new Set(['SA','AE','KW','QA','OM','BH','YE','IQ','JO','SY','LB','EG','MA','DZ','TN','BD','MY','ID','ET','IR','IN','SG','HK']);
// Nước cho phép tên/họ 2 từ (Dela Cruz, de Jong, El Amrani, Ben Ali, dos Santos, Siti Aminah, ابو بكر)
const SPACE_LAST = new Set(['PH','NL','BE','MA','DZ','TN','BR','PT','ES','MX','AR','CO','CL','PE','MY','SA','AE','KW','QA','OM','BH','YE','IQ','JO','SY','LB','EG','IR']);
const SPACE_FIRST = new Set(['PH','MY','BD']);
const SHORT_OK = new Set(['HK','TW','CN','SG','MY','KR','KH','JP']); // họ 2 chữ cái Latin: Ng, Ho, Li, Wu...

const PARTICLES = new Set(['de','da','do','dos','das','del','della','di','du','van','von','der','den','la','le','el','al','ben','bin','binti','bint','ibn','abu','ait','dela','delos','st','mc']);
const BLACK = new Set(['md','mohd','muhd','mst','sk','mr','mrs','ms','miss','dr','engr','sir','official','khmer','cambodia','shop','store','online','fashion',
  'beauty','group','company','media','page','team','club','channel','world','love','baby','boy','girl','cute','smile','happy','sweet','lonely','single',
  'bro','sis','mom','dad','mama','inflatables','intnl','official','king','queen','lady','angel girl','music','studio','tv','net','vip','pro','admin',
  'ben','el','al','bin','binti','abu','ibn','de','da','van','von','le','la','dos','del','ait',
  'ابو','ام','بنت','ابن','بن','عبد','ال','محل','متجر',
  // tên trang kinh doanh / biệt danh vùng miền (BR, PT, ES...)
  'veículos','veiculos','imóveis','imoveis','moda','modas','design','foto','fotografia','eventos','turismo','auto','motos','pneus','tattoo','beleza',
  'salão','salao','bar','restaurante','pizzaria','lanches','construções','representações','calçados','presentes','celulares','informática','store','loja',
  'alemao','alemão','baiano','gaúcho','gaucho','mineiro','paraiba','paraíba','carioca','negão','negao','gordo','gorda','neguinho','nego','nega','preto','branco',
  'tutti','fco','mart','gonza','chacho','yisus','yoyis','music','musica','música','official','oficial','shop','team','family','familia','família','studio','estudio','estúdio','arte','artes']);

function shapeOK(n, cc, kind) {
  const script = SCRIPT[cc] || 'Latn';
  if (!SCRIPT_RE[script].test(n)) return false;
  const low = n.toLowerCase();
  if (BLACK.has(low)) return false;
  if (/(.)\1\1/u.test(n)) return false;
  const words = n.split(' ');
  if (words.length > 1) {
    const allow = kind === 'last' ? SPACE_LAST.has(cc) : SPACE_FIRST.has(cc);
    if (!allow || words.length > 3) return false;
  }
  if (script === 'Latn') {
    // mỗi từ: Viết hoa đầu + thường (cho phép O'Brien, Mc/MacDonald, Jean-Luc), hoặc tiểu từ (de, van, el...)
    let content = 0;
    for (const w of words) {
      if (PARTICLES.has(w.toLowerCase()) && words.length > 1) continue;
      if (!/^(?:Mc|Mac|O['’]|D['’])?\p{Lu}\p{Ll}+(?:[-'’]\p{Lu}\p{Ll}+)*$/u.test(w)) return false;
      content++;
      if (!/[aeiouyàâäáãåæéèêëíìîïóòôöõøœúùûüůýÿąęěő]/i.test(w) && !(kind === 'last' && SHORT_OK.has(cc))) return false; // viết tắt kiểu Slk, Ccw
      const min = (kind === 'last' && SHORT_OK.has(cc)) ? 2 : 3;
      if (w.length < min) return false;
    }
    if (!content) return false;
    const acc = ACCENTS[cc] || '';
    for (const ch of n.toLowerCase()) if (!/[a-z' -]/.test(ch) && !acc.includes(ch)) return false;
  } else if (script === 'Hang') {
    if (kind === 'first' && n.length !== 2) return false;   // tên Hàn chuẩn 2 âm tiết
    if (kind === 'last' && n.length !== 1 && !KR_COMPOUND.has(n)) return false; // họ 1 âm tiết (+ họ kép)
  } else if (script === 'Hani') {
    if (kind === 'first' && (n.length < 1 || n.length > 2)) return false;
    if (kind === 'last' && n.length > 2) return false;
  } else if (n.replace(/ /g, '').length < 2) return false;
  return true;
}

// Giống của họ (nước có họ đổi theo giới tính)
const FAM_GENDER = {
  RU: s => /(ова|ева|ёва|ина|ына|ая)$/.test(s) ? 'F' : /(ов|ев|ёв|ин|ын|ий|ой|ый)$/.test(s) ? 'M' : '',
  PL: s => /(ska|cka|dzka)$/.test(s) ? 'F' : /(ski|cki|dzki)$/.test(s) ? 'M' : '',
  CZ: s => /(ová|á)$/.test(s) ? 'F' : /ý$/.test(s) ? 'M' : (/[aeiouyá]$/.test(s) ? 'X' : 'M'), // X = bỏ (không chắc)
  GR: s => /(ου|η|α|ή|ά)$/.test(s) ? (/ου$/.test(s) ? '' : 'F') : 'M',
  MK: s => /(ска|цка|ова|ева)$/.test(s) ? 'F' : /(ски|цки|ов|ев)$/.test(s) ? 'M' : '',
};

function multiLastOK(n, firstNames) {
  const ws = n.split(' ');
  if (ws.length < 2) return true;
  return ws.every(w => PARTICLES.has(w.toLowerCase()) || !firstNames.has(w));
}
const RU_DIMIN = /(уля|юля|уся|юся|ушка|юшка|енька|онька|очка|ечка|ёк|ня|ша|ля|ка|тя|ся|дя|ик)$/;
// Hậu tố biệt danh theo nhóm ngôn ngữ (áp cho cả tên và họ)
const DIMIN = { PT: /(inho|inha|zinho|zinha|ito)$/i, ES: /(quita|quito|cita|cito|illa|illo|ita|ito|itas|itos|ina|ín)$|([aeiou])\2$|(?!^Aa)([aeiou])\3|^(Ana|Ma|Mari|Juan|Jose)(maria|jose|carmen|luisa|fernanda|paz|jesus|angel|carlos|pablo)$/i, PL: /(uś|usia|unia|ulka|ulek|iu|cho|os|osz)$/i };
const DIMIN_GROUP = { BR: 'PT', PT: 'PT', ES: 'ES', MX: 'ES', AR: 'ES', CO: 'ES', CL: 'ES', PE: 'ES', PL: 'PL' };
function isDimin(cc, n, faker) { const g = DIMIN_GROUP[cc]; if (!g || !DIMIN[g].test(n)) return false; return !faker.has(n); }
const RU_FULL_OK = new Set(['Алла','Ольга','Мила','Неля','Эльвира','Лиля','Наиля','Гуля','Миша','Яна','Эрик','Ерик','Эмиль','Ася','Анастасия']);
let EXIST = new Set();
function ndLists(cc) {
  const src = ND[cc];
  if (!src || cc === 'KH') return null;   // KH: nguồn toàn biệt danh/địa danh → giữ list tay
  const firstAll = src.first || [], lastAll = src.last || [];
  const ms = minShare(cc);
  const strictCross = cc === 'HU';
  const D = depth(cc), KT = KEEP_TOP(cc);
  const firstRank = new Map(), lastRank = new Map();
  firstAll.forEach((x, i) => { if (!firstRank.has(x[0])) firstRank.set(x[0], i); });
  lastAll.forEach((x, i) => { if (!lastRank.has(x[0])) lastRank.set(x[0], i); });
  const firstNamesSet = new Set(firstAll.filter(x => x[1]).map(x => x[0]));
  const first = [];
  firstAll.forEach(([n, g, sh], i) => {
    if (first.length >= D.nF || i >= D.maxF) return;
    if (KUNYA.test(n)) return;
    if (!g) return;                                        // giới tính không rõ → thường là họ/biệt danh
    if (i >= KT && (sh || 0) < ms) return;                 // tên của cộng đồng nước khác
    if (!PATRONYMIC.has(cc) && lastRank.has(n) && (strictCross || lastRank.get(n) < i)) return; // là họ nhiều hơn là tên
    if (cc === 'RU' && RU_DIMIN.test(n) && !RU_FULL_OK.has(n)) return; // Дашуля, Саня, Танька...
    if (isDimin(cc, n, EXIST)) return;
    if (/([aeiou])\1$/i.test(n) && !['US','GB','IE','CA','ZA','NG','GH','AU','NZ'].includes(cc)) return; // Carolinaa
    if (shapeOK(n, cc, 'first')) first.push([n, g]);
  });
  const last = [];
  if (cc === 'CN' || cc === 'TW' || cc === 'HK') return { first, last };  // họ Hán của nguồn này nhiễu → giữ họ cũ
  lastAll.forEach(([n, , sh], i) => {
    if (last.length >= D.nL || i >= D.maxL) return;
    if (KUNYA.test(n)) return;
    if (cc === 'RU' && /(вна|вич|ична|ьич)$/.test(n)) return; // phụ danh, không phải họ
    if (i >= KT && (sh || 0) < ms) return;
    if (!shapeOK(n, cc, 'last')) return;
    if (!multiLastOK(n, firstNamesSet)) return;
    if (isDimin(cc, n, EXIST) && cc !== 'ES' && cc !== 'MX' && cc !== 'AR' && cc !== 'CO' && cc !== 'CL' && cc !== 'PE') return; // họ -illa/-ino hợp lệ ở TBN
    if (/inho$|inha$/.test(n)) return;
    if (!PATRONYMIC.has(cc) && firstRank.has(n) && (strictCross || (i > 300 && firstRank.get(n) < i))) return;
    if (ARAB_CC.has(cc) && i >= 500 && !n.startsWith('ال') && !firstRank.has(n)) return; // biệt hiệu kiểu "الاحزان"
    last.push(n);
  });
  return { first, last, firstNames: new Set(firstAll.map(x => x[0])) };
}

const uniq = (...ls) => { const s = new Set(); const o = []; for (const l of ls) for (const x of (l || [])) if (!s.has(x)) { s.add(x); o.push(x); } return o; };
const GENDERED_FILES = new Set(['russia','ukraine','poland','czech','slovakia','latvia','north_macedonia','greece','indonesia','uzbekistan']);

const report = [];
const doneFiles = new Set();
for (const [name, info] of Object.entries(map)) {
  const rel = path.join(info.region, info.file + '.json');
  if (doneFiles.has(rel)) continue;
  doneFiles.add(rel);
  const fin = path.join(IN, 'data', rel);
  const ds = JSON.parse(fs.readFileSync(fin, 'utf8'));
  const cc = info.code;
  const T0 = ds.templates || [{ family: ds.family, given: ds.given, middle: ds.middle }];
  const capOf = T => T.reduce((a, t) => a + t.family.length * t.given.length * ((t.middle && t.middle.length) || 1), 0);
  const before = capOf(T0);
  EXIST = new Set([...(ds.given || []), ...(ds.family || [])]);
  const nd = ndLists(cc);
  let T = T0.map(t => ({ ...t, family: [...t.family], given: [...t.given] }));
  if (nd && ds.type !== 'vn') {
    if (GENDERED_FILES.has(info.file) && T.length >= 2) {
      const fg = FAM_GENDER[cc];
      const mG = nd.first.filter(x => x[1] === 'M').map(x => x[0]);
      const fG = nd.first.filter(x => x[1] === 'F').map(x => x[0]);
      const mF = [], fF = [];
      for (const s of nd.last) {
        const g = fg ? fg(s) : '';
        if (g === 'M') mF.push(s); else if (g === 'F') fF.push(s); else if (g === '' && !nd.firstNames.has(s)) { mF.push(s); fF.push(s); }
      }
      T[0].given = uniq(T[0].given, mG); T[0].family = uniq(T[0].family, mF);
      T[1].given = uniq(T[1].given, fG); T[1].family = uniq(T[1].family, fF);
    } else {
      // Dataset thường: thêm vào template chính (template đầu)
      T[0].given = uniq(T[0].given, nd.first.map(x => x[0]));
      // KR: họ ND là Latin → bị lọc; JP/CN/TW họ Hán vẫn thêm được
      T[0].family = uniq(T[0].family, nd.last);
    }
  }
  const out = { ...ds };
  if (ds.templates) {
    out.templates = T.map(t => { const r = { family: t.family, given: t.given }; if (t.middle && t.middle.length) r.middle = t.middle; return r; });
    out.family = uniq(...T.map(t => t.family)); out.given = uniq(...T.map(t => t.given));
  } else { out.family = T[0].family; out.given = T[0].given; out.middle = T[0].middle || []; }
  const fo = path.join(OUT, 'data', rel);
  fs.mkdirSync(path.dirname(fo), { recursive: true });
  fs.writeFileSync(fo, JSON.stringify(out, null, 1), 'utf8');
  report.push([name, cc, nd ? nd.first.length : '-', nd ? nd.last.length : '-', before, capOf(T)]);
}
fs.copyFileSync(path.join(IN, 'country_map.json'), path.join(OUT, 'country_map.json'));
report.sort((a, b) => a[5] - b[5]);
for (const r of report) console.log(r[0].padEnd(22), r[1], 'nd+G', String(r[2]).padStart(5), 'nd+F', String(r[3]).padStart(5), ' cap', r[4].toLocaleString().padStart(11), '→', r[5].toLocaleString());
console.log('TOTAL', report.reduce((a, r) => a + r[4], 0).toLocaleString(), '→', report.reduce((a, r) => a + r[5], 0).toLocaleString());
