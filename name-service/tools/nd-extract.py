import gzip, pickle, sys, json, importlib
class Safe(pickle.Unpickler):
    ALLOWED = {('builtins','dict'),('builtins','set'),('builtins','list'),('builtins','tuple')}
    def find_class(self, mod, name):
        if (mod, name) in self.ALLOWED: return getattr(importlib.import_module(mod), name)
        raise pickle.UnpicklingError(f'blocked {mod}.{name}')
raw, out, TOP = sys.argv[1], sys.argv[2], 4000
res = {}
for kind in ('first', 'last'):
    with gzip.open(f'{raw}/{kind}_names.pkl.gz', 'rb') as f: d = Safe(f).load()
    per = {}
    for name, v in d.items():
        r = v.get('rank') or {}
        g = v.get('gender') or {}
        gm = g.get('M', 0); gf = g.get('F', 0)
        gen = 'M' if gm >= 0.85 else ('F' if gf >= 0.85 else '')
        sh = v.get('country') or {}
        for cc, rk in r.items():
            if rk is None: continue
            per.setdefault(cc, []).append((rk, name, gen, round(sh.get(cc, 0), 3)))
    for cc, lst in per.items():
        lst.sort()
        res.setdefault(cc, {})[kind] = [[n, g, s] for _, n, g, s in lst[:TOP]]
    del d
json.dump(res, open(out, 'w', encoding='utf-8'), ensure_ascii=False)
print(len(res), 'countries:', ' '.join(sorted(res)))
for cc in sorted(res): print(cc, len(res[cc].get('first',[])), len(res[cc].get('last',[])), end=' | ')
