"""Optional regression with a supplied offline SQLite snapshot. Never writes the source."""
exec(open('tests/run.py').read().split('async def run(')[0])
import tempfile,shutil,sqlite3
from custom_components.pv_optimizer import timeline as tl,archive,conditions,browser,localdb
with tempfile.TemporaryDirectory() as folder:
 p=Path(folder)/'copy.db'
 shutil.copyfile(sys.argv[1],p)
 old=localdb.load(p)
 tl.migrate(p)
 d=localdb.load(p)
 assert all(d[k]==v for k,v in old.items())
 after=p.read_bytes()
 tl.migrate(p)
 assert p.read_bytes()==after
 s=archive.summary(d)
 print('DB, profiles, archive, models unchanged. Revision',d['revision'],'Timeline',len(d['timeline']))
 print('MAE',s['errors'].get('1'),s['rows'][-6:])
 print('Weather',conditions.calibration(d))
 print('PV classes',[v['kwp'] for v in d['timeline'].values()],len(set(v['key'] for v in d['timeline'].values())))
 if d['revision']==10 and len(d['archive'])==6:
  assert s['errors']['1'][0]==5
  assert [r[1] for r in tl.history(d,{})['rows'] if r[-1]]==[10,10,9,4,4]
 a=d['plant']
 result=l.forecast(a,d,d['updated'])
 print('GTI',len(result))
 soc={b['soc']:15 for b in a['batteries'] if b.get('soc')}
 tl.store(p,d,result,d['updated'],soc)
 print('SOC / plan',browser.inspect(p,dict(kind='outlook',end=d['updated']+100)))
 clean=tl.manage(d,dict(revision=d['revision'],op='clear'))
 assert not clean['versions'] and archive.summary(clean)==s and clean['models']==d['models']
 print('Removing restore points leaves original scores intact')
 async def run(fn,*args):return fn(*args)
 ha=NS(config=NS(latitude=51.00,longitude=8.00,time_zone='Europe/Berlin',path=lambda name:str(p)),async_add_executor_job=run)
 async def resave():
  w=server.Weather(ha,d['profile'])
  w.store=localdb.LocalStore(ha,w.store)
  await w.load()
  await w.commit(deepcopy(d['plant']),d['revision'])
  assert w.data['revision']==d['revision']
  print('Identical save keeps revision')
 asyncio.run(resave())
