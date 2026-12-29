"""Grouped PV meters. Historical samples remain raw kW."""
from .localdb import grid_keys
from .plant import sensor,check,number,active

def enabled(a):
    return [s for s in a.get('sources',[]) if s.get('active',True)]

def included(a):
    return [s for s in enabled(a) if s.get('count',True)]

def ids(a):
    return [k for s in included(a) for k in s['meters']]

def links(s):
    return [k for k,on in s['links'].items() if on]

def factor(s):
    return 1-s.get('loss',0)/100 if s['side']=='DC' and s.get('convert') else 1

def weights(a):
    return {k:factor(s) for s in included(a) for k in s['meters']}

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
    for s in a['sources']:
        check(isinstance(s,dict),'PV-Quelle prüfen')
        check(all(isinstance(s.get(field,False),bool) for field in ('active','quiet','quiet_unavailable','count','hybrid','learn','freeze','convert')),'Schalter der Quelle prüfen')
        k=s.get('id')
        check(isinstance(k,str) and re.fullmatch('[a-zA-Z0-9_-]+',k) and k not in used and k not in ('constructor','__proto__','prototype'),'Quellen-ID prüfen')
        used.add(k)
        check(str(s.get('name','')).strip(),'Name der PV-Quelle fehlt')
        check(s.get('side') in ('AC','DC'),'AC/DC prüfen')
        check(number(s.get('loss',0)) and 0<=s.get('loss',0)<100,'DC-Verlust 0 bis unter 100 %')
        check(isinstance(s.get('links'),dict) and set(s['links'])<=set(inv),'Wechselrichterzuordnung prüfen')
        check(all(isinstance(v,bool) for v in s['links'].values()),'Zuordnung prüfen')
        check(isinstance(s.get('meters'),list),'Sensorliste prüfen')
        for m in s['meters']:sensor(m)
        sensor(s.get('day'))
        if not s.get('active',True):continue
        check(s['meters'] and all(s['meters']),'Reine PV-Leistung fehlt · '+s['name'])
        check(not protected.intersection(s['meters']),'AC-Saldo, Haus, Netz oder Batterie als PV-Quelle unzulässig')
        check(not s.get('mixed'),'Gemischter AC-Saldo gehört nur unter Messwerte. Reine PV-Leistung wählen.')
        check(not s.get('hybrid') or a.get('ac'),'Hybrid-AC unter Messwerte fehlt')
        if s['side']=='DC' and (s.get('count',True) or s.get('learn')):
            check(s.get('convert') and 'loss' in s,'DC-Umrechnung und Wandlungsverlust prüfen')
        if s.get('count',True):
            check(not known.intersection(links(s)),'Wechselrichter mehrfach in PV-Summe enthalten')
            known.update(links(s))
            if s.get('day'):
                check(s['day'] not in days,'Tagesertrag doppelt')
                days.add(s['day'])
        if s.get('learn'):
            check(set(links(s)) <= {i['id'] for i in active(a)[1]},'Lernen nur mit aktiven Wechselrichtern und Flächen')
            check(links(s) and not learned.intersection(links(s)),'Lernen erfordert eindeutige Wechselrichterzuordnung')
            learned.update(links(s))
    power=ids(a)
    check(len(power)==len(set(power)),'PV-Leistung doppelt')
    for s in included(a):
        for i in inv.values():
            if i.get('sensor') in power and i['id'] in links(s):
                check(i['sensor'] in s['meters'] and len(links(s))==1,'Gesamtzähler und Einzelgerät überlappen')
