"""Immutable evening forecasts and separately collected recorder observations."""
from datetime import datetime, timedelta, time
from zoneinfo import ZoneInfo
from statistics import mean
from .plant import active, number
from .learning import meters
from .sources import weights, raw_mixed, ESTIMATE_PREFIX
from .timeline import matches,weather

def hours(day,zone):
    start=datetime.combine(day,time(),zone)
    return list(range(int(start.timestamp()),int((start+timedelta(days=1)).timestamp()),3600))

def snapshot(d,result,now):
    a=d['plant']
    zone=ZoneInfo(a['zone'])
    local=datetime.fromtimestamp(now,zone)
    today=local.date()
    issue=str(today)
    book=d.setdefault('archive',{})
    if local.hour<18 or issue in book or not result or now-d['updated']>=21600:return False
    ps,inv=active(a)
    ids=meters(a,ps,inv).get('@',[])
    # Only independently metered AC branches are comparable to AC generation.
    branches={p['id']:p['sensor'] for p in ps.values() if p.get('sensor') and p.get('side','AC')=='AC'}
    branches.update({i['id']:i['sensor'] for i in inv if i.get('sensor')})
    branches={k:v for k,v in branches.items() if v not in raw_mixed(a)}
    cap=a.get('ac_limit') or 1e9
    def totals(row):
        base,manual,parts,_=row[:4]
        return [round(min(cap,sum(min(i['limit'],sum(v*(parts[i['id']][k] if y is None else y[k])
             for k,v in i['parts'].items())) for i in inv)),5) for y in (base,manual,None)]
    targets={}
    for lead in range(1,15):
        day=today+timedelta(days=lead)
        slots=hours(day,zone)
        rows=[result.get(f'{t}/3600') for t in slots]
        if not all(rows):
            if lead==1:return False
            continue
        values=[totals(row) for row in rows]
        item={'kwh':[round(sum(v),3) for v in zip(*values)]}
        item['hourly']=[[t,*v] for t,v in zip(slots,values)]
        if lead==1:
            item['weather']=[weather(d,t) for t in slots]
            item['stages']=[r[4] if len(r)>4 else [] for r in rows]
            item['conditions']=[r[4][:2] if len(r)>4 else [None,0] for r in rows]
            item['weather_factors']=[r[4][2] if len(r)>4 else 1 for r in rows]
            branch_energy={k:0 for k in branches}
            for row,(_,_,net) in zip(rows,values):
                shares={}
                for i in inv:
                    gross={k:v*row[2][i['id']][k] for k,v in i['parts'].items()}
                    total=sum(gross.values())
                    ratio=min(1,i['limit']/total) if total else 1
                    shares[i['id']]=total*ratio
                    for k,v in gross.items():shares[k]=shares.get(k,0)+v*ratio
                total=sum(shares[i['id']] for i in inv)
                for k in branch_energy:branch_energy[k]+=shares[k]*net/total if total else 0
            item['branches']={k:round(v,3) for k,v in branch_energy.items()}
            item['hourly']=[[t,*v] for t,v in zip(slots,values)]
            length=max(1,min(3,int(a.get('window',2))))
            i=max(range(len(values)-length+1),key=lambda j:sum(row[2] for row in values[j:j+length]))
            item['peak']=[slots[i],length]
            item['factors']=[{k:v[0] for k,v in row[3].items()} for row in rows]
        targets[str(day)]=item
    book[issue]=dict(at=int(now),weather=d['updated'],revision=d['revision'],meters=ids,weights=weights(a),
                      zone=a['zone'],branches=branches,targets=targets)

    return True

def timestamp(v):
    if isinstance(v,str):return int(datetime.fromisoformat(v).timestamp())
    return int(v/1000 if v>1e11 else v)

async def settle(hass,d,now,path=None):
    actual=d.setdefault('actual',{})
    for shot in reversed(list(d.get('archive',{}).values())):
        day=min(shot['targets'])
        item=shot['targets'][day]
        slots=[r[0] for r in item['hourly']]
        if day in actual or not shot['meters'] or now<slots[-1]+5400:continue
        if d.setdefault('checked',{}).get(day,0)>now-6*3600:continue
        d['checked'][day]=now
        ids=shot['meters']
        args=dict(statistic_ids=sorted(set(ids+list(shot.get('branches',{}).values()))),period='hour',types=['mean'],units={'power':'kW'},
                  start_time=datetime.fromtimestamp(slots[0],ZoneInfo('UTC')).isoformat(),
                  end_time=datetime.fromtimestamp(slots[-1]+3600,ZoneInfo('UTC')).isoformat())
        local={}
        if path:
            from .localdb import hourly
            local=await hass.async_add_executor_job(hourly,path,now,args['statistic_ids'])
        try:
            raw_ids=[k for k in args['statistic_ids'] if not k.startswith(ESTIMATE_PREFIX)]
            response=await hass.services.async_call('recorder','get_statistics',{**args,'statistic_ids':raw_ids},blocking=True,return_response=True) if raw_ids else {}
        except Exception:
            if not local:raise
            response={}
        stats=response.get('statistics',response)
        stats={k:list(stats.get(k,[]))+list(local.get(k,[])) for k in args['statistic_ids']}
        tables=[{timestamp(r['start']):r['mean'] for r in stats.get(k,[]) if number(r.get('mean')) and r['mean']>=0} for k in ids]
        if all(t in table for t in slots for table in tables):
            values=[round(sum(table[t]*shot.get('weights',{}).get(k,1) for k,table in zip(ids,tables)),5) for t in slots]
            obs={}
            for key,sensor in shot.get('branches',{}).items():
                table={timestamp(r['start']):r['mean'] for r in stats.get(sensor,[]) if number(r.get('mean')) and r['mean']>=0}
                if all(t in table for t in slots):obs[key]=round(sum(table[t] for t in slots),3)
            actual[day]=dict(branches=obs,kwh=round(sum(values),3),hourly=values,revision=d['revision'])

        d['checked']=dict(sorted(d['checked'].items())[-365:])
        return True
    return False

def summary(d):
    rows=[]
    leads={}
    branches={}
    peaks={}
    for issue,shot in d.get('archive',{}).items():
        for day,item in shot['targets'].items():
            lead=(datetime.fromisoformat(day)-datetime.fromisoformat(issue)).days
            actual=d.get('actual',{}).get(day)
            valid=actual and matches(d,shot,actual,target=day)
            if lead==1:
                if valid:peaks[day]=item.get('peak')
                if valid:
                    for k,v in actual.get('branches',{}).items():
                        if k in item.get('branches',{}):branches.setdefault(k,[]).append(abs(v-item['branches'][k]))
                rows.append([day,shot['at'],shot['revision'],*item['kwh'],actual['kwh'] if actual else None,bool(valid)])
            if valid:
                leads.setdefault(lead,[]).append([abs(v-actual['kwh']) for v in item['kwh']])
    return dict(peaks=peaks,branches={k:[len(v),round(mean(v),3)] for k,v in branches.items()},rows=rows[-30:],count=len(rows),errors={str(k):[len(v),*[round(mean(z),3) for z in zip(*v)]] for k,v in leads.items()})
