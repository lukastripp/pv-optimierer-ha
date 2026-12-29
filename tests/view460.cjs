const fs=require("fs"),assert=require("node:assert/strict");
global.window=global;global.HTMLElement=class{};global.customElements={get(){},define(){}};
eval(fs.readFileSync("custom_components/pv_optimizer/frontend/pv-optimierer.js","utf8").replace(/\}\)\(\);\s*$/,"global.api={runtime,displayStates,updateTree,live,screen,diagnostics,predictor,guide,commissioning,assistantView,hybridSuggestion472,batterySuggestion472,mixedEstimate,mixedFresh,foldStats,tiles};})();"));
const {runtime,displayStates,updateTree,live,screen,diagnostics}=api;
const now=Date.now(),ha={states:{},config:{},user:{is_admin:true}},c=runtime(JSON.parse(fs.readFileSync('tests/plant.json')),ha);
const m={now,c,notes:[],hist:new Map(),met:new Map(),en:false},card={ha,c,model:m};
for(const [k,v] of Object.entries({pv:300,one:300,grid:200,ac:0,soc:15,bat:0}))
 ha.states['sensor.'+k]={state:String(v),attributes:{unit_of_measurement:k==='soc'?'%':'W'},last_updated:new Date(now).toISOString()};
const show=t=>{m.states=displayStates(card,t);m.v=live(c,m.states);return m.v.pv};
assert.equal(show(now),.3);
ha.states['sensor.pv']={state:'unavailable'};
assert.equal(show(now+1),.3);
assert.equal(show(now+10000),.3);
assert.equal(ha.states['sensor.pv'].state,'unavailable');
assert(m.held.has('sensor.pv'));
assert.equal(show(now+10001),null);
assert.equal(m.held.size,0);
ha.states['sensor.pv']={state:'455',attributes:{unit_of_measurement:'W'}};
assert.equal(show(now+10002),.455);
for(const w of [390,820,1440]){
 const height=()=>screen(w,m,{page:0,n:2,day:0}).match(/height="(\d+)"/)[1];
 m.notes=[];const normal=height();
 m.notes=['A'.repeat(160),'B'];assert.equal(height(),normal)
}
assert(diagnostics(card,m,{grid_cycles:[{name:'AC',peak:95,start:now/1000,end:now/1000}]}).includes('weatherNow'));
ha.user.is_admin=false;
assert(!diagnostics(card,m,{}).includes('weatherNow'));
function el(name,attrs={},children=[]){return {nodeName:name,nodeType:1,childNodes:children,
 matches:k=>k.includes('[data-db-slot]')&&'data-db-slot' in attrs||k==='details'&&name==='details',
 getAttributeNames:()=>Object.keys(attrs),hasAttribute:k=>k in attrs,getAttribute:k=>attrs[k],
 removeAttribute:k=>delete attrs[k],setAttribute:(k,v)=>attrs[k]=v,isEqualNode:()=>false}}
const select={value:'growth'},slot=el('div',{'data-db-slot':''},[select]),panel=el('details',{open:''}),label={nodeType:3,nodeName:'#text',nodeValue:'300'};
const root=el('root',{},[slot,panel,label]);
for(let i=0;i<60;i++)updateTree(root,el('root',{},[el('div',{'data-db-slot':''}),el('details'),{...label,nodeValue:String(i)}]));
assert.equal(slot.childNodes[0],select);assert(panel.hasAttribute('open'));assert.equal(label.nodeValue,'59');
console.log('OK 10s display-only grace, admin visibility, constant SVG height at 390/820/1440 px, 60 DOM-double updates retaining selection and panel')
eval(fs.readFileSync("custom_components/pv_optimizer/frontend/pv-optimierer.js","utf8").replace(/\}\)\(\);\s*$/,"global.loc={language,labelFor,uiLabels,languages,english};})();"));
for(const [i,lang] of loc.languages.entries()){
 assert.equal(loc.language({pv_language:'auto'},{language:lang+'-XX'}),lang);
 assert.equal(loc.language({pv_language:lang},{language:'en'}),lang);
 for(const [key,values] of Object.entries(loc.uiLabels)){
  assert(values[i]?.length && loc.labelFor(lang,key)===values[i])
 }
}
assert.equal(loc.labelFor('es',loc.english('Hausverbrauch')),'Consumo');
assert.equal(loc.labelFor('fr',loc.english('Erzeugung & Verbrauch')),'Production et consommation');
assert.equal(loc.language({},{language:'pt-BR'}),'pt');
assert.equal(loc.language({},{language:'da'}),'en');
console.log('OK card labels, automatic selection and fallback')
for(const en of [false,true]){
 const help=api.guide(en);
 assert.doesNotMatch(help,/4\.\d+\.\d+|OpenDTU|PLENTICORE|Pylontech|Tasmota|sensor\.meter_erzeugung_tag/i);
 assert(help.includes('setup-56') && help.includes('sensor.grid_export_today'));
 assert(help.includes(en?'Quick checks after setup':'Schnellcheck nach der Einrichtung'));
 const ids=Array.from(help.matchAll(/data-detail="([^"]+)"/g),m=>m[1]);
 assert.equal(new Set(ids).size,ids.length);
}
console.log('OK bilingual guide and generic meter examples')

{
 const power=(v,unit='W',age=0)=>({state:String(v),attributes:{unit_of_measurement:unit},last_updated:new Date(now-age).toISOString()});
 const conf={...c,pv:['sensor.pv'],sources:undefined,extras:[],vordach_aktiv:false,ac:'',house:'sensor.home',grid:'sensor.grid',grid_mode:'signed',grid_flip:false,batteries:[],planes:[],inverters:[],weather:false};
 const input={'sensor.pv':power(800),'sensor.home':power(500),'sensor.grid':power(-300)};
 const evaluate=(options={},states={},held=new Set())=>{
  const cfg={...conf,...options},readings={...input,...states};
  const data={c:cfg,now,states:readings,held,v:live(cfg,readings),hist:new Map()};
  const steps=api.commissioning(data);
  assert.equal(steps.length,4);
  for(const s of steps)for(const item of s.items)assert(api.guide(false).includes('data-detail="setup-'+item.help+'"'));
  return steps.map(s=>s.items.map(r=>r.message).join(' '));
 };
 assert.match(evaluate()[2],/plausibel/);
 assert.match(evaluate({grid_flip:true})[2],/vertauscht/);
 assert.match(evaluate({}, {'sensor.grid':power(-300,'kWh')})[0],/W . kW/);
 assert.match(evaluate({house:''})[2],/berechnet/);
 assert.match(evaluate({pv:['sensor.pv','sensor.pv']})[1],/mehrfach/);
 assert.match(evaluate({}, {'sensor.pv':power(800,'W',190000)})[2],/warten/);
 assert.match(evaluate({}, {},new Set(['sensor.grid']))[2],/warten/);
 assert.match(evaluate({batteries:[{soc:'sensor.soc',power:'sensor.bat',coupling:'AC'}]},
  {'sensor.bat':power(-1000),'sensor.soc':power(50,'%'),'sensor.grid':power(700),'sensor.home':power(1500)})[2],/Akkuladung/);
 const split={grid_mode:'split',grid:'',import:'sensor.i',export:'sensor.e'};
 assert.match(evaluate(split,{'sensor.i':power(0),'sensor.e':power(300)})[2],/plausibel/);
 assert.match(evaluate(split,{'sensor.i':power(0),'sensor.e':power(-300)})[2],/Richtung/);
 assert.match(evaluate()[3],/Dachfläche/);
 for(let assistStep=0;assistStep<4;assistStep++){
  const html=api.assistantView({assistStep},m,{});
  assert(html.includes('data-assist="'+assistStep+'" aria-pressed="true"'));
 }
 console.log('OK setup assistant steps, sign, units, duplication, battery, split, stale and held data')
}

{
 const state=(v,u='W')=>({state:String(v),attributes:{unit_of_measurement:u},last_updated:new Date(now).toISOString()});
 const states={'sensor.micro':state(49),'sensor.dc1':state(300),'sensor.dc2':state(348),'sensor.ac':state(579),'sensor.home':state(628),'sensor.grid':state(0),'sensor.bat':state(117),'sensor.soc':state(60,'%')};
 const a={schema:2,location:'Demo',location_source:'ha',weather:false,planes:[{id:'one',name:'Micro',azimuth:180,tilt:30},{id:'two',name:'Hybrid',azimuth:165,tilt:25}],inverters:[{id:'micro',name:'Micro',kind:'Micro',limit:.8,parts:{one:.8}},{id:'hybrid',name:'Hybrid',kind:'Hybrid',limit:10,parts:{two:9.6}}],batteries:[{id:'bat',name:'Store',link:'hybrid',coupling:'DC',included:true,net:17.75,eff:95,power:'sensor.bat',soc:'sensor.soc'}],sources:[{id:'s1',name:'Micro',side:'AC',meters:['sensor.micro'],links:{micro:true}},{id:'s2',name:'Hybrid',side:'DC',convert:true,loss:0,meters:['sensor.dc1','sensor.dc2'],hybrid:false,links:{hybrid:true}}],ac:'sensor.ac',house:'sensor.home',grid:'sensor.grid',grid_mode:'signed'};
 const calc=()=>live(runtime(a,{config:{latitude:51,longitude:7},states}),states);
 assert(Math.abs(calc().residual-.648)<1e-8);
 assert(!api.hybridSuggestion472(a,a.sources[0]));
 assert(api.hybridSuggestion472(a,a.sources[1]));
 assert(!a.sources[1].hybrid);
 assert.equal(api.batterySuggestion472(a,a.batteries[0]),true);
 assert.equal(api.batterySuggestion472(a,{coupling:'AC',link:'',included:false}),false);
 a.sources[1].hybrid=true;
 assert(Math.abs(calc().residual)<1e-8);
 assert(Math.abs(calc().pv-.697)<1e-8);
 assert(!api.hybridSuggestion472({...a,ac:''},a.sources[1]));
 assert(!api.hybridSuggestion472({...a,inverters:[...a.inverters,{id:'hybrid2',kind:'Hybrid'}]},a.sources[1]));
 console.log('OK mixed micro + 2 DC inputs, opt-in hybrid hint and unchanged PV/balance')
}

{
 const id='sensor.micro',src={active:true,quiet:true,meters:[id],side:'AC'};
 const cfg={...c,lat:51.21,lon:7.87,sources:[src],pv:[id],quiet_pv:[id]};
 const raw={...ha.states,[id]:{state:'unavailable'}};
 const winter=Date.parse('2026-12-29T07:50:00+01:00');
 const read=(t=winter)=>displayStates({c:cfg,ha:{states:raw},model:{},tick(){}},t)[id]?.state;
 assert.equal(read(),'unavailable');
 src.quiet_unavailable=true;
 assert.equal(read(),'0');
 assert.equal(raw[id].state,'unavailable');
 assert.equal(read(Date.parse('2026-06-29T07:50:00+02:00')),'unavailable');
 src.quiet=false;assert.equal(read(),'unavailable');src.quiet=true;
 cfg.ac=id;assert.equal(read(),'unavailable');cfg.ac='';
 raw[id].state='unknown';assert.equal(read(),'unknown');
 raw[id]={state:'42',attributes:{unit_of_measurement:'W'}};assert.equal(read(),'42');
 delete raw[id];assert.equal(read(),undefined);
}

{
 const id='sensor.ac',b='sensor.bat',key='pv_estimate.test',cfg={...c,lat:51.21,lon:7.87,ac:id,pv:[id],sources:[{id:'hybrid',name:'Hybrid',active:true,meters:[id],links:{hybridK:true},hybrid:true,side:'HYBRID_AC',loss:3,estimate_id:key}],quiet_pv:[]};
 const source=cfg.sources[0];
 const state=(v,t=now)=>({state:String(v*1000),attributes:{unit_of_measurement:'W'},last_updated:new Date(t).toISOString()});
 const states={...ha.states,[id]:state(.33),[b]:state(.36),'sensor.grid':state(.007),'sensor.home':state(.337)};
 cfg.house='sensor.home';cfg.ac_flip=false;
 cfg.batteries=[{...c.batteries[0],link:'hybridK',included:true,coupling:'DC',power:b,flip:false}];
 const check=(ac,bat,expected)=>{
  states[id]=state(ac);states[b]=state(bat);
  const x=live(cfg,states,now);
  assert(expected===null?x.pv===null:Math.abs(x.pv-expected)<1e-8,[ac,bat,x.pv]);
 };
 check(.33,.36,0);assert(Math.abs(live(cfg,states,now).balance4-.337)<1e-8);
 check(5,0,5);check(5,2,3.06);check(-6,-5.82,0);check(-4,-4.88,.97);
 check(1,-3,3.91);check(1,3,null);
 states[b]=state(0,now-181000);assert.equal(live(cfg,states,now).pv,null);
 check(.33,.36,0);
 states[b].pvHeld=true;assert.equal(live(cfg,states,now).pv,null);delete states[b].pvHeld;
 cfg.batteries[0].coupling='AC';check(5,2,3);check(-6,-6,0);
 const start=Math.floor(now/3600000)*3600000-3600000;
 const hourly=[{start,mean:3}];
 assert.equal(api.foldStats(cfg,{[id]:hourly,[b]:hourly},now).get(start).pv,null);
 assert.equal(api.foldStats(cfg,{[id]:hourly,[b]:hourly,[key]:[{start,mean:1.5}]},now).get(start).pv,1.5);
 const night=Date.parse('2026-12-29T04:00:00+01:00');
 const bad={...cfg,ac:'sensor.other',sources:[{...source,side:'AC'}]};
 states[id]=state(.45,night);states[b]=state(.45,night);
 const result=api.commissioning({c:bad,v:live(bad,states,night),states,now:night,en:false,hist:new Map(),met:new Map()},{});
 assert(result[1].items.some(x=>x.message.includes('PV bei Dunkelheit')));
 console.log('OK hybrid live DC and AC battery correction, sign, fresh inputs, raw versus minute-estimated history and night warning')
}
{
 const t=Date.parse('2026-12-29T17:34:30+01:00'), end=Math.floor(t/60000)*60;
 const cfg={...c,sources:[{side:'AC',meters:['sensor.pv']},{side:'DC',meters:['sensor.dc'],convert:true,loss:3}],pv_day:'sensor.day'};
 const states={...ha.states,'sensor.day':{state:'2.94',attributes:{unit_of_measurement:'kWh'}}};
 const db={day:'2026-12-29',until:end,expected:1054,totals:{pv:{kwh:2.83,minutes:1050},house:{kwh:11.1,minutes:1054},imp:{kwh:0,minutes:10},exp:{kwh:null,minutes:0}}};
 const fc=[{},{}], get=(st,totals=db)=>api.tiles(live(cfg,st,t),cfg,fc,new Map(),t,totals,st);
 let items=get(states);
 assert.equal(items[0][4],'Heute 2,94 kWh');
 assert.equal(items[0][6],'');
 assert(items[0][7].includes('sensor.day'));
 states['sensor.day'].state='unavailable';items=get(states);
 assert.equal(items[0][4],'Heute ≈ 2,83 kWh');
 assert.equal(items[0][6],'SQLite · Lücken');
 assert(items[0][7].includes('1050/1054'));
 assert(items[0][7].includes('sensor.day'));
 assert.equal(items[1][6],'SQLite');
 assert.equal(items.find(i=>i[0]==='in')[4],'Heute ≈ 0,00 kWh');
 assert.equal(items.find(i=>i[0]==='out')[4],'Ins Netz');
 assert.equal(get(states,{...db,day:'2026-12-28'})[0][4],'PV · AC');
 states['sensor.day'].state='0';assert.equal(get(states)[0][4],'Heute 0,00 kWh');
 states['sensor.day'].attributes.unit_of_measurement='W';assert(get(states)[0][6].includes('SQLite'));
 cfg.pv_day='';cfg.sources[0].day='sensor.day';states['sensor.day'].attributes.unit_of_measurement='kWh';
 assert(get(states)[0][6].includes('SQLite'));
 assert(get(states)[0][7].includes('nicht vollständig zugeordnet'));
 cfg.sources[1].day='sensor.dcday';states['sensor.dcday']={state:'1000',attributes:{unit_of_measurement:'Wh'}};
 assert.equal(get(states)[0][4],'Heute 0,97 kWh');
 console.log('OK daily tile counter priority including zero, grouped DC, fallback, gaps, diagnostic hints, midnight')
}
