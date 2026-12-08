#!/usr/bin/env python3
"""
Image Fetcher — tải ảnh NHIỀU NGUỒN, random, chống trùng 4 lớp.

Nguồn (API công khai chính thức):
  openverse  — api.openverse.org (không cần key, ảnh Creative Commons: Flickr, ...)
  wikimedia  — commons.wikimedia.org (không cần key)
  pexels     — cần key miễn phí (pexels.com/api)
  pixabay    — cần key miễn phí (pixabay.com/api/docs)
  unsplash   — cần key miễn phí (unsplash.com/developers)
  pinterest  — trình cào Selenium cũ (pinterest_scraper.py), mặc định TẮT vì Pinterest chặn headless

Chống trùng (lưu chung images/img-seen.tsv, khoá liên tiến trình → 2 job song song không trùng nhau):
  1. key nguồn   — id ảnh theo nguồn (ov:<id>, wm:<pageid>, pin:<md5 trong URL>...) → bỏ qua TRƯỚC khi tải
  2. sha1 bytes  — trùng tuyệt đối (+ md5 cũ từ pinterest-used-hashes.txt)
  3. dHash 64bit — ảnh gần giống (resize/nén lại/đổi định dạng), Hamming <= ngưỡng (mặc định 7)
  4. dHash lật   — ảnh bị lật ngang
Random: mỗi vòng chọn ngẫu nhiên (nguồn × từ khoá) + trang ngẫu nhiên CHƯA lấy (img-cursor.json),
mỗi vòng chỉ lấy tối đa --per-round ảnh rồi đổi tổ hợp → kho trộn đều nhiều nguồn/chủ đề.

Stdout: mỗi dòng 1 JSON {"downloaded":n,"total":N,...} (sever-config.js đọc), log chi tiết → scraper.log
Usage:
  python image_fetcher.py --keywords '["hoi an","ha noi"]' --count 50 --output images/pinterest_photos
  python image_fetcher.py --reindex --output images/pinterest_photos   (chỉ lập chỉ mục kho hiện có)
"""

import argparse
import hashlib
import io
import json
import logging
import math
import os
import random
import re
import string
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import requests
from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = 60_000_000  # chặn ảnh "bom" giải nén
try:
    sys.stdout.reconfigure(encoding='utf-8')   # console Windows cp1252 → in tiếng Việt không vỡ
except Exception:
    pass

HERE = os.path.dirname(os.path.abspath(__file__))
logging.basicConfig(filename=os.path.join(HERE, 'scraper.log'), encoding='utf-8', level=logging.INFO,
                    format='%(asctime)s [%(levelname)s] %(message)s', datefmt='%Y-%m-%d %H:%M:%S')
log = logging.getLogger('fetcher')

UA = 'WEB-CONFIG-ImageFetcher/1.0 (python-requests)'
IMG_EXT = ('.jpg', '.jpeg', '.png', '.webp')
DEFAULT_SOURCES = ['openverse', 'wikimedia', 'flickr']
ALL_SOURCES = ['openverse', 'wikimedia', 'flickr', 'pexels', 'pixabay', 'unsplash', 'europeana', 'picsum', 'pinterest']


# ─── Khoá liên tiến trình (Windows msvcrt / POSIX fcntl) ─────────────────────
class FileLock:
    def __init__(self, path):
        self.path = path
        self.fh = None

    def __enter__(self):
        self.fh = open(self.path, 'a+b')
        while True:
            try:
                if os.name == 'nt':
                    import msvcrt
                    self.fh.seek(0)
                    msvcrt.locking(self.fh.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl
                    fcntl.flock(self.fh.fileno(), fcntl.LOCK_EX)
                return self
            except OSError:
                time.sleep(0.05)

    def __exit__(self, *a):
        try:
            if os.name == 'nt':
                import msvcrt
                self.fh.seek(0)
                msvcrt.locking(self.fh.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl
                fcntl.flock(self.fh.fileno(), fcntl.LOCK_UN)
        finally:
            self.fh.close()


# ─── Ảnh: dHash ───────────────────────────────────────────────────────────────
def dhash_of(img):
    g = img.convert('L').resize((9, 8), Image.LANCZOS).tobytes()
    h = 0
    for r in range(8):
        row = g[r * 9:(r + 1) * 9]
        for c in range(8):
            h = (h << 1) | (1 if row[c] > row[c + 1] else 0)
    return h


def open_image(data):
    im = Image.open(io.BytesIO(data))
    im.load()
    return ImageOps.exif_transpose(im)


# ─── Kho đã thấy (append-only TSV) ────────────────────────────────────────────
# Cột: key \t sha1 \t dhash(hex|-) \t source \t ts \t file \t license \t landing
class SeenDB:
    BANDS = 8

    def __init__(self, state_dir, threshold):
        self.path = os.path.join(state_dir, 'img-seen.tsv')
        self.lock_path = os.path.join(state_dir, 'img-seen.lock')
        self.T = threshold
        self.keys, self.sha1, self.md5 = set(), set(), set()
        self.idx = [dict() for _ in range(self.BANDS)]
        self.n_hash = 0
        self.offset = 0
        self._load_legacy(state_dir)
        self.refresh()

    def _load_legacy(self, state_dir):
        # Lịch sử của trình cào Pinterest cũ — vẫn tôn trọng để không tải lại ảnh cũ
        for name, target, fn in (('pinterest-used-urls.txt', self.keys, pin_key_from_url),
                                 ('pinterest-used-hashes.txt', self.md5, lambda s: s)):
            p = os.path.join(state_dir, name)
            if not os.path.exists(p):
                continue
            with open(p, 'r', encoding='utf-8', errors='ignore') as f:
                for line in f:
                    s = line.strip()
                    if s:
                        k = fn(s)
                        if k:
                            target.add(k)

    def _ingest(self, line):
        parts = line.rstrip('\n').split('\t')
        if len(parts) < 3:
            return
        if parts[0]:
            self.keys.add(parts[0])
        if parts[1] and parts[1] != '-':
            self.sha1.add(parts[1])
        if parts[2] and parts[2] != '-':
            try:
                self._index(int(parts[2], 16))
            except ValueError:
                pass

    def _index(self, h):
        for b in range(self.BANDS):
            self.idx[b].setdefault((h >> (8 * b)) & 0xFF, []).append(h)
        self.n_hash += 1

    def refresh(self):
        """Đọc thêm dòng mới do tiến trình khác ghi (từ offset lần trước)."""
        if not os.path.exists(self.path):
            return
        with open(self.path, 'rb') as f:
            f.seek(self.offset)
            chunk = f.read()
        if not chunk:
            return
        end = chunk.rfind(b'\n')
        if end < 0:
            return
        for line in chunk[:end + 1].decode('utf-8', 'ignore').splitlines():
            self._ingest(line)
        self.offset += end + 1

    def near(self, h):
        """Hamming <= T. 8 dải × 8 bit: T<=7 → chắc chắn có >=1 dải trùng y nguyên (nguyên lý chuồng bồ câu)."""
        seen = set()
        for b in range(self.BANDS):
            for h2 in self.idx[b].get((h >> (8 * b)) & 0xFF, ()):
                if h2 in seen:
                    continue
                seen.add(h2)
                if bin(h ^ h2).count('1') <= self.T:
                    return True
        return False

    def is_dup(self, key=None, sha1=None, md5=None, hashes=()):
        if key and key in self.keys:
            return 'key'
        if sha1 and sha1 in self.sha1:
            return 'sha1'
        if md5 and md5 in self.md5:
            return 'md5'
        for h in hashes:
            if self.near(h):
                return 'dhash'
        return None

    def append(self, key, sha1='-', dh=None, source='-', fname='-', lic='-', landing='-'):
        clean = lambda s: str(s or '-').replace('\t', ' ').replace('\n', ' ')[:300]
        line = '\t'.join([clean(key), clean(sha1), '%016x' % dh if dh is not None else '-', clean(source),
                          str(int(time.time())), clean(fname), clean(lic), clean(landing)]) + '\n'
        with open(self.path, 'ab') as f:
            f.write(line.encode('utf-8'))
            f.flush()
            self.offset = f.tell()
        self._ingest(line)


def pin_key_from_url(url):
    m = re.search(r'/([0-9a-f]{32})\.(?:jpg|jpeg|png|webp|gif)', url or '', re.I)
    return 'pin:' + m.group(1).lower() if m else None


# ─── Trạng thái trang đã lấy (random không lặp trang) ────────────────────────
class Cursor:
    def __init__(self, state_dir):
        self.path = os.path.join(state_dir, 'img-cursor.json')
        self.lock_path = os.path.join(state_dir, 'img-cursor.lock')

    def _read(self):
        try:
            with open(self.path, 'r', encoding='utf-8') as f:
                return json.load(f)
        except Exception:
            return {}

    def get(self, ck):
        return self._read().get(ck, {})

    def update(self, ck, fn):
        with FileLock(self.lock_path):
            data = self._read()
            data[ck] = fn(data.get(ck, {}))
            tmp = self.path + '.tmp'
            with open(tmp, 'w', encoding='utf-8') as f:
                json.dump(data, f, ensure_ascii=False)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, self.path)
            return data[ck]


def pick_page(st, max_page):
    done = set(st.get('done', []))
    pc = st.get('pages')
    if pc:
        left = [p for p in range(1, min(pc, max_page) + 1) if p not in done]
        return random.choice(left) if left else None
    nxt = (max(done) + 1) if done else 1
    return nxt if nxt <= max_page else None


# ─── Nguồn ảnh: mỗi hàm trả (candidates, pages_known|None, exhausted_bool) ────
def src_openverse(sess, kw, page, keys, lane=''):
    # Khách chỉ xem được 240 kết quả/truy vấn → chia "làn" theo bộ lọc khung ảnh × cỡ ảnh: mỗi làn là
    # 1 tập kết quả KHÁC, đo thực tế "vietnamese girl": 240 → ~810 ảnh/từ khoá.
    params = {'q': kw, 'page': page, 'page_size': 20, 'mature': 'false'}
    if lane:
        params['aspect_ratio'], params['size'] = lane.split('-')
    r = sess.get('https://api.openverse.org/v1/images/', params=params, timeout=25)
    if r.status_code == 429:
        raise RateLimited()
    if r.status_code in (400, 401) and page > 1:   # vượt giới hạn trang cho khách
        return [], page - 1, True
    r.raise_for_status()
    j = r.json()
    out = [{'key': 'ov:' + it['id'], 'url': it['url'], 'w': it.get('width'), 'h': it.get('height'),
            'license': (it.get('license') or '') + ' ' + (it.get('license_version') or ''),
            'landing': it.get('foreign_landing_url')} for it in j.get('results', []) if it.get('url')]
    return out, j.get('page_count'), not out


def src_wikimedia(sess, kw, page, keys, lane=""):
    per = 50
    r = sess.get('https://commons.wikimedia.org/w/api.php', params={
        'action': 'query', 'format': 'json', 'generator': 'search', 'gsrnamespace': 6,
        'gsrsearch': kw + ' filetype:bitmap', 'gsrlimit': per, 'gsroffset': (page - 1) * per,
        'prop': 'imageinfo', 'iiprop': 'url|size|mime|extmetadata', 'iiurlwidth': 1280,
        'iiextmetadatafilter': 'LicenseShortName'}, timeout=25)
    # iiurlwidth phải là cỡ thumbnail CHUẨN (w.wiki/GHai), cỡ lạ → ảnh gốc + 429 từ upload.wikimedia.org
    if r.status_code == 429:
        raise RateLimited()
    r.raise_for_status()
    j = r.json()
    pages = (j.get('query') or {}).get('pages') or {}
    out = []
    for p in pages.values():
        ii = (p.get('imageinfo') or [{}])[0]
        if ii.get('mime') not in ('image/jpeg', 'image/png', 'image/webp'):
            continue
        lic = ((ii.get('extmetadata') or {}).get('LicenseShortName') or {}).get('value', '')
        if (ii.get('width') or 0) < 1280:   # ảnh nhỏ hơn cỡ thumbnail → wiki trả ảnh gốc, hay bị 429
            continue
        out.append({'key': 'wm:%s' % p.get('pageid'), 'url': ii.get('thumburl') or ii.get('url'),
                    'w': ii.get('width'), 'h': ii.get('height'), 'license': lic,
                    'landing': ii.get('descriptionurl')})
    return out, None, ('continue' not in j) or not out


def src_pexels(sess, kw, page, keys, lane=""):
    if not keys.get('pexels'):
        raise NoKey()
    r = sess.get('https://api.pexels.com/v1/search', params={'query': kw, 'per_page': 80, 'page': page},
                 headers={'Authorization': keys['pexels']}, timeout=25)
    if r.status_code == 429:
        raise RateLimited()
    r.raise_for_status()
    j = r.json()
    out = [{'key': 'px:%s' % it['id'], 'url': it['src'].get('large2x') or it['src'].get('original'),
            'w': it.get('width'), 'h': it.get('height'), 'license': 'Pexels License', 'landing': it.get('url')}
           for it in j.get('photos', [])]
    tot = j.get('total_results') or 0
    return out, math.ceil(tot / 80) if tot else None, not out


def src_pixabay(sess, kw, page, keys, lane=""):
    if not keys.get('pixabay'):
        raise NoKey()
    r = sess.get('https://pixabay.com/api/', params={'key': keys['pixabay'], 'q': kw[:100], 'image_type': 'photo',
                                                    'per_page': 200, 'page': page, 'safesearch': 'true'}, timeout=25)
    if r.status_code == 429:
        raise RateLimited()
    if r.status_code == 400 and page > 1:   # Pixabay chỉ cho tới 500 kết quả/truy vấn
        return [], page - 1, True
    r.raise_for_status()
    j = r.json()
    out = [{'key': 'pb:%s' % it['id'], 'url': it.get('largeImageURL') or it.get('webformatURL'),
            'w': it.get('imageWidth'), 'h': it.get('imageHeight'), 'license': 'Pixabay License',
            'landing': it.get('pageURL')} for it in j.get('hits', [])]
    tot = min(j.get('totalHits') or 0, 500)
    return out, math.ceil(tot / 200) if tot else None, not out


def src_unsplash(sess, kw, page, keys, lane=""):
    if not keys.get('unsplash'):
        raise NoKey()
    r = sess.get('https://api.unsplash.com/search/photos', params={'query': kw, 'per_page': 30, 'page': page},
                 headers={'Authorization': 'Client-ID ' + keys['unsplash'], 'Accept-Version': 'v1'}, timeout=25)
    if r.status_code in (403, 429):
        raise RateLimited()
    r.raise_for_status()
    j = r.json()
    out = [{'key': 'us:%s' % it['id'], 'url': it['urls'].get('regular'), 'w': it.get('width'),
            'h': it.get('height'), 'license': 'Unsplash License',
            'landing': (it.get('links') or {}).get('html')} for it in j.get('results', [])]
    return out, j.get('total_pages'), not out


def src_flickr(sess, kw, page, keys, lane=''):
    # Feed công khai chính thức của Flickr (không key): 20 ảnh MỚI NHẤT theo tag, làm mới liên tục
    # → không có trang, gọi lại sau REFRESH giây sẽ ra ảnh mới.
    tags = [t for t in dict.fromkeys([strip_vn(kw).replace(' ', ''), strip_vn(kw)]) if t]
    r = sess.get('https://www.flickr.com/services/feeds/photos_public.gne', params={
        'tags': ','.join(tags), 'tagmode': 'any', 'format': 'json', 'nojsoncallback': 1}, timeout=25)
    if r.status_code == 429:
        raise RateLimited()
    r.raise_for_status()
    out = []
    for it in r.json().get('items', []):
        m = (it.get('media') or {}).get('m') or ''
        pid = re.search(r'/(\d+)_[0-9a-f]+_', m)
        if not pid:
            continue
        out.append({'key': 'fl:' + pid.group(1), 'url': re.sub(r'_m\.(jpg|png)$', r'_b.\1', m), 'w': None, 'h': None,
                    'license': 'Flickr — bản quyền của tác giả, xem trang ảnh', 'landing': it.get('link')})
    return out, None, False


def src_picsum(sess, kw, page, keys, lane=''):
    # ~1.000 ảnh chụp chung chung (từ Unsplash), KHÔNG theo từ khoá — dùng để làm kho đa dạng
    r = sess.get('https://picsum.photos/v2/list', params={'page': page, 'limit': 100}, timeout=25)
    r.raise_for_status()
    out = []
    for it in r.json():
        w, h = int(it.get('width') or 0), int(it.get('height') or 0)
        if not w or not h:
            continue
        tw = 1080
        th = max(1, round(h * tw / w))
        out.append({'key': 'ps:%s' % it['id'], 'url': 'https://picsum.photos/id/%s/%d/%d' % (it['id'], tw, th),
                    'w': tw, 'h': th, 'license': 'Unsplash License (qua Picsum)', 'landing': it.get('url')})
    return out, None, not out


def src_europeana(sess, kw, page, keys, lane=''):
    if not keys.get('europeana'):
        raise NoKey()
    per = 100
    r = sess.get('https://api.europeana.eu/record/v2/search.json', params={
        'wskey': keys['europeana'], 'query': kw, 'media': 'true', 'qf': 'TYPE:IMAGE', 'reusability': 'open',
        'rows': per, 'start': (page - 1) * per + 1}, timeout=25)
    if r.status_code == 429:
        raise RateLimited()
    r.raise_for_status()
    j = r.json()
    out = []
    for it in j.get('items', []):
        url = (it.get('edmIsShownBy') or it.get('edmPreview') or [None])[0]
        if url:
            out.append({'key': 'eu:' + str(it.get('id')), 'url': url, 'w': None, 'h': None,
                        'license': (it.get('rights') or [''])[0], 'landing': it.get('guid')})
    tot = min(j.get('totalResults') or 0, 1000)
    return out, math.ceil(tot / per) if tot else None, not out


def src_pinterest(sess, kw, page, keys, lane=''):
    sys.path.insert(0, HERE)
    import pinterest_scraper  # Selenium — chậm, có thể bị Pinterest chặn
    urls = pinterest_scraper.collect_image_urls(kw, 40, used_urls=set())
    out = []
    for u in urls:
        k = pin_key_from_url(u)
        if k:
            out.append({'key': k, 'url': u, 'w': None, 'h': None, 'license': 'pinterest', 'landing': None})
    return out, None, not out


SOURCES = {'openverse': src_openverse, 'wikimedia': src_wikimedia, 'flickr': src_flickr, 'pexels': src_pexels,
           'pixabay': src_pixabay, 'unsplash': src_unsplash, 'europeana': src_europeana, 'picsum': src_picsum,
           'pinterest': src_pinterest}
PREFIX = {'openverse': 'ov', 'wikimedia': 'wm', 'flickr': 'fl', 'pexels': 'px', 'pixabay': 'pb', 'unsplash': 'us',
          'europeana': 'eu', 'picsum': 'ps', 'pinterest': 'pin'}
MAX_PAGE = {'openverse': 12, 'wikimedia': 40, 'flickr': 1, 'pexels': 60, 'pixabay': 3, 'unsplash': 50,
            'europeana': 10, 'picsum': 12, 'pinterest': 1}
# Làn (bộ lọc chia tập kết quả) theo nguồn; '' = không lọc
LANES = {'openverse': [''] + ['%s-%s' % (a, s) for a in ('tall', 'square', 'wide') for s in ('large', 'medium', 'small')]}
# Nguồn dạng feed (không có trang): gọi lại tổ hợp sau N giây để lấy ảnh mới
REFRESH = {'flickr': 900}
# Nguồn KHÔNG theo từ khoá: chỉ 1 tổ hợp duy nhất
KEYWORDLESS = {'picsum'}

# ─── Mở rộng từ khoá tiếng Việt: bản gốc + bỏ dấu + dịch tiếng Anh ───────────
# Đo Openverse: "Hà nội xịn" 2 ảnh → "ha noi" 240; "Gái quê xinh" 2 → "vietnam countryside girl" 34;
# "gái thành phố" 0 → "city girl vietnam" 240.
VN_EN = [  # cụm dài trước
    ('hồ chí minh', 'ho chi minh city'), ('sài gòn', 'saigon'), ('hà nội', 'hanoi'), ('hội an', 'hoi an'),
    ('hạ long', 'ha long bay'), ('đà nẵng', 'da nang'), ('đà lạt', 'dalat'), ('nha trang', 'nha trang'),
    ('phú quốc', 'phu quoc'), ('huế', 'hue'), ('sapa', 'sapa'), ('sa pa', 'sapa'), ('mộc châu', 'moc chau'),
    ('phố cổ', 'old town'), ('thành phố', 'city'), ('đường phố', 'street'), ('làng quê', 'village'),
    ('nông thôn', 'countryside'), ('phong cảnh', 'landscape'), ('chân dung', 'portrait'), ('du lịch', 'travel'),
    ('áo dài', 'ao dai'), ('cà phê', 'coffee'), ('ruộng lúa', 'rice field'), ('bãi biển', 'beach'),
    ('cô gái', 'girl'), ('con gái', 'girl'), ('phụ nữ', 'woman'), ('chàng trai', 'young man'),
    ('đàn ông', 'man'), ('em bé', 'baby'), ('gia đình', 'family'), ('hoàng hôn', 'sunset'),
    ('gái', 'girl'), ('trai', 'boy'), ('xinh', ''), ('đẹp', 'beautiful'), ('xịn', ''), ('quê', 'countryside'),
    ('biển', 'beach'), ('núi', 'mountain'), ('sông', 'river'), ('hồ', 'lake'), ('hoa', 'flower'),
    ('chợ', 'market'), ('đêm', 'night'), ('phố', 'street'), ('mèo', 'cat'), ('chó', 'dog'),
]
VN_PLACES = ('hanoi', 'saigon', 'hoi an', 'ha long', 'da nang', 'dalat', 'nha trang', 'hue', 'sapa',
             'phu quoc', 'moc chau', 'ho chi minh')
VN_MARK = re.compile('[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]', re.I)


def strip_vn(s):
    import unicodedata
    s = unicodedata.normalize('NFD', s.lower()).replace('đ', 'd')
    return re.sub(r'\s+', ' ', ''.join(c for c in s if unicodedata.category(c) != 'Mn')).strip()


def translate_vn(kw):
    s = ' ' + re.sub(r'\s+', ' ', kw.lower().strip()) + ' '
    for vi, en in VN_EN:
        s = re.sub(r'(?<=\s)' + re.escape(vi) + r'(?=\s)', en, s)
    words = [w for w in s.split() if not VN_MARK.search(w)]   # bỏ từ chưa dịch được
    out = ' '.join(dict.fromkeys(words))
    if out and not any(p in out for p in VN_PLACES) and 'vietnam' not in out:
        out += ' vietnam'
    return out


def expand_keywords(kws):
    """Từ khoá gốc + bỏ dấu + bản dịch (chỉ với từ khoá có dấu tiếng Việt)."""
    out = []
    for k in kws:
        out.append(k)
        if VN_MARK.search(k):
            out.append(strip_vn(k))
            t = translate_vn(k)
            if t:
                out.append(t)
    seen, res = set(), []
    for k in out:
        if k and k.lower() not in seen:
            seen.add(k.lower())
            res.append(k)
    return res


class RateLimited(Exception):
    pass


class NoKey(Exception):
    pass


class Transient(Exception):
    def __init__(self, msg, rate=False):
        super().__init__(msg)
        self.rate = rate


# ─── Tải + kiểm 1 ảnh ────────────────────────────────────────────────────────
class Fetcher:
    def __init__(self, a, keys):
        self.a = a
        self.keys = keys
        self.out = a.output
        self.db = SeenDB(a.state_dir, a.threshold)
        self.cursor = Cursor(a.state_dir)
        self.sess = requests.Session()
        self.sess.headers['User-Agent'] = UA
        self.saved = 0
        self.stats = {'dup_key': 0, 'dup_sha1': 0, 'dup_md5': 0, 'dup_dhash': 0, 'small': 0, 'bad': 0,
                      'per_source': {}}
        self.lock = threading.Lock()
        self.stop = threading.Event()
        self.sem = {'wikimedia': threading.Semaphore(2)}   # chính sách Wikimedia: ít luồng song song
        self.nolimit = threading.Semaphore(10 ** 6)
        self.throttled = set()

    def progress(self, extra=None):
        d = {'downloaded': self.saved, 'total': self.a.count}
        if extra:
            d.update(extra)
        sys.stdout.write(json.dumps(d, ensure_ascii=False) + '\n')
        sys.stdout.flush()

    def bump(self, k):
        with self.lock:
            self.stats[k] += 1

    def handle(self, cand, source):
        if self.stop.is_set():
            return
        key = cand['key']
        if key in self.db.keys:
            self.bump('dup_key')
            return
        w, h = cand.get('w'), cand.get('h')
        if w and h and min(w, h) < self.a.min_side:
            self.bump('small')
            return
        try:
            with self.sem.get(source, self.nolimit):
                r = self.sess.get(cand['url'], timeout=30, stream=True)
                if r.status_code == 429 or r.status_code >= 500:
                    raise Transient('HTTP %d' % r.status_code, r.status_code == 429)
                r.raise_for_status()
                data = r.raw.read(15 * 1024 * 1024 + 1, decode_content=True)
            if len(data) > 15 * 1024 * 1024 or len(data) < 10240:
                raise ValueError('kích thước %d' % len(data))
            im = open_image(data)
        except (Transient, requests.Timeout, requests.ConnectionError) as e:
            # Lỗi TẠM THỜI → KHÔNG ghi key vào lịch sử (lần sau còn thử lại); 429 → nghỉ nguồn
            log.info('tạm bỏ %s: %s', cand['url'][:120], e)
            self.bump('bad')
            if getattr(e, 'rate', False):
                self.throttled.add(source)
            return
        except Exception as e:
            log.info('skip %s: %s', cand['url'][:120], e)
            self.bump('bad')
            with FileLock(self.db.lock_path):
                self.db.refresh()
                self.db.append(key, source=source)      # nhớ key hỏng → lần sau khỏi tải lại
            return
        if min(im.size) < self.a.min_side:
            self.bump('small')
            with FileLock(self.db.lock_path):
                self.db.refresh()
                self.db.append(key, source=source)
            return
        sha1 = hashlib.sha1(data).hexdigest()
        md5 = hashlib.md5(data).hexdigest()
        dh = dhash_of(im)
        dh_flip = dhash_of(ImageOps.mirror(im))
        if im.format != 'JPEG':   # đồng nhất JPEG cho phone
            buf = io.BytesIO()
            im.convert('RGB').save(buf, 'JPEG', quality=92)
            body = buf.getvalue()
        else:
            body = data
        with FileLock(self.db.lock_path):
            self.db.refresh()   # thấy cả ảnh do job song song vừa lưu
            why = self.db.is_dup(key, sha1, md5, (dh, dh_flip))
            if why:
                self.db.append(key, sha1, None, source)
                self.bump('dup_' + why)
                return
            with self.lock:
                if self.saved >= self.a.count:
                    self.stop.set()
                    return
                self.saved += 1
                ps = self.stats['per_source']
                ps[source] = ps.get(source, 0) + 1
            fname = '%s_%d_%s.jpg' % (PREFIX[source], int(time.time() * 1000),
                                      ''.join(random.choices(string.ascii_lowercase + string.digits, k=6)))
            tmp = os.path.join(self.out, '.' + fname + '.part')
            with open(tmp, 'wb') as f:
                f.write(body)
            os.replace(tmp, os.path.join(self.out, fname))   # phone chỉ thấy file đã ghi xong
            self.db.append(key, sha1, dh, source, fname, cand.get('license'), cand.get('landing'))
        self.progress({'source': source})
        if self.saved >= self.a.count:
            self.stop.set()

    def run(self, keywords, sources):
        # Tổ hợp = (nguồn, từ khoá đã mở rộng, làn). Nguồn không theo từ khoá → 1 tổ hợp.
        combos = []
        for s in sources:
            for k in (['*'] if s in KEYWORDLESS else keywords):
                for ln in LANES.get(s, ['']):
                    combos.append((s, k, ln))
        log.info('%d tổ hợp nguồn × từ khoá × làn', len(combos))
        dead = set()
        cool = {}
        deadline = time.time() + self.a.max_seconds
        self.progress()
        with ThreadPoolExecutor(max_workers=self.a.workers) as pool:
            while not self.stop.is_set() and time.time() < deadline:
                live = [c for c in combos if c not in dead and cool.get(c[0], 0) < time.time()]
                if not live:
                    break
                # Cân bằng nguồn: ưu tiên nguồn đang có ÍT ảnh nhất trong job này; từ khoá + làn random
                ps = self.stats['per_source']
                srcs = list({c[0] for c in live})
                random.shuffle(srcs)
                src = min(srcs, key=lambda s: ps.get(s, 0))
                _, kw, lane = combo = random.choice([c for c in live if c[0] == src])
                n_src = max(1, len(srcs))
                per_round = max(3, min(self.a.per_round, math.ceil(self.a.count / (2 * n_src))))
                ck = src + '|' + kw.lower() + ('|' + lane if lane else '')
                st = self.cursor.get(ck)
                if src in REFRESH and st.get('next_at', 0) > time.time() and not st.get('backlog'):
                    dead.add(combo)   # feed vừa lấy, chưa tới lúc làm mới
                    continue
                # Hàng chờ: ảnh còn thừa của trang đã lấy → dùng trước khi gọi trang mới (không phí trang)
                backlog = [c for c in st.get('backlog', []) if c['key'] not in self.db.keys]
                if backlog:
                    take, rest = backlog[:per_round], backlog[per_round:]
                    self.cursor.update(ck, lambda s, rest=rest: dict(s, backlog=rest))
                    log.info('%s "%s" hàng chờ: lấy %d, còn %d', src, kw, len(take), len(rest))
                    list(pool.map(lambda c: self.handle(c, src), take))
                    if src in self.throttled:
                        self.throttled.discard(src)
                        cool[src] = time.time() + 600
                    continue
                if st.get('exhausted'):
                    dead.add(combo)
                    continue
                page = 1 if src in REFRESH else pick_page(st, MAX_PAGE[src])
                if page is None:
                    self.cursor.update(ck, lambda s: dict(s, exhausted=True))
                    dead.add(combo)
                    continue
                try:
                    cands, pages, exhausted = SOURCES[src](self.sess, kw, page, self.keys, lane)
                except NoKey:
                    log.info('%s: chưa có API key → bỏ', src)
                    dead.update(c for c in combos if c[0] == src)
                    continue
                except RateLimited:
                    log.info('%s: bị giới hạn tốc độ → nghỉ 1 giờ', src)
                    cool[src] = time.time() + 3600
                    continue
                except Exception as e:
                    log.error('%s "%s" trang %d lỗi: %s', src, kw, page, e)
                    cool[src] = time.time() + 60
                    continue

                fresh = [c for c in cands if c['key'] not in self.db.keys]
                random.shuffle(fresh)
                take, rest = fresh[:per_round], fresh[per_round:][:300]

                def upd(s, page=page, pages=pages, exhausted=exhausted, rest=rest):
                    old = [c for c in (s.get('backlog') or []) if c['key'] not in self.db.keys]
                    if src in REFRESH:   # feed: không đánh dấu trang, hẹn lần làm mới
                        return dict(s, backlog=(old + rest)[:300], next_at=time.time() + REFRESH[src])
                    done = sorted(set(s.get('done', [])) | {page})
                    s = dict(s, done=done, backlog=(old + rest)[:300])
                    if pages:
                        s['pages'] = pages
                    if exhausted or (s.get('pages') and len(done) >= min(s['pages'], MAX_PAGE[src])):
                        s['exhausted'] = True
                    return s
                st = self.cursor.update(ck, upd)
                if (st.get('exhausted') or src in REFRESH) and not st.get('backlog'):
                    dead.add(combo)
                log.info('%s "%s"%s trang %d: %d ứng viên, %d mới, để dành %d', src, kw,
                         ' [' + lane + ']' if lane else '', page, len(cands), len(fresh), len(rest))
                list(pool.map(lambda c: self.handle(c, src), take))
                if src in self.throttled:   # máy chủ ảnh báo 429 → nghỉ nguồn này 10 phút
                    self.throttled.discard(src)
                    cool[src] = time.time() + 600
                    log.info('%s: máy chủ ảnh báo 429 → nghỉ 10 phút', src)
                time.sleep(0.3)   # lịch sự với API
        self.progress({'done': True, 'stats': self.stats, 'seen': len(self.db.keys)})
        log.info('=== Xong: %d/%d ảnh, %s', self.saved, self.a.count, json.dumps(self.stats))


# ─── Lập chỉ mục kho có sẵn (ảnh chưa có dHash) + tách ảnh gần-trùng ─────────
def reindex(a):
    db = SeenDB(a.state_dir, a.threshold)
    dirs = [a.output, os.path.join(a.output, '_used')]
    indexed = set()
    if os.path.exists(db.path):
        with open(db.path, encoding='utf-8', errors='ignore') as fh:
            for l in fh:
                p = l.split('\t')
                if len(p) > 5 and p[5] != '-':
                    indexed.add(p[5])
    dupdir = os.path.join(a.output, '_dupes')
    n = moved = 0
    for d in dirs:
        if not os.path.isdir(d):
            continue
        for f in sorted(os.listdir(d)):
            if not f.lower().endswith(IMG_EXT) or f in indexed:
                continue
            p = os.path.join(d, f)
            try:
                data = open(p, 'rb').read()
                im = open_image(data)
                sha1, dh = hashlib.sha1(data).hexdigest(), dhash_of(im)
                dhf = dhash_of(ImageOps.mirror(im))
            except Exception as e:
                log.info('reindex bỏ %s: %s', f, e)
                continue
            with FileLock(db.lock_path):
                db.refresh()
                why = db.is_dup(None, sha1, None, (dh, dhf))
                if why and d == a.output:   # chỉ dọn kho CHƯA dùng; _used giữ nguyên làm lịch sử
                    os.makedirs(dupdir, exist_ok=True)
                    os.replace(p, os.path.join(dupdir, f))
                    moved += 1
                    db.append('file:' + f, sha1, None, 'pool', f)
                else:
                    db.append('file:' + f, sha1, dh, 'pool', f)
            n += 1
            if n % 500 == 0:
                sys.stdout.write(json.dumps({'reindexed': n, 'moved_dupes': moved}) + '\n')
                sys.stdout.flush()
    sys.stdout.write(json.dumps({'reindexed': n, 'moved_dupes': moved, 'done': True}) + '\n')
    log.info('reindex: %d ảnh, %d ảnh gần-trùng chuyển sang _dupes', n, moved)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--keywords', default='[]', help='JSON list từ khoá')
    ap.add_argument('--keyword', default='', help='1 từ khoá (tương thích cũ)')
    ap.add_argument('--count', type=int, default=20)
    ap.add_argument('--output', required=True)
    ap.add_argument('--state-dir', default='')
    ap.add_argument('--sources', default=','.join(DEFAULT_SOURCES))
    ap.add_argument('--config', default=os.path.join(HERE, 'pinterest-config.json'))
    ap.add_argument('--threshold', type=int, default=7)
    ap.add_argument('--min-side', type=int, default=400)
    ap.add_argument('--per-round', type=int, default=15)
    ap.add_argument('--workers', type=int, default=8)
    ap.add_argument('--max-seconds', type=int, default=900)
    ap.add_argument('--reindex', action='store_true')
    a = ap.parse_args()
    a.threshold = max(0, min(a.threshold, 7))
    os.makedirs(a.output, exist_ok=True)
    a.state_dir = a.state_dir or os.path.dirname(os.path.abspath(a.output))
    if a.reindex:
        return reindex(a)
    try:
        kws = [k.strip() for k in json.loads(a.keywords) if str(k).strip()]
    except Exception:
        kws = []
    if a.keyword.strip():
        kws.append(a.keyword.strip())
    kws = expand_keywords(list(dict.fromkeys(kws)))
    if not kws:
        sys.stdout.write(json.dumps({'downloaded': 0, 'total': a.count, 'error': 'Thiếu từ khoá'}) + '\n')
        return
    try:
        keys = (json.load(open(a.config, encoding='utf-8')).get('api_keys') or {})
    except Exception:
        keys = {}
    sources = [s for s in a.sources.split(',') if s in SOURCES] or DEFAULT_SOURCES
    try:
        reindex(a)   # ảnh thêm tay / ảnh cũ chưa có dHash → lập chỉ mục trước (tăng dần, nhanh)
    except Exception as e:
        log.error('reindex lỗi: %s', e)
    log.info('=== Bắt đầu: %d ảnh, nguồn=%s, từ khoá=%s', a.count, sources, kws)
    Fetcher(a, keys).run(kws, sources)


if __name__ == '__main__':
    main()
