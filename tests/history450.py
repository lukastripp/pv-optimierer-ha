"""Cross-revision regression tests with synthetic values."""
exec(open('tests/run.py').read().split('def fixture(')[0])
from custom_components.pv_optimizer import timeline as tl,conditions,archive,browser,localdb
from datetime import datetime,timezone
import tempfile, sqlite3
a.update(zone='Europe/Berlin',grid='sensor.grid',house='sensor.home',snow_auto=True)
d=dict(plant=a,revision=10,archive={},actual={},versions=[])
start=1704110400
for r in range(7,11):
 v=dict(plant=deepcopy(a),profile=cfg,synced=(start+(r-7)*172800-3600)*1000,revision=r)
 tl.remember(d,v)
 if r<10:d['versions'].append(v)
date=lambda t:str(datetime.fromtimestamp(t,timezone.utc).date())
for i in range(6):
 t=start+i*86400
 day=date(t)
 d['archive'][date(t-86400)]=dict(at=t-100,revision=7+i//2,zone=a['zone'],targets={day:dict(hourly=[[t,1,1,1]],kwh=[1,1,1],conditions=[[4,1]])})
 d['actual'][day]=dict(kwh=1.4,hourly=[1.4],revision=10)
b=conditions.calibration(d)[4]
assert b['days']==6 and b['revisions']==[7,8,9] and b['factor']>1,b
assert archive.summary(d)['errors']['1'][0]==6
d=tl.manage(d,dict(revision=10,target=7,op='pin'))
d=tl.manage(d,dict(revision=10,op='clear'))
assert [v['revision'] for v in d['versions']]==[7]
d['timeline']['10']['key']='changed capacity'
assert conditions.calibration(d)[4]['days']==0 and archive.summary(d)['errors']['1'][0]==6
k=a['planes'][0]['id']
tl.snow_command(d,dict(array=k,loss=67,hours=1))
t=d['snow'][k]['start']
assert tl.manual(d,k,t)==67 and tl.manual(d,k,t+3600)==-1
d['rows']={'a':dict(hourly=dict(time=[start+3600],temperature_2m=[-2],snow_depth=[.03],shortwave_radiation=[100]))}
d['updated']=start
raw={str(start)+'/3600':[None,None,None,None,[4,1]]}
for i in range(10):tl.observe_snow(d,{'sensor.pv':.15},raw,start+i*60)
assert 0<tl.snow_map(d,a,{k:a['planes'][0]},start+600)[start][k]<=65
tl.observe_snow(d,{'sensor.pv':1},raw,start+660)
assert tl.snow_map(d,a,{k:a['planes'][0]},start+660)[start][k]==0
with tempfile.TemporaryDirectory() as folder:
 p=Path(folder)/'check.sqlite3'
 localdb.save(p,d)
 with sqlite3.connect(p) as db:
  db.execute('create table outlook(hour integer primary key,payload text)')
  db.execute('create table soc(minute integer,sensor text,percent real)')
  t=start+86400*8
  db.execute('insert into outlook values(?,?)',(t,json.dumps(dict(at=t,revision=10,rows=[[t,1,.5,0,20]]))))
  db.executemany('insert into power values(?,?,?)',[(t//60+i,'sensor.grid',1 if i<30 else -1) for i in range(60)])
 obs=browser.inspect(p,dict(kind='plan',hour=t))['observations'][0]
 assert obs['import_kWh']==obs['export_kWh']==.5 and 'soc_percent' not in obs
print('OK 4.5 rolling history, weather from 3 revisions, changed PV, protected restores, manual expiry, snow detection and 48h grid comparison')
