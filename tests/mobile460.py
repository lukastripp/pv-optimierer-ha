"""Run from release folder using Chromium and synthetic HA events."""
from shutil import which
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=which('google-chrome') or which('chromium'),args=['--no-sandbox'])
 for width,height in [(390,760),(820,600),(1400,600)]:
    page=b.new_page(viewport=dict(width=width,height=height))
    errors=[]
    page.on('pageerror',lambda e:errors.append(e.stack or str(e)))
    page.set_content('<body></body>')
    page.add_script_tag(path=str(next(Path('custom_components/pv_optimizer/frontend').glob('*.js'))))
    page.evaluate("""plant=>{
      const c=window.c=document.createElement('pv-optimierer');
      document.body.append(c);
      c.setConfig({type:'custom:pv-optimierer',...plant});
      const states={};
      for(const [k,v] of Object.entries({pv:300,one:300,grid:200,ac:0,soc:15,bat:0}))
       states['sensor.'+k]={state:String(v),attributes:{unit_of_measurement:k==='soc'?'%':'W'},last_updated:new Date().toISOString()};
      window.requests=[];
      const h=window.h={states,config:{time_zone:'Europe/Berlin'},language:'de',user:{id:'a',is_admin:true},
        callWS:async m=>{
         requests.push(m.action);
         if(m.action==='refresh_weather')return 'ok';
         if(m.action==='day_totals')return {day:new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),until:Math.floor(Date.now()/60000)*60,expected:100,totals:{pv:{kwh:2.83,minutes:99}}};
         if(m.action==='browse')return {tables:{},sensors:[],rows:[],columns:[],points:[]};
         if(m.action==='edit')return {revision:11,plant,synced:100,versions:[]};
         if(m.action==='read')return {version:'4.7.3b1',revision:11,plant,updated:0,profile:{latitude:51,longitude:7},database:{total:0,size:4096,free:0,page:4096,at:Date.now()/1000,write:{},meters:{},trend:[]},logs:[]};
         return {}
        }};
      c.hass=h;c.tick(true)
    }""",json.loads(Path('tests/plant.json').read_text()))
    page.wait_for_timeout(500)
    assert not errors,errors
    page.wait_for_function("c.el.textContent.includes('Heute ≈ 2,83 kWh') && c.el.textContent.includes('SQLite · Lücken')",timeout=3000)
    page.evaluate("""()=>{window.plot=c.el.querySelector('svg');window.scrollTo(0,490);window.y0=scrollY;
     for(let i=0;i<6;i++){h.states['sensor.pv']={...h.states['sensor.pv'],state:String(400+i)};c.tick(false)}
     h.states['sensor.pv']={...h.states['sensor.pv'],state:'unavailable'};c.tick(false)}""")
    page.wait_for_timeout(120)
    assert page.evaluate("y0>0&&scrollY===y0&&plot.isConnected&&c.model.v.pv===.405&&c.model.held.has('sensor.pv')&&!c.model.notes.join().includes('sensor.pv')")
    page.evaluate("""()=>{c.lastGood.get('sensor.pv').since-=10001;c.tick(false)}""")
    page.wait_for_function("c.model.v.pv===null&&c.model.notes.join().includes('sensor.pv')",timeout=3000)
    page.evaluate("""()=>{h.states['sensor.pv'].state='624';c.tick(false);c.nav.children[5].click()}""")
    page.wait_for_timeout(150)
    assert not errors,errors
    page.locator('[data-db-tab="2"]').click(timeout=2500)
    page.locator('select[data-opt=kind]').select_option('growth',timeout=2500)
    page.evaluate("""()=>{window.sel=c.el.querySelector('select[data-opt=kind]');sel.focus();window.y1=scrollY;
      for(let i=0;i<5;i++){h.states['sensor.pv'].state=String(i);c.tick(false)}
      c.metTime=0;c.tick(true)}""")
    page.wait_for_function("!c.inMotion&&!c.paintPending",timeout=3000)
    assert page.evaluate("sel.isConnected&&sel.value==='growth'&&c.shadowRoot.activeElement===sel&&scrollY===y1")
    page.locator('[data-cmd=weatherNow]').click(timeout=2500)
    page.wait_for_function("requests.includes('refresh_weather')",timeout=3000)
    assert not errors,errors
    print('OK Chromium',width,height,'scroll, grace, recovery, DB selection/focus, manual weather')
    page.set_default_timeout(3000)
    page.locator('.commission summary').click()
    for step in (1,2,3,0):
        page.locator('.checksteps button').nth(step).click()
        assert page.locator('.checksteps button').nth(step).get_attribute('aria-pressed')=='true'
        assert page.evaluate("c.el.querySelector('.commission').scrollWidth<=c.el.querySelector('.commission').clientWidth+2")
    page.evaluate("c.tick(false)")
    assert page.locator('.commission').get_attribute('open') is not None
    page.locator('.commission [data-guide-jump]').first.click()
    assert page.locator('.guide details[open]').count()>=1
    page.locator('[data-guide-jump=setup-472]').click()
    assert page.locator('[data-detail=setup-472][open]').count()==1
    pre=page.locator('[data-detail=setup-472] pre')
    assert pre.evaluate("e=>getComputedStyle(e).userSelect")== 'text'
    page.evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}})")
    page.locator('[data-detail=setup-472] [data-copy472]').click()
    assert page.evaluate('copied')==pre.inner_text()
    assert 'Kopiert' in page.locator('[data-detail=setup-472] [role=status]').inner_text()
    assert not errors,errors
    print('OK live assistant, step changes and contextual help',width)
    # Embedded editor on an existing dashboard.
    page.get_by_role('button',name='Anlage bearbeiten').click()
    page.locator('pv-optimierer-editor .hero').wait_for()
    assert page.evaluate("c.inlineEditor.a.planes.length>0")
    page.evaluate('''()=>{
      const ed=c.inlineEditor,a=ed.a;
      window.originalStates=structuredClone(h.states);
      a.planes.find(p=>p.id==='vw').active=true;
      a.sources=[{id:'hybrid-test',name:'Hybrid Test',active:true,meters:['sensor.ac'],side:'AC',convert:false,loss:3,links:{hybridK:true},count:true,hybrid:true,quiet:true,quiet_unavailable:true}];
      a.ac='sensor.ac';
      a.batteries[0].link='hybridK';a.batteries[0].included=true;
      for(const [id,value] of [['sensor.ac',330],['sensor.bat',360]])h.states[id]={state:String(value),attributes:{unit_of_measurement:'W'},last_updated:new Date().toISOString()};
      ed.render();
      ed.shadowRoot.querySelector('#energy440').open=true;ed.shadowRoot.querySelector('#sources').open=true;ed.shadowRoot.querySelector('#hybrid-test').open=true;
    }''')
    page.locator('[data-path="sources.0.side"]').select_option('HYBRID_AC')
    assert page.locator('[data-mixed="sources.0."]').is_visible()
    assert page.locator('[data-path="sources.0.quiet"]').is_disabled()
    assert not page.locator('[data-path="sources.0.quiet"]').is_checked()
    assert 'PV geschätzt' in page.locator('[data-estimate="sources.0."]').inner_text()
    assert '0 W' in page.locator('[data-estimate="sources.0."]').inner_text()
    page.evaluate('''()=>{const ed=c.inlineEditor;h.states=originalStates;ed.a=JSON.parse(ed.baseline);ed.render()}''')
    page.get_by_role('button',name='Schließen',exact=True).click()
    assert not page.evaluate("requests.includes('save')")
    # New HA instance, same minimal card as the automatic dashboard.
    page.evaluate('''()=>{
      window.profile=null;window.writes=0;
      h.config.latitude=51;h.config.longitude=7;
      h.callWS=async m=>{
       if(m.action==='save'){writes++;profile=m.plant}
       if(['read','edit','save'].includes(m.action))return {revision:writes,plant:profile,synced:writes?Date.now():0,versions:[],logs:[],updated:0};
       return {};
      };
      c.ui.page=0;c.setConfig({type:'custom:pv-optimierer',pv_language:'auto'});
    }''')
    page.locator('.start471').wait_for()
    page.locator('.primary471').click()
    page.locator('pv-optimierer-editor #site[open]').wait_for()
    assert page.locator('.setup472 progress').get_attribute('value')=='1'
    assert page.locator('[data-act=save]').count()==0
    page.locator('[data-act=setupNext472]').click()
    page.locator('#plant440[open] [data-act=wizard]').click()
    page.locator('[data-act=next440]').click()
    page.locator('[data-act=next440]').click()
    page.locator('[data-path="guide440.power"]').fill('0.8')
    page.locator('[data-act=next440]').click()
    page.locator('[data-path="guide440.mode"]').select_option('own')
    page.locator('[data-sel="guide440.inv.sensor"]').select_option('sensor.one')
    page.locator('[data-act=next440]').click()
    page.locator('[data-act=next440]').click()
    assert page.evaluate('c.inlineEditor.a.inverters.length===1 && c.inlineEditor.a.sources.length===1 && writes===0')
    page.locator('[data-act=setupNext472]').click()
    assert page.locator('#sources[open]').count()==1
    page.locator('[data-act=setupNext472]').click()
    assert page.locator('#batteries[open]').count()==1
    page.locator('[data-act=setupNext472]').click()
    page.locator('[data-sel=grid]').select_option('sensor.grid')
    page.locator('[data-act=setupNext472]').click()
    assert page.locator('#meters[open]').count()==1
    page.locator('[data-act=setupNext472]').click()
    assert 'Haus 500 W' in page.locator('[data-draft472]').inner_text()
    page.locator('[data-act=setupNext472]').click()
    assert 'sensor.one' in page.locator('[data-draft472]').inner_text()
    assert page.evaluate('writes===0')
    page.locator('[data-act=setupAdvanced472]').click()
    assert page.evaluate('c.inlineEditor.a.sources[0].meters[0]==="sensor.one" && writes===0')
    page.once('dialog',lambda dialog:dialog.accept())
    page.get_by_role('button',name='Schließen',exact=True).click()
    with page.expect_file_chooser() as picker:
        page.locator('[data-plant="import"]').click()
    picker.value.set_files('tests/plant.json')
    page.wait_for_function('c.inlineEditor?.a?.planes?.length>0 && !c.inlineEditor.initialFile')
    assert page.evaluate('writes===0')
    page.locator('[data-act=save]').click()
    page.wait_for_function('writes===1 && !c.inlineEditor && c.rev===1')
    page.locator('.main svg').first.wait_for()
    assert not page.locator('.start471').count()
    page.locator('[data-plant="check"]').click()
    page.locator('.commission[open]').wait_for()
    page.evaluate('''()=>{h.user={id:'guest',is_admin:false};c.hass=h;c.openPlant();}''')
    assert page.evaluate('!c.inlineEditor && c.editPlant.hidden')
    assert not errors,errors
    print('OK direct editor, welcome, import draft, save, assistant, guest access',width)
    page.close()
 b.close()
