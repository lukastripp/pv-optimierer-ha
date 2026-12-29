"""Central weather cache for PV Optimierer."""
import asyncio
from . import regeneration, localdb, conditions, browser, timeline
import logging
import time
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.storage import Store
from homeassistant.const import EVENT_HOMEASSISTANT_STOP
from homeassistant.helpers import config_validation as cv

DOMAIN = "pv_optimizer"
_LOGGER = logging.getLogger(__name__)
from .plant import validate, signatures, key as geometry
from .archive import snapshot, settle, summary
from .learning import sample, train, forecast, report
from copy import deepcopy
from statistics import mean
VERSION="4.7.3b1"
H = 3600
URL = "https://api.open-meteo.com/v1/forecast"
FIELDS = "temperature_2m,cloud_cover,shortwave_radiation,wind_speed_10m"

class RateLimit(Exception):
    def __init__(self, delay): self.delay = delay

class Weather:
    def __init__(self,hass,cfg):
        self.hass=hass; self.cfg=cfg; self.store=Store(hass,1,DOMAIN)
        self.data={"calls":0,"updated":0,"attempt":0,"failed_since":0,"next":0,"rows":{},"history":{},"history_day":"","logs":[],"warned":False,"expired":False,"failures":0}
        self.lock=asyncio.Lock()
        self.weather_busy=False
        self.weather_wait=0
        self.weather_check=0
        self.manual_at=0
        self.start=time.time()
        self.result={}
        self.samples=[]
        self.slot=0
        self.closed=False
        self.db_report={}
        self.db_write=dict(errors=0)
        self.browser_guard=asyncio.Lock()
        self.snapshot=browser.Snapshot()
        self.expiry=None
        self.db_guard=asyncio.Lock()
        self.data.update(revision=0,plant=None,versions=[],models={},debug=0,until=0,synced=0,stats={},reject={},counts={})
        self.planes={geometry(p):p for p in cfg['planes']}
        if not self.planes and cfg.get("enabled"): self.planes['base']=None
    def log(self,level,msg,central=False,category="weather"):
        if level=="debug" and time.time()>self.data["debug"]:return
        self.data['logs']=(self.data['logs']+[{"time":int(time.time()*1000),"level":level,"message":msg,"category":category}])[-200:]
        if central or level=='debug': getattr(_LOGGER,level)(msg)
    async def load(self):
        if isinstance(self.store,localdb.LocalStore):
            await self.hass.async_add_executor_job(timeline.migrate,self.store.path)
        old=await self.store.async_load()
        if old and old.get('profile'):
            self.data.update(old); self.cfg=old['profile']; self.planes={geometry(p):p for p in self.cfg['planes']} or ({'base':None} if self.cfg.get('enabled',True) else {})
        self.data['profile']=self.cfg
        self.data.setdefault('seed_after',0)
        timeline.init(self.data)
        self.data['archive_summary']=summary(self.data)
    async def save(self):
        self.data['archive_summary']=summary(self.data)
        await self.store.async_save(self.data)
    async def fetch(self,p,history=False,bootstrap=False):
        params=dict(latitude=self.cfg['latitude'],longitude=self.cfg['longitude'],timezone='GMT',timeformat='unixtime',wind_speed_unit='ms',past_days=43 if bootstrap else 2 if history else 1,forecast_days=1 if history else 16,hourly=FIELDS+",snow_depth,snowfall"+(',global_tilted_irradiance' if p else ''))
        if p:
            params.update(tilt=p['tilt'],azimuth=p['azimuth']-180)
            if not history: params.update(forecast_minutely_15=196,past_minutely_15=100); params['minutely_15']='global_tilted_irradiance,temperature_2m,wind_speed_10m'
        self.data["calls"]=self.data.get("calls",0)+1
        day=datetime.now(timezone.utc).date().isoformat()
        stats=self.data.setdefault("geometry_calls",{})
        label=geometry(p) if p else "base"
        stats[label]=stats.get(label,0)+1
        counts=self.data["counts"]
        counts[day]=counts.get(day,0)+1
        self.data["counts"]=dict(sorted(counts.items())[-14:])
        start=time.monotonic()
        async with asyncio.timeout(30):
            async with async_get_clientsession(self.hass).get(URL,params=params) as r:
                self.data["stats"]={"http":r.status,"ms":round((time.monotonic()-start)*1000),"time":time.time()}
                self.log("debug",f"HTTP {r.status} · {geometry(p) if p else 'base'}")
                if r.status==429:
                    retry=r.headers.get('Retry-After','3600')
                    try: delay=float(retry)
                    except ValueError:
                        try: delay=parsedate_to_datetime(retry).timestamp()-time.time()
                        except (ValueError,TypeError,OverflowError): delay=3600
                    self.data["until"]=time.time()+max(3600,delay)
                    raise RateLimit(max(3600,delay))
                r.raise_for_status(); result=await r.json()
        h=result['hourly']; units=result['hourly_units']; times=h['time']
        expected={'time':'unixtime','temperature_2m':'°C','cloud_cover':'%','shortwave_radiation':'W/m²','wind_speed_10m':'m/s'}
        if p: expected['global_tilted_irradiance']='W/m²'
        if not times or any(units.get(k)!=v or len(h.get(k,[]))!=len(times) for k,v in expected.items()) or any(b-a!=3600 for a,b in zip(times,times[1:])): raise ValueError('Ungültige Wetterdaten')
        if not history:
            now=int(time.time()//3600)*3600
            if times[0]>now or times[-1]<now+24*3600: raise ValueError('Prognosezeitraum unvollständig')
            if any(x is None for k in expected if k!='time' for t,x in zip(times,h[k]) if now<=t<=now+24*3600): raise ValueError('Prognose enthält Datenlücken')
        return result
    def merge(self,old,new):
        h=new['hourly']; keys=list(h); rows={}
        for source in (old,new):
            if not source: continue
            a=source['hourly']
            for i,t in enumerate(a['time']): rows[t]=[a[k][i] if k in a else None for k in keys]
        cutoff=time.time()-44*86400; end=time.time()//3600*3600
        values=[rows[t] for t in sorted(rows) if cutoff<=t<=end]
        return {'hourly_units':new['hourly_units'],'hourly':{k:[r[i] for r in values] for i,k in enumerate(keys)}}
    def interval(self):
        sun=self.hass.states.get('sun.sun')
        if not sun: return H
        if sun.state=='above_horizon':
            h=next(iter(self.data['rows'].values()),{}).get('hourly',{})
            clouds=[v for ts,v in zip(h.get('time',[]),h.get('cloud_cover',[])) if time.time()<ts<time.time()+4*H and v is not None]
            if len(clouds)<3:return H
            spread=max(clouds)-min(clouds)
            return 2700 if spread>=45 else 5400 if spread<=10 else H
        try:
            rising=datetime.fromisoformat(sun.attributes['next_rising']).timestamp()
            remaining=rising-time.time()
            if remaining<=2*H: return 1800
            return min(3*H,max(60,remaining-2*H))
        except (ValueError,KeyError,TypeError): return H
    async def periodic_journal(self,now):
        # Keep the archive away from the sensor and weather minute boundary.
        await asyncio.sleep(15)
        if not self.closed:
            await self.journal()

    async def watchdog(self, now=None):
        d=self.data
        if self.closed or not d.get('plant') or not self.cfg.get('enabled',True):return
        if self.weather_busy and time.time()-self.weather_check>120:
            reason='Sperre' if self.weather_wait else 'Wetterdienst oder Verarbeitung'
            self.log('warning','Wetterprüfung über zwei Minuten · '+reason,True)
            return
        if time.time()-max(d['next'],d['until'])>90 and not self.weather_busy:
            self.log('warning','Wetterabruf überfällig · Nachholung')
            await self.tick()

    async def tick(self,now=None,manual=False):
        if self.closed or not self.data.get("plant") or not self.cfg.get('enabled',True):return 'off'
        if self.weather_busy:return 'busy'
        self.weather_busy=True
        self.weather_check=time.time()
        try:
            if self.lock.locked():
                self.weather_wait=time.time()
                if self.weather_wait>=max(self.data['next'],self.data['until']) or manual:
                    self.log('info','Wetterabruf wartet auf Hintergrundaufgabe')
            return await self._weather(manual)
        finally:
            self.weather_busy=False
            self.weather_wait=0

    async def _weather(self,manual):
        a=self.data.get('plant')
        if a and a.get('location_source')=='ha' and (self.cfg['latitude'],self.cfg['longitude'])!=(self.hass.config.latitude,self.hass.config.longitude):
            await self.commit(a,self.data['revision'])
        async with self.lock:
            if self.closed or not self.cfg.get('enabled',True):return 'off'
            self.weather_wait=0
            d=self.data; t=time.time(); changed=False
            if manual:
                if d['until']>t:return 'limit'
                if t-self.manual_at<60:return 'cooldown'
                self.manual_at=t
                d['next']=0
                self.log('info','Wetterabruf manuell angefordert')
            if d.get('plant') and not d.get('long_ready') and d['updated'] and not d['failed_since']:
                d['next']=0
            if d['failed_since'] and t-d['failed_since']>=2*H and not d['warned']:
                d['warned']=True; self.log('warning','Open-Meteo seit zwei Stunden nicht erreichbar.',True); changed=True
            if d['updated'] and t-d['updated']>=6*H and not d['expired']:
                d['expired']=True; self.log('error','Wettercache älter als sechs Stunden.',True); changed=True
            if t<max(d['next'],d['until']):
                if d.get('plant') and d.get('seeded')!=d['revision'] and d.get('seed_after',0)<t:
                    d['seed_after']=t+3600;await self.seed();changed=True
                if changed: await self.save()
                return
            d['attempt']=t; self.log('info','Zentraler Wetterabruf gestartet')
            try:
                fresh={}
                stage=d.setdefault('stage',{})
                if not stage or t-stage['start']>=90*60:
                    stage=d['stage']={'start':t,'rows':{}}
                # Resume a partial batch while retaining the last complete forecast.

                for key,p in self.planes.items():
                    if d.get('pending') and key in d['rows'] and t-d.get('prior',0)<H:
                        fresh[key]=d['rows'][key]; continue
                    if key not in stage['rows']:
                        stage['rows'][key]=await self.fetch(p)
                        await asyncio.sleep(.3)
                    fresh[key]=stage['rows'][key]
                d.pop('stage',None)
                d['long_ready']=True;d['pending']=False; d['rows']=fresh; d['updated']=time.time()
                if d['failed_since']: self.log('info','Open-Meteo wieder erreichbar.',d['warned'] or d['expired'])
                d.update(failed_since=0,warned=False,expired=False,failures=0,next=time.time()+(self.entry.options.get('interval',0)*60 or self.interval()))
                self.drain()
                self.log('info','Prognose vollständig gespeichert'); await self.calculate()
                await self.save()
            except Exception as e:
                d['failed_since']=d['failed_since'] or time.time(); d['failures']+=1
                delay=e.delay if isinstance(e,RateLimit) else min(H,600*2**min(3,d['failures']-1))
                d['next']=time.time()+delay; self.log('warning',('HTTP 429 – Abrufpause' if isinstance(e,RateLimit) else f'Abruf fehlgeschlagen · {type(e).__name__}')+f'; erneut in {delay/60:.0f} min')
                await self.save(); return
            day=datetime.now(timezone.utc).date().isoformat()
            if d['history_day']!=day:
                try:
                    for key,p in self.planes.items():
                        old=d['history'].get(key)
                        if old:
                            new=fresh[key]
                            if old['hourly']['time'][-1]<new['hourly']['time'][0]:new=await self.fetch(p,True,True)
                        else:new=await self.fetch(p,True,True)
                        d['history'][key]=self.merge(old,new); await self.save(); await asyncio.sleep(.3)
                    d['history_day']=day; await self.seed(); self.log('info','Wetterhistorie ergänzt')
                except Exception as e:
                    if isinstance(e,RateLimit): d['next']=max(d['next'],time.time()+e.delay)
                    self.log('warning',f'Historie nicht vollständig aktualisiert: {type(e).__name__}')
                await self.save()

    async def seed(self):
        from .learning import meters,active,backfill
        d=self.data
        a=d['plant']
        if not a or not d['history'] or d.get('seeded')==d['revision']:return
        ps,inv=active(a)
        if not any(o.get('learn') for o in [a,*ps.values(),*inv,*a.get('sources',[])]):return
        from .sources import ESTIMATE_PREFIX
        ids={s for group in meters(a,ps,inv).values() for s in group if not s.startswith(ESTIMATE_PREFIX)}
        if a.get('block'):ids.add(a['block'])
        if not ids:return
        try:
            stats=await self.hass.services.async_call('recorder','get_statistics',dict(
                statistic_ids=list(ids),start_time=(datetime.now(timezone.utc)-timedelta(days=43)).isoformat(),
                period='hour',types=['mean'],units={'power':'kW'}),blocking=True,return_response=True)
            rows=await self.hass.async_add_executor_job(backfill,a,d,stats.get('statistics',stats),time.time())
            for k,values in rows.items():
                existing=d['models'].get(k,[])
                d['models'][k]=[r for r in values if not existing or r[0]+3600<=existing[0][0]]+existing
            d['seeded']=d['revision']
            self.log('info',f"Recorder · {len(rows)} Modelle",False,'model')
            await self.calculate()
        except Exception as e:
            self.log('warning','Recorder · '+type(e).__name__,False,'model')

    async def calculate(self):
        d=self.data
        start=time.monotonic()
        if d['plant']:
            self.result=await self.hass.async_add_executor_job(forecast,d['plant'],d,time.time())
            self.frame=time.time_ns()//1000
            d['quality']=await self.hass.async_add_executor_job(report,d,d['plant'])
            d['runtime']=round((time.monotonic()-start)*1000)
            self.log('debug',f"Modell {d['runtime']} ms",False,'model')

    def drain(self):
        d=self.data
        queue=d.get('pending_training',[])
        while queue and queue[0][0]+900<=d['updated']:
            t,values=queue.pop(0)
            train(d['plant'],d,t,values)

    async def compare(self,t):
        """One optional second model, evaluated for the same local day."""
        from .archive import hours
        from zoneinfo import ZoneInfo
        d=self.data
        zone=ZoneInfo(d['plant']['zone'])
        day=datetime.fromtimestamp(t,zone).date()+timedelta(days=1)
        if not d['plant'].get('gfs') or d.get('gfs_attempt')==str(day) or d['until']>t:return
        d['gfs_attempt']=str(day)
        d['calls']+=1
        key=datetime.now(timezone.utc).date().isoformat()
        d['counts'][key]=d['counts'].get(key,0)+1
        params=dict(latitude=self.cfg['latitude'],longitude=self.cfg['longitude'],hourly='shortwave_radiation',
                    timeformat='unixtime',timezone='GMT',forecast_days=4)
        try:
            async with asyncio.timeout(25):
                async with async_get_clientsession(self.hass).get('https://api.open-meteo.com/v1/gfs',params=params) as r:
                    if r.status==429:
                        retry=r.headers.get('Retry-After','3600')
                        try:delay=float(retry)
                        except ValueError:
                            try:delay=parsedate_to_datetime(retry).timestamp()-t
                            except Exception:delay=3600
                        d['until']=t+max(delay,3600)
                    r.raise_for_status()
                    other=await r.json()
            def daily(row):
                h=row['hourly']
                bytime=dict(zip(h['time'],h['shortwave_radiation']))
                return round(sum(bytime[i+3600] for i in hours(day,zone))/1000,3)
            d['comparison']=dict(day=str(day),base=daily(next(iter(d['rows'].values()))),gfs=daily(other))
        except Exception as exc:
            self.log('warning','GFS '+type(exc).__name__)
        await self.save()


    async def journal(self,now=None):
        if self.closed or not self.data['plant']:return
        async with self.lock:
            if self.closed:return
            d=self.data
            t=time.time()
            if isinstance(self.store,localdb.LocalStore):
                try:
                    soc=timeline.levels(d['plant'],self.hass.states.get)
                    await self.hass.async_add_executor_job(timeline.store,self.store.path,d,self.result,t,soc)
                except Exception as exc:self.log('warning','SOC / 48h '+type(exc).__name__,False,'model')
            if self.cfg['enabled'] and snapshot(d,self.result,t):
                self.log('info','GTI forecast archived',False,'model')
                await self.save()
                await self.compare(t)
            if t<getattr(self,'review',0):return
            self.review=t+900
            try:
                if await settle(self.hass,d,t,getattr(self.store,'path',None)):
                    if d['plant'].get('cloud_adjust'):await self.calculate()
                    await self.save()
            except Exception as exc:
                self.log('warning','Archive Recorder '+type(exc).__name__,False,'model')

    async def observe(self,now):
        values={}
        plant=self.data.get("plant")
        if not self.closed and self.data.get("plant") and isinstance(self.store,localdb.LocalStore):
            reasons={}
            values=localdb.capture(self.data["plant"],self.hass.states.get,reasons)
            ts=time.time()
            for key in conditions.excluded(self.data,self.hass.states.get,ts):
                if values.get(key,0)!=0 or conditions.conditions(self.data,ts)['mode']=='day':
                    values.pop(key,None)
                    reasons[key]='stale' 
            inferred=conditions.night_zeros(self.data,self.hass.states.get,ts) & reasons.keys()
            for key in inferred:
                reasons.pop(key)
            from .sources import calculate_estimates, estimate_ids
            derived=calculate_estimates(plant,values,self.hass.states.get,ts)
            values.update(derived)
            for key in estimate_ids(plant)-derived.keys():reasons[key]='estimate'
            self.db_write.update(attempt=ts,reasons=reasons,count=len(values)+len(inferred),inferred=sorted(inferred),estimated=sorted(derived))
            try:
                await self.hass.async_add_executor_job(localdb.record,self.store.path,values,ts,inferred)
                self.db_write.update(error=None,ms=round((time.time()-ts)*1000,1))
                if values or inferred:
                    self.db_write['success']=time.time()
            except (OSError,localdb.sqlite3.Error) as err:
                self.db_write.update(error=type(err).__name__,lastError=type(err).__name__,failure=ts)
                self.db_write['errors']+=1
                if self.db_write['errors']%30==1:
                    self.log('error','SQLite '+type(err).__name__,True,'database')
        if self.closed:return
        async with self.lock:
            d=self.data
            if self.closed or d.get('plant') is not plant or not plant:return
            if isinstance(self.store,localdb.LocalStore):
                changed=regeneration.observe(d,values,self.hass.states.get,ts)
                if changed or (any(not e['done'] for e in d['grid_cycles']) and ts-getattr(self,'cycle_saved',0)>=300):
                    if changed:self.log('info','Netzladung · Speicherstatus aktualisiert',False,'model')
                    await self.save()
                    self.cycle_saved=ts
            if not self.cfg['enabled']:return
            ts=time.time()
            if isinstance(self.store,localdb.LocalStore):
                fresh={k:v for k,v in values.items() if k in derived or ts-(conditions.reported(self.hass.states.get(k)) or 0)<=180} if d['plant'].get('snow_auto') else {}
                change=timeline.observe_snow(d,fresh,self.result,ts)
                if change or any(ts-120<e['end']<=ts for e in d.get('snow',{}).values()):
                    await self.calculate()
                    await self.save()
            slot=int(time.time()//900)*900
            if self.slot!=slot:
                if self.slot==slot-900 and len(self.samples)>=10 and d['updated']>time.time()-6*H:
                    values={k:mean(s[k] for s in self.samples) for k in set.intersection(*(set(s) for s in self.samples))}
                    d['pending_training']=(d.get('pending_training',[])+[[self.slot,values]])[-96:]
                    self.drain()
                    await self.save()
                self.samples=[]; self.slot=slot
            ignore=conditions.excluded(d,self.hass.states.get,time.time())
            self.samples.append(sample(d['plant'],lambda k:None if k in ignore else self.hass.states.get(k)))

    async def commit(self,plant,revision,snapshot=None):
        async with self.lock:
            old=self.data
            if revision!=old['revision']:raise ValueError('Revision geändert. Editor erneut öffnen.')
            plant=deepcopy(plant)
            plant['zone']=self.hass.config.time_zone
            cfg=validate(plant,self.hass.config)
            t=time.time()
            d=dict(old,synced=max(int(t*1000),old['synced']+1))
            for name in ('timeline','labels','snow','model_history'):
                d[name]=dict(old.get(name,{}))
            d.setdefault('keep',10)
            d['schema450']=1
            if timeline.norm(plant)!=timeline.norm(old['plant'] or {}) or cfg!=self.cfg:
                before=signatures(old['plant']) if old['plant'] else {}
                after=signatures(plant)
                same=all(cfg[k]==self.cfg[k] for k in ('latitude','longitude'))
                if old['plant']:
                    snap={k:old[k] for k in ('revision','plant','synced','models','profile')}
                    timeline.remember(d,snap)
                    d['versions']=old['versions']+[deepcopy(snap)]
                    timeline.trim(d)
                d['since']={k:(old.get('since',{}).get(k,0) if not before or same and before.get(k)==after[k] else t) for k in after}
                d['seed_after']=0
                d.update(plant=plant,revision=revision+1,profile=cfg,
                         models={k:r for k,r in old['models'].items() if same and k in after and before.get(k)==after[k]})
                planes={geometry(p):p for p in cfg['planes']}
                timeline.remember(d,d)
                if old.get('plant'):
                    for k,rows in old['models'].items():
                        if k not in d['models']:d['model_history'][str(revision)+'/'+k]=rows
                if d['timeline'].get(str(revision),{}).get('key')!=d['timeline'][str(revision+1)]['key']:
                    d.pop('frozen_bands',None)
                    d.pop('snow_obs',None)
                if plant.get('cloud_freeze') and not d.get('frozen_bands'):
                    d['frozen_bands']=conditions.calibration(d)
                if not plant.get('cloud_freeze'):d.pop('frozen_bands',None)
                d['pending_training']=[]
                d['shade']={k:v for k,v in old.get('shade',{}).items() if same and k in after and before.get(k)==after[k]}
                if not same or not plant.get('gfs'):d.pop('comparison',None)
                if not same or set(planes)!=set(self.planes):
                    d.pop('stage',None)
                    for field in ('rows','history'):
                        d[field]={k:v for k,v in old[field].items() if same and k in planes}
                    if set(d['rows'])!=set(planes):
                        d.update(updated=0,prior=old['updated'],pending=True,history_day='')
                        if not d['failed_since']:d['next']=0
                if snapshot and cfg==snapshot['profile'] and timeline.norm(plant)==timeline.norm(snapshot['plant']):
                    d['models']={**deepcopy(snapshot['models']),**d['models']}
                self.samples=[]
            # Compute first. An invalid draft must never replace a good persistent profile.
            if d['revision']!=revision:
                start=time.monotonic()
                result=await self.hass.async_add_executor_job(forecast,plant,d,t)
                d['quality']=await self.hass.async_add_executor_job(report,d,plant)
                d['runtime']=round((time.monotonic()-start)*1000)
            d['archive_summary']=summary(d)
            await self.store.async_save(d)
            self.data=d
            self.cfg=cfg
            self.planes={geometry(p):p for p in cfg['planes']}
            if d['revision']!=revision:
                self.result=result
                self.frame=time.time_ns()//1000
                self.log('info',f"Revision {d['revision']} gespeichert",False,'config')
            return dict(revision=d['revision'],synced=d['synced'],plant=d['plant'],events=timeline.listing(d),versions=[[v['revision'],v['synced']] for v in d['versions']])

@websocket_api.websocket_command({vol.Required('type'):'pv_optimizer/beta2',
    vol.Required('action'):vol.In(['read','edit','save','debug','restore','raw','archive','hours','day_totals','browse','refresh_weather']),vol.Optional('params'):dict,
    vol.Optional('plant'):dict,vol.Optional('revision'):int,vol.Optional('target'):int,vol.Optional('db'):bool,vol.Optional('stamp'):int})
@websocket_api.async_response
async def api(hass,connection,msg):
    w=hass.data.get(DOMAIN)
    if not w:
        connection.send_error(msg['id'],'not_ready','Integration nicht geladen');return
    action=msg['action']
    if action not in ("read","hours","day_totals") and not connection.user.is_admin:
        connection.send_error(msg['id'],'unauthorized','Administrator required');return
    d=w.data
    try:
        if action=='refresh_weather':
            status=await w.tick(manual=True)
            result=status or ('failed' if w.data['failed_since'] else 'ok')
        elif action=='browse':
            opts=msg.get('params',{})
            kind=opts.get('kind')
            if not isinstance(w.store,localdb.LocalStore):raise ValueError('SQLite')
            if kind in ('manage','snow','version','history'):
                async with w.lock:
                    d=w.data
                    if kind=='version':
                        result=next((v['plant'] for v in d['versions']+[d] if v['revision']==opts['target']),None)
                        if not result:raise ValueError('Revision')
                    elif kind=='history':
                        result=await hass.async_add_executor_job(timeline.history,d,opts)
                    else:
                        if kind=='manage':
                            new=await hass.async_add_executor_job(timeline.manage,d,opts)
                        else:
                            new=deepcopy(d)
                            timeline.snow_command(new,opts)
                        await w.store.async_save(new)
                        w.data=new
                        if kind=='snow':await w.calculate()
                        result=dict(events=timeline.listing(new),keep=new['keep'],snow=new['snow'],versions=[[v['revision'],v['synced']] for v in new['versions']])
                connection.send_result(msg['id'],result)
                return
            async with w.browser_guard:
                run=hass.async_add_executor_job
                if kind in ('backup','chunk'):
                    owner=connection.user.id
                    if kind=='backup':
                        result=await run(w.snapshot.create,w.store.path,opts.get('group'),owner)
                    else:
                        result=await run(w.snapshot.read,opts['key'],owner,int(opts['offset']))
                    if w.expiry:w.expiry.cancel()
                    async def expire(token):
                        async with w.browser_guard:
                            if w.snapshot.key==token:await run(w.snapshot.close)
                    if w.snapshot.key:
                        key=w.snapshot.key
                        w.expiry=asyncio.get_running_loop().call_later(180,lambda:hass.async_create_task(expire(key)))
                else:
                    result=await run(browser.inspect,w.store.path,opts)
        elif action in ('save','restore'):
            a=msg.get('plant')
            if action=='restore':
                v=next((x for x in d['versions'] if x['revision']==msg['target']),None)
                if v is None:raise ValueError('Revision fehlt')
                a=v['plant']
            result=await w.commit(a,msg['revision'],v if action=='restore' else None)
        elif action=='debug':
            async with w.lock:
                w.data['debug']=time.time()+1800
                w.log('info','Debug 30 min',True,'config')
                await w.save()
                result=w.data['debug']
        elif action=="day_totals":
            from .daily import day_totals
            if not isinstance(w.store,localdb.LocalStore):raise ValueError('SQLite')
            result=await hass.async_add_executor_job(day_totals,w.store.path,time.time(),getattr(hass.config,'time_zone',None) or 'UTC',d.get("plant") or {})
        elif action=="hours":
            plant=d.get("plant") or {}
            ids=localdb.sensors(plant)
            signed=plant.get('grid') if 'grid' in localdb.grid_keys(plant) else None
            result=await hass.async_add_executor_job(localdb.hourly,w.store.path,time.time(),ids,signed)
        elif action=='archive':
            result=dict(forecasts=d.get('archive',{}),actual=d.get('actual',{}))
        elif action=='raw':
            result=d['rows']
        else:
            result={k:d.get(k) for k in ('revision','plant','synced','updated','attempt','failed_since','next','profile','calls','failures','until','stats','debug','counts','quality','runtime','reject')}
            result.update(version=VERSION,start=w.start,versions=[[v['revision'],v['synced']] for v in d['versions']])
            if action=='edit':
                result.update(events=timeline.listing(d),keep=d.get('keep',10),snow=d.get('snow',{}))
            if action=='read':
                result['logs']=d['logs']
                result.update(weather_check=w.weather_check,weather_busy=w.weather_busy,weather_wait=w.weather_wait,
                              grid_cycles=[e for e in d.get('grid_cycles',[]) if e['confirmed']])
                if d.get('plant') and d.get('profile'):
                    result['sky']=conditions.conditions(d,time.time())
                    result['sky']['at']=int(time.time())
                    result['bands']=conditions.calibration(d)
                    now=time.time()
                    raw=w.result.get(str(int(now//3600)*3600)+'/3600',[])
                    result['climate']=dict(weather=timeline.weather(d,now),obs=d.get('snow_obs',{}),stage=raw[4] if len(raw)>4 else [],migration=d.get('migration','4.5'),revisions=len(d.get('timeline',{})))
                    ids=localdb.sensors(d['plant'])|conditions.intermittent(d['plant'])
                    result['reported']={k:conditions.reported(hass.states.get(k)) for k in ids}
                if msg.get('db') and isinstance(w.store,localdb.LocalStore):
                    async with w.db_guard:
                        now=time.time()
                        if now-w.db_report.get('at',0)>=30 or w.db_report.get('revision')!=d['revision']:
                            try:
                                report=await hass.async_add_executor_job(localdb.inspect_db,w.store.path,now,localdb.sensors(d.get('plant') or {}))
                                w.db_report=dict(report,revision=d['revision'])
                            except (OSError,localdb.sqlite3.Error) as err:
                                w.db_report=dict(at=int(now),revision=d['revision'],error=type(err).__name__)
                        result['database']=dict(w.db_report,write=deepcopy(w.db_write))
                result.update(comparison=d.get('comparison'),archive=d.get('archive_summary',{}),geometry_calls=d.get('geometry_calls',{}),staged=len(d.get('stage',{}).get('rows',{})),shade=d.get('shade',{}))
                result['stamp']=getattr(w,'frame',int(d['updated']*1000))
                if result['stamp']!=msg.get('stamp') or msg.get('revision')!=d['revision']:
                    result.update(rows=d['rows'],history=d['history'],predictions=w.result)
        connection.send_result(msg['id'],result)
    except (OSError,localdb.sqlite3.Error,OverflowError) as err:
        connection.send_error(msg['id'],'database_error',type(err).__name__)
    except (ValueError,TypeError,KeyError,AttributeError,IndexError) as err:
        connection.send_error(msg['id'],'invalid_config',str(err))

async def async_setup(hass,config):
    from pathlib import Path
    from homeassistant.components.http import StaticPathConfig
    bundle = Path(__file__).parent / "frontend" / "pv-optimierer.js"
    await hass.http.async_register_static_paths([
        StaticPathConfig("/pv_optimizer/pv-optimierer.js", str(bundle), False)
    ])
    websocket_api.async_register_command(hass,api)
    return True

async def async_setup_entry(hass,entry):
    w=Weather(hass,dict(latitude=hass.config.latitude,longitude=hass.config.longitude,planes=[],enabled=False))
    w.entry=entry
    w.store=localdb.LocalStore(hass,w.store)
    await w.load()
    if w.data['plant'] and w.data['plant'].get('location_source')=='ha':
        await w.commit(w.data['plant'],w.data['revision'])
    await w.calculate()
    hass.data[DOMAIN]=w
    try:
        from .dashboard import install
        await install(hass, entry, VERSION)
    except Exception:
        _LOGGER.exception("Dashboard setup failed. See README for manual registration")
    for handler in (w.tick,w.observe,w.periodic_journal):
        entry.async_on_unload(async_track_time_interval(hass,handler,timedelta(minutes=1)))
    entry.async_on_unload(async_track_time_interval(hass,w.watchdog,timedelta(seconds=97)))
    hass.async_create_task(w.tick())
    hass.async_create_task(w.journal())
    return True

async def async_unload_entry(hass,entry):
    w=hass.data.pop(DOMAIN,None)
    if w:
        w.closed=True
        async with w.browser_guard:
            if w.expiry:w.expiry.cancel()
            await hass.async_add_executor_job(w.snapshot.close)
        async with w.lock:await w.save()
    return True
