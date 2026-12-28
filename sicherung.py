"""Generate a consistent backup or restored copy, never overwrite a database."""
import argparse
import sqlite3
import json
from pathlib import Path
from contextlib import closing

GROUPS={'models':['models','stats','reject','shade'],'archive':['actual','archive','archive_summary'],'logs':['logs'],'power':[]}

def state(db):
    if db.execute('pragma quick_check').fetchone()!=('ok',):
        raise ValueError('SQLite beschädigt')
    data=json.loads(db.execute('select payload from state where id=1').fetchone()[0])
    db.execute('select minute,sensor,kw from power limit 1')
    if not {'profile','plant','revision'}<=data.keys():
        raise ValueError('Unbekannte Datei')
    return data

def build(source,target,backup=None,groups=()):
    if bool(backup)!=bool(groups):
        raise ValueError('Teilwiederherstellung braucht Quelle und Bereiche')
    with closing(sqlite3.connect(source.resolve().as_uri()+'?mode=ro',uri=True)) as src:
        target.touch(exist_ok=False)
        try:
            with closing(sqlite3.connect(target)) as dst:
                src.backup(dst)
                data=state(dst)
                if backup:
                    with closing(sqlite3.connect(backup.resolve().as_uri()+'?mode=ro',uri=True)) as old, dst:
                        snap=state(old)
                        if data['plant']!=snap['plant'] or data['profile']!=snap['profile']:
                            raise ValueError('Anlagenprofile weichen ab')
                        for group in groups:
                            if group=='archive' and (data['revision']!=snap['revision'] or data.get('timeline')!=snap.get('timeline')):
                                raise ValueError('Archivrevision weicht ab')
                            if group=='power':
                                dst.executemany('insert or ignore into power values(?,?,?)',old.execute('select minute,sensor,kw from power'))
                            for k in GROUPS[group]:
                                if group=='archive':
                                    if k!='archive_summary':data[k]={**snap.get(k,{}),**data.get(k,{})}
                                    else:data.pop(k,None)
                                    continue
                                data.pop(k,None)
                                if k in snap:data[k]=snap[k]
                        dst.execute('update state set payload=? where id=1',(json.dumps(data),))
                state(dst)
        except Exception:
            target.unlink(missing_ok=True)
            raise

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('source',type=Path)
    p.add_argument('target',type=Path)
    p.add_argument('--backup',type=Path)
    p.add_argument('--groups',nargs='+',choices=GROUPS,default=[])
    build(**vars(p.parse_args()))
