"""Pure domain functions. All power in kW, angles clockwise from north."""
from math import isfinite, pi, asin, atan2, cos, sin, degrees, radians
from datetime import datetime, timezone
from statistics import median
import re
from .localdb import grid_keys
from zoneinfo import ZoneInfo

def number(x):
    return type(x) in (float,int) and isfinite(x)

def check(test,msg):
    if not test: raise ValueError(msg)

def sensor(x):
    check(not x or isinstance(x,str) and re.fullmatch(r'sensor\.[a-z0-9_]+',x),'Sensor-ID prüfen')

def active(a):
    planes={p['id']:p for p in a['planes'] if p.get('active',True)}
    devices=[]
    for i in a['inverters']:
        parts={k:v for k,v in i['parts'].items() if k in planes}
        if i.get('active',True) and parts: devices.append(dict(i,parts=parts))
    return {k:p for k,p in planes.items() if any(k in i['parts'] for i in devices)},devices

def validate(a,ha):
    check(isinstance(a,dict) and a.get('schema')==2,'Profil fehlt')
    def safe(obj):
        if isinstance(obj,dict):
            for k,v in obj.items():
                check(not re.search('password|secret|token|api_key|authorization|^__|^constructor$|^prototype$',k,re.I),'Nur Anlagendaten zulässig')
                safe(v)
        elif isinstance(obj,list):
            for v in obj:safe(v)
    safe(a)
    check(isinstance(a.get("quiet_pv",[]),list),"PV-Ruhemodus prüfen")
    for entity in a.get("quiet_pv",[]):
        check(isinstance(entity,str) and bool(entity),"PV-ID fehlt")
        sensor(entity)
    check(isinstance(a.get("cloud_adjust",False),bool),"Wetterkorrektur prüfen")
    if 'cloud_reset' in a:check(type(a['cloud_reset'])==int and a['cloud_reset']>=0,'Wetterlernen')
    for k in ('snow_auto','cloud_freeze'):check(isinstance(a.get(k,False),bool),k)
    for k,lo,hi in [('cloud_min',3,90),('cloud_days',0,3650),('cloud_up',0,50),('cloud_down',0,50)]:
        if k in a:check(type(a[k])==int and lo<=a[k]<=hi,k)
    ids={'@'}
    for group in ('planes','inverters','batteries'):
        check(isinstance(a.get(group),list),group)
        for obj in a[group]:
            k=obj.get('id')
            check(isinstance(k,str) and re.fullmatch('[a-zA-Z0-9_-]+',k) and k not in ids and k not in ('constructor','__proto__','prototype'),'ID '+str(k))
            ids.add(k)
            check(str(obj.get('name','')).strip(),'Name fehlt')
            for key in ('sensor','soc','power','charge','discharge','ein','eout'): sensor(obj.get(key))
    def bounds(p,k,lo,hi,default=None):
        x=p.get(k,default)
        check(number(x) and lo<=x<=hi,k+' außerhalb des Bereichs')
    for k in ('house','ac','grid','import','export','pv_day','house_day','import_day','export_day','outdoor','block','canopy_pv','canopy_day'): sensor(a.get(k))
    check(a.get('grid_mode','signed') in ('signed','split'),'Netzmessung prüfen')
    for key in ('grid_flip','import_flip','export_flip'):
        check(isinstance(a.get(key,False),bool),'Netzvorzeichen prüfen')
    if a.get('grid_mode')=='split':
        check(a.get('import') and a.get('export'),'Bezug und Einspeisung zuordnen')
    if a.get('ac_limit') is not None:bounds(a,'ac_limit',.001,1e6)
    check(a.get('mode') in ('roof','learn'),'GTI / GHI')
    bounds(a,'window',1,3,2)
    check('sources' in a or not a.get('per_device') or all(i.get('sensor') for i in active(a)[1]),'AC-Sensoren fehlen')
    bounds(a,'loss',0,90,14)
    bounds(a,'days',5,365,42)
    bounds(a,'minimum',2,a.get('days',42),5)
    for p in a['planes']:
        bounds(p,'tilt',0,90); bounds(p,'azimuth',0,360)
        bounds(p,'extra_loss',0,100,0); bounds(p,'loss',0,90,a.get('loss',14))
        months=p.get('months',[0]*12)
        check(len(months)==12 and all(number(v) and 0<=v<=100 for v in months),'Monate prüfen')
        for k,maxi in [('start',24),('end',24),('fromAz',360),('toAz',360),('height',90),('shade',100)]:
            bounds(p,k,0,maxi,0)
    for i in a['inverters']:
        bounds(i,'limit',.001,1e6)
        check(all(k in {p['id'] for p in a['planes']} and number(x) and x>0 for k,x in i['parts'].items()),'kWp oder Zuordnung prüfen')
    for b in a['batteries']:
        bounds(b,'gross',.001,1e6); bounds(b,'net',.001,b['gross'])
        bounds(b,'min',0,99); bounds(b,'max',b['min']+.01,100)
        for k in ('in_kw','out_kw'): bounds(b,k,.001,1e6)
        bounds(b,'eff',1,100)
        check(not b.get('link') or b['link'] in [i['id'] for i in a['inverters']],'Speicherzuordnung prüfen')
        check(not b.get('power') or not (b.get('charge') or b.get('discharge')),'Speicherleistung doppelt')
    ps,inv=active(a)
    check(ps or not a.get('weather'),'Keine aktive Teilfläche mit kWp')
    from . import sources as src
    if 'sources' in a:
        sensor(a.get('site_day'))
        src.validate_sources(a,ids)
    pv=[] if 'sources' in a else a.get('pv',[])
    check(isinstance(pv,list),'PV-Liste')
    for x in pv: sensor(x)
    check('sources' in a or not a.get('per_device') or len(set(i.get('sensor') for i in inv))==len(inv),'Doppelter Wechselrichterwert')
    check(not any(i.get('sensor') in pv and i.get('sensor') for i in inv if i.get('canopy')) or a.get('per_device'),'Gesamterzeugung enthält separaten Zweig')
    if a.get('canopy_day'):check(a['canopy_day']!=a.get('pv_day'),'Ertragszähler doppelt')
    for p in ps.values():
        if p.get('sensor') and len(ps)>1:check(p['sensor'] not in pv,'Gesamtwert als Teilfläche')
    for i in inv:
        if i.get('sensor') and len(i['parts'])>1:
            check(not any(ps[k].get('sensor')==i['sensor'] for k in i['parts']),'Gruppenmesswert als Teilfläche')
    sources=[i.get('sensor') for i in inv if i.get('canopy') or a.get('per_device')] + ([] if a.get('per_device') else pv)
    if 'sources' in a:sources=src.ids(a)
    used=[*sources,*[a.get(k) for k in ('house','ac',*grid_keys(a))],*[b.get(k) for b in a['batteries'] if b.get('active',True) for k in ('power','charge','discharge')]]
    used=list(filter(bool,used))
    check(len(set(used))==len(used),'Doppelte Leistungssensoren in der Bilanz')
    check(len(set(p['sensor'] for p in ps.values() if p.get('sensor')))==sum(bool(p.get('sensor')) for p in ps.values()),'Teilflächensensor mehrfach verwendet')
    if a.get('location_source')=='ha': lat,lon=ha.latitude,ha.longitude
    else: lat,lon=a.get('lat'),a.get('lon')
    check(number(lat) and abs(lat)<=90 and number(lon) and abs(lon)<=180,'Standort prüfen')
    return dict(enabled=bool(a.get('weather')),latitude=lat,longitude=lon,
                planes=[dict(tilt=p['tilt'],azimuth=p['azimuth']) for p in ps.values()])

def key(p):
    return '/'.join(str(float(p[k])).removesuffix('.0') for k in ('tilt','azimuth'))

def sun(t,lat,lon):
    d=datetime.fromtimestamp(t,timezone.utc)
    h=(t%86400)/3600
    g=2*pi/365*(d.timetuple().tm_yday-1+(h-12)/24)
    eq=229.18*(.000075+.001868*cos(g)-.032077*sin(g)-.014615*cos(2*g)-.040849*sin(2*g))
    dec=.006918-.399912*cos(g)+.070257*sin(g)-.006758*cos(2*g)+.000907*sin(2*g)-.002697*cos(3*g)+.00148*sin(3*g)
    lat=radians(lat); angle=radians(15*(h-12)+lon+eq/4)
    el=asin(max(-1,min(1,sin(lat)*sin(dec)+cos(lat)*cos(dec)*cos(angle))))
    return (180+degrees(atan2(sin(angle),cos(angle)*sin(lat)-sin(dec)/cos(dec)*cos(lat))))%360,degrees(el)

def within(x,l,r):
    return l<=x<r if l<=r else x>=l or x<r

def manual(p,d,az,el):
    if not p.get('correct',True): return 1.
    h=d.hour+d.minute/60
    matched=within(h,p.get('start',0),p.get('end',24)) and within(az,p.get('fromAz',0),p.get('toAz',360)) and el<=p.get('height',90)
    base=1-p.get('extra_loss',0)/100
    if not matched:return base
    x=d.month-1+(d.day-15)/31
    i=int(x//1); f=x-i; months=p.get('months',[0]*12)
    loss=months[i%12]*(1-f)+months[(i+1)%12]*f
    return base*(1-loss/100)*(1-p.get('shade',0)/100)

def solar(p,r,temp,wind,loss):
    return max(0,r)/1000*max(.7,min(1.2,1-.0038*(temp+r/(25+6.84*wind)-25)))*(1-loss/100)

def signatures(a):
    ps,inv=active(a)
    site=[a.get(k) for k in ('location_source','lat','lon','loss')]
    sig={k:[site,{x:y for x,y in p.items() if x not in ('name','learn','freeze')},[(i['id'],i['parts'][k],i['limit']) for i in inv if k in i['parts']]] for k,p in ps.items()}
    for i in inv:
        sig[i['id']]=[i.get('sensor'),i.get('reset'),[sig[k] for k in i['parts']]]
    sig['@']=[a.get('reset'),a.get('pv'),a.get('per_device'),a.get('canopy_pv'),list(sig.values())]
    if 'sources' in a:
        from .sources import enabled,links,weights
        old=[i.get('sensor') for i in inv if i.get('canopy') or a.get('per_device')]+([] if a.get('per_device') else a.get('pv',[]))
        factors=weights(a)
        if set(old)!=set(factors) or any(v!=1 for v in factors.values()):
            sig['@'].append(factors)
        for s in enabled(a):
            sig[s['id']]=[s['meters'],s['side'],s.get('loss') if s['side']=='DC' else None,s.get('reset'),[sig.get(i) for i in links(s)]]
            if s.get('side')=='HYBRID_AC':
                sig[s['id']].append(s.get('estimate_id'))
                # Preserve old series, but stop reusing models trained on mixed raw AC.
                for i in links(s):
                    if i in sig:sig[i]=[*sig[i],s['estimate_id']]
                for i in inv:
                    if i['id'] not in links(s) and i.get('sensor') in s['meters']:
                        sig[i['id']]=[*sig[i['id']],s['estimate_id']]
                for k,p in ps.items():
                    if p.get('sensor') in s['meters']:sig[k]=[*sig[k],s['estimate_id']]
    return sig
