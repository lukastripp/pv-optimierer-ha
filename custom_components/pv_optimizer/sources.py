"""Grouped PV meters. Historical samples remain raw kW."""
import hashlib
import json
from .localdb import grid_keys
MIXED='HYBRID_AC'
ESTIMATE_PREFIX='pv_estimate.'

def mixed(s):
    return s.get('side')==MIXED

def linked_batteries(a,s):
    return [b for b in a.get('batteries',[]) if b.get('active',True) and b.get('link') in links(s)]

def polarity(a,s):
    return a.get('ac_flip',False) if s['meters']==[a.get('ac')] else s.get('flip',False)

def inputs(a,s):
    return list(dict.fromkeys(s['meters']+[k for b in linked_batteries(a,s)
        for k in ([b.get('power')] if b.get('power') else [b.get('charge'),b.get('discharge')]) if k]))

def estimate_key(a,s):
    # A new measurement boundary, direction or efficiency must start a new series.
    definition=[s['id'],s['meters'],bool(polarity(a,s)),float(s.get('loss',3)),sorted(links(s)),
        sorted([[b['id'],b.get('coupling'),b.get('power'),bool(b.get('flip')),b.get('charge'),b.get('discharge')]
                for b in linked_batteries(a,s)])]
    return ESTIMATE_PREFIX+hashlib.sha256(json.dumps(definition,sort_keys=True).encode()).hexdigest()[:24]

def output_ids(s):
    return [s['estimate_id']] if mixed(s) else s['meters']

def estimate_ids(a):
    return {s['estimate_id'] for s in enabled(a) if mixed(s) and s.get('estimate_id')}

def raw_mixed(a):
    return {m for s in enabled(a) if mixed(s) for m in s['meters']}

def estimate(a,s,values):
    """Signed net AC and signed battery powers at their configured boundaries.
    DC battery flow is measured at the DC port. AC battery flow must be within
    the selected AC meter boundary. Only one conversion per direction.
    """
    bs=linked_batteries(a,s)
    if len(s['meters'])!=1 or not bs or not s.get('hybrid') or not a.get('ac'):
        return None
    if not all(b.get('included') and b.get('coupling') in ('AC','DC') for b in bs):return None
    if not all(number(values.get(k)) for k in inputs(a,s)):return None
    ac=values[s['meters'][0]]*(-1 if polarity(a,s) else 1)
    dc=0.; battery_ac=0.; magnitude=0.
    for b in bs:
        if b.get('power'):
            p=values[b['power']]*(-1 if b.get('flip') else 1)
        elif b.get('charge') and b.get('discharge'):
            c,d=values[b['charge']],values[b['discharge']]
            if min(c,d)<0 or min(c,d)>.05:return None
            p=d-c
        else:return None
        magnitude+=abs(p)
        if b['coupling']=='DC':dc+=p
        else:battery_ac+=p
    eta=1-s.get('loss',3)/100
    if not 0<eta<=1:return None
    net=ac-battery_ac
    result=((net/eta if net>=0 else net*eta)-dc)*eta if any(b['coupling']=='DC' for b in bs) else net
    # Inverter standby consumption and efficiency at partial load are uncertain.
    tolerance=max(.05,min(.15,.03*max(abs(ac),magnitude)))
    if result < -tolerance:return None
    if magnitude>.05 and abs(result)<=tolerance:return 0.
    return max(0.,result)

def calculate_estimates(a,values,get,now):
    from .conditions import reported
    out={}
    for s in enabled(a):
        if not mixed(s):continue
        times=[reported(get(k)) for k in inputs(a,s)]
        if not times or any(t is None or not -5<=now-t<=180 for t in times) or max(times)-min(times)>60:continue
        pv=estimate(a,s,values)
        if pv is not None:out[s['estimate_id']]=round(pv,6)
    return out
from .plant import sensor,check,number,active

def enabled(a):
    return [s for s in a.get('sources',[]) if s.get('active',True)]

def included(a):
    return [s for s in enabled(a) if s.get('count',True)]

def ids(a):
    return [k for s in included(a) for k in output_ids(s)]

def links(s):
    return [k for k,on in s['links'].items() if on]

def factor(s):
    return 1-s.get('loss',0)/100 if s['side']=='DC' and s.get('convert') else 1

def weights(a):
    return {k:factor(s) for s in included(a) for k in output_ids(s)}

def models(a):
    return {s['id']:s for s in enabled(a) if s.get('learn')}

def validate_sources(a,used):
    import re
    check(isinstance(a['sources'],list),'PV-Quellen prüfen')
    inv={i['id']:i for i in a['inverters']}
    known=set()
    days=set()
    protected={a.get(k) for k in ('house',*grid_keys(a),'ac')}
    protected.update(b.get(k) for b in a['batteries'] for k in ('power','charge','discharge'))
    learned=set()
    raw_seen=set()
    for s in a['sources']:
        check(isinstance(s,dict),'PV-Quelle prüfen')
        check(all(isinstance(s.get(field,False),bool) for field in ('active','quiet','quiet_unavailable','count','hybrid','learn','freeze','convert','flip')),'Schalter der Quelle prüfen')
        k=s.get('id')
        check(isinstance(k,str) and re.fullmatch('[a-zA-Z0-9_-]+',k) and k not in used and k not in ('constructor','__proto__','prototype'),'Quellen-ID prüfen')
        used.add(k)
        check(str(s.get('name','')).strip(),'Name der PV-Quelle fehlt')
        check(s.get('side') in ('AC','DC',MIXED),'AC/DC prüfen')
        check(number(s.get('loss',0)) and 0<=s.get('loss',0)<100,'DC-Verlust 0 bis unter 100 %')
        check(isinstance(s.get('links'),dict) and set(s['links'])<=set(inv),'Wechselrichterzuordnung prüfen')
        check(all(isinstance(v,bool) for v in s['links'].values()),'Zuordnung prüfen')
        check(isinstance(s.get('meters'),list),'Sensorliste prüfen')
        for m in s['meters']:sensor(m)
        sensor(s.get('day'))
        if not mixed(s):s.pop('estimate_id',None)
        if not s.get('active',True):continue
        check(s['meters'] and all(s['meters']),'Reine PV-Leistung fehlt · '+s['name'])
        if mixed(s):
            check(len(s['meters'])==1 and len(links(s))==1 and set(links(s)) <= {i['id'] for i in active(a)[1]},'Hybrid AC: einen aktiven Wechselrichter und dessen AC-Saldo wählen')
            check(s.get('hybrid') and a.get('ac'),'Hybrid AC: AC-Saldo unter Messwerte und Hybrid-Zuordnung bestätigen')
            check(s['meters'][0] not in {a.get(k) for k in ('house','grid','import','export','block')},'Hybrid AC: kein Haus- oder Netzsensor')
            check(s['meters'][0] not in {b.get(k) for b in a['batteries'] for k in ('power','charge','discharge','soc')},'Hybrid AC: kein Batteriesensor als AC-Saldo')
            bs=linked_batteries(a,s)
            check(bs and all(b.get('included') and b.get('coupling') in ('AC','DC') and
                             (b.get('power') or b.get('charge') and b.get('discharge') and b['charge']!=b['discharge']) for b in bs),
                  'Hybrid AC: zugehörige aktive Speicher mit Leistung und AC-Saldo-Zuordnung erforderlich')
            check(not s.get('quiet') and not s.get('quiet_unavailable'),'Hybrid AC: Ruhemodus unzulässig')
            check('loss' in s,'Hybrid AC: Wirkungsgrad konfigurieren')
            s['estimate_id']=estimate_key(a,s)
        else:
            check(not protected.intersection(s['meters']),'AC-Saldo, Haus, Netz oder Batterie als PV-Quelle unzulässig')
        check(not s.get('mixed'),'Gemischter AC-Saldo gehört nur unter Messwerte. Reine PV-Leistung wählen.')
        check(not s.get('hybrid') or a.get('ac'),'Hybrid-AC unter Messwerte fehlt')
        if s['side']=='DC' and (s.get('count',True) or s.get('learn')):
            check(s.get('convert') and 'loss' in s,'DC-Umrechnung und Wandlungsverlust prüfen')
        if s.get('count',True):
            check(not raw_seen.intersection(s['meters']),'PV-Leistung doppelt')
            raw_seen.update(s['meters'])
            check(not known.intersection(links(s)),'Wechselrichter mehrfach in PV-Summe enthalten')
            known.update(links(s))
            if s.get('day'):
                check(s['day'] not in days,'Tagesertrag doppelt')
                days.add(s['day'])
        if s.get('learn'):
            check(set(links(s)) <= {i['id'] for i in active(a)[1]},'Lernen nur mit aktiven Wechselrichtern und Flächen')
            check(links(s) and not learned.intersection(links(s)),'Lernen erfordert eindeutige Wechselrichterzuordnung')
            learned.update(links(s))
    combined=[s for s in included(a) if mixed(s)]
    single=next((s for s in combined if s['meters']==[a.get('ac')]),None)
    if single:
        check(not any(s is not single and s.get('hybrid') for s in included(a)),
              'Hybrid AC: gemeinsamer AC-Saldo muss alle Hybrid-Wechselrichter erfassen')
        check(not any(b.get('active',True) and b.get('included') and b.get('link') not in links(single) for b in a['batteries']),
              'Hybrid AC: nur Speicher innerhalb dieses AC-Saldos als enthalten markieren')
    for s in enabled(a):
        if not mixed(s):
            check(not raw_mixed(a).intersection(s['meters']),'Gemischten Hybrid-Saldo nicht zusätzlich als reine PV erfassen')
    power=ids(a)
    check(len(power)==len(set(power)),'PV-Leistung doppelt')
    for s in included(a):
        for i in inv.values():
            if i.get('sensor') in power and i['id'] in links(s):
                check(i['sensor'] in s['meters'] and len(links(s))==1,'Gesamtzähler und Einzelgerät überlappen')
