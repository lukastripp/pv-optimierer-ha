"""Fixed read-only diagnostic queries and private, expiring SQLite snapshots."""
import base64
from contextlib import closing
import json
from pathlib import Path
import re
import secrets
import sqlite3
import tempfile
import time

TABLES = {'power':('minute','sensor','kw'), 'growth':('hour','size'), 'state':('id','payload')}
SECRET = re.compile('password|secret|token|api.?key|authorization|cookie|credential',re.I)
CHUNK = 192*1024

def scrub(x):
    if isinstance(x,dict):
        return {k:scrub(v) for k,v in x.items() if not SECRET.search(k)}
    if isinstance(x,list):
        return [scrub(v) for v in x]
    if isinstance(x,str) and re.search(r'(?i)bearer\s+|(?:password|token|secret|api.?key)\s*[:=]',x):
        return '[redacted]'
    return x

def reader(path):
    db=sqlite3.connect(Path(path).resolve().as_uri()+'?mode=ro', uri=True,timeout=2)
    db.execute('PRAGMA query_only=ON')
    return db

def inspect(path,p):
    with closing(reader(path)) as db:
        kind=p.get('kind','power')
        deadline=time.monotonic()+(15 if kind=='check' else 4)
        db.set_progress_handler(lambda: int(time.monotonic()>deadline), 10000)
        db.execute('BEGIN')
        if kind in ('soc','outlook'):
            if not db.execute("select 1 from sqlite_master where name=?",(kind,)).fetchone():return dict(rows=[],total=0)
            limit=int(p.get('limit',50))
            if limit not in (25,50,100,250):raise ValueError('Limit')
            offset=max(0,int(p.get('offset',0)))
            col,unit=('minute',60) if kind=='soc' else ('hour',1)
            args=[int(p.get('start',0))//unit,int(p.get('end') or time.time()+60)//unit]
            sql=' from '+kind+' where '+col+'>=? and '+col+'<?'
            count=db.execute('select count(*)'+sql,args).fetchone()[0]
            if kind=='soc':rows=db.execute('select *'+sql+' order by minute desc,sensor limit ? offset ?',args+[limit,offset]).fetchall()
            else:
                rows=[]
                for hour,payload in db.execute('select *'+sql+' order by hour desc limit ? offset ?',args+[limit,offset]):
                    x=json.loads(payload)
                    rows.append([hour,x['revision'],len(x['rows']),x['rows'][-1][4]])
            return dict(rows=rows,total=count)
        if kind=='plan':
            row=db.execute('select payload from outlook where hour=?',(int(p['hour']),)).fetchone()
            if not row:raise ValueError('48h')
            return compare_plan(db,json.loads(row[0]))
        if kind=='check':
            return dict(check=[r[0] for r in db.execute('PRAGMA quick_check(5)')])
        limit=p.get('limit',50)
        if limit not in (25,50,100,250):raise ValueError('Page size')
        offset=max(0,min(100000000,int(p.get('offset',0))))
        start=max(0,int(p.get('start',0)))
        end=int(p.get('end') or time.time()+60)
        if not start<end<=99999999999:raise ValueError('Time range')
        exists=db.execute("SELECT 1 FROM sqlite_master WHERE name='growth'").fetchone()
        if kind=='overview':
            trend=db.execute('SELECT hour*3600,size FROM growth WHERE hour>=? ORDER BY hour',(start//3600,)).fetchall() if exists else []
            return dict(trend=trend)
        if kind=='schema':
            return dict(tables={k:dict(columns=[x[1:3] for x in db.execute('PRAGMA table_info('+k+')')],
                count=db.execute('SELECT count(*) FROM '+k).fetchone()[0] if k!='growth' or exists else 0) for k in TABLES},
                sensors=[r[0] for r in db.execute('SELECT DISTINCT sensor FROM power ORDER BY sensor LIMIT 2000')])
        query=str(p.get('q','')).strip().lower()[:100]
        if kind=='state':
            row=db.execute('SELECT id,payload FROM state WHERE id=1').fetchone()
            obj=json.loads(row[1]) if row else {}
            path=p.get('path',[])
            if not isinstance(path,list) or len(path)>40:raise ValueError('Path')
            for k in path:
                if SECRET.search(str(k)):raise ValueError('Private')
                if isinstance(obj,dict):obj=obj[k]
                elif isinstance(obj,list):obj=obj[int(k)]
                else:raise ValueError('Path')
            items=obj.items() if isinstance(obj,dict) else enumerate(obj) if isinstance(obj,list) else [('value',obj)]
            rows=[]
            for k,v in items:
                if SECRET.search(str(k)):continue
                nested=isinstance(v,(dict,list))
                preview=('{}' if isinstance(v,dict) else '[]')+' · '+str(len(v)) if nested else str(scrub(v))[:512]
                if query in (str(k)+' '+preview).lower():rows.append([k,preview,nested])
            return dict(total=len(rows),rows=rows[offset:offset+limit])
        if kind not in ('growth','power','analysis'):raise ValueError('Table')
        growth=kind=='growth'
        if growth and not exists:return dict(rows=[],total=0)
        table='growth' if growth else 'power'
        unit=3600 if growth else 60
        key='hour' if growth else 'minute'
        where=[key+'>=?',key+'<?']
        args=[(start+unit-1)//unit,(end+unit-1)//unit]
        sensor=p.get('sensor')
        if not growth and sensor:
            where.append('sensor=?')
            args.append(str(sensor))
        if kind=='analysis':
            if not sensor or end-start>32*86400:raise ValueError('Sensor / 31 d')
            where_sql=' AND '.join(where)
            bins=max(1,(args[1]-args[0]+239)//240)
            points={}
            count=neg=same=0
            total=pos=minus=0.
            prev=lo=hi=None
            last=args[0]-1
            gap=run=longest=0
            for minute,x in db.execute('SELECT minute,kw FROM power WHERE '+where_sql+' ORDER BY minute',args):
                gap=max(gap,minute-last-1)
                run=run+1 if prev==x and minute==last+1 else 1
                longest=max(longest,run)
                same+=int(run>1)
                neg+=int(x<0)
                count+=1
                total+=x
                pos+=max(x,0)
                minus+=max(-x,0)
                hi=x if hi is None else max(x,hi)
                lo=x if lo is None else min(x,lo)
                bucket=(minute-args[0])//bins
                pts=points.setdefault(bucket,[0,0])
                pts[0]+=x
                pts[1]+=1
                prev,last=x,minute
            return dict(count=count,missing=args[1]-args[0]-count,gap=max(gap,args[1]-1-last),
                negative=neg,same=same,flat=longest,minimum=lo,maximum=hi,mean=total/count if count else None,
                positive=pos/60,reverse=minus/60,step=bins,
                points=[[(args[0]+i*bins)*60,v/n] for i,(v,n) in points.items()])
        if not growth and p.get('sign') in ('positive','negative','zero'):
            where.append(dict(positive='kw>0',negative='kw<0',zero='kw=0')[p['sign']])
        if query:
            where.append('instr(cast(size as text),?)' if growth else "(instr(lower(sensor),?) OR instr(cast(kw as text),?))")
            args.extend([query] if growth else [query,query])
        sql=' FROM '+table+' WHERE '+' AND '.join(where)
        sort=p.get('sort')
        if sort not in TABLES[table]:sort=key
        order=' ASC' if p.get('asc') else ' DESC'
        count=db.execute('SELECT count(*)'+sql,args).fetchone()[0]
        cols=','.join(TABLES[table])
        data=db.execute('SELECT '+cols+sql+' ORDER BY '+sort+order+','+key+' DESC'+('' if growth else ',sensor')+' LIMIT ? OFFSET ?',args+[limit,offset]).fetchall()
        return dict(total=count,rows=data)

class Snapshot:
    """One bounded, consistent export per integration. No writable handle on the live file."""
    def __init__(self):
        self.temp=None
        self.key=None
    def close(self):
        if self.temp:self.temp.cleanup()
        self.temp=self.key=None
    def create(self,path,group,owner):
        self.close()
        if group not in ('full','power','models','archive','plant'):raise ValueError('Group')
        self.temp=tempfile.TemporaryDirectory(prefix='pvo-')
        try:
            self.file=Path(self.temp.name)/'snapshot'
            with closing(reader(path)) as src:
                if group in ('power','full'):
                    with closing(sqlite3.connect(self.file)) as dest:
                        until=time.monotonic()+90
                        def deadline(*_):
                            if time.monotonic()>until:raise TimeoutError()
                        src.backup(dest,pages=128,progress=deadline)
                        if group=='power':
                            dest.execute('DROP TABLE IF EXISTS state')
                            dest.execute('DROP TABLE IF EXISTS growth')
                            dest.execute('DROP TABLE IF EXISTS outlook')
                            dest.execute('DROP TABLE IF EXISTS soc')
                            dest.commit()
                            dest.execute('VACUUM')
                        if dest.execute('PRAGMA quick_check').fetchone()[0]!='ok':raise ValueError('Snapshot')
                else:
                    d=json.loads(src.execute('SELECT payload FROM state WHERE id=1').fetchone()[0])
                    keys={'archive':['archive','actual'],'models':['models','since','shade'],'plant':['plant','versions']}[group]
                    obj={k:d.get(k) for k in keys+['revision']}
                    if group=='plant':obj=d['plant']
                    self.file.write_text(json.dumps(scrub(obj),ensure_ascii=False),encoding='utf8')
            self.owner=owner
            self.key=secrets.token_urlsafe(24)
            return dict(key=self.key,size=self.file.stat().st_size)
        except Exception:
            self.close()
            raise
    def read(self,key,owner,offset):
        if not self.key or self.key!=key or owner!=self.owner or not 0<=offset<self.file.stat().st_size:
            raise ValueError('Expired')
        with self.file.open('rb') as f:
            f.seek(offset)
            data=f.read(CHUNK)
            end=f.tell()
        done=end>=self.file.stat().st_size
        if done:self.close()
        return dict(data=base64.b64encode(data).decode('ascii'),offset=end,done=done)

def compare_plan(db,x):
    """Align the original plan with elapsed full hours, keeping gaps explicit."""
    from .localdb import grid_keys
    from .sources import weights
    from .learning import meters
    from .plant import active
    book=json.loads(db.execute('select payload from state where id=1').fetchone()[0]).get('timeline',{})
    rev=book.get(str(x['revision']))
    x['columns']=['start_utc_s','pv_kWh','house_kWh','export_minus_import_kWh','soc_percent','by_battery','stages','weather']
    x['observations']=[]
    if not rev:return x
    a=rev['plant']
    ids=meters(a,*active(a)).get('@',[])
    factors=weights(a)
    bats=[b for b in a['batteries'] if b.get('active',True)]
    for t,pv,house,net,soc,*_ in x['rows']:
        if t<x['at'] or t+3600>time.time():continue
        obs=dict(start_utc_s=t)
        x['observations'].append(obs)
        if any(x['at']<v['at']<t+3600 for v in book.values()):
            obs['status']='configuration_changed'
            continue
        m=t//60
        vals={k:(v,pos,neg) for k,v,pos,neg in db.execute('select sensor,avg(kw),avg(max(0,kw)),avg(max(0,-kw)) from power where minute>=? and minute<? group by sensor having count(*)>=45',(m,m+60))}
        def pair(k,actual,pred):
            obs[k]=round(actual,4)
            if pred is not None:obs[k+'_actual_minus_plan']=round(actual-pred,4)
        if ids and all(k in vals for k in ids):pair('pv_kWh',sum(vals[k][0]*factors.get(k,1) for k in ids),pv)
        if a.get('house') in vals:pair('house_kWh',vals[a['house']][0],house)
        keys=grid_keys(a)
        if all(a.get(k) in vals for k in keys):
            if len(keys)==1:
                _,buy,sell=vals[a['grid']]
                if a.get('grid_flip'):buy,sell=sell,buy
            else:
                buy,sell=[vals[a[k]][2 if a.get(k+'_flip') else 1] for k in keys]
            obs.update(import_kWh=round(buy,4),export_kWh=round(sell,4))
            pair('export_minus_import_kWh',sell-buy,net)
        levels=dict(db.execute('select sensor,percent from soc where minute between ? and ? order by minute',(m+57,m+59)))
        if bats and all(b.get('soc') in levels for b in bats):
            pair('soc_percent',sum(levels[b['soc']]*b['net'] for b in bats)/sum(b['net'] for b in bats),soc)
    return x
