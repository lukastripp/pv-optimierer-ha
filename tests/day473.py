"""Minute totals, coverage, day boundaries and measurement definitions."""
exec(open('tests/run.py').read().split('async def main():')[0])
from tempfile import TemporaryDirectory
from datetime import datetime
from zoneinfo import ZoneInfo
from custom_components.pv_optimizer import daily,localdb

def close(x,y): assert abs(x-y)<1e-8, (x,y)

with TemporaryDirectory() as tmp:
    path=Path(tmp)/'daily.sqlite3'
    zone='Europe/Berlin'
    start=int(datetime(2026,12,29,tzinfo=ZoneInfo(zone)).timestamp())
    hybrid='pv_estimate.test'
    cfg=dict(sources=[
        dict(active=True,count=True,side='DC',loss=3,convert=True,meters=['sensor.dc'],hybrid=True),
        dict(active=True,count=True,side='HYBRID_AC',estimate_id=hybrid,meters=['sensor.hybrid'],hybrid=True),
        dict(active=True,count=True,side='AC',meters=['sensor.micro'],hybrid=False),
        dict(active=False,count=True,side='AC',meters=['sensor.off']),
        dict(active=True,count=False,side='AC',meters=['sensor.skip'])],
        grid='sensor.grid',grid_mode='signed',house='sensor.house',ac='sensor.hybrid',
        batteries=[])
    # The mixed raw AC meter is never a solar input.
    normal={'sensor.dc':1.,hybrid:.5,'sensor.micro':.53,'sensor.hybrid':6.,
            'sensor.house':.6,'sensor.off':10.,'sensor.skip':20.}
    localdb.record(path,normal,start-60)
    for i in range(60):
        vals={**normal,'sensor.grid':1. if i<30 else -1.}
        if i==10:del vals[hybrid]
        if i==11:del vals['sensor.house']
        if i==12:del vals['sensor.grid']
        localdb.record(path,vals,start+60*i)
    vals={**normal,'sensor.grid':100.}
    localdb.record(path,vals,start+60*60) # current minute, excluded
    before=path.read_bytes()
    result=daily.day_totals(path,start+3600+40,zone,cfg)
    assert result['day']=='2026-12-29' and result['expected']==60 and result['until']==start+3600
    d=result['totals']
    assert d['pv']['minutes']==59 and d['house']['minutes']==59
    close(d['pv']['kwh'],round(2.*59/60,6))
    close(d['house']['kwh'],.59)
    close(d['imp']['kwh'],round(29/60,6))
    close(d['exp']['kwh'],.5)
    assert d['imp']['minutes']==d['exp']['minutes']==59
    assert path.read_bytes()==before
    # True zero, no samples, and midnight are distinct.
    empty=daily.day_totals(path,start,zone,cfg)
    assert empty['expected']==0 and all(x['kwh'] is None for x in empty['totals'].values())
    assert daily.day_totals(path,start+86400+60,zone,cfg)['totals']['pv']['kwh'] is None
    localdb.record(path,{'sensor.grid':0.},start+60*61)
    q=daily.day_totals(path,start+60*62,zone,dict(grid='sensor.grid'))
    assert q['totals']['pv']['kwh'] is None
    assert q['totals']['imp']['minutes']==61
    # On a split setup each direction is independent, positive magnitude only.
    a=dict(grid_mode='split', **{'import':'sensor.i','export':'sensor.e'}, export_flip=True)
    assert daily.minute_flow(a,{'sensor.i':.2})['imp']==.2
    assert daily.minute_flow(a,{'sensor.i':.2})['exp'] is None
    assert daily.minute_flow(a,{'sensor.i':-1,'sensor.e':-.4})['exp']==.4
    assert daily.minute_flow(a,{'sensor.i':-1,'sensor.e':-.4})['imp'] is None
    assert daily.minute_flow(dict(grid='sensor.g',grid_flip=True),{'sensor.g':-2})['imp']==2
    # AC balance, incl. battery-only discharge and BMS grid charging (no PV).
    b=dict(sources=[dict(side='HYBRID_AC',estimate_id=hybrid,meters=['sensor.ac'],hybrid=True)],
           ac='sensor.ac',grid='sensor.g',batteries=[dict(power='sensor.b',coupling='DC',eff=97,included=True)])
    for vals,expected in [({hybrid:0,'sensor.ac':.6,'sensor.g':0,'sensor.b':.62},.6),
                          ({hybrid:0,'sensor.ac':-6,'sensor.g':6.5,'sensor.b':-5.82},.5)]:
        row=daily.minute_flow(b,vals)
        assert row['pv']==0
        close(row['house'],expected)
    assert daily.minute_flow(b,{'sensor.ac':.6,'sensor.g':0,'sensor.b':.62})['pv'] is None
    ac=dict(sources=[dict(side='AC',meters=['sensor.p'],hybrid=False)],grid='sensor.g',
            batteries=[dict(power='sensor.b',coupling='AC',eff=95)])
    close(daily.minute_flow(ac,{'sensor.p':1.,'sensor.g':.1,'sensor.b':-.8})['house'],.3)
    # DST: late local days have the actual elapsed number of minutes.
    for day,n in [('2026-03-29',23),('2026-10-25',25)]:
        local=datetime.fromisoformat(day+'T23:59:59').replace(tzinfo=ZoneInfo(zone))
        q=daily.day_totals(path,local.timestamp(),zone,cfg)
        assert q['expected']==n*60-1, q
    print('OK SQLite daily totals: completed minutes, gaps, signed/split grid, hybrid, AC storage, local day/DST, no writes')
