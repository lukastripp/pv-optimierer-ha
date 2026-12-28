"""Render the actual documentation Jinja templates with representative HA states."""
from html import unescape
from pathlib import Path
import re
import subprocess
from jinja2 import Environment

js = """
const fs=require('fs');
global.window=global;global.HTMLElement=class{};global.customElements={get(){},define(){}};
eval(fs.readFileSync('custom_components/pv_optimizer/frontend/pv-optimierer.js','utf8').replace(/\\}\\)\\(\\);\\s*$/, 'global.help=templateLibrary472(false);})();'));
process.stdout.write(help);
"""
doc = subprocess.check_output(['node', '-e', js], text=True)
codes = [unescape(x) for x in re.findall(r'<pre><code>(.*?)</code></pre>', doc, re.S)]
assert len(codes) == 8
env = Environment()
templates = [env.from_string(x) for x in codes]
def render(i, data):
    return templates[i].render(states=lambda id: data.get(id, ('unavailable', None))[0],
        state_attr=lambda id, key: data.get(id, ('unavailable', None))[1]).strip()
def value(i,data,expected):
    assert abs(float(render(i,data))-expected)<1e-6,(i,render(i,data),expected)
value(0,{'sensor.inverter_1_yield_today':('1500','Wh'),'sensor.inverter_2_yield_today':('2.5','kWh')},4)
assert render(0,{'sensor.inverter_1_yield_today':('1500','Wh')})=='None'
dc={'sensor.hybrid_mppt1_yield_today':('1000','Wh'),'sensor.hybrid_mppt2_yield_today':('3','kWh')}
value(1,dc,4);value(2,{**dc,'sensor.micro_yield_today':('500','Wh')},4.5)
home={'sensor.micro_ac_power':('49','W'),'sensor.hybrid_net_ac_power':('0.579','kW'),'sensor.grid_power':('0','W')}
value(3,home,628)
value(3,{**home,'sensor.grid_power':('7000','W'),'sensor.hybrid_net_ac_power':('-6.2','kW')},849)
assert render(3,{**home,'sensor.grid_power':('0','kWh')})=='None'
assert render(3,{**home,'sensor.grid_power':('-1','kW')})=='None'
value(3,{**home,'sensor.grid_power':('-650','W')},0)
value(4,{'sensor.pv_ac_power':('300','W'),'sensor.grid_power':('0.2','kW'),'sensor.battery_net_ac_power':('-100','W')},400)
value(5,{'sensor.grid_import_today':('8','kWh'),'sensor.grid_export_today':('100','Wh'),'sensor.hybrid_ac_output_today':('2','kWh'),'sensor.micro_yield_today':('500','Wh'),'sensor.battery_grid_charge_today':('6','kWh')},4.4)
for i,expected in [(6,0),(7,500)]:
    value(i,{'sensor.grid_power':('-0.5','kW')},expected)
    assert render(i,{'sensor.grid_power':('unavailable','W')})=='None'
print('OK 8 Jinja examples, units, missing values, grid charging, daily energy, polarity')
