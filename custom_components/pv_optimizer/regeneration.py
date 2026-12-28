"""Observational grid charging detector. Never control a battery or change raw data."""
from . import sources, localdb, timeline, conditions
from .plant import active

def observe(d, values, get, now):
    a = d['plant']
    events = d.setdefault('grid_cycles', [])
    if not a.get('batteries') and not events:return False
    levels = timeline.levels(a, get)
    signed = localdb.grid_keys(a) == ('grid',)
    def read(obj, key, flip=False):
        x = values.get(obj.get(key))
        return -x if flip and x is not None else x
    grid = read(a, 'grid' if signed else 'import', a.get('grid_flip' if signed else 'import_flip'))
    if not signed:
        export = read(a, 'export', a.get('export_flip'))
        grid = grid-export if grid is not None and export is not None and min(grid,export)>=0 else None
    weights = sources.weights(a) if 'sources' in a else {k:1 for k in a.get('pv',[])}
    if 'sources' not in a and a.get('planes') and a.get('inverters'):
        if a.get('per_device'): weights = {}
        weights.update({i.get('sensor'):1 for i in active(a)[1]
                        if i.get('active',True) and (a.get('per_device') or i.get('canopy'))})
    pv = sum(values[k]*f for k,f in weights.items()) if weights and all(k in values and values[k]>=0 for k in weights) else None
    # A configured sleeping inverter may stop publishing entirely at night.
    # This inference applies to classification only, never to the data store.
    if pv is None and weights and d.get('profile') and conditions.conditions(d,now)['mode']=='night':
        quiet=conditions.intermittent(a)
        if all(k in values or k in quiet for k in weights):
            pv=sum(max(0,values.get(k,0))*f for k,f in weights.items())
    changed = False
    for e in events:
        if not e['done'] and (now-e['end']>2700 or now-e['start']>43200):
            e['done']=True
            changed=True
    for b in a.get('batteries',[]):
        if not b.get('active',True):continue
        soc = levels.get(b.get('soc'))
        if soc is None:continue
        key = b.get('id') or b['soc']
        e = next((r for r in reversed(events) if r['id']==key and not r['done']),None)
        if b.get('power'):
            p = read(b,'power',b.get('flip'))
            charge = None if p is None else -p
        else:
            c,x=read(b,'charge'),read(b,'discharge')
            charge = c-x if None not in (c,x) else None
        if charge is None:continue
        if e and (charge < -.1 or soc < e['peak']-2):
            e['done']=True
            changed=True
            e=None
        if grid is None or pv is None:continue
        threshold=max(.1, .45*(b.get('in_kw') or 1))
        if not e:
            if charge<threshold or grid<.65*charge or pv>.2*charge:continue
            e=dict(id=key,name=b.get('name') or key,start=now,end=now,initial=soc,
                   peak=soc,minutes=0,done=False,confirmed=False)
            events.append(e)
        if charge>.025 and grid>.025 and pv<=max(.05,.3*charge):
            if now//60!=e['end']//60 or not e['minutes']:e['minutes']+=1
            e.update(end=now,peak=max(e['peak'],soc))
            if not e['confirmed'] and e['minutes']>=4 and e['peak']-e['initial']>=2:
                e['confirmed']=True
                changed=True
    d['grid_cycles']=[e for e in events if now-e['end']<45*86400 and (e['confirmed'] or not e['done'])]
    return changed
