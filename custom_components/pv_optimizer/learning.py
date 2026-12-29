"""Quarter-hour observations and causal, robust solar-neighbour estimates."""
from .plant import active, number, solar, manual, key, sun, ZoneInfo, datetime, median
import time
from . import sources as src
from .conditions import bands,calibration,intermittent
from statistics import mean
from math import exp

def records(raw,quarter=False):
    a=raw.get('minutely_15' if quarter else 'hourly',{})
    dt=900 if quarter else 3600
    out={}
    for i,t in enumerate(a.get('time',[])):
        if not i or t-a['time'][i-1]!=dt:continue
        try:
            r=a['global_tilted_irradiance'][i]
            temp,wind=[(a[k][i]+a[k][i-1])/2 for k in ('temperature_2m','wind_speed_10m')]
            if 0<=r<=1800 and -80<=temp<=65 and 0<=wind<=100:
                out[t-dt]=(r,temp,wind)
        except (IndexError,KeyError,TypeError):pass
    return out

def evaluate(a,ps,inv,profile,t,maps,dt,zone):
    mid=t+dt/2
    az,el=sun(mid,profile['latitude'],profile['longitude'])
    d=datetime.fromtimestamp(mid,zone)
    raw={}; adjusted={}; dc={}
    for k,p in ps.items():
        row=maps[key(p)].get(t)
        if not row:return None
        raw[k]=solar(p,*row,a.get('loss',14))
        factor=manual(p,d,az,el)
        adjusted[k]=solar(p,*row,p.get('loss',a.get('loss',14)) if p.get('correct',True) else a.get('loss',14))*factor
        dc[k]=row[0]/1000*factor*max(.7,min(1.2,1-.0038*(row[1]+row[0]/(25+6.84*row[2])-25)))
    def totals(y):
        return {i['id']:min(i['limit'],sum(v*y[k] for k,v in i['parts'].items())) for i in inv}
    calc=totals(adjusted)
    refs={**calc,'@':min(sum(calc.values()),a.get('ac_limit') or 1e9)}
    clipped=set()
    for i in inv:
        if calc[i['id']]>=.98*i['limit']:clipped.update([i['id'],'@',*i['parts']])
    for k,p in ps.items():
        refs[k]=(dc if p.get('side')=='DC' else adjusted)[k]*sum(i['parts'].get(k,0) for i in inv)
    if a.get('ac_limit') and refs['@']>=a['ac_limit']*.98:clipped.update(refs)
    for k,s in src.models(a).items():
        ids=src.links(s)
        refs[k]=sum(calc.get(i,0) for i in ids)
        if clipped.intersection(ids) or not set(ids)<=set(calc):clipped.add(k)
    return raw,adjusted,refs,clipped,round(az),round(el)

def meters(a,ps,inv):
    ids={k:[p.get('sensor')] for k,p in ps.items()}
    ids.update({i['id']:[i.get('sensor')] for i in inv})
    ids['@']=[i.get('sensor') for i in inv if not i.get('canopy')] if a.get('per_device') else list(a.get('pv',[]))
    ids['@'].extend(i.get('sensor') for i in inv if i.get('canopy'))
    if 'sources' in a:
        ids['@']=src.ids(a)
        ids.update({k:src.output_ids(s) for k,s in src.models(a).items()})
        raw=src.raw_mixed(a)
        ids={k:v for k,v in ids.items() if not raw.intersection(v)}
    return {k:v for k,v in ids.items() if v and all(v)}

def measured(a,k,values):
    if k=='@' and 'sources' in a:
        return sum(values[m]*f for m,f in src.weights(a).items())
    return sum(values.values())*(src.factor(src.models(a)[k]) if k in src.models(a) else 1)

def sample(a,state):
    ps,inv=active(a)
    def read(id):
        s=state(id)
        if not s:return None
        reported=getattr(s,'last_reported',None) or getattr(s,'last_updated',None)
        if reported and time.time()-reported.timestamp()>900:return None
        try:v=float(s.state)
        except (ValueError,TypeError):return None
        unit=(s.attributes.get('unit_of_measurement') or '').strip().lower()
        return v/(1000 if unit=='w' else 1) if number(v) and unit in ('w','kw') else None
    if a.get('block') and read(a['block'])!=0:return {}
    out={}
    groups=meters(a,ps,inv)
    raw={id:read(id) for ids in groups.values() for id in ids if not id.startswith(src.ESTIMATE_PREFIX)}
    for s in src.enabled(a):
        if src.mixed(s):
            for id in src.inputs(a,s):raw[id]=read(id)
    raw.update(src.calculate_estimates(a,raw,state,time.time()))
    for k,ids in groups.items():
        values=[raw.get(id) for id in ids]
        if all(number(x) and x>=0 for x in values):out[k]=round(measured(a,k,dict(zip(ids,values))),5)
    return out

def train(a,d,t,values,dt=900,cache=None):
    ps,inv=active(a); rejected=d.setdefault('reject',{})
    def skip(reason):
        rejected[reason]=rejected.get(reason,0)+1
    if any(e['confirmed'] and e['start']<t+dt and e['end']+60>t for e in d.get('grid_cycles',[])):
        return skip('Speicher-Netzladung')
    if not values:return skip('Sperre / fehlender Messwert')
    maps=cache or {}
    for k,r in ([] if cache else d["rows"].items()):
        maps[k]=records(r,dt==900)
        if t not in maps[k]:
            maps[k]={t:records(r).get(t//3600*3600)}
    if any(key(p) not in maps for p in ps.values()):return skip('Geometrie')
    result=evaluate(a,ps,inv,d['profile'],t,maps,dt,ZoneInfo(a['zone']))
    if not result:return skip('Wetterlücke')
    _,_,refs,clip,az,el=result
    if el<5:return skip('Sonnenhöhe')
    if any(e.get('loss',0)>0 and e['start']<t+dt and e['end']>t for e in d.get('snow_events',[])):return skip('Schnee')
    h=next(iter(d['rows'].values()))['hourly']
    try:
        index=h['time'].index(t//3600*3600+3600)
        if h['cloud_cover'][index]>60 or (h.get('snow_depth',[0]*len(h['time']))[index] or 0)>.005:return skip('Wolken / Schnee')
    except (ValueError,TypeError,IndexError):return skip('Wetterqualität')
    # Compare only independent meters on the same measurement level.
    for group in (inv,list(ps.values())):
        seen=set()
        ratios={}
        for obj in group:
            k=obj['id']
            sensor=obj.get('sensor')
            if not sensor or sensor in seen or k in clip or refs[k]<.1 or not values.get(k):continue
            seen.add(sensor)
            ratios[k]=values[k]/refs[k]
        if len(ratios)<3:continue
        middle=median(ratios.values())
        if sum(v<.72 for v in ratios.values())>=len(ratios)*.75:
            return skip('Common drop')
        if .8<=middle<=1.2:
            for k,v in ratios.items():
                if v<middle*.7:
                    record=d.setdefault('shade',{}).setdefault(k,dict(count=0))
                    record.update(count=record['count']+1,last=t,relative=round(v/middle,3))
    for k,obj in {**ps,**{i['id']:i for i in inv},**src.models(a),'@':a}.items():
        if not obj.get('learn') or obj.get('freeze'):continue
        ref=refs[k]
        if k in clip:skip('AC-Limit');continue
        if ref<.04 or not values.get(k):skip('Kleinleistung / Ausfall');continue
        ratio=values[k]/ref
        if not .1<=ratio<=1.55:skip('Ausreißer');continue
        rows=d.setdefault('models',{}).setdefault(k,[])
        if rows and rows[-1][0]>=t:continue
        rows.append([t,az,el,round(ratio,4),round(ref,4)])


def index_model(rows):
    buckets={}
    for r in rows:buckets.setdefault((r[0]//3600)%24,[]).append(r)
    return buckets

def estimate(idx,t,az,el,a,now):
    if el<=0:return 1,0,0
    candidates=[]
    for h in range(-1,2):
        for ts,x,y,r,_ in idx.get((t//3600+h)%24,()):
            age=(now-ts)/86400
            if age<=0:continue
            season=min(age,abs(((t-ts)/86400+182.625)%365.25-182.625))
            if age>a.get('days',42) and season>30:continue
            dx=abs((x-az+180)%360-180)
            if dx>18 or abs(y-el)>12:continue
            candidates.append((r,exp(-dx/6-abs(y-el)/6-season/25-abs(h))*(1 if age<90 else .35/(1+age/730)),ts//86400))
    if not candidates:return 1,0,0
    center=median(v for v,_,_ in candidates)
    tol=max(.12,3*median(abs(v-center) for v,_,_ in candidates))
    clean=[r for r in candidates if abs(r[0]-center)<=tol]
    n=len({r[2] for r in clean})
    if n<a.get('minimum',5):return 1,n,0
    w=sum(r[1] for r in clean)
    gain=sum(v*q for v,q,_ in clean)/w
    return round(max(.15,min(1.25,gain)),3),n,round(min(1,n/20)*max(0,1-tol/2),2)

def softened(estimate_row):
    gain,n,confidence=estimate_row
    return round(1+(gain-1)*confidence,4),n,confidence

def forecast(a,d,now):
    ps,inv=active(a)
    if not ps or any(key(p) not in d['rows'] for p in ps.values()):return {}
    zone=ZoneInfo(a['zone'])
    groups={**ps,**{i['id']:i for i in inv},**src.models(a),'@':a}
    models={k:index_model(rows) for k,rows in d.get('models',{}).items() if groups.get(k,{}).get('learn')}
    refs={k:(rows[-1][0]+1 if groups[k].get('freeze') and rows else now) for k,rows in d.get('models',{}).items() if k in models}
    owners={i:k for k,s in src.models(a).items() for i in src.links(s)}
    out={}
    from .timeline import snow_map
    snow=snow_map(d,a,ps,now)
    weather=bands(d)
    calibration_rows=calibration(d)
    for dt in (3600,900):
        maps={k:records(r,dt==900) for k,r in d['rows'].items()}
        times=sorted(set.intersection(*(set(maps[key(p)]) for p in ps.values())))
        for t in times:
            if dt==900 and (t<now-86400 or t>now+2*86400):continue
            raw,y,_,_,az,el=evaluate(a,ps,inv,d['profile'],t,maps,dt,zone)
            estimates={k:softened(estimate(idx,t,az,el,a,refs[k])) for k,idx in models.items()}
            selected={k:r[0] for k,r in estimates.items() if r[2]}
            # Prefer the finest observable level; never stack residuals across levels.
            parts={}
            for i in inv:
                own=any(k in selected for k in i['parts'])
                fallback=1 if own else selected.get(i['id'],selected.get(owners.get(i['id']),selected.get('@',1) if len(selected)==1 else 1))
                parts[i['id']]={k:round(y[k]*selected.get(k,fallback),6) for k in i['parts']}
            band=weather.get(t//3600*3600)
            factor=calibration_rows[band]['factor'] if band is not None and a.get('cloud_adjust') else 1
            base=min(a.get('ac_limit') or 1e9,sum(min(i['limit'],sum(v*parts[i['id']][k] for k,v in i['parts'].items())) for i in inv))
            if factor!=1:
                parts={i:{k:v*factor for k,v in group.items()} for i,group in parts.items()}
            losses=snow.get(t//3600*3600,{})
            if any(losses.values()):
                parts={i:{k:v*(1-losses.get(k,0)/100) for k,v in group.items()} for i,group in parts.items()}
                band=None
            out[str(t)+'/'+str(dt)]=[raw,y,parts,estimates,[band,base,factor,losses]]
    return out

def patterns(rows,a):
    """Summarise repeated dips, without inferring the physical cause."""
    bins={}
    for t,az,el,r,_ in rows:
        k=(int(az//15)*15,int(el//10)*10)
        bins.setdefault(k,{}).setdefault(t//86400,[]).append(r)
    result=[]
    for (az,el),days in bins.items():
        daily=[median(v) for v in days.values()]
        if len(days)>=a.get("minimum",5) and median(daily)<.85:
            result.append(dict(az=az,height=el,days=len(days),factor=round(median(daily),3)))
    return sorted(result,key=lambda r:r["factor"])[:12]

def report(d,a):
    result={}
    for k,rows in d.get('models',{}).items():
        if not rows:continue
        cut=rows[-1][0]//86400*86400-2*86400
        idx=index_model([r for r in rows if r[0]<cut])
        pairs=[]
        for t,x,y,r,b in rows:
            if t<cut:continue
            f,n,q=softened(estimate(idx,t,x,y,a,cut))
            if q:pairs.append([abs(b*(r-1)),abs(b*(r-f))])
        result[k]=dict(patterns=patterns(rows,a),count=len(rows),days=len({r[0]//86400 for r in rows}),holdout=len(pairs),
                       mae=[round(mean(z),4) for z in zip(*pairs)],recent=rows[-24:])
    return result

def backfill(a,d,stats,now):
    ps,inv=active(a)
    refs=meters(a,ps,inv)
    bytime={}
    for id,rows in stats.items():
        for r in rows:
            start=r['start']
            t=int(datetime.fromisoformat(start).timestamp()) if isinstance(start,str) else int(start/1000 if start>1e11 else start)
            if number(r.get('mean')) and now-43*86400<=t<now-3600:
                bytime.setdefault(t,{})[id]=r['mean']
    maps={k:records(r) for k,r in d['history'].items()}
    targets={k:o for k,o in {**ps,**{i['id']:i for i in inv},**src.models(a),'@':a}.items() if o.get('learn') and not o.get('freeze')}
    tmp=dict(grid_cycles=d.get('grid_cycles',[]),profile=d['profile'],rows=d['history'],models={},reject={})
    silent=intermittent(a)
    for t,values in sorted(bytime.items()):
        if a.get('block') and values.get(a['block'])!=0:continue
        obs={k:measured(a,k,{i:values[i] for i in ids}) for k,ids in refs.items() if k in targets and t>=d.get('since',{}).get(k,0) and all(i in values and (i not in silent or values[i]>0) for i in ids)}
        if obs:train(a,tmp,t,obs,3600,maps)
    for key,count in tmp['reject'].items():
        d.setdefault('seed_reject',{})[key]=count
    for key,row in tmp.get('shade',{}).items():
        d.setdefault('shade',{}).setdefault(key,row)
    return tmp['models']
