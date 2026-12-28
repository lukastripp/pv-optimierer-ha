"""Separate effective plant history from removable restore points."""
import json, time, sqlite3, os, math
from pathlib import Path
from contextlib import closing
from datetime import datetime
from zoneinfo import ZoneInfo
from .plant import active, signatures
from .sources import weights
from copy import deepcopy

def norm(a):
    p=deepcopy(a)
    p.setdefault('grid_mode','signed' if p.get('grid') or not (p.get('import') or p.get('export')) else 'split')
    for key in ('cloud_adjust','snow_auto','cloud_freeze','grid_flip','export_flip','import_flip','gfs'):
        p.setdefault(key,False)
    for k,v in dict(cloud_min=5,cloud_days=0,cloud_up=25,cloud_down=25).items():p.setdefault(k,v)
    for group in ('planes','sources','batteries','inverters'):
        for x in p.get(group,[]):x.setdefault('active',True)
    for x in p.get('planes',[]):
        for k,v in dict(months=[0]*12,correct=True,side='AC',start=0,end=24,fromAz=0,toAz=360,height=90).items():x.setdefault(k,v)
    return p

def properties(a,cfg):
    a=norm(a)
    ps,inv=active(a)
    cap=sum(v for i in inv for k,v in i['parts'].items())
    meters=weights(a) if 'sources' in a else {s:1 for s in a.get('pv',[])}
    key=[cfg.get('latitude'),cfg.get('longitude'),a.get('mode'),a.get('ac_limit'),a.get('loss'),meters,
        {k:{f:v for f,v in x.items() if f not in ('name','learn','freeze','reset','channel','point')} for k,x in ps.items()},
        {i['id']:[i['parts'],i['limit']] for i in inv}]
    return round(cap,6),json.dumps(key,sort_keys=True,ensure_ascii=False)

def remember(d,v):
    a=v.get('plant')
    if not a:return
    book=d.setdefault('timeline',{})
    rev=str(v['revision'])
    if rev in book:return
    cap,key=properties(a,v['profile'])
    book[rev]=dict(at=v['synced']/1000,plant=a,profile=v['profile'],kwp=cap,key=key)

def init(d):
    for v in d.get('versions',[])+[d]:remember(d,v)
    d.setdefault('keep',10)
    d.setdefault('labels',{})
    d.setdefault('snow',{})
    d['schema450']=1

def matches(d,shot,actual,current=False,target=None):
    book=d.get('timeline',{})
    r=shot['revision']
    s=book.get(str(r))
    if not s:
        return r==actual['revision']==d['revision']
    # A settlement can happen after another edit. Inspect the interval itself.
    day=target or min(shot['targets'])
    item=shot['targets'][day]
    if item.get('hourly') or shot.get('zone'):
        start=datetime.fromisoformat(day).replace(tzinfo=ZoneInfo(shot['zone'])).timestamp() if shot.get('zone') else item['hourly'][0][0]
        end=(datetime.fromisoformat(day)+__import__('datetime').timedelta(days=1)).replace(tzinfo=ZoneInfo(shot['zone'])).timestamp() if shot.get('zone') else item['hourly'][-1][0]+3600
        if any(shot.get('at',start)<v['at']<end and v['key']!=s['key'] for v in book.values()):return False
    elif actual['revision']!=r:return False
    if current and book.get(str(d['revision']),{}).get('key')!=s['key']:return False
    return True

def trim(d):
    free=[v['revision'] for v in d['versions'] if not d['labels'].get(str(v['revision']),{}).get('pin')]
    d['versions']=[v for v in d['versions'] if v['revision'] not in free[:-d['keep']]]

def manage(old,p):
    if p.get('revision')!=old['revision']:raise ValueError('Revision')
    d=deepcopy(old)
    init(d)
    op=p['op']
    r=int(p.get('target',0))
    if op=='keep':
        n=int(p['value'])
        if not 1<=n<=100:raise ValueError('1–100')
        d['keep']=n
        trim(d)
    elif op=='clear':
        d['versions']=[v for v in d['versions'] if d['labels'].get(str(v['revision']),{}).get('pin')]
    else:
        v=next((v for v in d['versions'] if v['revision']==r),None)
        if not v or r==d['revision']:raise ValueError('Revision')
        l=d['labels'].setdefault(str(r),{})
        if op=='pin':l['pin']=not l.get('pin')
        elif op=='name':l['name']=str(p['value'])[:100]
        elif op=='delete' and not l.get('pin'):d['versions'].remove(v)
        else:raise ValueError('Protected / geschützt')
    return d

def listing(d):
    result=[]
    prev={}
    for r,v in d.get('timeline',{}).items():
        a=norm(v['plant'])
        changes=sorted(k for k in set(a)|set(prev) if a.get(k)!=prev.get(k)) if prev else []
        result.append(dict(r=int(r),at=v['at'],kwp=v['kwp'],changes=changes,**d.get('labels',{}).get(r,{})))
        prev=a
    return result

def migrate(path):
    path=Path(path)
    if not path.exists():return
    with closing(sqlite3.connect(path,timeout=10)) as db:
        if not db.execute("select 1 from sqlite_master where name='state'").fetchone():return
        row=db.execute('select payload from state where id=1').fetchone()
        if not row:return
        d=json.loads(row[0])
        if d.get('schema450')==1:return
        if d.get('schema450'):raise ValueError('Unknown schema')
        if db.execute('pragma integrity_check').fetchone()[0]!='ok':raise ValueError('SQLite')
        backup=path.with_name(path.name+'.pre450-'+str(time.time_ns()))
        with backup.open('xb'):pass
        os.chmod(backup,0o600)
        with closing(sqlite3.connect(backup)) as dst:
            db.backup(dst)
            if dst.execute('pragma integrity_check').fetchone()[0]!='ok':raise ValueError('Backup')
        with db:
            db.execute('begin immediate')
            if db.execute('select payload from state where id=1').fetchone()!=row:raise ValueError('Concurrent edit')
            init(d)
            d['migration']=backup.name
            db.execute('update state set payload=? where id=1',(json.dumps(d,allow_nan=False),))
            if db.execute('pragma quick_check').fetchone()[0]!='ok':raise ValueError('Migration')

def snow_command(d,p):
    key=p['array']
    if key not in {x['id'] for x in d['plant']['planes']}:raise ValueError('Array')
    loss=int(p['loss'])
    hours=int(p['hours'])
    if not -1<=loss<=100 or not 1<=hours<=168:raise ValueError('Range')
    now=time.time()
    d.setdefault('snow',{})[key]=dict(loss=loss,start=now,end=now+hours*3600)
    d.setdefault('snow_events',[]).append(dict(array=key,**d['snow'][key]))

def manual(d,key,t):
    e=d.get('snow',{}).get(key,{})
    return e['loss'] if e and e['start']<=t<e['end'] else -1

def snow_map(d,a,ps,now):
    h=next(iter(d.get('rows',{}).values()),{}).get('hourly',{})
    loss={}
    obs=d.get('snow_obs',{})
    for i,end in enumerate(h.get('time',[])):
        t=end-3600
        def value(k):
            arr=h.get(k,[])
            return arr[i] if i<len(arr) else None
        depth=value('snow_depth') or 0
        temp=value('temperature_2m')
        ghi=value('shortwave_radiation') or 0
        fall=value('snowfall') or 0
        loss[t]={}
        for k,p in ps.items():
            f=manual(d,k,max(now,t)) if end>now else -1
            if f<0 and a.get('snow_auto') and end>now and depth>.005 and temp is not None and temp<=3 and obs.get('at',0)>now-1800 and obs.get('low',0)>=10:
                # Weak evidence from a shared meter, never assume total module coverage.
                tilt=p.get('tilt',30)
                f=min(65,obs.get('severity',50))*(1-.65*tilt/90)*math.exp(-max(0,t-now)/3600*(.09+.05*max(0,temp)+ghi/5000))
            loss[t][k]=round(max(0,f),2)
    return loss

def weather(d,t):
    h=next(iter(d.get('rows',{}).values()),{}).get('hourly',{})
    try:i=h['time'].index(int(t//3600+1)*3600)
    except (KeyError,ValueError):return {}
    return {k:x[i] for k,x in h.items() if len(x)>i}

def observe_snow(d,values,result,ts):
    a=d['plant']
    if not a.get('snow_auto'):return False
    h=weather(d,ts)
    obs=d.setdefault('snow_obs',{})
    prev=obs.get('low',0)
    from .learning import meters
    ids=meters(a,*active(a)).get('@',[])
    raw=result.get(str(int(ts//3600)*3600)+'/3600')
    expected=raw[4][1] if raw and len(raw)>4 else 0
    ws=weights(a)
    ready=ids and all(m in values for m in ids) and expected>=.25 and ts-d.get('updated',0)<21600
    ratio=sum(values[m]*ws.get(m,1) for m in ids)/expected if ready else None
    winter=(h.get('snow_depth') or 0)>.005 and h.get('temperature_2m') is not None and h['temperature_2m']<=3
    low=bool(winter and ready and (h.get('shortwave_radiation') or 0)>=65 and .015<ratio<.4)
    n=(prev+1 if 30<ts-obs.get('at',0)<100 else 1) if low else 0
    obs.update(low=n,at=ts,ratio=ratio,severity=round(100*(1-ratio),1) if low else 0,winter=winter)
    if (prev>=10)!=(n>=10):
        d.setdefault('snow_events',[]).append(dict(start=ts,auto=True,active=n>=10,ratio=ratio,weather=h))
        return True
    return False

def history(d,p):
    from .archive import summary
    from .conditions import calibration
    current=d.get('timeline',{}).get(str(d['revision']),{})
    rows=[]
    for issue,s in reversed(list(d.get('archive',{}).items())):
        for day,item in s['targets'].items():
            lead=(datetime.fromisoformat(day)-datetime.fromisoformat(issue)).days
            if lead!=int(p.get('lead',1)) or day<(p.get('from') or '') or day>(p.get('to') or '9999'):continue
            v=d.get('timeline',{}).get(str(s['revision']),{})
            if p.get('rev')=='same':
                if not v or v['key']!=current.get('key'):continue
            elif p.get('rev') and str(s['revision'])!=str(p['rev']):continue
            obs=d.get('actual',{}).get(day)
            valid=bool(obs and matches(d,s,obs,False,day))
            rows.append([day,s['revision'],v.get('kwp'),*item['kwh'],obs and obs['kwh'],valid])
            if p.get('day')==day:
                return dict(item=item,actual=obs,issued=s['at'])
    return dict(rows=rows,events=listing(d),snow=d.get('snow_events',[]),bands=calibration(d))

def levels(a,get):
    out={}
    for b in a.get('batteries',[]):
        if not b.get('active',True) or not b.get('soc'):continue
        s=get(b['soc'])
        try:x=float(s.state)
        except (ValueError,TypeError,AttributeError):continue
        if 0<=x<=100 and s.attributes.get('unit_of_measurement','%')=='%':out[b['soc']]=x
    return out

def store(path,d,result,ts,soc):
    from statistics import median
    a=d['plant']
    hour=int(ts//3600)*3600
    with closing(sqlite3.connect(path,timeout=8)) as db,db:
        db.execute('create table if not exists soc(minute integer,sensor text,percent real, primary key(minute,sensor)) without rowid')
        db.execute('create table if not exists outlook(hour integer primary key,payload text)')
        db.executemany('insert or replace into soc values(?,?,?)',[(int(ts//60),k,v) for k,v in soc.items()])
        if db.execute('select 1 from outlook where hour=?',(hour,)).fetchone():return
        if not result or ts-d.get('updated',0)>=21600:return
        zone=ZoneInfo(a['zone'])
        ps,inv=active(a)
        bats=[b for b in a['batteries'] if b.get('active',True)]
        profile=[[] for _ in range(24)]
        local=lambda t:datetime.fromtimestamp(t,zone)
        midnight=int(local(ts).replace(hour=0,minute=0,second=0,microsecond=0).timestamp())
        for h,x in db.execute('select minute/60,avg(kw) from power where minute>=? and minute<? and sensor=? group by 1 having count(*)>=45',(midnight//60-42*1440,midnight//60,a.get('house'))):
            if x>=0:profile[local(h*3600).hour].append((h*3600,x))
        bat_ok=bool(bats) and all(b.get('soc') in soc for b in bats)
        energy=[soc[b['soc']]*b['net']/100 for b in bats] if bat_ok else []
        plans=[]
        for t in range(hour,hour+49*3600,3600):
            r=result.get(str(t)+'/3600')
            if not r:break
            pv=min(a.get('ac_limit') or 1e9,sum(min(i['limit'],sum(v*r[2][i['id']][k] for k,v in i['parts'].items())) for i in inv))
            obs=profile[local(t).hour]
            house=net=level=None
            states={}
            if obs:
                target=local(t).weekday()
                cap=4*median(x for _,x in obs)+1 if len(obs)>=6 else math.inf
                pairs=[]
                for u,x in obs:
                    dow=local(u).weekday()
                    w=(3 if dow==target else 1 if (dow>=5)==(target>=5) else .22)*math.exp((u-midnight)/86400/23)
                    tu=weather(d,u).get('temperature_2m')
                    tv=weather(d,t).get('temperature_2m')
                    if tu is not None and tv is not None:w*=math.exp(-abs(tu-tv)/8)
                    if x<=cap:pairs.append((x,w))
                house=median(x for _,x in obs) if len(obs)<3 else sum(x*w for x,w in pairs)/sum(w for _,w in pairs)
            else:bat_ok=False
            f=(min(t+3600,ts+48*3600)-max(ts,t))/3600
            if f<=0:break
            if house is not None and (bat_ok or not bats):
                net=(pv-house)*f
                for j,b in enumerate(bats):
                    eff=b['eff']/100
                    delta=min(net,b['in_kw']*f,max(0,b['net']*b['max']/100-energy[j])/eff) if net>0 else -min(-net,b['out_kw']*f,max(0,energy[j]-b['net']*b['min']/100)*eff)
                    energy[j]+=delta*(eff if delta>0 else 1/eff)
                    net-=delta
                    states[b['id']]=round(energy[j]/b['net']*100,3)
                if bats:level=sum(energy)*100/sum(b['net'] for b in bats)
            plans.append([t,pv*f,None if house is None else house*f,net,level,states,r[4],weather(d,t)])
        if plans:db.execute('insert or ignore into outlook values(?,?)',(hour,json.dumps(dict(at=ts,revision=d['revision'],rows=plans,weather=d['updated'],soc=soc))))
