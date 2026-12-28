"""Read-only browser, old store and snapshot tests."""
import base64, json, sqlite3, sys, tempfile
from pathlib import Path
from contextlib import closing
sys.path.insert(0,'custom_components/pv_optimizer')
import localdb, browser

def reject(fn):
    try: fn()
    except ValueError: return
    raise AssertionError("request should fail")

with tempfile.TemporaryDirectory() as root:
    path=Path(root)/'old.db'
    data=dict(plant=dict(house='sensor.a',token='hidden'),models={'a':1},archive=[1],revision=9,logs=['x'*210000])
    localdb.save(path,data)
    def query(kind,**opts): return browser.inspect(path,dict(kind=kind,**opts))
    assert query('schema')['tables']['growth']['count']==0
    for i in range(60):
        localdb.record(path,{'sensor.a':1 if i<30 else -1},3600+i*60)
    original=path.read_bytes()
    assert query('schema')['sensors']==['sensor.a']
    assert query('state',path=['plant'])['rows']==[['house','sensor.a',False]]
    assert query('power',q='sensor.a',sign='negative')['total']==30
    assert query('power',limit=25,offset=25,asc=True)['rows'][0][0]==85
    assert query('growth')['total']==len(query('overview')['trend'])==1
    assert query('check')['check']==['ok']
    s=query('analysis',sensor='sensor.a',start=3600,end=7320)
    assert s['positive']==s['reverse']==.5 and s['gap']==s['missing']==2 and s['flat']==30
    reject(lambda:query('state',path=['plant','token']))
    reject(lambda:query('power',limit=2000))
    reject(lambda:query('other'))
    with closing(browser.reader(path)) as db:
        try: db.execute('DELETE FROM power')
        except sqlite3.OperationalError: pass
        else: raise AssertionError('write enabled')
    snap=browser.Snapshot()
    for group in ('full','power','models','plant','archive'):
        meta=snap.create(path,group,'owner')
        key=meta['key']
        reject(lambda:snap.read(key,'other',0))
        buf=bytearray()
        while len(buf)<meta['size']:
            chunk=snap.read(key,'owner',len(buf))
            buf.extend(base64.b64decode(chunk['data']))
            assert len(buf)==chunk['offset']
        assert chunk['done'] and not snap.key
        if group in ('full','power'):
            dst=Path(root)/group
            dst.write_bytes(buf)
            with closing(sqlite3.connect(dst)) as db:
                assert db.execute('pragma quick_check').fetchone()[0]=='ok'
                assert db.execute('select count(*) from power').fetchone()[0]==60
                if group=='power':assert not db.execute("select 1 from sqlite_master where name='state'").fetchone()
            if group=='full': assert len(buf)>browser.CHUNK and localdb.load(dst)==data
        elif group=='plant': assert json.loads(buf)=={'house':'sensor.a'}
        else: assert json.loads(buf)[group]==data[group]
    assert original==path.read_bytes()
    print('OK read-only old store, filters, state, gap analysis, permissions, five snapshot groups and multi-chunk transfer')
