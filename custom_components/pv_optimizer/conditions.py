"""Sensor activity and residual forecast errors by cloud cover."""
from statistics import median
from .localdb import grid_keys
from .plant import sun, number, active

def conditions(data, now):
    cfg=data['profile']
    elevation=sun(now,cfg['latitude'],cfg['longitude'])[1]
    h=next(iter(data.get('rows',{}).values()),{}).get('hourly',{})
    ghi=None
    if 0<=now-data.get('updated',0)<21600:
        try:
            v=h['shortwave_radiation'][h['time'].index(int(now//3600+1)*3600)]
            if number(v) and 0<=v<=1600:
                ghi=v
        except (ValueError,KeyError,IndexError,TypeError):
            pass
    return dict(el=round(elevation,2),ghi=ghi,
                mode='night' if elevation<=0 else 'low' if elevation<=2 or ghi is not None and ghi<=15 else 'day')

def intermittent(a):
    if not a.get("quiet_pv"):return set()
    planes,devices=active(a)
    allowed=({m for s in a['sources'] if s.get('active',True) for m in s['meters']} if 'sources' in a else set(a.get('pv',[])))|{p.get('sensor') for p in [*planes.values(),*devices]}
    protected={a.get(k) for k in ('house',*grid_keys(a),'ac','block')}
    for b in a['batteries']:
        protected.update(b.get(k) for k in ('power','charge','discharge'))
    from .sources import raw_mixed
    return (allowed & set(a.get('quiet_pv',[])))-protected-raw_mixed(a)

def night_zeros(data,get,now):
    a=data['plant']
    ids={m for s in a.get('sources',[]) if s.get('active',True)
         and s.get('side')!='HYBRID_AC' and s.get('quiet') and s.get('quiet_unavailable') for m in s['meters']}
    if not ids or not data.get('profile') or conditions(data,now)['mode']!='night':
        return set()
    result=set()
    for key in ids & intermittent(a):
        state=get(key)
        if state is not None and state.state=='unavailable' and str(
                state.attributes.get('unit_of_measurement') or '').lower() in ('','w','kw'):
            result.add(key)
    return result

def reported(state):
    dt=getattr(state,'last_reported',None) or getattr(state,'last_updated',None)
    return dt.timestamp() if dt else None

def excluded(data,get,now):
    ids=intermittent(data['plant'])
    if not ids:return set()
    idle=conditions(data,now)['mode']!='day'
    result=set()
    for key in ids:
        s=get(key)
        if not s:continue
        stamp=reported(s)
        try:v=float(s.state)
        except (ValueError,TypeError):continue
        if idle and v==0 or stamp and now-stamp>180:
            result.add(key)
    return result

def bands(data):
    h=next(iter(data.get('rows',{}).values()),{}).get('hourly',{})
    result={}
    for i,(t,x) in enumerate(zip(h.get('time',[]),h.get('cloud_cover',[]))):
        if not number(x) or not 0<=x<=100:continue
        snow=h.get('snow_depth',[])
        if i<len(snow) and (snow[i] or 0)>.005:continue
        result[t-3600]=next(j for j,limit in enumerate((10,35,60,90,100)) if x<=limit)
    return result

from .timeline import matches

def calibration(data):
    """One vote per completed day and band, learned against pre-correction values."""
    buckets=[[] for _ in range(5)]
    a=data.get('plant') or {}
    revs=[set() for _ in buckets]
    days=a.get('cloud_days',0)
    shots=list(data.get('archive',{}).values())
    stop=a.get('cloud_reset',0)
    latest=max([x.get('at',0) for x in shots] or [0])
    for shot in shots:
        if shot.get('at',0)<max(stop,latest-days*86400 if days else 0):continue
        day=min(shot['targets'])
        actual=data.get('actual',{}).get(day,{})
        if not actual or not matches(data,shot,actual,True):continue
        item=shot['targets'][day]
        groups=[[] for _ in buckets]
        for idx,(pair,value) in enumerate(zip(item.get('conditions',[]),actual.get('hourly',[]))):
            if idx<len(item.get('hourly',[])):
                t=item['hourly'][idx][0]
                if any(e.get('loss',0)>0 and e['start']<t+3600 and e['end']>t for e in data.get('snow_events',[])):continue
            band,base=pair
            if band is not None and base>=.15 and number(value) and .35<=value/base<=2:
                groups[band].append(value/base)
        for group,bucket,revs_here in zip(groups,buckets,revs):
            if group:revs_here.add(shot['revision'])
            if group:bucket.append(median(group))
    result=[]
    for group in buckets:
        n=len(group)
        delta=max(-a.get('cloud_down',25)/100,min(a.get('cloud_up',25)/100,median(group)-1)) if n>=a.get('cloud_min',5) else 0
        result.append(dict(days=n,revisions=sorted(revs[len(result)]),factor=round(1+delta*min(1,n/15),4)))
    if a.get('cloud_freeze') and data.get('frozen_bands'):return data['frozen_bands']
    return result
