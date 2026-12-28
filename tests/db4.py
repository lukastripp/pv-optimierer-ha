import sys,tempfile,asyncio
from pathlib import Path
from types import SimpleNamespace
sys.path[:0]=['.','custom_components/pv_optimizer']
import localdb as db
from sicherung import build
async def test(root):
    path=root/'pv_optimizer.sqlite3'
    data=dict(plant={'house':'sensor.a'},profile={},revision=2,logs=['ok'])
    async def legacy():return data
    ha=SimpleNamespace(config=SimpleNamespace(path=lambda name:str(root/name)),async_add_executor_job=asyncio.to_thread)
    store=db.LocalStore(ha,SimpleNamespace(async_load=legacy))
    assert await store.async_load()==data
    vals=db.capture(data['plant'],lambda _:SimpleNamespace(state='548',attributes={'unit_of_measurement':'W'}))
    for i in range(44):db.record(path,vals,3600+60*i)
    assert not db.hourly(path,7200,vals)
    db.record(path,vals,6300)
    assert abs(db.hourly(path,7200,vals)['sensor.a'][0]['mean']-.548)<.00001
    build(path,root/'backup')
    await store.async_save(dict(data,logs=[],revision=3))
    assert (await store.async_load())['revision']==3
    build(path,root/'new',root/'backup',['logs','power'])
    assert db.load(root/'new')==dict(data,revision=3)
    try:build(path,root/'bad',root/'backup',['archive'])
    except ValueError:assert not (root/'bad').exists()
    else:raise AssertionError
    print('OK SQLite migration, retention across reload, hourly threshold, backup, selective restore, conflict')
with tempfile.TemporaryDirectory() as d:asyncio.run(test(Path(d)))
with tempfile.TemporaryDirectory() as d:
    p=Path(d)/'db'
    try:db.inspect_db(p,7200,[])
    except db.sqlite3.Error:assert not p.exists()
    else:raise AssertionError
    db.save(p,dict(plant={},revision=2,profile={}))
    z=db.inspect_db(p,7200,['a'])
    assert z['total']==0 and z['last'] is None and not z['trend']
    for i in range(45):db.record(p,{'a':0},3600+i*60)
    db.record(p,{'a':1},7200)
    db.record(p,{'a':2},7200)
    z=db.inspect_db(p,7201,['a','b'])
    assert z['total']==46 and z['meters']['a']['hours'][-2:]==[45,1]
    assert sum(z['meters']['b']['hours'])==0 and len(z['trend'])==2
    assert z['size']==p.stat().st_size and 0<=z['free']<=z['size']
    assert z['first']==3600 and z['last']==7200
    issues={}
    db.capture({'pv':['a','b','c']},dict(a=SimpleNamespace(state='unknown',attributes={}),b=SimpleNamespace(state='1',attributes={'unit_of_measurement':'kWh'})).get,issues)
    assert issues=={'a':'invalid','b':'unit','c':'missing'}
    print('OK SQLite diagnostics, missing file, empty, hour boundary, duplicates, size, growth and rejection reasons')

with tempfile.TemporaryDirectory() as d:
    p=Path(d)/'pv_optimizer.sqlite3'
    key='sensor.grid'
    original={'revision':9,'models':{'@':[1]},'plant':{'grid':key}}
    db.save(p,original)
    for i in range(60):
        db.record(p,{key:1 if i<30 else -1},3600+i*60)
    before=p.read_bytes()
    r=db.hourly(p,7200,[key],key)[key][0]
    assert (r['positive'],r['negative'],r['mean'],r['count'])==(.5,.5,0,60)
    assert db.load(p)==original and before==p.read_bytes()
    for i in range(44):db.record(p,{key:1 if i<30 else -1},7200+i*60)
    assert len(db.hourly(p,10800,[key],key)[key])==1
    db.record(p,{key:-1},7200+44*60)
    r=db.hourly(p,10800,[key],key)[key][-1]
    assert r['positive']==2/3 and r['negative']==1/3 and r['mean']==1/3
    assert 'positive' not in db.hourly(p,10800,[key])[key][0]
    print('OK SQLite prior rows, byte-identical after read, 30 min each direction, 44/45 samples, weighted directions')
