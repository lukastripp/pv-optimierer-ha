"""Simulated HA, local SQLite and weather. Run from package root."""
exec(open('tests/run.py').read().split('async def main():')[0])
import tempfile
from custom_components.pv_optimizer import regeneration,localdb,timeline
async def weather():
    Store.state=None
    w=new()
    await w.load()
    await w.commit(a,0)
    d=w.data
    d.update(updated=now-90000,next=now-89000,long_ready=True,history_day=server.datetime.now(server.timezone.utc).date().isoformat())
    with tempfile.TemporaryDirectory() as folder:
        path=Path(folder)/'copy.sqlite3'
        localdb.save(path,d)
        localdb.record(path,{'sensor.pv':.42},now)
        timeline.migrate(path)
        assert localdb.load(path)==json.loads(json.dumps(d))
        async with localdb_assertion(w,path):
            async with w.lock:
                task=asyncio.create_task(w.tick())
                await asyncio.sleep(.01)
                assert w.weather_wait and await w.tick()=='busy' and not d['calls']
            await task
            assert d['calls']==7 and d['updated']>=now and not w.weather_busy,d['logs']
            d.update(next=0,until=time.time()+300)
            assert await w.tick(manual=True)=='limit'
            await w.watchdog()
            assert d['calls']==7
            d['until']=0
            await w.watchdog()
            assert d['calls']==14
            await w.tick(manual=True)
            assert d['calls']==21 and await w.tick(manual=True)=='cooldown'
            assert localdb.load(path)['revision']==1
            with localdb.connect(path) as db:assert db.execute('select kw from power').fetchone()==(.42,)
    print('OK 4.6 queued start, coalescing, rate limit, watchdog, manual refresh and SQLite preservation')
from contextlib import asynccontextmanager
@asynccontextmanager
async def localdb_assertion(w,path):
    store=object.__new__(localdb.LocalStore)
    store.path=path
    store.run=run
    w.store=store
    yield
asyncio.run(weather())
for ac in [False,True]:
    p=deepcopy(a)
    b=p['batteries'][0]
    if ac:
        p.update(grid_mode='split',export_flip=True,**{'import':'i','export':'e'})
        b.update(coupling='AC',power='',charge='ch',discharge='dis',included=False,in_kw=1)
    d={'plant':p}
    def at(m,soc,x,pv=0):
        v={'sensor.pv':pv,'sensor.bat':-x,'sensor.grid':6.4,'i':1.4,'e':0,'ch':x,'dis':0}
        regeneration.observe(d,v,lambda _:NS(state=str(soc),attributes={'unit_of_measurement':'%'}),start+m*60)
    x=1 if ac else 6
    at(0,20,0)
    at(1,20,x,7)
    assert not d['grid_cycles']
    for i in range(5):at(i+2,20+i,x)
    at(140,80,.5) # missing reports beyond timeout finish previous cycle
    assert d['grid_cycles'][0]['done']
    d['grid_cycles']=[]
    for i in range(120):at(i,20+i*.5,x)
    at(122,82,.35)
    at(128,88,0)
    at(150,90,.09)
    at(158,95,.04)
    assert len(d['grid_cycles'])==1 and d['grid_cycles'][0]['peak']==95
    at(159,95,-.3)
    assert d['grid_cycles'][0]['done']
    l.train(p,d,start+3600,{'@':6})
    assert d['reject']['Speicher-Netzladung']==1
d={'plant':dict(a,quiet_pv=['sensor.pv']),'profile':cfg}
for i in range(6):
    regeneration.observe(d,{'sensor.grid':6.2,'sensor.bat':-6},lambda _:NS(state=str(20+i),attributes={'unit_of_measurement':'%'}),start+i*60)
assert d['grid_cycles'][0]['confirmed']
print('OK sleeping OpenDTU')
print('OK hybrid and AC, split meters, appliance and solar exclusions, taper, pause, training guard')

def test_night_idle():
    from types import SimpleNamespace
    from datetime import datetime
    from custom_components.pv_optimizer.conditions import night_zeros
    key='sensor.micro'
    src=dict(quiet=True,quiet_unavailable=True,meters=[key])
    plant=dict(planes=[],inverters=[],batteries=[],sources=[src],quiet_pv=[key])
    data=dict(plant=plant,profile=dict(latitude=51.21,longitude=7.87))
    state=SimpleNamespace(state='unavailable',attributes={})
    winter=datetime.fromisoformat('2026-12-29T07:50:00+01:00').timestamp()
    summer=datetime.fromisoformat('2026-06-29T07:50:00+02:00').timestamp()
    def read(t=winter):return night_zeros(data,lambda _:state,t)
    assert read()=={key} and not read(summer)
    assert not night_zeros(data,lambda _:None,winter)
    with tempfile.TemporaryDirectory() as folder:
        path=Path(folder)/'night.sqlite3'
        localdb.record(path,{},winter,read())
        localdb.record(path,{key:.04},winter+60)
        localdb.record(path,{},winter+60,read())
        with localdb.connect(path) as db:
            assert db.execute('select kw from power order by minute').fetchall()==[(0,),(.04,)]
    for v in ('unknown','0','30'):
        state.state=v
        assert not read()
    state.state='unavailable'
    src['quiet_unavailable']=False
    assert not read()
    src['quiet_unavailable']=True
    plant['house']=key
    assert not read()
test_night_idle()
