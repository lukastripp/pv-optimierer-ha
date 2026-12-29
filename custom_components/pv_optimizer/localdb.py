"""Private SQLite store. All I/O runs in HA's executor."""
import sqlite3
import time
import json
import math
from contextlib import contextmanager, closing
from copy import deepcopy

@contextmanager
def connect(path):
    with closing(sqlite3.connect(path, timeout=15)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS state(id INTEGER PRIMARY KEY, payload TEXT NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS power(minute INTEGER, sensor TEXT, kw REAL, PRIMARY KEY(minute,sensor)) WITHOUT ROWID")
        yield db

def load(path):
    with connect(path) as db:
        row=db.execute("SELECT payload FROM state WHERE id=1").fetchone()
        return json.loads(row[0]) if row else None

def save(path,data):
    with connect(path) as db:
        db.execute("INSERT OR REPLACE INTO state VALUES(1,?)",(json.dumps(data,allow_nan=False),))

class LocalStore:
    def __init__(self,hass,legacy):
        self.path=hass.config.path('pv_optimizer.sqlite3')
        self.legacy=legacy
        self.run=hass.async_add_executor_job

    async def async_load(self):
        data=await self.run(load,self.path)
        if data is None:
            data=await self.legacy.async_load()
            if data:
                await self.async_save(data)
        return data

    async def async_save(self,data):
        await self.run(save,self.path,deepcopy(data))

def grid_keys(plant):
    # Legacy profiles prefer the signed meter if both alternatives were saved.
    mode=plant.get('grid_mode') or ('signed' if plant.get('grid') else 'split')
    return ('grid',) if mode=='signed' else ('import','export')

def sensors(plant,estimates=True):
    ids=set(plant.get('pv') or [])
    if 'sources' in plant:
        ids={m for s in plant['sources'] if s.get('active',True) for m in s['meters']}
    ids.update(plant.get(k) for k in ('house','ac',*grid_keys(plant)))
    for p in plant.get('planes',[]):
        if p.get('active',True):ids.add(p.get('sensor'))
    for i in plant.get('inverters',[]):
        if i.get('active',True):
            ids.add(i.get('sensor'))
    for b in plant.get('batteries',[]):
        if b.get('active',True):
            ids.update(b.get(k) for k in ('power','charge','discharge'))
    if estimates:
        from .sources import estimate_ids
        ids.update(estimate_ids(plant))
    return ids - {None,""}

def capture(plant,get,reasons=None):
    if reasons is None: reasons={}
    ids=sensors(plant,estimates=False)
    values={}
    for key in ids:
        if not key:
            continue
        s=get(key)
        if s is None:
            reasons[key]="missing"
            continue
        factor={'w':.001,'kw':1}.get(str(s.attributes.get('unit_of_measurement')).lower())
        try:
            x=float(s.state)
        except (ValueError,TypeError):
            reasons[key]="invalid"
            continue
        if factor and math.isfinite(x):
            values[key]=x*factor
        else:
            reasons[key]="unit" if not factor else "invalid"
    return values

def record(path,values,ts,inferred=()):
    minute=int(ts//60)
    with connect(path) as db:
        db.executemany("INSERT OR REPLACE INTO power VALUES(?,?,?)",[(minute,k,x) for k,x in values.items()])

        # A real sample always wins, regardless of write order within a minute.
        db.executemany("INSERT OR IGNORE INTO power VALUES(?,?,0)",[(minute,k) for k in inferred])
        db.execute("CREATE TABLE IF NOT EXISTS growth(hour INTEGER PRIMARY KEY, size INTEGER)")
        hour=minute//60
        db.execute("INSERT OR IGNORE INTO growth VALUES(?,?)",(hour,pragma(db,"page_count")*pragma(db,"page_size")))
        db.execute("DELETE FROM growth WHERE hour<?",(hour-8784,))

def hourly(path,now,allowed,grid_id=None):
    end=int(now//3600)*60
    result={}
    with connect(path) as db:
        for key,t,v,n,pos,neg in db.execute("""SELECT sensor,minute/60,avg(kw),count(*),
            avg(CASE WHEN sensor=? THEN max(kw,0.0) END),
            avg(CASE WHEN sensor=? THEN max(-kw,0.0) END) FROM power
          WHERE minute>=? AND minute<? GROUP BY sensor,minute/60 HAVING count(*)>=45""",(grid_id,grid_id,end-43*1440,end)):
            if key in allowed:
                row=dict(start=t*3600000,mean=v,count=n)
                if key==grid_id:
                    # Include zero minutes in both means. Keep polarity raw for the UI.
                    row.update(positive=pos,negative=neg)
                result.setdefault(key,[]).append(row)
    return result

def pragma(db, name):
    return db.execute('PRAGMA '+name).fetchone()[0]


def inspect_db(path, now, allowed):
    """Read one consistent snapshot. Never create a missing database."""
    from pathlib import Path
    from shutil import disk_usage
    file = Path(path)
    minute = int(now // 60)
    start = minute - minute % 60
    meters = {key: dict(hours=[0]*25, last=None) for key in sorted(allowed)}
    with closing(sqlite3.connect(file.resolve().as_uri()+'?mode=ro', uri=True, timeout=3)) as db:
        db.execute('BEGIN')
        page = pragma(db,'page_size')
        size = page * pragma(db,'page_count')
        free = page * pragma(db,'freelist_count')
        total = db.execute('SELECT count(*) FROM power').fetchone()[0]
        first, last = [db.execute('SELECT '+op+'(minute) FROM power').fetchone()[0]
                       for op in ('min','max')]
        for key,hour,n,t in db.execute("""SELECT sensor,minute/60,count(*),max(minute)
            FROM power WHERE minute BETWEEN ? AND ? GROUP BY sensor,minute/60""",
            (start-1440,minute)):
            if key in meters:
                row=meters[key]
                row['hours'][hour-start//60+24]=n
                row['last']=max(row['last'] or 0,t*60)
        trend=[]
        if db.execute("SELECT 1 FROM sqlite_master WHERE name='growth'").fetchone():
            trend=db.execute('SELECT hour*3600,size FROM growth ORDER BY hour DESC LIMIT 25').fetchall()[::-1]
        state=db.execute('SELECT length(cast(payload as blob)) FROM state WHERE id=1').fetchone()
        return dict(at=int(now),start=start*60,size=size,free=free,page=page,
                    disk=disk_usage(file.parent).free,mode=pragma(db,'journal_mode'),
                    total=total,first=first*60 if first is not None else None,
                    last=last*60 if last is not None else None,meters=meters,
                    trend=trend,payload=state[0] if state else 0,sqlite=sqlite3.sqlite_version)
