"""Read-only energy totals from recorded, completed minutes of the local day."""
from contextlib import closing
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
from itertools import groupby
import sqlite3

from . import sources, localdb, plant

FIELDS = ('pv', 'house', 'imp', 'exp')


def total(xs):
    xs = list(xs)
    return sum(xs) if xs and all(plant.number(x) for x in xs) else None


def positive(x):
    return x if plant.number(x) and x >= 0 else None


def signed(x, flip=False):
    return (-x if flip else x) if plant.number(x) else None


def battery_ac(b, vals):
    if b.get('power'):
        p = signed(vals.get(b['power']), b.get('flip'))
    else:
        d, c = vals.get(b.get('discharge')), vals.get(b.get('charge'))
        p = d-c if plant.number(d) and plant.number(c) else None
    if p is None: return None
    if b.get('coupling') == 'AC': return p
    eff = b.get('eff', 95)/100
    return (p*eff if p > 0 else p/eff) if eff > 0 else None


def minute_flow(a, vals, old_devices=None):
    """Same measurement boundaries as dashboard flow; never estimate historical
    mixed AC from raw AC alone. Missing measurements stay missing."""
    get = vals.get
    if localdb.grid_keys(a) == ('grid',):
        x = signed(get(a.get('grid')), a.get('grid_flip'))
        imp, exp = (max(0., x), max(0., -x)) if x is not None else (None, None)
    else:
        imp = positive(signed(get(a.get('import')), a.get('import_flip')))
        exp = positive(signed(get(a.get('export')), a.get('export_flip')))
    hybrid_ac = signed(get(a.get('ac')), a.get('ac_flip'))
    if 'sources' in a:
        gen = []
        for s in sources.included(a):
            ids = [s.get('estimate_id')] if sources.mixed(s) else s['meters']
            p = total(positive(get(k)) for k in ids)
            gen.append((p*sources.factor(s) if p is not None else None, s.get('hybrid')))
        pv = total(x for x, _ in gen)
        direct = [x for x, hybrid in gen if not hybrid]
        direct = total(direct) if direct else 0.
    else:
        inv = old_devices if old_devices is not None else plant.active(a)[1] if 'planes' in a and 'inverters' in a else []
        extra = [i.get('sensor') for i in inv if i.get('canopy')]
        normal = [i.get('sensor') for i in inv if not i.get('canopy')]
        ids = normal if a.get('per_device') else a.get('pv', [])
        hybrid_only = not normal and bool(extra)
        if hybrid_only: ids = extra
        base = total(get(k) for k in ids)
        base = max(0., base) if base is not None else None
        pv = total([base, total(positive(get(k)) if k and k not in ids else None for k in extra)]) if extra and not hybrid_only else base
        direct = 0. if hybrid_only else base
    if a.get('house'):
        house = positive(get(a['house']))
    else:
        outside = [battery_ac(b, vals) for b in a.get('batteries', [])
                   if b.get('active', True) and (not a.get('ac') or not b.get('included'))]
        balance = total([direct if a.get('ac') else pv, hybrid_ac if a.get('ac') else 0.,
                         imp-exp if imp is not None and exp is not None else None,
                         total(outside) if outside else 0.])
        house = max(0., balance) if balance is not None and balance >= -.05 else None
    return dict(pv=pv, house=house, imp=imp, exp=exp)


def day_totals(path, now, zone, a):
    """Only integrate recorded minutes; never extrapolate gaps or read the current minute."""
    local = datetime.fromtimestamp(now, ZoneInfo(zone))
    start = int(local.replace(hour=0, minute=0, second=0, microsecond=0).timestamp() // 60)
    end = int(now // 60)
    expected = max(0, end-start)
    sums = dict.fromkeys(FIELDS, 0.)
    counts = dict.fromkeys(FIELDS, 0)
    ids = localdb.sensors(a)
    old_devices = plant.active(a)[1] if 'sources' not in a and 'planes' in a and 'inverters' in a else []
    if ids and expected and Path(path).is_file():
        with closing(sqlite3.connect(Path(path).resolve().as_uri()+'?mode=ro', uri=True, timeout=5)) as db:
            rows = db.execute('SELECT minute,sensor,kw FROM power WHERE minute>=? AND minute<? ORDER BY minute,sensor', (start,end))
            for _, group in groupby(rows, key=lambda r:r[0]):
                vals = {k:v for _, k,v in group if k in ids and plant.number(v)}
                for k,v in minute_flow(a, vals, old_devices).items():
                    if plant.number(v) and v >= 0:
                        sums[k] += v/60
                        counts[k] += 1
    return dict(day=local.date().isoformat(), start=start*60, until=end*60, expected=expected,
                totals={k:dict(kwh=round(sums[k],6) if counts[k] else None, minutes=counts[k]) for k in FIELDS})
