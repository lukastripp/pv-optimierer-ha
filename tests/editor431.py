"""Optional Chromium smoke test using an HA double."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import json
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    page=browser.new_page(viewport=dict(width=390,height=844))
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content('<body></body>')
    page.add_script_tag(path=str(next(Path('custom_components/pv_optimizer/frontend').glob('*.js'))))
    page.evaluate("""plant=>{
      customElements.define('ha-selector',class extends HTMLElement{});
      const e=window.editor=document.createElement('pv-optimierer-editor');
      document.body.append(e);
      e.setConfig({type:'custom:pv-optimierer'});
      e.hass={config:{},language:'de',states:{'sensor.pv':{state:'1000',attributes:{unit_of_measurement:'W'}}},callWS:async m=>({revision:1,plant:m.plant||plant,synced:100,versions:[]})};
      e.addEventListener('config-changed',()=>window.saved=true);
    }""",json.loads(Path('tests/plant.json').read_text()))
    page.locator('#energy440 > summary').click(timeout=3000)
    page.locator('#sources > summary').click(timeout=3000)
    page.locator('#sources details > summary').first.click()
    page.locator('[data-path="sources.0.side"]').select_option('DC')
    page.locator('[data-path="sources.0.convert"]').check()
    assert '970 W AC' in page.locator('[data-estimate]').inner_text()
    page.locator('[data-path="sources.0.loss"][type=number]').fill('2')
    assert '980 W AC' in page.locator('[data-estimate]').inner_text()
    page.locator('[data-path="sources.0.side"]').select_option('AC')
    assert '980' not in page.locator('[data-estimate]').inner_text()
    page.locator('[data-act=save]').click()
    assert page.evaluate('window.saved') and not errors,errors
    browser.close()
    print('OK Chromium 390 px, HA double, editor migration, DC checkbox, 970/980 W, AC, config-changed')
