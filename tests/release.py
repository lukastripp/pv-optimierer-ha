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

from tempfile import TemporaryDirectory
from custom_components.pv_optimizer import dashboard as dash
class Missing(Exception): pass
class Panels:
    DATA_PANELS = "panels"
    @staticmethod
    def async_register_built_in_panel(hass, component, **kw):
        assert component == 'lovelace'
        hass.data['panels'][kw['frontend_url_path']] = kw
    @staticmethod
    def async_remove_panel(hass, slug):
        hass.data['panels'].pop(slug)
class Dashboard:
    saved = {}
    def __init__(self, hass, config):
        self.config = config
    async def async_load(self, force):
        if self.config['id'] not in self.saved: raise Missing
        return self.saved[self.config['id']]
    async def async_save(self, config):
        self.saved[self.config['id']] = config
class YAML:
    def __init__(self):
        self.items = []
    async def async_get_info(self): pass
    def async_items(self): return self.items
class Resources(YAML):
    async def async_create_item(self, item):
        self.items.append(dict(id=str(len(self.items)),type=item['res_type'],url=item['url']))
    async def async_update_item(self, uid, item):
        next(i for i in self.items if i['id']==uid).update(type=item['res_type'],url=item['url'])
    async def async_delete_item(self, uid):
        self.items.remove(next(i for i in self.items if i['id']==uid))
sys.modules['homeassistant.components'].frontend=Panels
sys.modules['homeassistant.components.lovelace.const']=NS(LOVELACE_DATA='ll', ConfigNotFound=Missing)
sys.modules['homeassistant.components.lovelace.dashboard']=NS(LovelaceStorage=Dashboard)
sys.modules['homeassistant.core']=NS(callback=lambda f:f)
async def test_dashboard(path):
    cleanups=[]
    entry=NS(entry_id='unique',async_on_unload=cleanups.append)
    resources=Resources()
    ll=NS(dashboards={},resources=resources)
    ha.config.path=lambda name:str(path/name)
    ha.data={'ll':ll,'panels':{}}
    async def install():
        await dash.install(ha,entry,server.VERSION)
    await install()
    file=path/'www/community/pv-optimierer/pv-optimierer.js'
    assert file.read_bytes()==(root/'frontend/pv-optimierer.js').read_bytes()
    assert resources.items[0]['url'].startswith(dash.BUNDLE)
    cfg=await ll.dashboards[dash.SLUG].async_load(False)
    assert cfg['views'][0]['cards'][0]['type']=='custom:pv-optimierer'
    cfg['title']='Custom'
    cleanups.pop()()
    assert not ll.dashboards and not ha.data['panels']
    ha.data={'ll':ll,'panels':{}}
    for url in ['/local/pv-optimierer.js?v=old','/local/other.js']:
        await resources.async_create_item(dict(res_type='module',url=url))
    file.write_bytes(b'/* PV Optimierer | Home Assistant Lovelace | old */')
    await install()
    await install()
    assert file.read_bytes()==(root/'frontend/pv-optimierer.js').read_bytes()
    assert [i['url'] for i in resources.items]==[dash.LOCAL+'?v='+server.VERSION,'/local/other.js']
    assert (await ll.dashboards[dash.SLUG].async_load(False))['title']=='Custom'
    assert len(cleanups)==1
    cleanups.pop()()
    ll.dashboards['my-site']=NS(config={'title':'PV Optimierer'})
    await install()
    assert not cleanups
    file.write_bytes(b'custom')
    try: dash.copy_card(path/'www')
    except OSError: pass
    else: raise AssertionError('custom file overwritten')
    assert file.read_bytes()==b'custom'
    assert not await dash.register_resource(YAML(),dash.LOCAL)
with TemporaryDirectory() as base:
    asyncio.run(test_dashboard(Path(base)))
print('OK clean install, upgrade, duplicate removal, preserved dashboard, YAML and custom file')
