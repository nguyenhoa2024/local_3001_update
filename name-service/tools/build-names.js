// Build dataset tên lớn cho name-service: faker (MIT) + danh sách tay + data cũ.
// usage: node build.js <projectNameServiceDir> <outDir>
'use strict';
const fs = require('fs'), path = require('path');
const { allLocales: LC } = require('@faker-js/faker');
const M = require('./manual');

const SRC = process.argv[2], OUT = process.argv[3];
const oldMap = JSON.parse(fs.readFileSync(path.join(SRC, 'country_map.json'), 'utf8'));

function fk(loc, p) {
  let v = LC[loc] && LC[loc].person;
  for (const k of p.split('.')) v = v && v[k];
  return Array.isArray(v) ? v : [];
}
function clean(x, allowSpace) {
  if (typeof x !== 'string') return null;
  const s = x.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!s || s.length > 30) return null;
  if (/[|\d()\[\]{}\/\\,;:"_.!?@#$%^&*=+<>]/.test(s)) return null;
  if (!allowSpace && / /.test(s)) return null;
  return s;
}
function U(allowSpace, ...lists) {
  const seen = new Set(), out = [];
  for (const l of lists) for (const x of (l || [])) {
    const c = clean(x, allowSpace);
    if (c && !seen.has(c)) { seen.add(c); out.push(c); }
  }
  return out;
}
const S = (...l) => U(true, ...l);   // cho phép tên ghép có khoảng trắng
const N = (...l) => U(false, ...l);  // 1 từ
function old(file) {
  for (const [, m] of Object.entries(oldMap)) if (m.file === file) {
    const fp = path.join(SRC, 'data', m.region, file + '.json');
    if (fs.existsSync(fp)) return JSON.parse(fs.readFileSync(fp, 'utf8'));
  }
  return { family: [], given: [], middle: [] };
}
const fkM = l => fk(l, 'first_name.male'), fkF = l => fk(l, 'first_name.female'), fkG = l => fk(l, 'first_name.generic');
const fkL = l => fk(l, 'last_name.generic');
const fkFirst = l => [...fkM(l), ...fkF(l), ...(fkM(l).length || fkF(l).length ? [] : fkG(l))];

// ── Giống của họ ────────────────────────────────────────────────────────────
function ruFem(s) {
  if (/(ов|ев|ёв|ин|ын)$/.test(s)) return s + 'а';
  if (/(ский|цкий)$/.test(s)) return s.slice(0, -2) + 'ая';
  if (/ой$/.test(s)) return s.slice(0, -2) + 'ая';
  if (/(енко|ко|ук|юк|чук|их|ых|аго|яго|ово|иа)$/.test(s)) return s; // không đổi
  if (/(ий|ый)$/.test(s)) return null;
  return /[бвгджзйклмнпрстфхцчшщ]$/.test(s) ? null : s;
}
function ukFem(s) {
  if (/(ський|цький)$/.test(s)) return s.slice(0, -2) + 'а';
  if (/(ов|ев|єв|ін|ин)$/.test(s)) return s + 'а';
  if (/(енко|ко|ук|юк|чук|як|ак|ик|ич|ар|ець|ій)$/.test(s)) return s;
  return s;
}
function plFem(s) {
  if (/(ski|cki|dzki)$/.test(s)) return s.slice(0, -1) + 'a';
  if (/(ny|wy|ły)$/.test(s)) return s.slice(0, -1) + 'a';
  return s;
}
function elFem(s) {
  if (/ου$/.test(s)) return s;
  if (/όπουλος$/.test(s)) return s.replace(/όπουλος$/, 'οπούλου');
  if (/ίδης$/.test(s)) return s.replace(/ίδης$/, 'ίδου');
  if (/άδης$/.test(s)) return s.replace(/άδης$/, 'άδου');
  if (/άκης$/.test(s)) return s.replace(/άκης$/, 'άκη');
  if (/ός$/.test(s)) return s.replace(/ός$/, 'ού');
  if (/ος$/.test(s)) return s.replace(/ος$/, 'ου');
  if (/ής$/.test(s)) return s.replace(/ής$/, 'ή');
  if (/ης$/.test(s)) return s.replace(/ης$/, 'η');
  if (/άς$/.test(s)) return s.replace(/άς$/, 'ά');
  if (/ας$/.test(s)) return s.replace(/ας$/, 'α');
  return null;
}
const mapF = (list, fn) => list.map(fn).filter(Boolean);
function isRuFemGiven(g) { return /[ая]$/.test(g) && !M.RU_FEM_EXCEPT.has(g); }

// ── Dataset helpers ─────────────────────────────────────────────────────────
// simple: 1 template (family × given)
function simple(type, family, given, extra = {}) { return { type, family, middle: [], given, ...extra }; }
// gendered: 2 template nam/nữ — family/given gộp lại để tương thích generator cũ
function gendered(type, maleGiven, maleFam, femGiven, femFam, more = []) {
  const T = [{ given: maleGiven, family: maleFam }, { given: femGiven, family: femFam }, ...more]
    .filter(t => t.given.length && t.family.length);
  return { type, family: N(...T.map(t => t.family)), middle: [], given: S(...T.map(t => t.given)), templates: T };
}
function multi(type, templates) {
  const T = templates.filter(t => t.given.length && t.family.length);
  return { type, family: S(...T.map(t => t.family)), middle: [], given: S(...T.map(t => t.given)), templates: T };
}

const D = {}; // file -> {region, names:[country], code, data}
const SCRIPT = {
  greece: /^[Ͱ-Ͽἀ-῿ ]+$/, iran: /^[؀-ۿ‌ ]+$/,
  russia: /^[Ѐ-ӿ \-]+$/, ukraine: /^[Ѐ-ӿ'ʼ \-]+$/, north_macedonia: /^[Ѐ-ӿ \-]+$/,
  israel: /^[֐-׿' \-]+$/, georgia: /^[Ⴀ-ჿ \-]+$/, armenia: /^[԰-֏ \-]+$/,
};
const TYPO = new Set(['Garica', 'Delacrúz', 'Delacruz']);
function put(region, file, countries, data) {
  const re = SCRIPT[file] || (data.type === 'arab' ? /^[؀-ۿ ]+$/ : null);
  const ok = x => !TYPO.has(x) && (!re || re.test(x));
  const f = l => (l || []).filter(ok);
  data.family = f(data.family); data.given = f(data.given); data.middle = f(data.middle);
  if (data.templates) data.templates = data.templates.map(t => ({ ...t, family: f(t.family), given: f(t.given), middle: f(t.middle) }));
  D[file] = { region, countries, data };
}

// ── ASIA ────────────────────────────────────────────────────────────────────
{
  const o = old('vietnam');
  put('asia', 'vietnam', [['Vietnam', 'VN']], {
    type: 'vn', family: o.family, middle: o.middle, given: o.given,
    templates: [{ family: o.family, middle: o.middle, given: o.given },
                { family: o.family, given: S(fkG('vi')) }],
  });
}
put('asia', 'japan', [['Japan', 'JP']], simple('jp', N(old('japan').family, fkL('ja')), N(old('japan').given, fkFirst('ja'))));
put('asia', 'korea', [['South Korea', 'KR'], ['Korea', 'KR']], simple('kr', N(old('korea').family, fkL('ko')), N(old('korea').given, fkFirst('ko'))));
put('asia', 'china', [['China', 'CN']], simple('cn', N(old('china').family, fkL('zh_CN')), N(old('china').given, fkFirst('zh_CN'))));
put('asia', 'taiwan', [['Taiwan', 'TW']], simple('cn', N(M.TW_LAST, fkL('zh_TW')), N(M.TW_GIVEN, fkFirst('zh_TW'))));
put('asia', 'hongkong', [['Hong Kong', 'HK']], multi('eu', [
  { family: N(M.HK_LAST, fkL('en_HK')), given: N(fkM('en'), fkF('en')) },
  { family: N(M.HK_LAST, fkL('en_HK')), given: S(M.HK_GIVEN_LOCAL) },
]));
put('asia', 'thailand', [['Thailand', 'TH']], simple('th', N(old('thailand').family, fkL('th')), N(old('thailand').given, fkFirst('th'))));
put('asia', 'india', [['India', 'IN']], simple('eu', N(old('india').family, fkL('en_IN'), M.IN_LAST), N(old('india').given, fkFirst('en_IN'))));
{
  const o = old('indonesia');
  put('asia', 'indonesia', [['Indonesia', 'ID']], gendered('eu',
    N(fkM('id_ID')), N(fk('id_ID', 'last_name.male')), N(fkF('id_ID')), N(fk('id_ID', 'last_name.female')),
    [{ given: N(o.given), family: N(o.family) }]));
}
put('asia', 'philippines', [['Philippines', 'PH']], simple('eu',
  S(old('philippines').family, M.PH_LAST, fkL('es')), S(old('philippines').given, M.PH_GIVEN, fkM('es'), fkF('es'))));
put('asia', 'malaysia', [['Malaysia', 'MY']], simple('eu', S(old('malaysia').family, M.MY_LAST, M.MY_GIVEN.slice(0,50)), S(old('malaysia').given, M.MY_GIVEN)));
put('asia', 'singapore', [['Singapore', 'SG']], multi('eu', [
  { family: N(M.SG_LAST), given: N(fkM('en'), fkF('en')) },
  { family: N(M.SG_LAST), given: S(M.SG_GIVEN_LOCAL) },
]));
put('asia', 'myanmar', [['Myanmar', 'MM']], simple('eu', S(M.MM_SECOND), N(M.MM_FIRST)));
put('asia', 'cambodia', [['Cambodia', 'KH']], simple('kh', N(M.KH_LAST), N(M.KH_GIVEN)));
put('asia', 'laos', [['Laos', 'LA']], simple('eu', N(M.LA_LAST), N(M.LA_GIVEN)));
put('asia', 'pakistan', [['Pakistan', 'PK']], simple('eu', N(M.PK_LAST, M.PK_GIVEN.slice(1,50)), N(M.PK_GIVEN)));
put('asia', 'bangladesh', [['Bangladesh', 'BD']], simple('eu', N(M.BD_LAST, M.BD_GIVEN.slice(0,48)), N(M.BD_GIVEN)));
put('asia', 'srilanka', [['Sri Lanka', 'LK']], simple('eu', S(M.LK_LAST), N(M.LK_GIVEN)));
put('asia', 'nepal', [['Nepal', 'NP']], simple('eu', N(M.NP_LAST, fkL('ne')), N(M.NP_GIVEN, fkFirst('ne'))));
put('asia', 'georgia', [['Georgia', 'GE']], simple('eu', N(fkL('ka_GE')), N(fkG('ka_GE'))));
put('asia', 'armenia', [['Armenia', 'AM']], simple('eu', N(fkL('hy')), N(fkFirst('hy'))));
put('asia', 'uzbekistan', [['Uzbekistan', 'UZ']], gendered('eu',
  N(fkM('uz_UZ_latin')), N(fk('uz_UZ_latin', 'last_name.male')), N(fkF('uz_UZ_latin')), N(fk('uz_UZ_latin', 'last_name.female'))));

// ── AMERICA ─────────────────────────────────────────────────────────────────
const EN_GIVEN = N(fkM('en'), fkF('en'));
put('america', 'united_states', [['United States', 'US']], simple('us', N(old('united_states').family, M.US_LAST), N(old('united_states').given, EN_GIVEN)));
put('america', 'canada', [['Canada', 'CA']], multi('us', [
  { family: N(old('canada').family, M.UK_LAST, M.IE_LAST), given: N(old('canada').given, EN_GIVEN) },
  { family: N(fkL('fr')), given: N(fkM('fr'), fkF('fr')) },
]));
put('america', 'mexico', [['Mexico', 'MX']], simple('eu', N(old('mexico').family, fkL('es_MX')), N(old('mexico').given, fkM('es_MX'), fkF('es_MX'))));

// ── SOUTH AMERICA ───────────────────────────────────────────────────────────
const ES_GIVEN = N(fkM('es'), fkF('es'), fkM('es_MX'), fkF('es_MX'));
put('south-america', 'brazil', [['Brazil', 'BR']], simple('eu', N(old('brazil').family, M.BR_LAST, fkL('pt_BR'), fkL('pt_PT')), N(old('brazil').given, M.BR_GIVEN, fkFirst('pt_BR'))));
put('south-america', 'argentina', [['Argentina', 'AR']], simple('eu', N(old('argentina').family, fkL('es')), N(old('argentina').given, ES_GIVEN)));
put('south-america', 'colombia', [['Colombia', 'CO']], simple('eu', N(M.CO_LAST, fkL('es')), ES_GIVEN));
put('south-america', 'chile', [['Chile', 'CL']], simple('eu', N(M.CL_LAST, fkL('es')), ES_GIVEN));
put('south-america', 'peru', [['Peru', 'PE']], simple('eu', N(M.PE_LAST, fkL('es')), ES_GIVEN));

// ── EUROPE ──────────────────────────────────────────────────────────────────
put('europe', 'france', [['France', 'FR']], simple('eu', N(old('france').family, fkL('fr')), N(old('france').given, fkM('fr'), fkF('fr'))));
put('europe', 'germany', [['Germany', 'DE']], simple('eu', N(old('germany').family, fkL('de')), N(old('germany').given, fkM('de'), fkF('de'))));
put('europe', 'uk', [['United Kingdom', 'GB']], simple('us', N(old('uk').family, M.UK_LAST), N(old('uk').given, EN_GIVEN)));
put('europe', 'ireland', [['Ireland', 'IE']], simple('us', N(M.IE_LAST), N(M.IE_GIVEN)));
put('europe', 'italy', [['Italy', 'IT']], simple('eu', N(old('italy').family, fkL('it')), N(old('italy').given, fkM('it'), fkF('it'))));
put('europe', 'spain', [['Spain', 'ES']], simple('eu', N(old('spain').family, fkL('es')), N(old('spain').given, fkM('es'), fkF('es'))));
put('europe', 'portugal', [['Portugal', 'PT']], simple('eu', N(M.PT_LAST, fkL('pt_PT')), N(fkM('pt_PT'), fkF('pt_PT'))));
put('europe', 'netherlands', [['Netherlands', 'NL']], simple('eu', S(M.NL_LAST, fkL('nl')), N(fkM('nl'), fkF('nl'))));
put('europe', 'belgium', [['Belgium', 'BE']], simple('eu', S(M.BE_LAST, fkL('nl_BE')), N(fkFirst('nl_BE'), fkM('fr').slice(0, 200), fkF('fr').slice(0, 200))));
put('europe', 'sweden', [['Sweden', 'SE']], simple('eu', N(M.SE_LAST, fkL('sv')), N(fkFirst('sv'))));
put('europe', 'norway', [['Norway', 'NO']], simple('eu', N(fkL('nb_NO')), N(fkFirst('nb_NO'))));
put('europe', 'denmark', [['Denmark', 'DK']], simple('eu', N(fkL('da')), N(fkFirst('da'))));
put('europe', 'finland', [['Finland', 'FI']], simple('eu', N(M.FI_LAST, fkL('fi')), N(M.FI_GIVEN, fkFirst('fi'))));
put('europe', 'austria', [['Austria', 'AT']], simple('eu', N(M.AT_LAST, fkL('de_AT')), N(fkM('de_AT'), fkF('de_AT'))));
put('europe', 'switzerland', [['Switzerland', 'CH']], multi('eu', [
  { family: N(fkL('de_CH')), given: N(fkFirst('de_CH')) },
  { family: N(fkL('fr_CH')), given: N(fkFirst('fr_CH')) },
]));
put('europe', 'hungary', [['Hungary', 'HU']], simple('hu', N(M.HU_LAST, fkL('hu')), N(M.HU_GIVEN, fkFirst('hu'))));
put('europe', 'romania', [['Romania', 'RO']], simple('eu', N(fkL('ro')), N(fkFirst('ro'))));
put('europe', 'moldova', [['Moldova', 'MD']], simple('eu', N(fkL('ro_MD')), N(fkFirst('ro_MD'))));
put('europe', 'croatia', [['Croatia', 'HR']], simple('eu', N(fkL('hr')), N(fkFirst('hr'))));
put('europe', 'serbia', [['Serbia', 'RS']], simple('eu', N(fkL('sr_RS_latin')), N(fkFirst('sr_RS_latin'))));
put('europe', 'czech', [['Czech Republic', 'CZ']], gendered('eu', N(fkM('cs_CZ')), N(fk('cs_CZ', 'last_name.male')), N(fkF('cs_CZ')), N(fk('cs_CZ', 'last_name.female'))));
put('europe', 'slovakia', [['Slovakia', 'SK']], gendered('eu', N(fkM('sk')), N(fk('sk', 'last_name.male')), N(fkF('sk')), N(fk('sk', 'last_name.female'))));
put('europe', 'latvia', [['Latvia', 'LV']], gendered('eu', N(fkM('lv')), N(fk('lv', 'last_name.male')), N(fkF('lv')), N(fk('lv', 'last_name.female'))));
put('europe', 'north_macedonia', [['North Macedonia', 'MK']], gendered('eu', N(fkM('mk')), N(fk('mk', 'last_name.male')), N(fkF('mk')), N(fk('mk', 'last_name.female'))));
{
  const o = old('poland');
  const fam = N(o.family, fkL('pl')).filter(s => !/(ska|cka|dzka)$/.test(s));
  const og = N(o.given);
  const fem = N(M.PL_FEMALE, og.filter(g => /a$/.test(g) && g !== 'Kuba'));
  const male = N(M.PL_MALE, og.filter(g => !/a$/.test(g) || g === 'Kuba'));
  put('europe', 'poland', [['Poland', 'PL']], gendered('eu', male, fam, fem, N(fam.map(plFem))));
}
{
  const o = old('greece');
  const fam = N(o.family, fkL('el'));
  const og = N(o.given, M.EL_GIVEN_M, M.EL_GIVEN_F, fkM('el'), fkF('el'));
  const femSet = new Set([...fkF('el'), ...M.EL_GIVEN_F]);
  const fem = og.filter(g => femSet.has(g) || /[αη]$/.test(g));
  const male = og.filter(g => !fem.includes(g));
  put('europe', 'greece', [['Greece', 'GR']], gendered('eu', male, fam.filter(s => !/(ου|η|ά|α|ή)$/.test(s) || /ου$/.test(s)), fem, N(mapF(fam, elFem))));
}
{
  const o = old('russia');
  const og = N(o.given);
  const male = N(M.RU_MALE, og.filter(g => !isRuFemGiven(g)));
  const fem = N(M.RU_FEMALE, og.filter(isRuFemGiven));
  const mFam = N(fk('ru', 'last_name.male'), o.family);
  const fFam = N(fk('ru', 'last_name.female'), mapF(o.family, ruFem));
  put('europe', 'russia', [['Russia', 'RU']], gendered('eu', male, mFam, fem, fFam));
}
{
  const o = old('ukraine');
  const og = N(o.given);
  const male = N(fkM('uk'), og.filter(g => !isRuFemGiven(g)));
  const fem = N(fkF('uk'), og.filter(isRuFemGiven));
  put('europe', 'ukraine', [['Ukraine', 'UA']], gendered('eu', male, N(fk('uk', 'last_name.male'), o.family), fem, N(fk('uk', 'last_name.female'), mapF(o.family, ukFem))));
}

// ── MIDDLE EAST ─────────────────────────────────────────────────────────────
put('middle-east', 'turkey', [['Turkey', 'TR']], simple('eu', N(old('turkey').family, fkL('tr')), N(old('turkey').given, M.TR_GIVEN)));
const AR_GIVEN = S(old('saudi_arabia').given, old('egypt').given, fkG('ar'), fkF('ar'));
const AR_FAM = S(old('saudi_arabia').family, old('egypt').family, ...Object.values(M.ARAB_FAM), fkL('ar').filter(x => x.startsWith('ال')));
put('middle-east', 'saudi_arabia', [['Saudi Arabia', 'SA']], simple('arab', S(old('saudi_arabia').family, M.ARAB_FAM.kuwait, AR_FAM), AR_GIVEN));
const ARAB = [['uae', 'United Arab Emirates', 'AE'], ['iraq', 'Iraq', 'IQ'], ['jordan', 'Jordan', 'JO'], ['lebanon', 'Lebanon', 'LB'],
  ['kuwait', 'Kuwait', 'KW'], ['qatar', 'Qatar', 'QA'], ['oman', 'Oman', 'OM'], ['bahrain', 'Bahrain', 'BH'], ['yemen', 'Yemen', 'YE'], ['syria', 'Syria', 'SY']];
for (const [file, name, code] of ARAB) {
  // họ đặc trưng nước đó đứng đầu + pool Ả Rập chung
  put('middle-east', file, [[name, code]], simple('arab', S(M.ARAB_FAM[file], AR_FAM), AR_GIVEN));
}
put('middle-east', 'iran', [['Iran', 'IR']], simple('eu', S(old('iran').family, fkL('fa')), S(old('iran').given, fkG('fa'))));
put('middle-east', 'israel', [['Israel', 'IL']], simple('eu', N(fkL('he')), N(fkM('he'), fkF('he'))));

// ── AFRICA ──────────────────────────────────────────────────────────────────
put('africa', 'nigeria', [['Nigeria', 'NG']], simple('eu', N(old('nigeria').family, fkL('en_NG'), fkL('yo_NG')), N(old('nigeria').given, fkFirst('en_NG'), fkFirst('yo_NG'))));
put('africa', 'egypt', [['Egypt', 'EG']], simple('arab', S(old('egypt').family, fkL('ar').filter(x => x.startsWith('ال')), old('saudi_arabia').family), AR_GIVEN));
put('africa', 'south_africa', [['South Africa', 'ZA']], simple('eu', N(old('south_africa').family, fkL('en_ZA'), fkL('af_ZA'), fkL('zu_ZA')), N(old('south_africa').given, fkFirst('en_ZA'), fkFirst('af_ZA'), fkFirst('zu_ZA'))));
put('africa', 'ghana', [['Ghana', 'GH']], simple('eu', N(fkL('en_GH')), N(fkFirst('en_GH'))));
put('africa', 'kenya', [['Kenya', 'KE']], simple('eu', N(M.KE_LAST), N(M.KE_GIVEN)));
put('africa', 'tanzania', [['Tanzania', 'TZ']], simple('eu', N(M.TZ_LAST), N(M.TZ_GIVEN)));
put('africa', 'ethiopia', [['Ethiopia', 'ET']], simple('eu', N(M.ET_NAMES), N(M.ET_NAMES, M.ET_GIVEN_F)));
put('africa', 'morocco', [['Morocco', 'MA']], simple('eu', S(M.MA_LAST), N(M.MAGHREB_GIVEN)));
put('africa', 'algeria', [['Algeria', 'DZ']], simple('eu', S(M.DZ_LAST), N(M.MAGHREB_GIVEN)));
put('africa', 'tunisia', [['Tunisia', 'TN']], simple('eu', S(M.TN_LAST), N(M.MAGHREB_GIVEN)));
put('africa', 'senegal', [['Senegal', 'SN']], simple('eu', N(fkL('fr_SN')), N(fkFirst('fr_SN'))));

// ── OCEANIA ─────────────────────────────────────────────────────────────────
put('oceania', 'australia', [['Australia', 'AU']], simple('us', N(old('australia').family, M.UK_LAST, M.IE_LAST), N(old('australia').given, fkFirst('en_AU'), EN_GIVEN)));
put('oceania', 'new_zealand', [['New Zealand', 'NZ']], multi('us', [
  { family: N(old('new_zealand').family, M.UK_LAST, M.IE_LAST), given: N(old('new_zealand').given, fkFirst('en_AU'), EN_GIVEN) },
  { family: S(M.NZ_MAORI_LAST), given: N(M.NZ_MAORI) },
]));

// ── Ghi file + country_map ──────────────────────────────────────────────────
const newMap = {};
const report = [];
for (const [file, { region, countries, data }] of Object.entries(D)) {
  const dir = path.join(OUT, 'data', region);
  fs.mkdirSync(dir, { recursive: true });
  // dọn field rỗng
  if (data.templates) data.templates = data.templates.map(t => {
    const r = { family: t.family, given: t.given }; if (t.middle && t.middle.length) r.middle = t.middle; return r;
  });
  fs.writeFileSync(path.join(dir, file + '.json'), JSON.stringify(data, null, 1), 'utf8');
  const T = data.templates || [{ family: data.family, given: data.given, middle: data.middle }];
  const cap = T.reduce((a, t) => a + t.family.length * t.given.length * ((t.middle && t.middle.length) || 1), 0);
  for (const [name, code] of countries) { newMap[name] = { region, file, code }; }
  if (!cap) throw new Error('EMPTY DATASET: ' + file);
  report.push([countries[0][0], data.type, data.family.length, data.given.length, cap]);
}
// giữ thứ tự map cũ, thêm nước mới cuối
const finalMap = {};
for (const k of Object.keys(oldMap)) if (newMap[k]) finalMap[k] = newMap[k]; else console.error('MISSING IN BUILD:', k);
for (const k of Object.keys(newMap)) if (!finalMap[k]) finalMap[k] = newMap[k];
fs.writeFileSync(path.join(OUT, 'country_map.json'), JSON.stringify(finalMap, null, 2), 'utf8');
report.sort((a, b) => a[4] - b[4]);
for (const r of report) console.log(r[0].padEnd(22), r[1].padEnd(5), 'F', String(r[2]).padStart(5), 'G', String(r[3]).padStart(5), 'cap', r[4].toLocaleString());
console.log('countries', Object.keys(finalMap).length, 'files', Object.keys(D).length, 'total cap', report.reduce((a, r) => a + r[4], 0).toLocaleString());
