"""Offline release checks. No credentials, real installation or HTTP required."""
exec(open('tests/run.py').read().split('def fixture(')[0])
root=Path('custom_components/pv_optimizer')
manifest=json.loads((root/'manifest.json').read_text())
assert manifest['version']==server.VERSION and manifest['codeowners']==['@lukastripp']
assert manifest['domain']==root.name
def structure(o):
    if isinstance(o,str):
        assert o.strip()
        return str
    return {k:structure(v) for k,v in o.items()}
keys=structure(json.loads((root/'strings.json').read_text()))
files=list((root/'translations').glob('*.json'))
assert len(files)==12
for f in files:
    assert structure(json.loads(f.read_text()))==keys
for name in ['icon','dark_icon','logo','dark_logo']:
    data=(root/'brand'/(name+'.png')).read_bytes()
    assert data.startswith(b'\x89PNG') and min(int.from_bytes(data[i:i+4],'big') for i in [16,20])>=256
sys.modules['homeassistant.components.http']=NS(StaticPathConfig=lambda *a:a)
async def register(paths):
    assert len(paths)==1
    url,path,cache=paths[0]
    assert url=='/pv_optimizer/pv-optimierer.js' and Path(path).read_bytes()==(root/'frontend/pv-optimierer.js').read_bytes() and cache is False
ha.http=NS(async_register_static_paths=register)
assert asyncio.run(server.async_setup(ha,{}))
print('OK 12 locales, manifest, brand files and card path with HA mock')

sys.path.insert(0, 'scripts')
from publish import release_plan
assert release_plan('dev','dev','4.7.0b1') == ['--prerelease','--latest=false']
assert release_plan('main','stable','4.7.0') == ['--latest']
for branch, channel, version in [('main','dev','4.7.0b1'),('dev','stable','4.7.0'),
                                 ('dev','dev','4.7.0'),('main','stable','4.7.0b2'),
                                 ('feature','stable','4.7.0'),('dev','dev','4.7.0b0')]:
    try:
        release_plan(branch,channel,version)
    except ValueError:
        continue
    raise AssertionError((branch,channel,version))
print('OK dev/stable release guards')
