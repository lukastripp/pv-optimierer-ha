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
         if(m.action==='browse')return {tables:{},sensors:[],rows:[],columns:[],points:[]};
         if(m.action==='read')return {version:'4.7.1b2',revision:11,plant,updated:0,profile:{latitude:51,longitude:7},database:{total:0,size:4096,free:0,page:4096,at:Date.now()/1000,write:{},meters:{},trend:[]},logs:[]};
         return {}
        }};
      c.hass=h;c.tick(true)
    }""",json.loads(Path('tests/plant.json').read_text()))
    page.wait_for_timeout(500)
    assert not errors,errors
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
    assert not errors,errors
    print('OK live assistant, step changes and contextual help',width)
    page.close()
 b.close()
