const fs=require("fs"),assert=require("node:assert/strict");
global.window=global;global.HTMLElement=class{};global.customElements={get(){},define(){}};
global.CustomEvent=class{constructor(type,opts){Object.assign(this,opts,{type})}};
global.crypto ||= require("node:crypto").webcrypto;
eval(fs.readFileSync("custom_components/pv_optimizer/frontend/pv-optimierer.js","utf8").replace(/\}\)\(\);\s*$/,"global.api={extrasCSS,dbPlot,gridFlow,foldStats,gridHistory,selectWindow,planner,prepareSources,newSource,syncIdle,batteryView4,databaseView,outlook4,parts,history4,migrate,runtime,live,PVEditor,PVCard,screen,diagnostics,fortnight,weather,planning,days,scaleFor,curves,guide,isEnglish,english,filterLogs,arrayCards,liveLog,cycleStats,timing,archiveView};})();"));
const {migrate,runtime,live,PVEditor,screen,diagnostics,fortnight,weather,planning,days}=api;
const h={config:{latitude:51,longitude:7},states:{},language:"de",user:{is_admin:true}};
const raw={type:'custom:pv-optimierer',location:'Demo',lat:51.00,lon:8.00,weather:true,mode:'roof',pv:['sensor.pv'],capacity:17.75,ac:'sensor.ac',grid:'sensor.grid',bat:'sensor.bat',soc:'sensor.soc',
planes:[['uw',90,310],['us',30,220],['so',15,135],['sw',15,315],['gw',30,300],['gs',2,245],['go',30,120]].map(([id,tilt,azimuth])=>({id,name:id,tilt,azimuth})),
inverters:[{go:.45,gw:.45},{us:.83},{gs:1.305},{go:.87,gw:.87},{us:1.35},{uw:.89},{so:.9,sw:.9},{us:1.8}].map((parts,i)=>({name:'WR'+i,limit:[.8,.8,1.6,1.6,1.6,1.6,2,2][i],parts})),
vordach:{id:'vw',name:'West',kwp:2.76,limit:8.5,tilt:10,azimuth:313},channels:['sensor.one']};
const a=migrate(raw,h);
if(process.argv.includes('--fixture'))fs.writeFileSync('tests/plant.json',JSON.stringify(a,null,2));
const c=runtime(a,h);
assert.equal(c.inverters.length,8);assert.equal(c.channels[0],'sensor.one');
assert.equal(c.planes.reduce((s,p)=>s+p.kwp,0).toFixed(3),'10.615');
for(const [k,v] of Object.entries({pv:2800,ac:-1800,grid:-300,bat:-1700,soc:50,eco:100}))h.states['sensor.'+k]={state:String(v),attributes:{unit_of_measurement:k==='soc'?'%':'W'}};
const v=live(c,h.states);
assert.equal(v.pv,2.8);assert.equal(v.house.toFixed(2),'0.70');
const simple={...a,ac:'',batteries:[]};
assert.equal(live(runtime(simple,h),h.states).house,2.5);
const b=structuredClone(a);b.batteries.push({...a.batteries[0],id:"eco",name:"Eco",included:false,power:"sensor.eco",coupling:"AC"});
assert.equal(live(runtime(b,h),h.states).house.toFixed(2),'0.80');
b.planes.at(-1).active=true;b.inverters.at(-1).sensor='sensor.eco';
assert.equal(live(runtime(b,h),h.states).pv,2.9);
const now=Date.now(),d=JSON.parse(fs.readFileSync("tests/.weather.json")),met=weather(c,d);
assert.ok(met.size>=330);
const hist=new Map(),m={now,c,met,hist,v,notes:[],states:h.states};
for(const w of [360,820,1420])for(let page=0;page<=3;page++){
 const svg=screen(w,m,{page,day:0,n:2});assert(!/NaN|Infinity/.test(svg));assert(svg.includes('svg'))
}
assert(diagnostics({ha:h},m,d).includes("Live"));
assert(fortnight({...m,errorByLead:{1:[20,1,1,.4]}}).includes('MAE'));
assert.equal(fortnight(m).match(/class="bar"/g).length,14);
assert.equal(planning(m,2),null);
for(const [date,length] of [['2026-03-29',23],['2026-10-25',25]])assert.equal(days(Date.parse(date+'T12:00Z'))[0].length,length);
const {scaleFor,curves,guide,isEnglish,english,filterLogs,arrayCards,liveLog}=api;
for(const peak of [0,.003,.022,.09,.9,1,7.99,90,120,8888]){
 const {top,step}=scaleFor(peak);assert(top>peak&&top===step*4&&(!peak||top/peak<1.6));
}
assert.equal(scaleFor(.9).top,1);
assert(isEnglish({pv_language:'en'},h));
assert(!isEnglish({pv_language:'de'},{language:'en'}));
assert(isEnglish({pv_language:'auto'},{language:'en-GB'}));
assert.equal(english('Prognose vollständig gespeichert'),'Forecast saved');
assert.equal(english('Erzeugung & Verbrauch'),'Generation & load');
assert.equal(english('Übersicht'),'Overview');
assert.equal(english('Wechselrichter'),'Inverter');
for(const en of [false,true]){
 const help=guide(en);assert.equal(help.match(/<details/g).length,42);assert(help.includes(en?'Backup &amp; restore':'Sichern &amp; Wiederherstellen'));
 assert(help.includes('class="helpbox setup"')&&help.includes('class="helpbox manual"'));
 const titles=en?['Overview','Arrays','Hours','14 days','How-To','Diagnostics']:['Übersicht','Teilflächen','Stunden','14 Tage','How-To','Diagnose'];
 titles.forEach((v,i)=>{
  const body=help.split('data-detail="tab-'+i+'"')[1].split('</details>')[0];
  assert(body.includes('<span>'+v+'<small>'));
  assert(body.includes(i===4?'data-guide-jump="setup-0"':'data-guide-page="'+i+'"'));
  assert.equal(body.match(/<li>/g).length,i===4?3:4);
 });
 assert(help.includes(en?'0.85 kWh':'0,85 kWh'));
 assert(help.includes(en?'factor of 0.75':'Faktor 0,75'));
 const series=new Map(days(now)[0].map((t,j)=>[t,{planes:[j===12?.9:0]}]));
 const chart=curves({...m,met:series,en},0);
 assert(chart.includes('1000')||chart.includes('1.000')||chart.includes('1,000'));
 assert(chart.includes('kWh')&&chart.includes('data-tip')&&!chart.includes('NaN'));
 assert(!curves({...m,met:series,en},0,1).includes('900 W'));
}
assert.equal(arrayCards({ui:{day:1},zoom:1},m).match(/data-zoom/g).length,7);
const logs=[{time:now,message:'Prognose vollständig gespeichert',level:'info'},{time:now+1,message:'Test <x>',level:'warning',category:'model'}];
assert.equal(filterLogs(logs,'weather','PROGNOSE',false).length,1);
assert.equal(filterLogs(logs,'model','',false).length,1);
assert.equal(filterLogs(logs,'all','forecast',true).length,1);
assert.equal(filterLogs(logs,'error','',true).length,0);
function element(){return {dataset:{},children:[],value:'',nodes:{},setAttribute(k,v){this[k]=v},append(n){this.children.push(n)},querySelectorAll(){return this.children},querySelector(k){return this.nodes[k]??=element()}}}
global.document={createElement:element};
let attached=0;const card={el:{after(){attached++}}};
liveLog(card,logs,false);
const box=card.consoleBox,input=box.querySelector('[type=search]'),area=box.querySelector('.lines');
assert(area.innerHTML.includes('&lt;x&gt;'));
box.querySelector('.filters').children[1].onclick();
assert(!area.innerHTML.includes('Test'));
input.value='TEST';input.oninput();assert(area.innerHTML.includes('Keine passenden'));
box.querySelector('.filters').children[0].onclick();
assert(area.innerHTML.includes('Test'));
liveLog(card,[...logs,{time:now+2,level:'debug',message:'Test B'}],true);
assert.equal(attached,1);assert.equal(input.value,'TEST');assert(area.innerHTML.includes('Test B'));
delete global.document;
console.log('OK · zoom, small power scales, time axis, bilingual help, local log filters, search retention and live append');

let openedTab,focused,scrolled;
const topics=Array.from({length:6},(_,i)=>({dataset:{detail:'tab-'+i},querySelector:()=>({focus:()=>focused=i}),scrollIntoView:()=>scrolled=i}));
const demo=Object.assign(Object.create(api.PVCard.prototype),{ui:{page:0},draw(){},el:{querySelectorAll:()=>topics},
 nav:{querySelectorAll:()=>topics.map((_,i)=>({click:()=>openedTab=i,focus(){}})),scrollIntoView(){}}});
for(let i=0;i<6;i++){
 demo.jumpToHelp('tab-'+i);
 assert.equal(demo.ui.page,4);assert(topics[i].open);assert.equal(focused,i);assert.equal(scrolled,i);
}
const series=(a,b,k='sum')=>[{start:0,[k]:a},{start:86400000,[k]:b}];
const stats=api.cycleStats({batteries:[{id:'p',ein:'i',eout:'o',soc:'s',net:10}]},{i:series(3,13),o:series(4,13),s:series(50,51,'mean')});
assert.equal(stats.p.eff,90);assert.equal(stats.p.loss,1);
assert(api.archiveView({archive:{rows:[['date',0,1,3,3,2,2,true]]}},false).includes('date'));
assert.equal(api.timing({pv:['sensor.a'],grid:'sensor.b',extras:[],batteries:[]},{'sensor.a':{last_updated:new Date(now-300000).toISOString()},'sensor.b':{last_updated:new Date(now).toISOString()}},now).lag,300);
console.log('OK · 42 help chapters, meter timing, archive view and efficiency');
let events=[],count=0;
const dummy={scrollTop:0,querySelectorAll:()=>[],querySelector:()=>({}),getElementById:()=>null};
const ed=Object.assign(Object.create(PVEditor.prototype),{h,a,raw,d:{revision:0,versions:[]},shadowRoot:dummy,dispatchEvent:e=>events.push(e)});
ed.render();assert(dummy.innerHTML.includes('synchronisieren'));
h.callWS=async msg=>{assert.equal(msg.action,'save');return {revision:1,plant:a,synced:++count}};
(async()=>{
 for(const index of [0,1,2,3,5]){
  await demo.command({target:{closest:()=>({dataset:{guidePage:String(index)}})}});
  assert.equal(openedTab,index);
 }
 console.log('OK · seven setup topics and six individual tab chapters in DE/EN, direct help and return navigation');
 assert(dummy.innerHTML.includes('Noch keine ältere Revision'));
 ed.raw={...raw,pv_language:'en'};ed.render();assert(dummy.innerHTML.includes('No earlier revision'));
 await ed.save();await ed.save();
 assert.equal(events[0].detail.config.pv_language,'en');
 assert(dummy.innerHTML.includes('Back up plant'));
 const saved=JSON.stringify(ed.d.plant);
 await ed.import({name:'demo.json',text:async()=>saved});
 assert.equal(ed.a.planes.length,8);
 assert.equal(JSON.stringify(ed.d.plant),saved);assert.equal(events.length,2);
 h.callWS=async msg=>{assert.equal(msg.action,'restore');assert.equal(msg.target,1);return {revision:3,synced:3,plant:a}};
 ed.d.revision=2;await ed.save(1);assert.equal(events.pop().detail.config.revision,3);
 assert.equal(events.length,2);
 assert.equal(events[0].type,'config-changed');assert(events[0].bubbles&&events[0].composed);
 assert.equal(events[0].detail.config.type,raw.type);assert.notDeepEqual(events[0].detail.config,events[1].detail.config);
 h.callWS=async()=>{throw Error('offline')};await ed.save();assert.equal(events.length,2);
 console.log('OK · migration, battery, weather, 12 SVG views, editor, diagnostics, 14 days, DST, repeated save and failure')
})().catch(e=>{console.error(e);process.exitCode=1})
{
 const H=3600000,base=Math.floor(now/H)*H,met=new Map(),hist=new Map();
 for(let i=-48;i<49;i++){
   const t=base+i*H;
   if(i<0)hist.set(t,{t,...api.parts(t),house:.5});
   else met.set(t,{solar:i<24?10:0});
 }
 const rows=api.outlook4({...m,now:base,met,hist});
 assert.equal(rows.length,48);assert.equal(rows.at(-1).until,base+48*H);
 assert(rows.every(x=>x.soc>=0&&x.soc<=100.001));assert(rows[22].soc>rows[47].soc);
 assert(api.batteryView4({...m,now:base,met,hist}).includes("polyline"));
 const reserve={...c,batteries:c.batteries.map(b=>({...b,min:60}))};
 const low=api.outlook4({...m,c:reserve,now:base,met:new Map([[base,{solar:0}]]),hist});
 assert.equal(low[0].soc,50);assert(low[0].net<0);
 met.delete(base+3*H);assert.equal(api.outlook4({...m,now:base,met,hist}).length,3);
 console.log('OK 48h, sparse history, SOC limits and missing weather')
}
assert.equal(runtime({...a,vordach:raw.vordach,vordach_aktiv:true},h).planes.length,7);
assert.equal(runtime(b,h).planes.length,8);
assert.equal(runtime(b,h).planes.filter(p=>p.id==='vw').length,1);
console.log('OK disabled legacy array ignored, explicit activation counted once')
for(const en of [false,true]){
 const db={at:now/1000,write:{attempt:1,count:1,success:now/1000},total:45,meters:{'sensor.a':{hours:Array(25).fill(45)}},size:500000,free:1000,page:4096,payload:100,disk:1000000,trend:[],start:now/1000};
 const view=api.databaseView({...m,en,c:{...c,house:'sensor.a'}},{database:db});
 assert(view.includes('45/60')&&view.includes('24/24')&&!view.includes('NaN'));
 assert(view.includes(en?'Samples saved':'Messwerte gespeichert'));
 db.write.error='OperationalError';
 assert(api.databaseView({...m,en},{database:db}).includes(en?'Write failed':'Schreibfehler'));
}
console.log('OK database view EN/DE and write errors')
{
 const ids={pv:['sensor.pv'],quiet_pv:['sensor.pv'],grid:'sensor.grid',extras:[],batteries:[]};
 const sample=(state,age)=>({state,attributes:{unit_of_measurement:'W'},last_updated:new Date(now-age*1000).toISOString()});
 const check=(v,mode,age=900,grid=0,config=ids)=>api.timing(config,{'sensor.pv':sample(v,age),'sensor.grid':sample(10,grid)},now,{sky:{mode,at:now/1000}});
 assert.equal(check('0','night').alerts.length,0);
 assert.equal(check('0','low').alerts.length,0);
 assert.equal(check('0','day').alerts.length,1);
 assert.equal(check('0','day',1).alerts.length,0);
 assert.equal(check('0','night',900,190).alerts.length,1);
 assert.equal(check('0','night',900,0,{...ids,quiet_pv:[]}).alerts.length,1);
 assert.equal(check('unavailable','night').alerts.length,1);
 assert.equal(check('43','night').alerts.length,1);
 assert.equal(check('0','night',900,0,{...ids,grid:'sensor.pv'}).alerts.length,1);
 console.log('OK PV idle per meter, unavailable, stale positive, grid, daylight, low light, minimum SOC')
}
{
 const panel={dataset:{}},editor=Object.assign(Object.create(PVEditor.prototype),{a:{pv:['sensor.other_pv'],planes:[],inverters:[]},h:{states:{'sensor.other_pv':{attributes:{friendly_name:'Test PV'}}}},shadowRoot:{querySelector:()=>panel,querySelectorAll:()=>[]}});
 editor.check();
 assert(panel.innerHTML.includes('Test PV')&&panel.innerHTML.includes('sensor.other_pv'));
 const target={dataset:{idle:'sensor.other_pv'},checked:true};
 panel.onchange({target});assert.deepEqual(editor.a.quiet_pv,['sensor.other_pv']);
 target.checked=false;panel.onchange({target});assert.deepEqual(editor.a.quiet_pv,[]);
 assert(guide(false).includes('PV-Ruhemodus einrichten')&&guide(true).includes('Set up PV idle mode'));
 console.log('OK PV idle UI, custom entity ID and bilingual setup guide');
}
{
 const plant=api.prepareSources({...migrate(raw,h),quiet_pv:['sensor.pv'],pv_day:'sensor.day'},h);
 assert.equal(plant.sources.length,1);
 const first=plant.sources[0];
 assert.equal(Object.keys(first.links).length,8);
 assert(first.quiet);assert.equal(first.day,'sensor.day');
 assert.equal(live(runtime(plant,h),h.states).pv,2.8);
 const second={...api.newSource('Hybrid'),meters:['sensor.dc1','sensor.dc2'],side:'DC',hybrid:true,convert:true,loss:5,day:'sensor.dcday'};
 plant.sources.push(second);
 const states={...h.states};
 for(const [id,value,u] of [['dc1',750,'W'],['dc2',.25,'kW'],['day',5,'kWh'],['dcday',2,'kWh']]) states['sensor.'+id]={state:String(value),attributes:{unit_of_measurement:u}};
 const mixed=live(runtime(plant,h),states);
 assert.equal(mixed.pv,3.75);assert.equal(mixed.house.toFixed(2),'0.70');assert.equal(mixed.pvDay,6.9);
 for(const loss of [0,2,3,3.5]){
   second.loss=loss;first.loss=loss;first.convert=true;
   const result=live(runtime(plant,h),states);
   assert.equal(result.gen[0].kw,2.8);
   assert.equal(result.gen[1].kw,1-loss/100);
   assert.equal(result.house.toFixed(2),'0.70');
 }
 second.convert=false;assert.equal(live(runtime(plant,h),states).pv,null);
 second.convert=true;
 second.count=false;assert.equal(live(runtime(plant,h),states).pv,2.8);
 second.count=true;delete states['sensor.dc1'];assert.equal(live(runtime(plant,h),states).pv,null);
 second.active=false;assert.equal(live(runtime(plant,h),states).pv,2.8);
 first.meters=['sensor.another'];api.syncIdle(plant);assert.deepEqual(plant.quiet_pv,['sensor.another']);
 first.quiet=false;api.syncIdle(plant);assert.deepEqual(plant.quiet_pv,[]);
 console.log('OK migration, AC + DC1/DC2, daily yield, hybrid balance, inactive, missing, source exclusion and idle');
}
{
 const src={...api.newSource('Test'),side:'DC',convert:true,meters:['sensor.test']};
 const preview={},slider={},box={dataset:{conversion:'sources.0.'},querySelector:q=>q==='[data-loss]'?slider:null};
 const editor=Object.assign(Object.create(PVEditor.prototype),{raw,h:{...h,states:{'sensor.test':{state:'1000',attributes:{unit_of_measurement:'W'}}}},a:{sources:[src]},shadowRoot:{querySelectorAll:s=>s==='[data-conversion]'?[box]:[],querySelector:s=>s.startsWith('[data-estimate')?preview:null}});
 editor.check();assert.equal(box.hidden,false);assert.equal(slider.hidden,false);assert(preview.textContent.includes('970 W AC'));
 src.loss=2;editor.check();assert(preview.textContent.includes('980 W AC'));
 src.convert=false;editor.check();assert(slider.hidden);assert(!preview.textContent.includes('W AC'));
 src.side='AC';editor.check();assert(box.hidden);
 console.log('OK editor preview and visibility with DOM doubles, DC 970 W / 980 W and AC');
}
{
 const H=3600000, start=Date.UTC(2026,11,24,10);
 const rows=values=>values.map((predNet,i)=>({t:start+i*H,predNet,f:{h:i}}));
 const series=rows([-.5,-.3,-.05,-.2,-.6]);
 const card=Object.assign(Object.create(api.PVCard.prototype),{ui:{n:2},el:{querySelector:()=>null},draw(){this.output=api.planner(900,{rows:series,...api.selectWindow(series,start,this.ui.n)},this.ui.n)}});
 for(const n of [1,2,3]){
  card.action({target:{closest:()=>({dataset:{go:'w'+n}})}});
  assert.equal(card.ui.n,n);
  assert(card.output.includes(n+' h · ')&&card.output.includes('Restbedarf'));
  const r=api.selectWindow(series,start,n);
  assert(!r.best&&r.alternative.end-r.alternative.start===n*H);
  assert(Math.abs(r.alternative.deficit-[0,.05,.25,.55][n])<1e-8);
  assert.equal(api.selectWindow(rows([1,3,2]),start,n).best.amount,[0,3,5,6][n]);
 }
 const g=api.selectWindow(rows([1,null,1,1]),start,2);
 assert(g.incomplete&&g.best.start===start+2*H);
 assert(!api.selectWindow(rows([1,null,1]),start,2).alternative);
 assert(!api.selectWindow(rows([1,1]),start+1,2).best);
 assert.equal(api.selectWindow(rows([2,-1]),start,2).alternative.deficit,1);
 console.log('OK 4.7.3b1 click dispatch, durations, surplus, deficit, gaps and partial hours')
}
for(const en of [false,true]){
 const doc=api.guide(en);
 assert.equal((doc.match(/class="key-row"/g)||[]).length,5);
 assert.equal((doc.match(/data-detail="setup-5[0-5]"/g)||[]).length,6);
 assert(doc.includes(en?'Gold outline':'Gelber Rahmen'));
 assert(doc.includes('sensor.hausverbrauch_heute')&&doc.includes('sensor.pv_erzeugung_tag'));
 assert.equal(new Set([...doc.matchAll(/data-detail="([^"]+)"/g)].map(m=>m[1])).size,42);
}
console.log('OK DE/EN helper examples, 42 unique topics, PV legend')
{
 const profile={...migrate(raw,h),ac:'',batteries:[],grid:'sensor.g',import:'sensor.i',export:'sensor.e'};
 const t=Date.UTC(2026,11,24,8),now=t+3600000;
 const round=x=>x==null?null:Math.round(x*1000)/1000;
 const verify=(r,expected)=>assert.deepEqual([r.imp,r.exp,r.house].map(round),expected);
 for(const [mode,flip,fi,fe,g,i,e,expected] of [
  [undefined,false,false,false,300,0,500,[.3,0,1.3]],
  ['signed',false,false,false,-300,100,0,[0,.3,.7]],
  ['signed',true,false,false,-300,0,0,[.3,0,1.3]],
  ['signed',true,false,false,300,0,0,[0,.3,.7]],
  ['signed',false,false,false,0,200,0,[0,0,1]],
  ['split',true,false,false,350,0,300,[0,.3,.7]],
  ['split',false,true,false,350,-300,0,[.3,0,1.3]],
  ['split',false,false,true,350,0,-300,[0,.3,.7]],
  ['split',false,true,true,350,-100,-300,[.1,.3,.8]],
  ['split',false,false,false,350,0,-300,[0,null,null]],
  ['split',false,false,false,350,0,null,[0,null,null]],
  ['signed',false,false,false,null,20,0,[null,null,null]]]){
   const c=runtime({...profile,grid_mode:mode,grid_flip:flip,import_flip:fi,export_flip:fe},h);
   const states={},rows={};
   for(const [key,val] of Object.entries({pv:1000,g,i,e}))if(val!==null){
     states['sensor.'+key]={state:String(val),attributes:{unit_of_measurement:'W'}};
     const r={start:t,mean:val/1000};
     if(key==='g')Object.assign(r,{positive:Math.max(r.mean,0),negative:Math.max(-r.mean,0)});
     rows['sensor.'+key]=[r];
   }
   verify(live(c,states),expected);
   verify(api.foldStats(c,rows,now).get(t),expected);
 }
 assert.equal(runtime({...profile,grid:''},h).grid_mode,'split');
 const c=runtime(profile,h);
 const rows={'sensor.pv':[{start:t,mean:1}],'sensor.g':[{start:t,mean:0,positive:.5,negative:.5}]};
 verify(api.foldStats(c,rows,now).get(t),[.5,.5,1]);
 rows['sensor.g']=[{start:t,mean:.1}];
 verify(api.foldStats(c,rows,now).get(t),[null,null,1.1]);
 const preview={dataset:{}},panels=['signed','split'].map(gridMode=>({dataset:{gridMode}}));
 const a={...profile,grid_mode:'split',export_flip:true};
 const editor=Object.assign(Object.create(PVEditor.prototype),{a,raw,h:{...h,states:{'sensor.g':{state:623,attributes:{unit_of_measurement:'W'}},'sensor.i':{state:0,attributes:{unit_of_measurement:'W'}},'sensor.e':{state:-.85,attributes:{unit_of_measurement:'kW'}}}},shadowRoot:{querySelectorAll:s=>s==='[data-grid-mode]'?panels:[],querySelector:s=>s==='[data-grid-preview]'?preview:null}});
 editor.check();assert(panels[0].hidden&&!panels[1].hidden&&preview.textContent.includes('850'));
 a.grid_mode='signed';editor.check();assert(!panels[0].hidden&&panels[1].hidden&&preview.textContent.includes('623'));
 assert.equal(a.export,'sensor.e');
 console.log('OK 4.7.3b1 signed and split live + history, polarity, inactive inputs, net-only recorder, editor preview and switching');
}
{
 const stub={...dummy},editor=Object.assign(Object.create(PVEditor.prototype),{h,raw,a:migrate(raw,h),d:{revision:9,versions:[]},shadowRoot:stub});
 editor.render();assert(stub.innerHTML.includes('Meine PV-Anlage'));
 const before=JSON.stringify(editor.a),run=(...args)=>editor.wizardAction(...args);
 run('wizard');run('next440');run('next440');editor.a.guide440.power=.6;run('next440');run('cancel440');assert.equal(JSON.stringify(editor.a),before);
 run('wizard');run('next440');run('next440');
 const w=editor.a.guide440,p=editor.a.planes[0],source=editor.a.sources[0];
 w.use=p.id;w.power=1;run('next440');w.mode='shared';w.source=source.id;run('next440');run('next440');
 const v=editor.a.inverters.at(-1);
 assert.equal(v.parts[p.id],1);assert(source.links[v.id]);assert(!editor.a.guide440);
 run('copy440','',0);assert.notEqual(editor.a.planes.at(-1).id,p.id);
 assert(api.extrasCSS.includes('.soc-chart .soc-line span,.soc-chart .tick{white-space:nowrap;overflow-wrap:normal;word-break:normal;width:max-content'));
 console.log('OK wizard cancel, link, copy and 48h axis CSS');
}
{
 const primary={type:'checkbox',dataset:{path:'planes.0.active'},checked:true};
 const mirror={...primary,checked:false};
 const editor=Object.assign(Object.create(PVEditor.prototype),{a:{planes:[{}]},preview(){},shadowRoot:{querySelectorAll(){return [primary,mirror]}}});
 editor.edit(primary);assert.equal(mirror.checked,true);
 mirror.checked=false;editor.edit(mirror);assert.equal(primary.checked,false);assert.equal(editor.a.planes[0].active,false);
 console.log('OK mirrored array activity, both directions')
}
