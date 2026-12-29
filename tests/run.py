"""Run in package root. Uses HA interface doubles, no HA instance or Internet."""
import asyncio, json, time, sys, subprocess
from unittest.mock import MagicMock
from types import SimpleNamespace as NS
from pathlib import Path
from copy import deepcopy
sys.path.insert(0,str(Path.cwd()))
for name in ['voluptuous','homeassistant','homeassistant.helpers','homeassistant.components','homeassistant.const','homeassistant.helpers.storage','homeassistant.helpers.event','homeassistant.helpers.aiohttp_client']:
    sys.modules[name]=MagicMock()
ws=sys.modules['homeassistant.components'].websocket_api
ws.websocket_command=lambda *_:lambda fn:fn
ws.async_response=lambda fn:fn
import custom_components.pv_optimizer as server
from custom_components.pv_optimizer import learning as l
from custom_components.pv_optimizer.plant import *
class Store:
    state=None
    def __init__(self,*args):pass
    async def async_save(self,d):Store.state=json.loads(json.dumps(d,allow_nan=False))
    async def async_load(self):return deepcopy(Store.state)
server.Store=Store
async def run(fn,*args):return fn(*args)
ha=NS(config=NS(latitude=51.00,longitude=8.00,time_zone='Europe/Berlin'),async_add_executor_job=run,states=NS(get=lambda k:None),data={})
a=json.loads(Path('tests/plant.json').read_text())
cfg=validate(a,ha.config)
assert len(cfg['planes'])==7
now=int(time.time())
start=now//86400*86400
def fixture():
    r={}
    for dt,k in [(3600,'hourly'),(900,'minutely_15')]:
        ts=list(range(start-86400,start+(16 if dt==3600 else 3)*86400,dt))
        units=dict(time='unixtime',wind_speed_10m='m/s',temperature_2m='°C',global_tilted_irradiance='W/m²',shortwave_radiation='W/m²',cloud_cover='%')
        r[k+'_units']=units
        r[k]=dict(time=ts,temperature_2m=[20]*len(ts),wind_speed_10m=[2]*len(ts),cloud_cover=[15]*len(ts),shortwave_radiation=[320]*len(ts),global_tilted_irradiance=[500 if 6<=t//3600%24<=17 else 0 for t in ts])
    return r
def new():
    w=server.Weather(ha,dict(latitude=0,longitude=0,enabled=False,planes=[]))
    w.entry=NS(options={});ha.data[server.DOMAIN]=w
    return w
class Request:
    status=200
    headers={'Retry-After':'7200'}
    async def __aenter__(self):return self
    async def __aexit__(self,*_):pass
    async def json(self):return fixture()
    def raise_for_status(self):pass
    def get(self,*args,**kwargs):return self
req=Request()
server.async_get_clientsession=lambda _:req
async def main():
    Store.state=dict(profile=cfg,rows={},history={},next=0)
    w=new();await w.load()
    await w.tick()
    assert not w.data['calls'] and not w.data['plant']
    await w.commit(a,0)
    assert w.cfg['enabled'] and w.data['revision']==1
    await w.tick()
    assert w.data['calls']==14 and w.result, w.data['logs']
    d=w.data
    Path('tests/.weather.json').write_text(json.dumps({**d,'predictions':w.result}))
    subprocess.run(['node','tests/ui.cjs'],check=True)
    from custom_components.pv_optimizer.archive import hours, snapshot, settle, summary
    from datetime import date
    zone=ZoneInfo('Europe/Berlin')
    assert [len(hours(date(2026,m,k),zone)) for m,k in [(3,29),(10,25)]]==[23,25]
    evening=start+18*3600
    book=deepcopy(d);book['updated']=evening-60
    assert not snapshot(book,w.result,start+13*3600)
    assert snapshot(book,w.result,evening)
    assert not snapshot(book,w.result,evening+360)
    entry=next(iter(book['archive'].values()))
    assert len(entry['targets'])==14
    target=next(iter(entry['targets'].values()))
    assert len(target["conditions"])==len(target["hourly"]) and all(x==1 for x in target["weather_factors"])
    slots=[v[0] for v in target['hourly']]
    incomplete=True
    async def recorder(domain,service,args,**kw):
        assert domain=='recorder' and service=='get_statistics'
        return {'statistics':{k:[dict(start=t*1000,mean=.5) for t in (slots[1:] if incomplete else slots)] for k in args['statistic_ids']}}
    ha.services=NS(async_call=recorder)
    await settle(ha,book,slots[-1]+7200)
    assert not book['actual']
    incomplete=False
    await settle(ha,book,slots[-1]+36000)
    assert summary(book)['rows'][0][6]==.5*len(slots)
    assert summary(book)['errors']['1'][0]==1
    assert summary(book)['branches']['wr0'][0]==1
    assert target['peak'][1]==2 and target['peak'][0] in slots
    assert summary(json.loads(json.dumps(book)))==summary(book)
    book['revision']+=1
    assert summary(book)['errors']['1'][0]==1
    print('OK · evening journal, DST, no overwrite, 14 leads, incomplete data, actuals, revision continuity')
    ex=deepcopy(book['plant'])
    for j,i in enumerate(ex['inverters']):i.update(sensor='sensor.wr'+str(j),learn=True)
    ps,dev=active(ex)
    maps={k:l.records(row,True) for k,row in d['rows'].items()}
    testtime=start-86400+11*3600
    refs=l.evaluate(ex,ps,dev,d['profile'],testtime,maps,900,zone)[2]
    peers={i['id']:refs[i['id']] for i in dev}
    temp=dict(profile=d['profile'],rows=d['rows'])
    l.train(ex,temp,testtime,{k:v*.6 for k,v in peers.items()})
    assert temp['reject']['Common drop']==1
    key0=next(iter(peers))
    peers[key0]*=.5
    l.train(ex,temp,testtime,peers)
    assert temp['shade'][key0]['relative']==.5
    assert l.softened((.75,5,.4))[0]==.9
    print('OK · common and individual drops, confidence-weighted correction')

    stamp=start-86400+11*3600
    learn=deepcopy(w.data['plant']);learn['learn']=True
    hist={'sensor.pv':[{'start':stamp,'mean':3.5}]}
    assert '@' in l.backfill(learn,d,hist,now)
    assert l.sample(learn,lambda id:NS(state='3000',attributes={'unit_of_measurement':'W'}))['@']==3
    example=dict(profile=d['profile'],rows=d['rows'])
    l.train(learn,example,stamp,{'@':3})
    assert example['models']['@']
    example['rows']=deepcopy(d['rows'])
    for row in example['rows'].values():row['hourly']['cloud_cover']=[93]*len(row['hourly']['time'])
    l.train(learn,example,stamp+900,{'@':3})
    assert example['reject']['Wolken / Schnee']==1
    bad=deepcopy(a);bad['grid']=bad['pv'][0]
    try:validate(bad,ha.config);raise AssertionError
    except ValueError:pass
    extra=deepcopy(a);extra['planes'][1].update(tilt=90,azimuth=310)
    assert len({key(p) for p in validate(extra,ha.config)['planes']})==6
    print('OK · sensor sample, recorder seed, quarter training, clouds, duplicates, geometry grouping')
    t=d['next']
    await w.commit(a,1);await w.tick()
    assert w.data['revision']==1 and w.data['next']==t and w.data['calls']==14
    w=new();await w.load()
    assert w.cfg['enabled'] and w.data['plant']['grid']=='sensor.grid'
    try:await w.commit(a,0);raise AssertionError
    except ValueError:pass
    w.data['models']={'uw':[[now-1000,150,20,.8,1]],'us':[[now-1000,150,20,.7,1]]}
    other=deepcopy(a);other['planes'][0]['extra_loss']=10
    await w.commit(other,1)
    assert 'uw' not in w.data['models'] and 'us' in w.data['models']
    assert w.data['next']==t
    ans=[]
    con=NS(user=NS(is_admin=False),send_result=lambda i,r:ans.append(r),send_error=lambda i,r,m:ans.append(r))
    msg=dict(action='restore',id=1,target=1,revision=2)
    await server.api(ha,con,msg);assert ans[-1]=='unauthorized'
    con.user.is_admin=True;await server.api(ha,con,msg)
    assert ans[-1]['revision']==3 and 'extra_loss' not in w.data['plant']['planes'][0]
    for _ in range(4):await server.api(ha,con,dict(action='read',id=1))
    assert w.data['calls']==14
    req.status=429;w.data['next']=0;await w.tick()
    assert w.data['until']>=now+7200 and w.data['rows'] and w.data['failures']==1
    await w.tick();assert w.data['calls']==15
    w.data['failed_since']=now-7300;w.data['updated']=now-22000
    await w.tick();assert w.data['expired'] and w.data['warned']
    assert solar({'loss':50},500,20,2,14)==solar({},500,20,2,14)
    assert manual({'months':[50]*12,'shade':20,'extra_loss':10},datetime.now(),180,30)==.36000000000000004
    rows=[[start-i*86400,170,24,.6,2] for i in range(10,0,-1)]
    rows.append([start-86400,170,24,1.4,2])
    gain,n,confidence=l.estimate(l.index_model(rows),start,170,24,a,start)
    assert gain==.6 and n==10 and confidence>0
    assert l.estimate(l.index_model(rows),start,230,24,a,start)[0]==1
    q=l.report(dict(models={'@':rows}),a)['@']
    assert q['holdout']>0 and q['patterns'][0]['factor']==.6
    assert not l.sample(learn,lambda id:NS(state='3000',attributes={'unit_of_measurement':'W'},last_updated=datetime.fromtimestamp(now-920)))
    # Deterministic examples for the bilingual help and technical notes.
    def trial(days,offset=0):
        points=[[start-i*86400,170,24,.75,.8] for i in range(1,days+1)]
        return l.estimate(l.index_model(points),start,170+offset,24,a,start)
    assert trial(4)==(1,4,0)
    assert trial(5)==(.75,5,.23)
    assert trial(5,19)==(1,0,0)
    assert trial(10)[0]==.75 and trial(10)[2]==.47
    assert l.estimate(l.index_model([[start-i*86400,170,24,.75,.8] for i in range(345,355)]),start,170,24,a,start)[0]==.75
    print('OK · model example with 4, 5 and 10 days, solar position and seasonal match')
    print('OK · persistence, duplicate sync, conflict, invalidation, restore, permissions, cache, 429, grace, expiry, shade, learning, holdout')
    req.status=200
    w.data.update(until=0,next=0)
    old_fetch=w.fetch
    calls=[]
    async def interrupted(p,*args):
        calls.append(p)
        if len(calls)==7:raise TimeoutError
        return fixture()
    w.fetch=interrupted
    await w.tick()
    assert len(w.data['stage']['rows'])==6
    w=new();await w.load();w.fetch=interrupted
    w.data['next']=0;await w.tick()
    assert len(calls)==8 and 'stage' not in w.data
    w.data['plant']['gfs']=True
    await w.compare(evening)
    assert w.data['comparison']['gfs']==w.data['comparison']['base']
    print('OK · partial batch resume after restart, GFS comparison')
try:asyncio.run(main())
finally:Path('tests/.weather.json').unlink(missing_ok=True)


async def diagnostic_test():
    from tempfile import TemporaryDirectory
    with TemporaryDirectory() as tmp:
        meter=NS(state='548',attributes={'unit_of_measurement':'W'})
        fake=NS(config=NS(path=lambda name:str(Path(tmp)/name)),states={'sensor.a':meter},async_add_executor_job=asyncio.to_thread,data={})
        w=server.Weather(fake,dict(planes=[],enabled=False))
        w.store=server.localdb.LocalStore(fake,Store())
        w.data['plant']={'house':'sensor.a'}
        fake.data[server.DOMAIN]=w
        await w.observe(None)
        received=[]
        conn=NS(user=NS(is_admin=True),send_result=lambda i,r:received.append(r))
        await server.api(fake,conn,dict(id=1,action='read'))
        assert 'database' not in received[-1]
        await server.api(fake,conn,dict(id=2,action='read',db=True))
        report=received[-1]['database']
        assert report['write']['count']==report['total']==1 and report['write']['success']
        assert report['meters']['sensor.a']['last']
        assert received[-1]['version']=='4.7.3b1'
        w.data['plant']={'grid':'sensor.g'}
        t=int(time.time()//3600)*3600-3600
        for i in range(60):
            server.localdb.record(w.store.path,{'sensor.g':1 if i<30 else -1},t+i*60)
        await server.api(fake,conn,dict(id=4,action='hours'))
        row=received[-1]['sensor.g'][-1]
        assert row['positive']==row['negative']==.5 and row['mean']==0
        await server.api(fake,conn,dict(id=5,action='browse',params={'kind':'schema'}))
        assert received[-1]['tables']['power']['count']==61
        guest=NS(user=NS(is_admin=False),send_error=lambda i,c,m:received.append(c))
        await server.api(fake,guest,dict(id=6,action='browse',params={'kind':'backup'}))
        assert received[-1]=='unauthorized'
        guest.send_result=lambda i,r:received.append(r)
        await server.api(fake,guest,dict(id=7,action='day_totals'))
        assert set(received[-1]['totals'])=={'pv','house','imp','exp'}
        assert 'expected' in received[-1] and 'day' in received[-1]
        print('OK SQLite admin and guest access')
        print('OK SQLite to hours WebSocket with old signed profile and alternating power')
        print('OK 548 W sensor to SQLite to WebSocket, opt-in diagnostics, version 4.7.3b1')
asyncio.run(diagnostic_test())

def test43():
    from custom_components.pv_optimizer.conditions import calibration,conditions,excluded
    case=dict(plant=dict(a,quiet_pv=['sensor.pv']),profile=cfg,revision=1,archive={},actual={},rows={})
    assert conditions(case,start)['mode']=='night'
    assert conditions(case,start+43200)['mode']=='day'
    assert 'sensor.pv' in excluded(case,lambda _:NS(state='0'),start)
    assert 'sensor.pv' not in excluded(case,lambda _:NS(state='5'),start)
    for i in range(6):
        day=str(i)
        case['archive'][day]=dict(revision=1,targets={day:dict(conditions=[[4,1],[4,1],[1,.01]])})
        case['actual'][day]=dict(revision=1,hourly=[1.6,1.4,1])
        result=calibration(case)
        assert result[4]['days']==i+1 and not result[1]['days']
        assert (result[4]['factor']>1)==(i>=4)
    case['revision']=2
    assert calibration(case)[4]['days']==0
    print('OK solar position, PV idle, cloud categories, per-day weighting, threshold, revision isolation')
test43()

def test431():
    from custom_components.pv_optimizer.localdb import sensors
    p=json.loads(Path('tests/plant.json').read_text())
    old=signatures(p)
    devices=active(p)[1]
    p['sources']=[dict(id='total',name='AC',side='AC',meters=p['pv'],links={i['id']:True for i in devices})]
    validate(p,ha.config)
    assert signatures(p)['@']==old['@']
    dc=dict(id='hy',name='Hybrid',side='DC',convert=True,loss=5,meters=['sensor.dc1','sensor.dc2'],links={devices[-1]['id']:True},hybrid=True,learn=True)
    p['sources'][0]['links'].pop(devices[-1]['id'])
    p['sources'].append(dc)
    validate(p,ha.config)
    assert signatures(p)['@']!=old['@']
    def state(k):
        return NS(state={'sensor.pv':2800,'sensor.dc1':750,'sensor.dc2':250}.get(k,0),attributes={'unit_of_measurement':'W'})
    m=l.sample(p,state)
    assert m['hy']==.95 and m['@']==3.75
    for loss in [0,2,3,3.5]:
        dc['loss']=loss
        validate(p,ha.config)
        assert abs(l.sample(p,state)['@']-(3.8-loss/100))<1e-8
    print('OK 0 / 2 / 3 / 3.5 percent conversion, AC unchanged')
    assert set(dc['meters'])<=sensors(p)
    for invalid in [dict(convert=False),dict(meters=['sensor.pv']),dict(meters=[p['ac']]),dict(loss=100),dict(links={devices[0]['id']:True}),dict(links={}),dict(mixed=True)]:
        q=deepcopy(p)
        q['sources'][1].update(invalid)
        try:validate(q,ha.config)
        except ValueError:continue
        raise AssertionError(invalid)
    print('OK 4.7.3b1 model signatures, grouped samples, SQLite IDs, duplicate and hybrid safeguards')
test431()

def test432():
    p=json.loads(Path('tests/plant.json').read_text())
    p.update({'grid':'sensor.g','import':'sensor.i','export':'sensor.e'})
    original=signatures(p)
    for mode in [None,'signed','split']:
        if mode:p['grid_mode']=mode
        validate(p,ha.config)
        assert signatures(p)==original
        ids=server.localdb.sensors(p)
        assert ids & {'sensor.g','sensor.i','sensor.e'}==({'sensor.i','sensor.e'} if mode=='split' else {'sensor.g'})
    for invalid in [{'grid_mode':'other'},{'grid_flip':'false'},{'import_flip':1},{'export':'sensor.i'},{'export':''}]:
        try:validate({**p,**invalid},ha.config)
        except ValueError:continue
        raise AssertionError(invalid)
    print('OK 4.7.3b1 old profile precedence, split profile validation, unchanged learning signatures')
test432()
