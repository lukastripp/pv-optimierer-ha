/* PV Optimierer | Home Assistant Lovelace | 4.7.3b1 | Zentraler Wetterdienst, Statistik lesend, keine Gerätebefehle */
(() => {
"use strict";
const TAG="pv-optimierer", H=3600000, DAY=24*H, Z="Europe/Berlin";
const ok=Number.isFinite, clamp=(n,l,u)=>Math.max(l,Math.min(n,u));
const num=v=>v==null||typeof v==="boolean"||String(v).trim()===""?null:ok(+v)?+v:null;
const sum=arr=>arr.length && arr.every(ok)?arr.reduce((a,b)=>a+b,0):null;
const avg=a=>{const s=sum(a);return ok(s)?s/a.length:null};
const diff=(a,b)=>ok(a)&&ok(b)?a-b:null;
const pad=n=>String(n).padStart(2,"0");
let locale='de-DE';
const fmt=(x,n=1)=>ok(x)?x.toLocaleString(locale,{minimumFractionDigits:n,maximumFractionDigits:n}):"–";
const esc=s=>String(s??"").replace(/[&<>"']/g,v=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[v]));
let local=new Intl.DateTimeFormat("sv-SE",{timeZone:Z,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const parts=t=>{const s=local.format(new Date(t));const day=s.slice(0,10),time=s.slice(-5);
 return {day,time,h:+time.slice(0,2),dow:new Date(day+"T12:00:00Z").getUTCDay()}};
const clock=t=>parts(t).time;
const datum=t=>new Intl.DateTimeFormat(locale,{weekday:"short",day:"2-digit",month:"2-digit",year:"numeric",timeZone:local.resolvedOptions().timeZone}).format(t);
function days(now){
 const today=parts(now).day, tomorrow=new Date(Date.parse(today)+DAY).toISOString().slice(0,10);
 // Volle UTC-Stunden auf die Ortszeit abbilden. Auch 23 und 25 Stunden sind möglich.
 const a=[[],[]];for(let i=-15;i<62;i++){const t=Date.parse(today)+i*H,p=parts(t);
 if(p.day===today)a[0].push(t);if(p.day===tomorrow)a[1].push(t)}
 return a;
}
const BASE={capacity:17.75,location:"Anlage",lat:null,lon:null,weather:false,mode:"learn",loss:14,
  pv:[],planes:[],grid_flip:false,bat_flip:false,window:2};
const fieldDefs=[
 ["pv","PV · Leistung vor Umrechnung","p"],
 ["canopy_pv","Separater Zweig · reine PV-Leistung","p"],
 ["canopy_day","Separate PV-Zweige · Ertrag heute","e"],
 ["house","Hausleistung ohne Speicherladung","p"],
 ["ac","Hybrid-AC · Saldo nur für Hausbilanz","p"],
 ["soc","Speicher · Ladezustand (SOC)","s"],
 ["bat","Speicher · Leistungssaldo","p"],
 ["grid","Netzleistung mit Vorzeichen · Grid Power","p"],
 ["import","Alternativ · separater Bezug","p"],["export","Alternativ · separate Einspeisung","p"],
 ["pv_day","PV · Ertrag heute","e"],["house_day","Hausverbrauch heute","e"],
 ["import_day","Netzbezug heute","e"],["export_day","Einspeisung heute","e"],
 ["outdoor","Außentemperatur vor Ort","t"]
];
const list=a=>Array.from(new Set((Array.isArray(a)?a:[a]).filter(x=>typeof x==="string"&&/^sensor\.[a-z0-9_]+$/.test(x))));
function gridMode(a){
 return a.grid_mode||(a.grid||!(a.import||a.export)?'signed':'split');
}
function config(raw={}){
 let c={...BASE,...raw};c.pv=list(c.pv);
 c.devices=Array.isArray(raw.devices)?raw.devices.map(String):[];
 c.battery_max_kw=num(c.battery_max_kw)>0?Number(c.battery_max_kw):6.2;
 c.inverters=Array.isArray(raw.inverters)?raw.inverters.map(inv=>({name:String(inv.name),model:String(inv.model),limit:num(inv.limit),parts:Object.entries(inv.parts||{}).map(([id,k])=>({id,k:num(k)}))})):[];
 if(c.inverters.length)c.devices=c.inverters.map(inv=>inv.name);
 c.vordach_aktiv=false;
 c.per_device=c.per_device===true;
 c.channels=Array.isArray(raw.channels)?raw.channels.map(x=>list(x)[0]||""):[];
 if(c.per_device)c.pv=c.devices.length&&c.channels.length===c.devices.length&&list(c.channels).length===c.devices.length?list(c.channels):[];
 for(const [k] of fieldDefs.slice(1))c[k]=list(c[k])[0]||"";
 if(!c.vordach_aktiv){c.canopy_pv="";c.canopy_day=""}
 c.grid_mode=gridMode(c);
 if(c.grid_mode==='signed'){c.import='';c.export=''}else c.grid='';
 c.capacity=num(c.capacity)>0?Number(c.capacity):17.75;
 c.ac_limit=num(c.ac_limit)>0?Number(c.ac_limit):null;
 c.loss=clamp(num(c.loss)??14,0,90); c.weather=c.weather===true;
 c.lat=num(c.lat);c.lon=num(c.lon);if(!ok(c.lat)||!ok(c.lon)||Math.abs(c.lat)>90||Math.abs(c.lon)>180)c.weather=false;
 c.window=clamp(Math.round(num(c.window)??2),1,3);
 c.planes=Array.isArray(c.planes)?c.planes.map(p=>({id:String(p?.id||""),name:String(p?.name||"Teilfläche"),kwp:num(p?.kwp),tilt:num(p?.tilt),azimuth:num(p?.azimuth),limit:num(p?.limit),extra_loss:clamp(num(p?.extra_loss)??0,0,90),sensor:String(p?.sensor||"")})):[];
 if(c.inverters.length){
  for(const inv of c.inverters)for(const part of inv.parts)part.index=c.planes.findIndex(p=>p.id===part.id);
  for(const p of c.planes)p.kwp=sum(c.inverters.flatMap(i=>i.parts.filter(a=>a.id===p.id).map(a=>a.k)));
 }
 if(c.mode!=="roof")c.mode="learn";
 return c;
}
// Standortauflösung: explizites Profil hat Vorrang, HA ist der Standard ohne Koordinaten.
function located(raw,hass){
 const ha=hass?.config||{}, lat=num(raw.lat),lon=num(raw.lon);
 const useHA=raw.location_source==="ha"||!ok(lat)||!ok(lon);
 return config(useHA?{...raw,lat:ha.latitude,lon:ha.longitude}:raw);
}
function distanceKm(a,b,c,d){
 if(![a,b,c,d].every(ok))return Infinity;
 const r=Math.PI/180, x=Math.sin((c-a)*r/2)**2+Math.cos(a*r)*Math.cos(c*r)*Math.sin((d-b)*r/2)**2;
 return 12742*Math.asin(Math.sqrt(clamp(x,0,1)));
}
const validPlane=p=>p.kwp>0&&ok(p.tilt)&&p.tilt>=0&&p.tilt<=90&&ok(p.azimuth)&&p.azimuth>=0&&p.azimuth<=360&&(p.limit==null||p.limit>0);
const validRoof=c=>c.planes.length>0&&c.planes.every(validPlane)&&(!c.inverters.length||(
 new Set(c.planes.map(p=>p.id)).size===c.planes.length&&
 c.inverters.every(inv=>inv.limit>0&&inv.parts.length&&inv.parts.every(a=>a.k>0&&a.index>=0))));
const rpc=(ha,action,args={})=>ha.callWS({type:"pv_optimizer/beta2",action,...args});
const uid=()=> 'p'+Array.from(crypto.getRandomValues(new Uint32Array(2))).join('');
const pack=(name="Speicher",n=5)=>({id:uid(),name,gross:n,net:n,in_kw:2,out_kw:2,eff:95,min:0,max:100,coupling:"AC",included:false});
function migrate(raw={},h){
 const x=JSON.parse(JSON.stringify(raw));
 if(x.schema===2)return x;
 const a={schema:2,location:x.location||h.config.location_name||"PV",lat:x.lat??h.config.latitude,lon:x.lon??h.config.longitude,
 location_source:x.location_source||(x.lat==null?"ha":"profile"),weather:x.weather??true,mode:x.mode||'roof',loss:x.loss??14,window:x.window||2,
 pv:list(x.pv),learn:!!x.auto_learn,days:42,minimum:5,batteries:[],planes:x.planes||[],inverters:x.inverters||[]};
 for(const k of [...fieldDefs.map(f=>f[0]),"per_device","ac_flip","grid_flip","grid_mode","import_flip","export_flip","ac_limit"])if(k!=="pv"&&x[k]!=null)a[k]=x[k];
 for(const p of a.planes)p.id=p.id||uid();
 if(!a.inverters.length)for(const p of a.planes)a.inverters.push({name:p.name,limit:p.limit||p.kwp,parts:{[p.id]:p.kwp}});
 a.inverters.forEach((v,i)=>{v.id=v.id||'wr'+i;v.sensor=v.sensor||x.channels?.[i]||""});
 if(x.vordach||x.ac||x.battery_model){
  const v=x.vordach;
  if(v)a.planes.push({...v,active:!!x.vordach_aktiv});
  a.inverters.push({id:"hybridK",name:"PLENTICORE",model:"Hybrid",limit:v?.limit||8.5,parts:v?{[v.id]:v.kwp}:{},canopy:true,kind:"Hybrid",sensor:x.canopy_pv||""});
 }
 if(x.capacity||x.bat||x.soc){
 const n=x.battery_max_kw||6.2;
 a.batteries.push({...pack(x.battery_model||'Speicher',x.capacity||17.75),id:"bat0",soc:x.soc||"",power:x.bat||"",flip:!!x.bat_flip,coupling:"DC",included:true,link:a.inverters.find(i=>i.canopy)?.id||"",in_kw:n,out_kw:n});
 }
 return a;
}
function newSource(name){
 return {id:uid(),name,active:true,meters:[],side:'AC',convert:false,loss:3,links:{},day:'',quiet:false,count:true,hybrid:false,learn:false};
}
function prepareSources(a,h){
 if(Array.isArray(a.sources)){
  for(const s of a.sources){s.count??=true;s.active??=true;s.links??={};s.meters??=[]}
  return a;
 }
 const inv=a.inverters.filter(i=>i.active!==false&&a.planes.some(p=>p.active!==false&&i.parts[p.id]>0));
 const normal=inv.filter(i=>!i.canopy),extra=inv.filter(i=>i.canopy);
 const make=(meters,items,day,hybrid)=>({
  ...newSource(h.states?.[meters[0]]?.attributes?.friendly_name||items[0]?.name||meters[0]||'PV'),
  meters,links:Object.fromEntries(items.map(i=>[i.id,true])),day:day||'',hybrid,
  quiet:meters.every(id=>a.quiet_pv?.includes(id))
 });
 a.sources=[];
 const main=a.per_device?list(normal.map(i=>i.sensor)):list(a.pv);
 for(const id of main)a.sources.push(make([id],main.length===1?normal:normal.filter(i=>i.sensor===id),main.length===1?a.pv_day:'',false));
 for(const i of extra)if(i.sensor)a.sources.push(make([i.sensor],[i],extra.length===1?a.canopy_day:'',!!a.ac));
 if(main.length>1&&a.pv_day&&!extra.length)a.site_day=a.pv_day;
 if(main.length>1&&a.pv_day&&extra.length){
  a.sources.splice(0,main.length,make(main,normal,a.pv_day,false));
 }
 if(extra.length>1&&a.canopy_day&&extra.every(i=>i.sensor)){
  a.sources.splice(-extra.length,extra.length,make(extra.map(i=>i.sensor),extra,a.canopy_day,!!a.ac));
 }
 
 return a;
}
function syncIdle(a){
 if(!a.sources)return;
 const other=[...a.inverters,...a.planes].map(i=>i.sensor);
 const mapped=a.sources.flatMap(s=>s.meters);
 a.quiet_pv=list([...(a.quiet_pv||[]).filter(id=>other.includes(id)&&!mapped.includes(id)),...a.sources.filter(s=>s.active&&s.quiet&&!mixedSource(s)).flatMap(s=>s.meters)]);
}
function mixedSource(s){return s.side==='HYBRID_AC'}
function mixedBatteries(c,s){return (c.batteries||[]).filter(b=>b.active!==false&&b.link&&s.links?.[b.link])}
function mixedInputs(c,s){
 return list([...s.meters,...mixedBatteries(c,s).flatMap(b=>b.power?[b.power]:[b.charge,b.discharge])]);
}
function mixedEstimate(c,s,val){
 const bs=mixedBatteries(c,s);
 if(s.meters.length!==1||!c.ac||!s.hybrid||!bs.length||bs.some(b=>!b.included||!['AC','DC'].includes(b.coupling)))return null;
 const raw=val(s.meters[0],'p');
 if(!ok(raw))return null;
 const ac=raw*((s.meters[0]===c.ac?c.ac_flip:s.flip)?-1:1);
 let dc=0,batAC=0,mag=0;
 for(const b of bs){
  let x;
  if(b.power){const v=val(b.power,'p');if(!ok(v))return null;x=v*(b.flip?-1:1)}
  else{
   if(!b.charge||!b.discharge)return null;
   const ch=val(b.charge,'p'),dis=val(b.discharge,'p');
   if(!ok(ch)||!ok(dis)||Math.min(ch,dis)<0||Math.min(ch,dis)>.05)return null;
   x=dis-ch;
  }
  mag+=Math.abs(x);if(b.coupling==='DC')dc+=x;else batAC+=x;
 }
 const eta=1-(s.loss??3)/100;
 if(!(eta>0&&eta<=1))return null;
 const net=ac-batAC,pv=bs.some(b=>b.coupling==='DC')?((net>=0?net/eta:net*eta)-dc)*eta:net;
 const tolerance=Math.max(.05,Math.min(.15,.03*Math.max(Math.abs(ac),mag)));
 if(pv< -tolerance)return null;
 return mag>.05&&Math.abs(pv)<=tolerance?0:Math.max(0,pv);
}
function mixedFresh(c,s,states,now){
 const stamps=mixedInputs(c,s).map(id=>{
  const st=states[id];
  if(!st||st.pvHeld||st.pvNightZero||!ok(reading(st,'p')))return NaN;
  return Date.parse(st.last_reported||st.last_updated)
 });
 return stamps.length&&stamps.every(t=>ok(t)&&now-t>=-5000&&now-t<=180000)&&Math.max(...stamps)-Math.min(...stamps)<=60000;
}
function sourceValue(s,x){
 if(!ok(x)||x<0)return null;
 if(s.side!=='DC')return x;
 return s.convert&&ok(s.loss)&&s.loss>=0&&s.loss<100?x*(1-s.loss/100):null;
}
function runtime(a,h){
 const ps=a.planes.filter(p=>p.active!==false);
 const inv=a.inverters.filter(i=>i.active!==false).map(i=>({...i,parts:Object.fromEntries(Object.entries(i.parts).filter(([id])=>ps.some(p=>p.id===id)))})).filter(i=>Object.keys(i.parts).length);
 const planes=ps.filter(p=>inv.some(i=>i.parts[p.id]));
 const extra=inv.filter(i=>i.canopy);
 const normal=inv.filter(i=>!i.canopy);
 const batteries=a.batteries.filter(b=>b.active!==false);
 const c=located({...a,inverters:[...normal,...extra],planes,channels:[...normal,...extra].map(i=>i.sensor||""),per_device:false},h);
 c.inverters.forEach((i,j)=>{const src=[...normal,...extra][j];i.id=src.id;i.sensor=src.sensor});
 c.per_device=a.per_device;
 c.devices=normal.map(i=>i.name);
 if(c.per_device)c.pv=normal.length&&list(normal.map(i=>i.sensor)).length===normal.length?normal.map(i=>i.sensor):[];
 c.extras=extra;c.vordach_aktiv=extra.length>0;c.canopy_pv=extra[0]?.sensor||a.canopy_pv||"";c.canopy_day=a.canopy_day;
 if(!normal.length&&extra.length){c.pv=list(extra.map(i=>i.sensor));c.vordach_aktiv=false;c.pv_day=c.canopy_day;c.hybridOnly=true}
 c.batteries=batteries;c.capacity=sum(batteries.map(b=>b.net))||0;c.battery_model=batteries.length+" aktiv";c.battery_max_kw=sum(batteries.map(b=>b.in_kw))||0;
 if(a.sources){
  c.sources=a.sources.filter(s=>s.active!==false&&s.count!==false);
  c.pv=list(c.sources.flatMap(s=>s.meters));
  c.per_device=false;c.vordach_aktiv=false;c.extras=[];c.hybridOnly=false;
  c.pv_day=a.site_day||'';c.canopy_day=c.canopy_pv='';
 }
 return c;
}
function battery(b,val){
 const soc=val(b.soc,"s"),p=b.power?val(b.power,"p"):diff(val(b.discharge,"p"),val(b.charge,"p"));
 const kw=ok(p)?p*(b.power&&b.flip?-1:1):null;
 const ac=ok(kw)?b.coupling==="AC"?kw:kw>0?kw*b.eff/100:kw*100/b.eff:null;
 return {name:b.name,ac,kw,soc,free:ok(soc)?b.net*Math.max(0,b.max-soc)/100:null,stored:ok(soc)?b.net*Math.max(0,soc-b.min)/100:null};
}
function modelRow(c,data,t,dt){
 const raw=data.predictions?.[t/1000+"/"+dt];if(!raw)return null;
 const [base,y,parts,factors]=raw;
 const arr=obj=>c.planes.map(p=>obj[p.id]);
 return {...generation(c,arr(y),parts),basePlanes:generation(c,arr(base)).planes,manualPlanes:generation(c,arr(y)).planes,base:generation(c,arr(base)).solar,manual:generation(c,arr(y)).solar,factors};
}
const dailyCache4=new WeakMap();
async function history4(ha,c,now){
 const [hist,localRows,dayTotals]=await Promise.all([statistics(ha,c,now).catch(()=>new Map()),rpc(ha,'hours').catch(()=>null),rpc(ha,'day_totals').catch(()=>null)]);
 const counts={SQLite:0,Recorder:0,AC:0,kWh:0};
 for(const [t,r] of foldStats(c,localRows,now)){
   const old=hist.get(t);
   if(!old)hist.set(t,r);
   else for(const k of ['house','pv','imp','exp','bat','soc','balance4','residual'])if(ok(r[k]))old[k]=r[k];
   if(old&&r.gridSource)old.gridSource=r.gridSource;
   if(ok(r.house))counts.SQLite++;
 }
 counts.Recorder=[...hist.values()].filter(r=>ok(r.house)).length-counts.SQLite;
 for(const r of hist.values())if(!ok(r.house)&&ok(r.balance4)){r.house=r.balance4;counts.AC++}
 const end=Math.floor(now/H)*H;
 if(c.house_day&&ha.callApi&&Array.from({length:48},(_,i)=>end-(i+1)*H).some(t=>!ok(hist.get(t)?.house))){
  try{
   const from=end-7*DAY;
   const cached=dailyCache4.get(c);
   const rows=cached?.end===end?cached.rows:(await ha.callApi('GET','history/period/'+new Date(from).toISOString()+'?filter_entity_id='+encodeURIComponent(c.house_day)+'&end_time='+new Date(end).toISOString()+'&significant_changes_only=0'))[0]||[];
   dailyCache4.set(c,{end,rows});
   let prev=null;const bins=new Map();
   for(const row of rows){
    const t=Date.parse(row.last_updated||row.last_changed),x=reading(row,'e');
    if(prev&&ok(x)&&t>prev.t&&t-prev.t<=900000&&parts(t).day===parts(prev.t).day){
     const delta=x-prev.x;
     for(let start=Math.floor(prev.t/H)*H;start<t;start+=H){
      const span=Math.min(start+H,t)-Math.max(start,prev.t);
      const b=bins.get(start)||{ms:0,e:0};
      if(delta<-.02)b.bad=true;
      b.ms+=span;b.e+=delta*span/(t-prev.t);bins.set(start,b);
     }
    }
    prev=ok(x)&&ok(t)?{t,x}:null;
   }
   for(const [t,b] of bins)if(t<end&&!b.bad&&b.ms>=.9*H&&b.e>=0&&!ok(hist.get(t)?.house)){
    hist.set(t,{t,...parts(t),...hist.get(t),house:b.e*H/b.ms});counts.kWh++;
   }
  }catch{counts.kWh='–'}
 }
 hist.sources=counts;hist.db=localRows!==null;hist.dayTotals=dayTotals;
 return hist;
}
function outlook4(m){
 const {c,v,now}=m,fn=predictor(c,m.hist,m.met,now);
 if(!c.batteries.length||!v.stores.every(s=>ok(s.stored)))return [];
 const levels=v.stores.map((s,i)=>s.soc*c.batteries[i].net/100),out=[];
 const finish=now+48*H;
 for(let t=Math.floor(now/H)*H;t<finish;t+=H){
  const r=fn(t),until=Math.min(finish,t+H),f=(until-Math.max(now,t))/H;
  if(!ok(r.pv)||!ok(r.house))break;
  let net=r.pv-r.house;
  c.batteries.forEach((b,j)=>{
   const e=b.eff/100,cap=b.net*b.max/100;
   const p=net>=0?Math.min(net,b.in_kw,Math.max(0,cap-levels[j])/(e*f)):-Math.min(-net,b.out_kw,Math.max(0,levels[j]-b.net*b.min/100)*e/f);
   levels[j]+=p*f*(p>0?e:1/e);net-=p;
  });
  const soc=sum(levels)*100/c.capacity;
  out.push({until,soc,net:net*f,load:r.house*f,pv:r.pv*f,n:r.samples});
 }
 return out;
}
function batteryView4(m){
 if(!m.c.batteries.length)return '';
 const rows=outlook4(m),t=(a,b)=>m.en?b:a,now=m.now,last=rows.at(-1),v=m.v;
 const head='<article class="soc-card"><b>'+t('Speicherprognose','Battery forecast')+' · 48 h</b>';
 if(!last)return head+'<small>'+t('SOC, PV oder Hausprognose fehlen für die erste Stunde.','Missing SOC, PV or load for the first hour.')+'</small></article>';
 const min=sum(m.c.batteries.map(b=>b.net*b.min))/m.c.capacity;
 const depleted=rows.find(r=>r.soc<=min+.001);
 const x=t=>(t-now)/(48*H)*100,y=s=>100-s;
 const label=time=>datum(time)+' '+clock(time);
 const points=[{until:now,soc:v.soc},...rows].map(r=>x(r.until)+','+y(r.soc)).join(' ');
 const energyFor=n=>{
  if(last.until<now+n*H)return '–';
  let from=now,total=0;
  for(const r of rows){
   const f=clamp((now+n*H-from)/(r.until-from),0,1);
   total+=Math.max(0,-r.net)*f;from=r.until;
  }
  return fmt(total,2)+' kWh';
 };
 const n=Math.min(...rows.map(r=>r.n));
 // Stretch the plot only. Labels and markers keep their native size.
 const svg='<div class="soc-chart" role="img" aria-label="SOC 48 h">'+
 [0,25,50,75,100].map(s=>'<div class="soc-line" style="top:'+y(s)+'%"><span>'+s+'%</span></div>').join('')+
 [0,6,12,18,24,30,36,42,48].map(n=>'<span class="tick'+(n%12?' minor':'')+'" style="left:'+(n/48*100)+'%">'+clock(now+n*H)+'</span>').join('')+
 '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><path vector-effect="non-scaling-stroke" stroke="#e8aa3b" stroke-dasharray="6 4" stroke-width="2" d="M0 '+y(min)+'H100"/><polyline vector-effect="non-scaling-stroke" fill="none" stroke="#3bafce" stroke-width="2.5" points="'+points+'"/></svg>'+
 rows.map(r=>'<span class="soc-point'+(r===depleted?' floor':'')+'" style="left:'+x(r.until)+'%;top:'+y(r.soc)+'%" title="'+label(r.until)+' · '+fmt(r.soc,1)+'%"></span>').join('')+'</div>';
 const cols=[t('Bis','Until'),'PV',t('Haus','Home'),t('Bezug','Import'),t('Einspeisung','Export'),'SOC','n'];
 return '<section class="soc-layout"><div class="soc-split">'+head+'<small>'+label(now)+' → '+label(last.until)+' · '+(last.until<now+48*H?t('Datenlücke · Teilprognose','Gap · partial forecast'):'48 h')+' · '+(n<3?t('vorläufig','preliminary'):t('gewichtet','weighted'))+' · min. n = '+n+'</small>'+
 svg+'</article><article class="soc-info"><b>'+t('Speicher & Netz','Storage & grid')+'</b>'+
 grid([[t('Netzbezug','Grid import')+' 24 h',energyFor(24)],[t('Netzbezug','Grid import')+' 48 h',energyFor(48)],[t('SOC-Minimum · gold','SOC floor · gold'),fmt(min,1)+' %'],[t('Reserve erreicht bis','Reserve reached by'),v.soc<=min?t('jetzt','now'):depleted?label(depleted.until):'–']])+
 '<details data-detail="forecast48"><summary>'+t('Stundenbilanz · kWh','Hourly balance · kWh')+'</summary><div class="soc-scroll"><table><thead><tr>'+cols.map(s=>'<th>'+s+'</th>').join('')+'</tr></thead><tbody>'+
 rows.map((r,j)=>'<tr style="background:'+(j%2?'#839cb818':'transparent')+'">'+[label(r.until),fmt(r.pv,2),fmt(r.load,2),fmt(Math.max(0,-r.net),2),fmt(Math.max(0,r.net),2),fmt(r.soc,1)+' %',r.n].map(s=>'<td>'+s+'</td>').join('')+'</tr>').join('')+'</tbody></table></div></details></article></div></section>';
}
function planning(m,n){
 const {v,c,hist,met,now}=m;
 const stores=v.stores.map((s,i)=>ok(s.soc)?s.soc*c.batteries[i].net/100:null);
 const fn=predictor(c,hist,met,now);
 let best=null,window=[];
 for(const t of days(now).flat()){
  if(t+H<=now)continue;
  const r=fn(t);let net=diff(r.pv,r.house);
  if(!ok(net)||!stores.every(ok))return null;
  const f=Math.min(1,(t+H-now)/H);
  c.batteries.forEach((b,j)=>{
    const e=b.eff/100,max=b.net*b.max/100;
    const power=net>=0?Math.min(net,b.in_kw,Math.max(0,max-stores[j])/(e*f)):-Math.min(-net,b.out_kw,Math.max(0,stores[j]-b.min*b.net/100)*e/f);
    stores[j]+=power*f*(power>0?e:1/e);net-=power;
  });
  if(t<now||net<=0){window=[];continue}
  window.push([t,net]);if(window.length>n)window.shift();
  const amount=sum(window.map(r=>r[1]));
  if(window.length===n&&amount>(best?.amount||0))best={amount,t:window[0][0]};
 }
 return best||false;
}
function generation(c,yields,parts){
 // kW je kWp je Fläche. Erst die Teilströme je Gerät summieren, dann einmal die AC-Grenze anwenden.
 const planes=c.planes.map(()=>0),inverters=[];
 if(!c.inverters.length){
  c.planes.forEach((p,i)=>planes[i]=ok(yields[i])?limit(p.kwp*yields[i],p.limit):null);
 }
 for(const inv of c.inverters){
  const shares=inv.parts.map(a=>ok(yields[a.index])?a.k*(parts?.[inv.id]?.[a.id]??yields[a.index]):null);
  const gross=sum(shares),actual=limit(gross,inv.limit);
  inverters.push(actual);
  for(const [j,a] of inv.parts.entries()){
   const i=a.index;
   planes[i]=!ok(gross)||!ok(planes[i])?null:planes[i]+(gross>0?shares[j]*actual/gross:0);
  }
 }
 const total=sum(planes),solar=limit(total,c.ac_limit);
 if(ok(total)&&total>0&&solar<total)for(const arr of [planes,inverters])for(let i=0;i<arr.length;i++)arr[i]*=solar/total;
 return {solar,planes,inverters};
}
function reading(st,k){
 const x=num(st?.state); if(!ok(x))return null;
 const u=String(st.attributes?.unit_of_measurement||"").trim().toLowerCase();
 if(k==="s")return u==="%"&&x>=0&&x<=100?x:null;
 if(k==="t")return u==="°c"?x:u==="°f"?(x-32)/1.8:null;
 if(k==="e")return x<0?null:u==="kwh"?x:u==="wh"?x/1000:null;
 return u==="kw"?x:u==="w"?x/1000:null;
}
function gridFlow(c,val){
 if(gridMode(c)==='signed'){
  const raw=val(c.grid,'p');
  if(!ok(raw))return {imp:null,exp:null};
  const net=c.grid_flip?-raw:raw;
  return {imp:Math.max(0,net),exp:Math.max(0,-net)};
 }
 function magnitude(key){
  const raw=val(c[key],'p');
  if(!ok(raw))return null;
  const x=c[key+'_flip']?-raw:raw;
  return x>=0?Math.max(0,x):null;
 }
 return {imp:magnitude('import'),exp:magnitude('export')};
}
function flow(c,val,history=false,states=null,now=Date.now()){
 const p=sum(c.pv.map(id=>val(id,"p"))), house=val(c.house,"p");
 const pos=x=>ok(x)&&x>=0?x:null;
 const {imp,exp}=gridFlow(c,val);
 const ac=val(c.ac,"p"), batteryAC=ok(ac)?ac*(c.ac_flip?-1:1):null;
 const hoy=ok(p)?Math.max(p,0):null;
 const roof=c.vordach_aktiv?sum(c.extras.map(i=>i.sensor&&!c.pv.includes(i.sensor)?pos(val(i.sensor,"p")):null)):null;
 const gen=c.sources?.map(s=>({...s,kw:mixedSource(s)?(history?pos(val(s.estimate_id,'p')):states&&!mixedFresh(c,s,states,now)?null:mixedEstimate(c,s,val)):sourceValue(s,sum(s.meters.map(id=>pos(val(id,'p')))))}));
 const direct=gen?.filter(s=>!s.hybrid);
 const pv=gen?sum(gen.map(s=>s.kw)):c.vordach_aktiv?sum([hoy,roof]):hoy;
 // Der saldierte KOSTAL-AC-Wert enthält ein aktives Vordach bereits.
 const stores=(c.batteries||[]).map(b=>battery(b,val));
 const outside=stores.filter((s,j)=>!c.ac||!c.batteries[j].included);
 const balance=sum([c.ac?(gen?(direct.length?sum(direct.map(s=>s.kw)):0):(c.hybridOnly?0:hoy)):pv,c.ac?batteryAC:0,diff(imp,exp),outside.length?sum(outside.map(s=>s.ac)):0]);
 const soc=sum(stores.map((s,j)=>ok(s.soc)?s.soc*c.batteries[j].net:null));
 return {balance4:ok(balance)&&balance>=-.05?Math.max(0,balance):null,stores,pv,gen,hoy:gen?pv:hoy,roof,house:c.house?pos(house):ok(balance)&&balance>=-.05?Math.max(0,balance):null,
 soc:ok(soc)&&c.capacity?soc/c.capacity:null,bat:sum(stores.map(s=>s.ac)),imp,exp,batteryAC,residual:c.house?diff(balance,house):null};
}
function live(c,states,now=Date.now()){
 const v=(id,k)=>reading(states[id],k), a=flow(c,v,false,states,now);
 return {...a,pvDay:c.sources?(c.pv_day?v(c.pv_day,'e'):sum(c.sources.map(s=>sourceValue(s,v(s.day,'e'))))):c.vordach_aktiv?(c.canopy_day!==c.pv_day?sum([v(c.pv_day,"e"),v(c.canopy_day,"e")]):null):v(c.pv_day,"e"),houseDay:v(c.house_day,"e"),impDay:v(c.import_day,"e"),expDay:v(c.export_day,"e"),out:v(c.outdoor,"t")};
}
function foldStats(c,data,now){
 const hist=new Map(),directions=new Map();
 for(const [id,rows] of Object.entries(data||{}))for(const r of rows||[]){
   const t=typeof r.start==="string"&&r.start.includes("T")?Date.parse(r.start):num(r.start);
   if(!ok(t)||t+H>now||!ok(num(r.mean)))continue;
   if(!hist.has(t))hist.set(t,new Map());hist.get(t).set(id,num(r.mean));
   if(c.grid&&id===c.grid&&ok(r.positive)&&ok(r.negative))directions.set(t,r);
 }
 const out=new Map();
 for(const [t,map] of hist){
  const row={t,...parts(t),...flow(c,id=>map.get(id)??null,true)};
  const x=directions.get(t);
  if(x){
   row.imp=c.grid_flip?x.negative:x.positive;
   row.exp=c.grid_flip?x.positive:x.negative;
   row.gridSource='SQLite';
  }else if(c.grid){
   // A recorder mean is sufficient for net balance only.
   row.imp=row.exp=null;
  }else if(ok(row.imp)&&ok(row.exp))row.gridSource='split';
  out.set(t,row);
 }
 return out;
}
async function statistics(hass,c,now){
 const ids=list([...c.pv,...c.extras.map(i=>i.sensor),c.house,c.ac,...c.batteries.flatMap(b=>[b.power,b.charge,b.discharge]),c.grid,c.import,c.export]);
 if(!ids.length)return new Map();
 const data=await hass.callWS({type:"recorder/statistics_during_period",statistic_ids:ids,period:"hour",types:["mean"],
   units:{power:"kW"},start_time:new Date(Math.floor(now/H)*H-42*DAY).toISOString(),end_time:new Date(now).toISOString()});
 return foldStats(c,data,now);
}
const tempFactor=(temp,rad)=>clamp(1-0.0038*((temp??20)+0.03125*rad-25),0.70,1.20);
const limit=(v,cap)=>ok(v)?Math.min(v,cap>0?cap:Infinity):null;
function validateWeather(r,plane){
 const h=r?.hourly,u=r?.hourly_units, units={time:"unixtime",temperature_2m:"°C",cloud_cover:"%",shortwave_radiation:"W/m²",wind_speed_10m:"m/s"};
 if(plane)units.global_tilted_irradiance="W/m²";
 if(!Array.isArray(h?.time)||!h.time.length||!Object.entries(units).every(([k,v])=>u?.[k]===v&&Array.isArray(h[k])&&h[k].length===h.time.length))throw Error("Wetterdaten: Struktur oder Einheit ungültig");
 if(!h.time.every((t,i)=>ok(t)&&(!i||t>h.time[i-1])))throw Error("Wetterdaten: Zeitachse ungültig");
 return r;
}
function weatherRows(r){
 const out=new Map(),h=r?.hourly;if(!h)return out;
 const value=(k,i,min,max)=>{const v=num(h[k]?.[i]);return ok(v)&&v>=min&&v<=max?v:null};
 for(let i=1;i<h.time.length;i++){
 if(h.time[i]-h.time[i-1]!==3600)continue;
 out.set(h.time[i]*1000-H,{temp:avg([value("temperature_2m",i-1,-80,65),value("temperature_2m",i,-80,65)]),cloud:avg([value("cloud_cover",i-1,0,100),value("cloud_cover",i,0,100)]),ghi:value("shortwave_radiation",i,0,1600),rad:value("global_tilted_irradiance",i,0,1800),wind:avg([value("wind_speed_10m",i-1,0,100),value("wind_speed_10m",i,0,100)])});
 }return out;
}
function roofYield(c,r){
 if(!ok(r?.rad))return null;if(r.rad===0)return 0;
 if(!ok(r.temp))return null;
 const cell=r.temp+r.rad/(25+6.84*(r.wind??1));
 return r.rad/1000*clamp(1-.0038*(cell-25),.70,1.20)*(1-c.loss/100);
}
function quarterRows(r){
 const h=r?.minutely_15,u=r?.minutely_15_units,out=new Map();
 if(!Array.isArray(h?.time)||!Object.entries({time:"unixtime",global_tilted_irradiance:"W/m²",temperature_2m:"°C",wind_speed_10m:"m/s"}).every(([k,v])=>u?.[k]===v&&Array.isArray(h[k])&&h[k].length===h.time.length))return out;
 for(let i=1;i<h.time.length;i++){if(h.time[i]-h.time[i-1]!==900)continue;const rad=num(h.global_tilted_irradiance[i]);if(!ok(rad)||rad<0||rad>1800)continue;out.set(h.time[i]*1000-H/4,{rad,temp:avg([num(h.temperature_2m[i-1]),num(h.temperature_2m[i])]),wind:avg([num(h.wind_speed_10m[i-1]),num(h.wind_speed_10m[i])])});}return out;
}
function weather(c,data){
 const planes=c.mode==="roof"&&validRoof(c)?c.planes:[null];
 const key=p=>p?`${p.tilt}/${p.azimuth}`:(Object.keys(data.rows)[0]||"base");
 const raw=planes.map(p=>[data.history[key(p)],data.rows[key(p)]]);
 if(!raw.every(r=>r[1]))throw Error("Servercache fehlt für mindestens eine Modulfläche");
 raw.forEach(([a,b],i)=>{validateWeather(b,planes[i]);if(a)validateWeather(a,planes[i])});
 const maps=raw.map(([a,b])=>new Map([...weatherRows(a)].filter(([t])=>t<Math.floor(Date.now()/H)*H).concat([...weatherRows(b)]))),quarters=raw.map(r=>quarterRows(r[1]));
 const out=new Map(),times=new Set(maps.flatMap(m=>[...m.keys()]));
 for(const t of times){const rows=maps.map(m=>m.get(t)),base=rows.find(Boolean)||{},yields=rows.map((r,i)=>{const y=roofYield(c,r);return ok(y)?y*(1-(planes[i]?.extra_loss||0)/100):null});
 const output=c.mode==="roof"&&validRoof(c)?generation(c,yields):{solar:null,planes:[],inverters:[]};
 const q=c.mode==="roof"&&validRoof(c)?Array.from({length:4},(_,i)=>quarters.map((m,j)=>{const y=roofYield(c,m.get(t+i*H/4));return ok(y)?y*(1-(planes[j]?.extra_loss||0)/100):null})):[];
 out.set(t,{t,temp:base.temp,cloud:base.cloud,ghi:base.ghi,...output,yields,q,...modelRow(c,data,t,3600),quarterPV:c.mode==='learn'?null:[0,1,2,3].map(i=>modelRow(c,data,t+i*H/4,900)?.solar)});}
 out.warning=raw.some(r=>!r[1])?"Wetterdaten teilweise fehlend · PV-Prognose lückenhaft.":raw.some(r=>!r[0])?"Wetterhistorie teilweise fehlend · Kalibrierung eingeschränkt.":"";
 return out;
}
function weighted(a){
 const den=a.reduce((s,r)=>s+r.w,0);
 return a.length>=3&&den>0?a.reduce((s,r)=>s+r.x*r.w,0)/den:null;
}
function median(a){const b=[...a].sort((a,b)=>a-b);return b.length?(b[(b.length-1)>>1]+b[b.length>>1])/2:null}
function predictor(c,hist,met,now){
 const cutoff=days(now)[0][0];
 const past=[...hist.values()].filter(r=>!c.gridCycles?.some(e=>e.start*1000<r.t+H&&(e.end+60)*1000>r.t)&&r.t<cutoff&&r.t>=cutoff-42*DAY);
 const hours=Array.from({length:24},(_,h)=>past.filter(r=>r.h===h));
 const peak=Math.max(0,...past.map(x=>x.pv||0));
 const weekend=d=>d===0||d===6;
 return t=>{
  const target=parts(t), m=met.get(t)||{}, power=[],load=[];
  for(const a of hours[target.h]){
    const prev=met.get(a.t)||{},age=(cutoff-a.t)/DAY, recent=Math.exp(-age/23);
    if(ok(a.house)){
      const dayWeight=a.dow===target.dow?3:weekend(a.dow)===weekend(target.dow)?1:0.22;
      const tempWeight=ok(prev.temp)&&ok(m.temp)?Math.exp(-Math.abs(prev.temp-m.temp)/8):1;
      load.push({x:a.house,w:recent*dayWeight*tempWeight});
    }
  }
  let pv=m.solar??null, correction=1, modeled=m;
  if(c.mode==="learn"&&ok(m.ghi)){
    if(m.ghi<=0)pv=0;
    else if(peak>0){
      // Vergleiche gleiche Sonnenzeit, auch beim Wechsel der Sommerzeit.
      for(const a of past){
        if(!ok(a.pv))continue;
        const delta=Math.abs(new Date(a.t).getUTCHours()-new Date(t).getUTCHours());
        if(delta>1)continue;
        const old=met.get(a.t);
        if(!old||!ok(old.ghi)||old.ghi<12)continue;
        const w=Math.exp(-(cutoff-a.t)/DAY/16-Math.abs(old.ghi-m.ghi)/220-delta*1.6);
        power.push({x:a.pv/old.ghi/tempFactor(old.temp,old.ghi),w,day:a.day});
      }
      if(new Set(power.map(p=>p.day)).size>=3){
       const mid=median(power.map(p=>p.x)), bound=Math.max(mid*2.5,peak/1100);
       const gain=weighted(power.map(p=>({...p,x:Math.min(bound,p.x)})));
       if(ok(gain))pv=limit(m.ghi*gain*tempFactor(m.temp,m.ghi),c.ac_limit??peak*1.08);
      }
    }
  }
  const cap=load.length>=6?median(load.map(z=>z.x))*4+1:Infinity;
  return {...target,...modeled,t,pv,house:load.length>0&&load.length<3?median(load.map(r=>r.x)):weighted(load.length>=6?load.filter(p=>p.x<=cap):load),samples:load.length};
 };
}
// Compare whole future hours. A deficit must not cancel against surplus in another hour.
function selectWindow(rows,now,n){
 const future=rows.filter(r=>r.t>=now);
 const incomplete=future.some(r=>!ok(r.predNet));
 let best=null,alternative=null;
 for(let i=0;i+n<=future.length;i++){
  const seg=future.slice(i,i+n);
  if(!seg.every((r,j)=>r.t===seg[0].t+j*H&&ok(r.predNet)))continue;
  const amount=sum(seg.map(r=>r.predNet));
  const deficit=sum(seg.map(r=>Math.max(0,-r.predNet)));
  const item={start:seg[0].t,end:seg[n-1].t+H,amount,deficit,min:Math.min(...seg.map(r=>r.predNet))};
  if(item.min>0){
   if(!best||amount>best.amount)best=item;
  }else if(!alternative||deficit<alternative.deficit||(deficit===alternative.deficit&&amount>alternative.amount))alternative=item;
 }
 return {best,alternative:best?null:alternative,incomplete};
}
function project(c,hist,met,now,n=2){
 const fn=predictor(c,hist,met,now);
 return days(now).map(times=>{
  const rows=times.map(t=>{
   const f=fn(t),a=hist.get(t)||{},passed=t+H<=now,left=clamp((t+H-now)/H,0,1);
   const p=passed?a.pv:f.pv,l=passed?a.house:f.house;
   return {t,a,f,passed,left,pv:p,house:l,net:diff(p,l),predNet:diff(f.pv,f.house)};
  });
  const upcoming=rows.filter(r=>r.left>0);
  const energy=k=>upcoming.length?sum(upcoming.map(r=>{
     if(k==="pv"&&r.left<1&&r.f.quarterPV?.length===4&&r.f.quarterPV.every(ok))return sum(r.f.quarterPV.map((v,i)=>v*clamp((r.t+(i+1)*H/4-now)/H,0,.25)));
     return ok(r.f[k])?r.f[k]*r.left:null;
   })):0;
  return {rows,...selectWindow(rows,now,n),pv:energy("pv"),house:energy("house"),start:times[0],end:times.at(-1)+H};
 });
}


// Darstellung als skalierbare, responsive Vektorgrafik. Keine externen UI-Bibliotheken.
const bg="#0c121c",panel="#161f2d",edge="#293647",ink="#f2f6fc",muted="#a7b6cc",dim="#8194ae",
 sun="#ffd064",purple="#bd9bff",mint="#54dfb4",blue="#73baff",coral="#ff9178",cyan="#66d5e5";
const box=(x,y,w,h,fill,r=0,stroke="none",attrs="")=>`<rect x="${x}" y="${y}" width="${Math.max(0,w)}" height="${Math.max(0,h)}" rx="${r}" fill="${fill}" stroke="${stroke}" ${attrs}/>`;
const txt=(x,y,s,size=13,color=ink,weight=400,anchor="start",attr="")=>`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${weight}" text-anchor="${anchor}" ${attr}>${esc(s)}</text>`;
const line=(x,y,a,b,color,width=1,attr="")=>`<path d="M${x} ${y}L${a} ${b}" stroke="${color}" stroke-width="${width}" fill="none" ${attr}/>`;
const dot=(x,y,r,c)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const group=(x,y,s)=>`<g transform="translate(${x} ${y})">${s}</g>`;
const icons={
 panel:"M4 10h16l2 10H2zM9 10 8 20m7-10 1 10M3 15h18M8 7a4 4 0 0 1 8 0M12 1V0M5 5 3 4m16 1 2-1",
 sun:"M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2",
 home:"M2 11 12 3l10 8M5 9v12h5v-7h4v7h5V9",
 bat:"M2 6h17v12H2zM22 10v4M5 9v6m4-6v6m4-6v6",
 out:"M5 19 19 5M6 5h13v13", in:"M19 5 5 19M5 6v13h13",
 time:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2",
 next:"M3 5h18v16H3zM7 2v6m10-6v6M3 10h18m-12 5h6m-2-2 2 2-2 2",
 cloud:"M6 20a5 5 0 0 1-.2-10A7 7 0 0 1 19 12a4 4 0 0 1-1 8ZM16 4l1-2m3 6 3-1",
 bolt:"M14 2 4 14h7l-1 8 10-13h-7z",
 flow:"M2 12h4l3-9 5 18 3-9h5",
 bars:"M4 20v-6m5 6V7m5 13V4m5 16v-9",
};
const icon=(k,x,y,c,d=20)=>group(x,y,`<path d="${icons[k]}" fill="none" stroke="${c}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" transform="scale(${d/24})"/>`);
const chip=(x,y,w,label,act,on=false)=>group(x,y,`<g data-go="${act}" tabindex="0" role="button" aria-label="${esc(label)}" aria-pressed="${on}">`+box(0,0,w,31,on?"#2c4157":"#151e2b",7,on?"#405e7a":"#293647")+txt(w/2,20,label,12,on?ink:muted,on?650:500,"middle")+"</g>");
const hit=(x,y,w,h,s)=>`<g data-tip="${esc(s)}"><title>${esc(s)}</title>${box(x,y,w,h,"transparent")}</g>`;
const energy=v=>ok(v)?fmt(v)+" kWh":"–";
const watt=v=>ok(v)?fmt(Math.abs(v)*1000,0)+" W":"–";
const charge=v=>!ok(v)?"Leistung fehlt":Math.abs(v)<0.001?"Ruhezustand":(v>0?"Entlädt ":"Lädt ")+watt(v);
function tile(w,k,label,v,unit,foot,color,status="",tip=""){
 const small=w<164,p=small?11:15;
 return (tip?'<g data-tip="'+esc(tip)+'"><title>'+esc(tip)+'</title>':"")+box(0,0,w,106,panel,11,edge)+icon(k,p,14,color,18)+txt(p+25,28,label,small?11:12.5,muted,550)+
 `<text x="${p}" y="64" font-size="${small?24:27}" fill="${color}" font-weight="650">${esc(v)}<tspan dx="4" font-size="15" font-weight="500" fill="${ink}">${esc(unit)}</tspan></text>`+
 txt(p,status?85:88,foot,small?10.3:11.5,muted)+(status?txt(p,99,status,10,muted):"")+(tip?"</g>":"");
}
function dayCounterIds(c,key){
 if(key==='pv'){
  if(c.sources)return c.pv_day?[c.pv_day]:c.sources.map(s=>s.day||'');
  return c.vordach_aktiv?[c.pv_day,c.canopy_day]:[c.pv_day];
 }
 return [c[{house:'house_day',imp:'import_day',exp:'export_day'}[key]]];
}
function dailyTile(v,c,key,db,now,fallback,color,states={}){
 const x=v[key+'Day'];
 const ids=dayCounterIds(c,key);
 const missing=ids.filter(id=>!id||!ok(reading(states[id],'e')));
 const hint=ok(x)?'Tageszähler: '+ids.filter(Boolean).join(', '):
  (!ids.length||ids.some(id=>!id)?'Tageszähler nicht vollständig zugeordnet. ':'')+
  (missing.filter(Boolean).length?'Tageszähler prüfen: '+missing.filter(Boolean).join(', '):'');
 if(ok(x))return ["Heute "+fmt(x,2)+" kWh",color,"",hint];
 const r=db?.totals?.[key],expected=db?.expected;
 if(db?.day!==parts(now).day||!ok(r?.kwh)||r.kwh<0||!Number.isInteger(r.minutes)||!Number.isInteger(expected)||r.minutes<=0||r.minutes>expected||!ok(db.until)||db.until*1000>now)
  return [fallback,color,"",hint||"Tageswert fehlt"];
 const incomplete=r.minutes<expected||now-db.until*1000>600000;
 const text="Heute ≈ "+fmt(r.kwh,2)+" kWh";
 const status=incomplete?"SQLite · Lücken":"SQLite";
 const detail="SQLite · "+r.minutes+"/"+expected+" min · "+clock(db.until*1000)+" Uhr · "+(incomplete?"Unvollständig, keine Hochrechnung. ":"Aufgezeichnete Minuten. ")+hint;
 return [text,color,status,detail];
}
function tiles(v,c,forecasts,met,now,db=null,states={}){
 const m=met.get(Math.floor(now/H)*H)||{}, p=forecasts[0], q=forecasts[1];
 const t=ok(v.out)?v.out:m.temp;
 const power=x=>fmt(ok(x)?x*1000:null,0);
 const daily=(key,fallback,color)=>dailyTile(v,c,key,db,now,fallback,color,states);
 return [
  ["sun",c.sources?.some(mixedSource)?"Solar gesamt ≈":c.sources?.some(s=>s.side==="DC")?"Solar gesamt ≈ AC":"Solar gesamt",power(v.pv),"W",...daily("pv",c.sources?.some(mixedSource)?"Hybrid-Schätzung":c.vordach_aktiv?"Mit separatem PV-Zweig":"PV · AC",sun)],
  ["home","Hausverbrauch",power(v.house),"W",...daily("house",c.house?"Hausleistung":"AC-Bilanz",purple)],
  ["bat","Speicherfüllstand",fmt(v.soc,0),"%",ok(v.soc)?"Kapazität · "+fmt(c.capacity,2)+" kWh":"SoC fehlt",blue],
  ["flow","Speicherleistung",power(ok(v.bat)?Math.abs(v.bat):null),"W",!ok(v.bat)?"Leistung fehlt":Math.abs(v.bat)<.001?"Ruhezustand":v.bat>0?"Entladung · ≈ AC":"Ladung · ≈ AC",ok(v.bat)&&v.bat<-.001?mint:blue],
  ["out","Einspeisung",power(v.exp),"W",...daily("exp","Ins Netz",mint)],
  ["in","Netzbezug",power(v.imp),"W",...daily("imp","Aus dem Netz",coral)],
  ["time","PV heute übrig",fmt(p.pv),"kWh","Ab "+clock(now)+" Uhr",sun],
  ["next","PV morgen",fmt(q.pv),"kWh","Tagesprognose",sun],
  ["cloud",ok(v.out)?"Außen":"Wettermodell",fmt(t),"°C",ok(m.cloud)?fmt(m.cloud,0)+" % bewölkt":c.location,cyan]
 ];
}
function storage(w,c,v){
 const k=ok(v.soc)?c.capacity*v.soc/100:null,p=17;
 return box(0,0,w,111,panel,11,edge)+icon("bat",p,15,blue,18)+txt(p+26,29,"Speicher gesamt",13,ink,600)+
 txt(w-p,29,fmt(v.soc,0)+" %",14,blue,650,"end")+
 box(p,46,w-2*p,9,"#304155",4)+box(p,46,(w-2*p)*(v.soc||0)/100,9,blue,4)+
 txt(p,77,ok(k)?fmt(k,2)+" von "+fmt(c.capacity,2)+" kWh":"Kapazität "+fmt(c.capacity,2)+" kWh",12.5,ink,550)+
 txt(w-p,77,ok(k)?fmt(c.capacity-k,2)+" kWh frei":"SoC fehlt",12.5,blue,500,"end")+
 txt(p,96,(c.battery_model||"Akku")+" · Laden max. "+fmt(c.battery_max_kw)+" kW",w<370?10:11,muted);
}
function planner(w,d,n){
 const b=d.best||d.alternative,small=w<535,p=16,h=small?147:111;
 const tint=d.best?mint:b?sun:muted;
 const when=n+' h · '+(b?clock(b.start)+' – '+(b.end===d.end?'24:00':clock(b.end)):d.incomplete?'Datenlücke':'Zu spät');
 const summary=(d.best?'Überschuss '+energy(b.amount):b?'Restbedarf '+energy(b.deficit):'Keine vollen Stunden')+(d.incomplete?' · Lücken':'');
 let s=box(0,0,w,h,panel,11,edge)+icon("bolt",p,13,mint,19)+txt(p+26,28,small?"PV-Fenster":"Bestes PV-Fenster",13,ink,600);
 for(let i=1;i<=3;i++)s+=chip(w-p-(4-i)*43,8,39,i+" h","w"+i,n===i);
 if(small)s+=txt(p,61,when,15,tint,600)+txt(p,80,summary,11.5,muted);
 else if(w<810)s+=txt(p+165,28,when,13,tint,600);
 else s+=txt(p+173,28,when,15,tint,650)+txt(p+370,28,summary,12,muted);
 const y=small?91:48,step=(w-2*p)/d.rows.length;
 const max=Math.max(.1,...d.rows.map(r=>r.predNet||0));
 d.rows.forEach((r,i)=>{
  const on=b&&r.t>=b.start&&r.t<b.end;
  const color=r.passed?"#334154":!ok(r.predNet)?"#273344":r.predNet<=0?"#463946":mint;
  s+=box(p+i*step,y,step-2,15,color,3,on?tint:"none",on?'stroke-width="2"':r.predNet>0&&!r.passed&&!on?'opacity="'+(.25+.55*r.predNet/max)+'"':"");
  s+=hit(p+i*step,y,step,15,clock(r.t)+(r.passed?" · vergangen":" · Prognosesaldo "+energy(r.predNet)));
 });
 const labels=[0,6,12,18];
 for(const hour of labels){let i=d.rows.findIndex(r=>r.f.h===hour);s+=txt(p+step*i,y+31,pad(hour),11,muted)}
 return s+txt(w-p,y+31,"24 Uhr",11,muted,400,"end")+
 txt(p,y+49,(w>=535&&w<810?summary+" · ":"")+(d.alternative?"Gelb = geringster Restbedarf vor Speicher":"Vor Speicher · Grün = Überschuss · Rosa = Bedarf"),10.8,muted);
}
function nice(n){const k=10**Math.floor(Math.log10(Math.max(n,.001)));return ([1,1.5,2,2.5,3,4,5,6,8,10].find(x=>x*k>=n)??10)*k}
function chart(w,title,sub,rows,series,opt={}){
 const h=248,L=43,R=opt.right?42:19,T=81,B=215,W=w-L-R,N=rows.length,step=W/N;
 const data=series.filter(a=>!a.right).flatMap(a=>a.data.filter(ok));
 let max=opt.max||nice(Math.max(...data,.1)),min=opt.minus?-nice(Math.max(...data.map(x=>-x),.05)):0;
 if(opt.history){max=Math.max(max,-min);min=-max}
 else if(opt.minus){min=Math.min(min,-max/4);max=Math.max(max,-min/4)}
 const Y=(v,right=false)=>B-(B-T)*(v-(right?0:min))/((right?100:max)-(right?0:min)),X=i=>L+(i+.5)*step;
 let s=box(0,0,w,h,panel,11,edge)+txt(16,26,title,w<420?14:15,ink,630);
 if(sub)s+=txt(w-16,26,sub,11,muted,500,"end");
 let lx=17;
 for(const a of series){
  if(!a.name)continue;
  const sz=w<460?10.5:11.5;
  s+=a.bar?box(lx,45,9,9,a.color,2):line(lx,50,lx+14,50,a.color,2.6,a.dash?'stroke-dasharray="4 3"':"");
  if(a.neg)s+=box(lx+10,45,9,9,a.neg,2);
  s+=txt(lx+(a.neg?24:19),54,a.name,sz,muted,500);
  lx+=a.name.length*sz*.555+(a.neg?40:32);
 }
 const ticks=opt.minus?[min,min/2,0,max/2,max]:[0,max/4,max/2,3*max/4,max];
 for(const z of ticks){
   if(opt.minus&&z!==0&&Math.abs(Y(z)-Y(0))<12)continue;
   const val=z===0?"0":fmt(z,Number.isInteger(z)?0:Math.abs(10*z-Math.round(10*z))<1e-8?1:2);
   s+=line(L,Y(z),w-R,Y(z),z===0?"#48586d":"#2a3749")+txt(L-7,Y(z)+4,val,10.7,muted,400,"end");
   if(opt.right)s+=txt(w-R+6,Y(z)+4,fmt((z-min)/(max-min)*100,0)+"%",10,muted);
 }
 const tickEvery=w<500?6:3;
 rows.forEach((r,i)=>{
  const lab=opt.days?r.label:clock(r.t).slice(0,2);
  if(opt.days?i%(w<510?3:2)===0:i%tickEvery===0&&i<rows.length-1)
   s+=txt(opt.days?X(i):X(i)-step/2,234,lab,10.7,muted,400,"middle");
 });
 if(!opt.days)s+=txt(w-R,234,opt.history?clock(rows.at(-1).t+H).slice(0,2):"24",10.7,muted,400,"middle");
 for(const a of series){
  if(a.bar){
   a.data.forEach((v,i)=>{if(!ok(v)||v===0)return;
    const bw=step*(a.offset==null?.67:.36);
    s+=box(X(i)-bw/2+(a.offset||0)*step,Math.min(Y(v),Y(0)),bw,Math.abs(Y(v)-Y(0)),v<0?a.neg:a.color,Math.min(3,bw/3), "none", 'opacity="'+(a.fade&&rows[i].passed?.42:.94)+'"');
   }); continue;
  }
  let pts=[];
  function flush(){
   if(!pts.length)return;
   const path=pts.map(([x,y],j)=>(j?"L":"M")+x.toFixed(2)+" "+y.toFixed(2)).join("");
   if(a.fill&&pts.length>1)s+=`<path d="${path}L${pts.at(-1)[0]} ${Y(0)}L${pts[0][0]} ${Y(0)}Z" fill="${a.color}" opacity="0.09"/>`;
   s+=`<path d="${path}" fill="none" stroke="${a.color}" stroke-width="2.35" stroke-linecap="round" stroke-linejoin="round" ${a.dash?'stroke-dasharray="5 5"':""}/>`;
   if(pts.length===1)s+=dot(...pts[0],2.7,a.color);pts=[];
  }
  a.data.forEach((v,i)=>{if(!ok(v)){flush();return}pts.push([X(i),Y(v,a.right)])});flush();
 }
 if(ok(opt.now)&&opt.now>=rows[0].t&&opt.now<rows.at(-1).t+H){
   const x=L+(opt.now-rows[0].t)/H*step;
   s+=line(x,T-3,x,B,"#8194ae",1,'stroke-dasharray="3 4"')+txt(clamp(x,L+14,w-R-15),73,"Jetzt",10.8,ink,500,"middle");
 }
 if(!series.some(a=>a.data.some(ok))){
   s+=box(L+1,T,W-1,B-T,panel)+txt(L+W/2,150,opt.empty||"Noch keine Werte",12,muted,500,"middle");
 }
 rows.forEach((r,i)=>{
  let message=(opt.days?r.label:clock(r.t)+"–"+clock(r.t+H))+" | "+series.filter(a=>ok(a.data[i])&&!(a.dash&&r.passed)).map(a=>(a.tip||a.name)+" "+fmt(a.data[i],a.dec??2)+" "+(a.unit||"kW")).join(" · ");
  if(!opt.days&&ok(r.f?.temp)&&opt.right)message+=" · "+fmt(r.f.temp)+" °C";
  s+=hit(L+i*step,T,step,B-T,message);
 });
 return s;
}


function charts(w,d,hist,now){
 const rows=d.rows, r=rows.map(k=>k.f), small=w<480;
 const actual=k=>rows.map(t=>t.passed?t.a[k]:null);
 const future=k=>rows.map((t,i)=>!t.passed?t.f[k]:!rows[i+1]?.passed?t.a[k]:null);
 const history=Array.from({length:24},(_,i)=>{const t=(Math.floor(now/H)-24+i)*H;return {t,...hist.get(t)}});
 return [
  chart(w,"Erzeugung & Verbrauch","kW",rows,[
    {name:"PV",data:actual("pv"),color:sun,fill:true},
    {name:"Haus",data:actual("house"),color:purple,fill:true},
    {name:small?"PV (P)":"PV-Prognose",data:future("pv"),color:sun,dash:true,fill:true},
    {name:small?"Haus (P)":"Verbrauchsprognose",data:future("house"),color:purple,dash:true,fill:true}
  ],{now}),
  chart(w,"Wetter & Einstrahlung","W/m² · %",rows,[
    {name:small?"Globalstrahlung":"Globalstrahlung horizontal",data:r.map(t=>t.ghi),color:sun,fill:true,unit:"W/m²",dec:0},
    {name:"Bewölkung",data:r.map(t=>t.cloud),color:cyan,right:true,unit:"%",dec:0}
  ],{now,right:true,empty:"Keine Wetterdaten"}),
  chart(w,"Speicher gesamt · kW",small?"Letzte 24 h":"Letzte 24 volle Stunden",history,[
    {name:"Entladung / Ladung",data:history.map(t=>t.bat),bar:true,neg:mint,color:coral},
    {name:"Ladestand",data:history.map(t=>t.soc),right:true,unit:"%",color:blue,dec:0}
  ],{minus:true,right:true,history:true,empty:"Speicherstatistik fehlt"}),
  chart(w,small?"PV minus Haus":"PV-Überschuss & Restbedarf","kWh",rows,[
    {name:small?"Überschuss / Bedarf":"Überschuss / Bedarf vor Speicher",data:rows.map(t=>t.net),color:mint,neg:coral,bar:true,fade:true,unit:"kWh",tip:"Saldo"},
    {name:small?"":"",data:[],color:muted}
  ],{now,minus:true,empty:"PV- oder Hauswerte fehlen"})
 ];
}
function historyDays(hist,now){
 const key=Date.parse(parts(now).day);
 return Array.from({length:14},(_,i)=>{
  const at=key-(14-i)*DAY+12*H, day=parts(at).day,ts=days(at)[0],r=ts.map(t=>hist.get(t));
  const result={label:day.slice(8,10)+"."+day.slice(5,7)+".",t:at};
  for(const k of ["pv","house","imp","exp"])result[k]=sum(r.map(a=>a?.[k]));
  return result;
 });
}
function inverterTable(bw,c,d,model){
 const small=bw<690,left=15,rx=bw-15;
 let s="",y=0;
 const row=(x,t,size=12.3,col=ink,weight=500,side="start",dy=0)=>{s+=txt(x,y+dy,t,size,col,weight,side)};
 const active=sum(c.planes.map(p=>p.kwp));
 row(left,"Wechselrichter",15,ink,630,"start",18);
 if(!small){
  row(bw*.47,"Module",12,muted,500,"end",18);
  row(bw*.62,"AC-Limit",12,muted,500,"end",18);
  row(bw*.81,"Tagesmodell",12,muted,500,"end",18);
  row(rx,"Jetzt",12,muted,500,"end",18);
 }
 y+=31;
 for(const [i,inv] of c.inverters.entries()){
  const k=sum(inv.parts.map(a=>a.k)), cap=fmt(inv.limit)+" kW";
  const v=reading(model.states?.[c.channels[i]],"p");
  const e=energy(sum(d.rows.map(r=>r.f.inverters?.[i])));
  s+=box(0,y,bw,small?68:39,panel,6);
  row(left,inv.name,small?12:12.5,ink,550,"start",23);
  if(small){
   row(rx,watt(v),11.5,mint,520,"end",23);
   row(left,fmt(k,3)+" kWp · AC "+cap+" · Modell "+e,11.4,muted,450,"start",49);
  }else{
   row(bw*.47,fmt(k,3)+" kWp",12,muted,500,"end",24);
   row(bw*.62,cap,12,muted,500,"end",24);
   row(bw*.81,e,12,sun,550,"end",24);
   row(rx,watt(v),12,mint,550,"end",24);
  }
  y+=small?73:44;
 }
 if(!c.per_device){
  row(left,"PV · "+watt(model.v.hoy),12.5,mint,550,"start",20);y+=35;
 }
 return {svg:s,height:y};
}
function screen(W,model,ui){
 const {c,now,hist,met,v,example}=model;
 const w=Math.max(340,Math.round(W)),small=w<710,margin=small?10:21,gap=small?9:13,bw=w-2*margin;
 const {page=0,day=0,n=2}=ui,fc=project(c,hist,met,now,n),d=fc[day];
 const kwp=sum(c.planes.map(p=>p.kwp));
 let y=0,s="",add=(x,a,b)=>s+=group(x,a,b);
 const header=67;
 s+=box(0,0,w,header,"#111925")+line(0,header,w,header,edge);
 s+=icon("panel",margin,17,sun,30)+txt(margin+41,29,"PV Optimierer",18.5,ink,660)+txt(margin+41,47,c.location+"  ·  "+fmt(kwp,3)+" kWp",11.7,muted,500);
 let badge=model.held?.size?(model.en?'Updating':'Warte auf Wert'):example?"Beispieldaten":!c.pv.length?"Einrichtung":ok(v.pv)&&ok(v.house)?"Messwerte":"Datenlücke";
 const badgeColor=model.held?.size?sun:example?sun:badge==="Messwerte"?mint:coral;
 if(w>990||small){
  const pos=small?w-margin-107:margin+200;
  s+=box(pos,small?12:19,107,27,example?"#352e21":"#213144",7)+dot(pos+11,small?25.5:32.5,3.2,badgeColor)+txt(pos+21,small?29.5:36.5,badge,11.3,badgeColor,570);
  s+=txt(small?w-margin:pos+126,small?55:37,small?clock(now)+" Uhr":datum(now)+"   ·   "+clock(now)+" Uhr",12,muted,480,small?"end":"start");
 }else s+=txt(margin+198,37,badge,12,badgeColor,560);
 const tabs=small?["Übersicht","Flächen","Stunden","14 Tage"]:["Übersicht","Teilflächen","Stunden","14 Tage"];
 const tw=small?(bw-12)/4:93;
 [].forEach((t,i)=>s+=chip((small?margin:w-margin-4*tw-12)+i*(tw+4),small?67:18,tw,t,"p"+i,i===page));
 y=header+gap;
 const notices=[...(model.notes||[])];
 if(!c.pv.length||(!c.house&&(!c.grid&&(!c.import||!c.export))))notices.push("Karte bearbeiten · Solar gesamt und Hausleistung zuordnen.");
 if(c.per_device&&!c.pv.length)notices.push("Alle Geräte einzeln und ohne doppelte IDs zuordnen.");
 if(c.vordach_aktiv&&(!c.canopy_pv||c.pv.includes(c.canopy_pv)||[c.ac,c.bat].includes(c.canopy_pv)))notices.push("Separater PV-Zweig · separaten PV-Sensor ohne Speicheranteil wählen.");
 if(!c.planes.length)notices.push("Anlage im Karteneditor einrichten.");
 else if(!c.weather)notices.push("Wetterabfrage im Karteneditor aktivieren.");
 if(c.planes.length&&c.mode==="roof"&&!validRoof(c))notices.push("Parameter der Teilflächen prüfen.");
 if(c.weather&&!met.size&&!notices.some(x=>x.startsWith("Wetter")))notices.push("Wetterdaten werden geladen …");
 if((c.house||c.ac)&&!ok(d.house)&&hist.size>=24)notices.push("Verbrauchsprognose lückenhaft · Stundenmittel prüfen.");
 const problems=fieldDefs.filter(([k])=>!(k==="ac"&&c.house)&&!((k==="import"||k==="export")&&c.grid)).flatMap(([k,,type])=>list(c[k]).filter(id=>!model.held?.has(id)&&!ok(reading(model.states?.[id],type))));
 if(!example&&problems.length)notices.push("Sensor oder Einheit prüfen · "+problems.join(", "));
 // A fixed status line keeps subsequent graphs in place when alerts change.
 const info=[...new Set(notices)].join(' · ');
 const len=Math.max(22,Math.floor((bw-20)/7));
 s+='<g data-tip="'+esc(info)+'">'+txt(margin+3,y+13,info.length>len?info.slice(0,len-1)+'…':info,11.5,sun,500)+'</g>';
 y+=23;
 const toggle=()=>{
   s+=chip(w-margin-149,y,70,"Heute","d0",day===0)+chip(w-margin-74,y,74,"Morgen","d1",day===1);
 };
 if(page===0){
  const items=tiles(v,c,fc,met,now,hist.dayTotals,model.states).filter(a=>c.batteries.length||!["bat","flow"].includes(a[0]));
  const cols=w>=1500?items.length:w>=1000?(c.batteries.length?5:7):w>=714?3:2,cw=(bw-(cols-1)*gap)/cols;
  items.forEach((a,i)=>add(margin+i%cols*(cw+gap),y+Math.floor(i/cols)*(106+gap),tile(cw,...a)));
  y+=Math.ceil(items.length/cols)*(106+gap);
  const stack=w<1000,left=stack?bw:Math.max(318,Math.round(.31*bw)),right=stack?bw:bw-left-gap;
  s+=txt(margin,y+21,day?"Morgen":"Ab jetzt",15,ink,600);
  const full=day?null:sum([v.pvDay,d.pv]);
  const summary="PV "+energy(d.pv)+"   ·   Haus "+energy(d.house)+(w>=1000&&ok(full)?"   ·   PV heute gesamt ca. "+energy(full):"");
  if(!small)s+=txt(margin+86,y+21,summary,13,muted,500);
  toggle();y+=42;
  if(small){s+=txt(margin,y+10,summary,12,muted,500);y+=23}
  if(c.batteries.length){
  add(margin,y,storage(left,c,v));
  if(stack)y+=111+gap;
  add(stack?margin:margin+left+gap,y,planner(right,d,n));y+=(right<535?147:111)+gap;
  }else{add(margin,y,planner(bw,d,n));y+=(bw<535?147:111)+gap}
  const count=w>=1000?2:1,gw=(bw-(count-1)*gap)/count;
  const plots=charts(gw,d,hist,now);if(!c.batteries.length)plots.splice(2,1);
  plots.forEach((svg,i)=>add(margin+i%count*(gw+gap),y+Math.floor(i/count)*(248+gap),svg));
  y+=(248+gap)*Math.ceil(plots.length/count);
  s+=txt(margin,y+4,small?"Gestrichelt = Prognose · Blass = vergangen":"Stundenmittel · Gestrichelt = Prognose · Blasse Balken = vergangene Stunden · Saldo vor Speicherladung",11.3,muted);
  y+=22;
 }else if(page===1){
  s+=txt(margin,y+21,small?"PV-Flächen":"PV-Ertrag je Teilfläche",small?16:19,ink,650);toggle();y+=46;
  const vals=c.planes.map((p,j)=>sum(d.rows.map(r=>r.f.planes?.[j])));
  const high=Math.max(...vals,.01);
  s+=txt(margin,y+12,"Tagesmodell · "+energy(sum(vals))+" · "+fmt(c.loss,0)+" % Verlust",12.5,sun,550);y+=28;
  c.planes.forEach((p,j)=>{
   const h=small?89:68, width=small?bw-30:bw-390;
   let a=box(0,0,bw,h,panel,10,edge)+txt(15,24,p.name,14.2,ink,600)+
     txt(15,46,fmt(p.kwp,3)+" kWp   ·   "+p.tilt+"° Neigung   ·   "+p.azimuth+"° Azimut",11.5,muted);
   const bx=small?15:305,by=small?60:29;
   a+=box(bx,by,width,9,"#28384a",4)+box(bx,by,width*(vals[j]||0)/high,9,sun,4)+
    txt(bw-14,small?24:37,energy(vals[j]),13.5,sun,590,"end");
   add(margin,y,a);y+=h+8;
  });
  if(c.inverters.length){
   const table=inverterTable(bw,c,d,model);add(margin,y+6,table.svg);y+=table.height+18;
  }else{
  y+=15;s+=txt(margin,y+14,"PV · AC-Leistung jetzt",16,ink,600);y+=28;
  if(!c.per_device)s+=txt(margin,y+15,"Gesamtsensor · "+watt(v.pv),13,muted),y+=32;
  else c.devices.forEach((name,i)=>{
    const value=reading(model.states?.[c.channels[i]],"p");
    s+=box(margin,y,bw,37,panel,6)+txt(margin+12,y+23,name,12.5,muted)+txt(w-margin-12,y+23,watt(value),13,ink,600,"end");y+=42;
  });
  }
 }else{
  const history=page===3;
  s+=txt(margin,y+21,history?"14 abgeschlossene Tage":small?"Stunden":"Stundenwerte",small?15:18,ink,600);
  if(!history)toggle();y+=43;
  const a=history?historyDays(hist,now):d.rows;
  if(history){
    add(margin,y,chart(bw,"Tagesvergleich","kWh",a,["pv","house"].map((k,i)=>({name:i?"Haus":"PV",color:i?purple:sun,data:a.map(x=>x[k]),bar:true,offset:i?.21:-.21,unit:"kWh"})),{days:true})); y+=263;
  }
  const lab=history?["Tag","PV","Haus","Saldo"]:small?["Uhr","PV","Haus","Saldo","°C"]:["Uhrzeit","Daten","PV","Haus","Saldo","Temp.","Wolken","GHI"];
  s+=txt(margin,y+12,history?"kWh · Nur Tage mit vollständigen Stundenwerten":small?"kWh · P = Prognose für die volle Stunde":"kWh pro voller Stunde · Saldo vor Speicher · Wettermodell mit horizontaler Globalstrahlung (GHI) in W/m²",small?11:12,muted);y+=28;
  const row=(items,head=false,isNow=false)=>{
   s+=box(margin,y,bw,32,head?"#29384a":isNow?"#203b42":panel,4);
   items.forEach((v,i)=>s+=txt(margin+(i+.5)*bw/items.length,y+21,v,small?11:12.4,head?muted:isNow?mint:ink,head?600:450,"middle"));
   y+=34;
  };
  row(lab,true);
  for(const r of a){
   if(history)row([r.label,...[r.pv,r.house,diff(r.pv,r.house)].map(v=>fmt(v))]);
   else{
    const f=r.f,item=[fmt(r.pv,2),fmt(r.house,2),fmt(r.net,2)];
    row(small?[clock(r.t)+(r.passed?"":" P"),...item,fmt(f.temp)]:[clock(r.t),r.passed?"Messung":"Prognose",...item,fmt(f.temp)+" °C",fmt(f.cloud,0)+" %",fmt(f.ghi,0)],false,r.t<=now&&now<r.t+H);
   }
  }y+=14;
 }
 const source=example?"Simulation · keine Live-Werte":c.weather?"Wetter · Open-Meteo (CC BY 4.0)":"Wetterabfrage aus";
 s+=txt(margin,y+13,source,11.3,muted,450);
 if(!small)s+=txt(w-margin,y+13,example?"Beispiel für die sieben Teilflächen":model.updated?"Wetterabruf "+clock(model.updated)+" Uhr  ·  "+local.resolvedOptions().timeZone:local.resolvedOptions().timeZone,11.3,muted,450,"end");
 y+=29;
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${y}" viewBox="0 0 ${w} ${y}" font-family="Inter, Roboto, Arial, sans-serif" style="display:block;width:100%;height:auto;font-variant-numeric:tabular-nums" aria-label="PV Optimierer und Verbrauch">${box(0,0,w,y,bg)}${s}</svg>`;
}


// HA-Karte. Lesende Statistikabfragen und Systemprotokoll. Ein Wetterabruf je Geometrie und Stunde.
const MET_GRACE=2*H,MET_MAX=6*H;
// Compare a detached render with the live tree. Never detach interactive DB controls.
function updateTree(parent,fresh){
 const old=[...parent.childNodes],next=[...fresh.childNodes];
 for(let i=0;i<Math.max(old.length,next.length);i++){
  const a=old[i],b=next[i];
  if(!a){parent.append(b);continue}
  if(!b){a.remove();continue}
  if(a.nodeName!==b.nodeName||a.namespaceURI!==b.namespaceURI){a.replaceWith(b);continue}
  if(a.nodeType!==1){if(a.nodeValue!==b.nodeValue)a.nodeValue=b.nodeValue;continue}
  if(a.matches('[data-db-nav],[data-db-slot]'))continue;
  if(a.isEqualNode(b))continue;
  const keep=k=>(k==='open'&&a.matches('details'))||(k==='hidden'&&a.matches('[data-db-part]'));
  for(const key of a.getAttributeNames())if(!keep(key)&&!b.hasAttribute(key))a.removeAttribute(key);
  for(const key of b.getAttributeNames())if(!keep(key)&&a.getAttribute(key)!==b.getAttribute(key))a.setAttribute(key,b.getAttribute(key));
  updateTree(a,b)
 }
}
// Same UTC solar elevation sign as plant.sun, including drafts without weather.
function nightPV(c,now){
 if(!ok(c.lat)||!ok(c.lon))return false;
 const {PI,sin,cos}=Math,h=now%86400000/3600000;
 const day=Math.floor((now-Date.UTC(new Date(now).getUTCFullYear(),0,1))/86400000);
 const g=2*PI/365*(day+(h-12)/24);
 const eq=229.18*(.000075+.001868*cos(g)-.032077*sin(g)-.014615*cos(2*g)-.040849*sin(2*g));
 const dec=.006918-.399912*cos(g)+.070257*sin(g)-.006758*cos(2*g)+.000907*sin(2*g)-.002697*cos(3*g)+.00148*sin(3*g);
 const lat=c.lat*PI/180,angle=(15*(h-12)+c.lon+eq/4)*PI/180;
 return sin(lat)*sin(dec)+cos(lat)*cos(dec)*cos(angle)<=0;
}
function idleStates(c,raw,now){
 const sources=(c.sources||[]).filter(s=>s.active!==false&&!mixedSource(s)&&s.quiet&&s.quiet_unavailable);
 if(!sources.length||!nightPV(c,now))return raw;
 const protectedIds=new Set([c.house,c.grid,c.import,c.export,c.ac,c.block,...(c.batteries||[]).flatMap(b=>[b.power,b.charge,b.discharge,b.soc])]);
 let states=raw;
 for(const id of list(sources.flatMap(s=>s.meters))){
  const s=raw[id];
  if(protectedIds.has(id)||s?.state!=='unavailable'||!['','w','kw'].includes(String(s.attributes?.unit_of_measurement||'').toLowerCase()))continue;
  if(states===raw)states=Object.create(raw);
  Object.defineProperty(states,id,{value:{...s,state:'0',pvNightZero:true,attributes:{...s.attributes,unit_of_measurement:'W'}}});
 }
 return states;
}
function displayStates(card,now){
 const c=card.c,raw=idleStates(c,card.ha.states,now),cache=card.lastGood??=new Map();
 let states=raw,delay=Infinity;
 const held=new Set();
 clearTimeout(card.graceTimer);
 for(const [,id,kind] of measurements(c)){
  const s=raw[id];
  if(s?.pvNightZero){cache.delete(id);continue}
  if(ok(reading(s,kind))){cache.set(id,{s});continue}
  if(s&&!['unavailable','unknown',''].includes(s.state)){cache.delete(id);continue}
  let prev=cache.get(id);
  if(!prev){prev={};cache.set(id,prev)}
  prev.since??=now;
  const left=prev.since+10000-now;
  if(left<=0)continue;
  held.add(id);delay=Math.min(delay,left);
  if(prev.s){
   if(states===raw)states=Object.create(raw);
   Object.defineProperty(states,id,{value:{...prev.s,pvHeld:true},configurable:true})
  }
 }
 if(held.size)card.graceTimer=setTimeout(()=>card.tick(false),delay);
 card.model.held=held;
 return states
}
function welcome471(en,admin){
 const t=(de,gb)=>en?gb:de;
 const steps=[
  ['site',t('Standort & Wetter','Site & weather'),t('Koordinaten bestätigen und Wetterabruf wählen.','Confirm coordinates and choose a weather source.')],
  ['plant440',t('Dachflächen & Wechselrichter','Arrays & inverters'),t('Wechselrichter anlegen und Flächen zuordnen.','Add an inverter and link its arrays.')],
  ['batteries',t('Speicher · optional','Storage · optional'),t('Kapazität, Ladezustand und Leistung wählen.','Select capacity, state of charge and power.')],
  ['energy440',t('Erzeugung & Verbrauch','Generation & load'),t('Messwerte zuordnen und zentral speichern.','Assign meters and save the site.')]];
 return '<section class="start471"><small>PV OPTIMIERER</small><h2>'+t('Willkommen beim PV Optimierer','Welcome to PV Optimierer')+'</h2><p>'+
 (admin?t('Beginne mit dem Standort oder lade eine gesicherte Anlage. Der Assistent führt dich in acht Schritten zur Anlage.','Start with your site or load a backup. The assistant guides you through eight steps.'):t('Ein Administrator muss die Anlage zuerst einrichten.','An administrator must set up the site first.'))+'</p>'+
 (admin?'<button class="primary471" data-plant="setup472">'+t('Einrichtung starten','Start setup')+'</button> <button data-plant="import">'+t('Konfiguration importieren','Import configuration')+'</button> ':'')+
 '<button data-guide-jump="setup-0">'+t('How-to öffnen','Open guide')+'</button>'+
 (admin?'<ol>'+steps.map(([key,title,desc])=>'<li><button data-plant="'+key+'">'+title+' →</button><small>'+desc+'</small></li>').join('')+
 '<li><b>'+t('Plausibilität prüfen','Validate readings')+'</b><small>'+t('Nach dem Speichern unter Diagnose → Inbetriebnahmeassistent.','After saving, open Diagnostics → Setup assistant.')+'</small></li></ol>':'')+'</section>';
}
function learning471(m,admin){
 const start=days(m.now)[0][0];
 const n=new Set([...m.hist.values()].filter(r=>ok(r.house)&&r.t<start&&r.t>=start-42*DAY).map(r=>r.h)).size;
 if(n>=24)return '';
 const t=(a,b)=>m.en?b:a;
 return '<article><b>'+t('Verbrauchsprofil im Aufbau','Building load profile')+' · '+n+'/24 h</b><progress style="width:100%;accent-color:#54dfb4" value="'+n+'" max="24"></progress><small>'+
 t('Je Tagesstunde werden mindestens 45 Messminuten benötigt. Die Auswertung erfolgt nach Stundenende.','Each hour needs 45 recorded minutes. Evaluation follows the end of the hour.')+'</small>'+
 (admin?'<button data-plant="check">'+t('Inbetriebnahmeassistent öffnen','Open setup assistant')+'</button>':'')+'</article>';
}
class PVCard extends HTMLElement {
 static getConfigElement(){return document.createElement(TAG+"-editor")}
 static getStubConfig(){return {weather:true,mode:"roof"}}
 getCardSize(){return 18}
 getGridOptions(){return {columns:"full",rows:"auto"}}
 constructor(){
  super();this.attachShadow({mode:"open"});
  this.shadowRoot.innerHTML=`<style>
   :host{display:block;min-width:0;background:${bg};color:${ink};overflow:hidden}
   ha-card{display:block;border:0;background:${bg};border-radius:0}
   [data-go]{cursor:pointer;outline:none}
   [data-go]:hover rect,[data-go]:focus-visible rect{stroke:${mint};stroke-width:2}
   [data-tip]:hover rect{fill:#fff;fill-opacity:.04}
   [data-tip]{cursor:crosshair}
   output{position:fixed;pointer-events:none;z-index:10000;max-width:min(310px,80vw);border:1px solid #42536a;box-shadow:0 6px 22px #0005;padding:9px 13px;border-radius:8px;line-height:1.55;font:500 13px/1.6 system-ui;color:${ink};background:#101a29}
   .credits{font:11px system-ui;padding:0 16px 10px;color:${muted}}a{color:inherit}
    .diagnostics{padding:8px 16px 14px;font:12px/1.5 system-ui;color:${muted}} .diagnostics summary{cursor:pointer;color:${ink}} .diagnostics pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:300px;overflow:auto} .diagnostics button{cursor:pointer}
   </style><ha-card><div class="main"></div><output hidden></output><div class="credits"></div><details class="diagnostics"><summary>Open-Meteo · Diagnose</summary><div class="diagstatus"></div><button type="button">Protokoll kopieren</button><pre></pre></details></ha-card>`;
  this.el=this.shadowRoot.querySelector(".main");this.tip=this.shadowRoot.querySelector("output");
  this.el.addEventListener("click",ev=>this.action(ev));
  this.el.addEventListener("keydown",ev=>{if(ev.target.closest('[data-go]')&&["Enter"," "].includes(ev.key)){ev.preventDefault();this.action(ev)}});
  this.el.addEventListener("focusin",ev=>{if(ev.target.matches('.pvplot [data-tip]')){
   const r=ev.target.getBoundingClientRect();this.tooltip({target:ev.target,clientX:r.left,clientY:r.top})}});
  this.el.addEventListener("focusout",()=>this.tip.hidden=true);
  this.el.addEventListener("pointermove" ,ev=>this.tooltip(ev));
  this.el.addEventListener("pointerleave",()=>this.tip.hidden=true);
  this.el.addEventListener("pointerdown",ev=>this.tooltip(ev));
  this.el.addEventListener("click",ev=>this.command(ev));this.ui={page:0,day:0,n:2};
  this.nav=document.createElement('nav');this.nav.style.cssText='display:flex;flex-wrap:wrap;gap:6px;padding:12px';
  ['Übersicht','Teilflächen','Stunden','14 Tage','How-To','Diagnose'].forEach((name,i)=>{const b=document.createElement('button');b.textContent=name;b.style.cssText='background:#213144;color:white;border:1px solid #405e7a;border-radius:6px;padding:8px;cursor:pointer';b.onclick=()=>{this.ui.page=i;if(i===5){this.metTime=0;this.tick(false)}else this.draw()};this.nav.append(b)});this.el.before(this.nav);
  this.helpButton=document.createElement('button');
  this.helpButton.type='button';
  this.helpButton.textContent='?';
  this.helpButton.style.cssText='align-self:center;cursor:pointer;margin:8px 12px 8px 0;border:1px solid #477961;background:#173233;color:#84efd0;border-radius:50%;width:34px;height:34px;font-size:18px;flex-shrink:0';
  this.helpButton.onclick=()=>this.jumpToHelp('tab-'+this.ui.page);
  const toolbar=document.createElement('div');
  toolbar.style.cssText='display:flex;align-items:center;justify-content:space-between';
  this.nav.style.scrollMarginTop='80px';this.nav.before(toolbar);toolbar.append(this.nav,this.helpButton);
  this.editPlant=document.createElement('button');
  this.editPlant.type='button';this.editPlant.hidden=true;
  this.editPlant.style.cssText='margin:6px 10px 6px auto;cursor:pointer;background:#15413e;color:#a6f5dd;border:1px solid #388577;padding:9px 13px;border-radius:9px;font-weight:600';
  this.editPlant.onclick=()=>this.openPlant(this.serverWeather?.plant?'':'setup472');
  toolbar.style.flexWrap='wrap';this.helpButton.before(this.editPlant);
  this.pickPlant=document.createElement('input');this.pickPlant.type='file';this.pickPlant.accept='.json';this.pickPlant.hidden=true;
  this.pickPlant.onchange=()=>{const f=this.pickPlant.files[0];this.pickPlant.value='';if(f)this.openPlant('',f)};
  toolbar.append(this.pickPlant);
  this.diag=this.shadowRoot.querySelector(".diagnostics");
  this.diag.addEventListener("toggle",()=>this.renderDiag());
  this.diag.querySelector("button").addEventListener("click",async()=>{try{await navigator.clipboard.writeText(this.diag.querySelector("pre").textContent);this.diag.querySelector("button").textContent="Kopiert"}catch(e){this.diag.querySelector("button").textContent="Kopieren nicht verfügbar"}});
 }
 renderDiag(){
  if(!this.c||!this.diag)return;this.diag.hidden=!this.c.weather;if(!this.diag.open)return;
  const d=this.serverWeather||{},stamp=t=>t?new Date(t*1000).toLocaleString("de-DE"):"–";
  this.diag.querySelector(".diagstatus").textContent="Server · Letzter Erfolg: "+stamp(d.updated)+" | Letzter Versuch: "+stamp(d.attempt)+" | Ausfall seit: "+stamp(d.failed_since)+" | Nächster Abruf: "+stamp(d.next);
  this.diag.querySelector("pre").textContent=(d.logs||[]).slice().reverse().map(r=>new Date(r.time).toLocaleString("de-DE")+" ["+r.level+"] "+r.message).join("\n");
 }
 openPlant(section='site',file=null){
  if(!this.ha?.user?.is_admin||this.inlineEditor)return;
  const en=this.model.en,editor=document.createElement(TAG+'-editor');
  const box=document.createElement('section');
  box.style.cssText='max-width:980px;margin:auto;background:var(--card-background-color,#fff);color:var(--primary-text-color,#202c3b);padding:12px;border-radius:12px;scroll-margin-top:72px';
  box.innerHTML='<header style="display:flex;align-items:center;justify-content:space-between;font:600 16px system-ui"><span></span><button type="button" style="cursor:pointer;padding:9px;border-radius:8px"></button></header>';
  box.querySelector('span').textContent=en?'Edit PV system':'Anlage bearbeiten';
  const close=box.querySelector('button');
  close.textContent=en?'Close':'Schließen';
  this.inlineEditor=editor;
  editor.direct=true;
  editor.setupStep=section==='setup472'?0:null;
  editor.open=section==='setup472'?'site':section;
  editor.initialFile=file;
  const card=this.shadowRoot.querySelector('ha-card');
  card.hidden=true;card.style.display='none';
  box.append(editor);card.after(box);
  const finish=(force=false)=>{
   if(!force&&editor.busy)return;
   if(!force&&editor.baseline&&editor.baseline!==JSON.stringify(editor.a)&&
      !confirm(en?'Discard unsaved changes?':'Ungespeicherte Änderungen verwerfen?'))return;
   this.inlineEditor=null;this.closePlant=null;box.remove();card.hidden=false;card.style.display='';
   this.editPlant.focus({preventScroll:true});this.nav.scrollIntoView({block:'nearest'});
  };
  this.closePlant=finish;
  close.onclick=()=>finish();
  editor.addEventListener('config-changed',ev=>{
   ev.stopPropagation();
   if(this.inlineEditor!==editor||!editor.d?.plant||!this.ha.user?.is_admin)return;
   finish(true);
   this.ui.page=0;
   // Replace the model to invalidate outstanding reads from before the save.
   this.last=null;this.metBusy=false;this.histBusy=false;
   this.setConfig(this.rawConfig);
   this.serverWeather={plant:editor.d.plant,revision:editor.d.revision};
   this.c=this.model.c=runtime(editor.d.plant,this.ha);
   this.tick(false);
  });
  editor.setConfig(this.rawConfig);editor.hass=this.ha;
  box.scrollIntoView({block:'start'});close.focus({preventScroll:true});
 }
 jumpToHelp(key){
  if(this.ui.page!==4){this.ui.page=4;this.draw()}
  const topic=Array.from(this.el.querySelectorAll('.guide details')).find(x=>x.dataset.detail===key);
  if(!topic)return;
  topic.open=true;
  topic.querySelector('summary')?.focus({preventScroll:true});
  topic.scrollIntoView({block:'start'});
 }
 async command(ev){
  if(ev.target.closest?.('[data-database]')?.hasAttribute?.('data-database'))return;
  const button=ev.target.closest?.('button');
  const dest=button?.closest?.('[data-plant]')?.dataset.plant;
  if(dest&&this.ha?.user?.is_admin){
   if(dest==='import')this.pickPlant.click();
   else if(dest==='check'){
    this.ui.page=5;this.draw();this.metTime=0;this.tick(false);
    const panel=this.el.querySelector('.commission');
    if(panel){panel.open=true;panel.scrollIntoView({block:'nearest'})}
   }else this.openPlant(dest);
   return
  }
  if(button?.dataset.assist!==undefined){
   const step=Number(button.dataset.assist);
   if(Number.isInteger(step)&&step>=0&&step<4){this.assistStep=step;this.draw()}
   return
  }
  if(button?.dataset?.copy472!==undefined){
   await copyExample472(button,button.closest('.example472')?.querySelector('pre'),this.model.en);
   return
  }
  const topic=button?.dataset.guideJump;
  if(topic){this.jumpToHelp(topic);return}
  if(button?.dataset.guidePage!==undefined){
   const index=Number(button.dataset.guidePage);
   const target=this.nav.querySelectorAll('button')[index];
   if(target){target.click();target.focus({preventScroll:true});this.nav.scrollIntoView({block:'start'})}
   return
  }
  if(ev.target.dataset.zoom!==undefined){
   const j=Number(ev.target.dataset.zoom);this.zoom=this.zoom===j?null:j;this.draw();
   this.el.querySelector('[data-zoom="'+j+'"]')?.scrollIntoView({block:'nearest'});return
  }
  const k=ev.target.dataset.cmd;if(!k)return;
  try{
   if(k==='weatherNow'){
    if(this.refreshing)return;
    this.refreshing=true;this.weatherMessage='';this.draw();
    try{this.weatherMessage=await rpc(this.ha,'refresh_weather')}
    catch{this.weatherMessage='failed'}
    finally{this.refreshing=false;this.metTime=0;this.tick(true)}
    return
   }
   if(k==='journal'){download('PV-Archiv.json',await rpc(this.ha,'archive'));return}
   if(k==='raw')this.payload=await rpc(this.ha,'raw');
   if(k==='debug')this.notice=stamp(await rpc(this.ha,'debug'));
   
   if(k==='export'){
    const d=this.serverWeather||{};
    const db=d.database;
    const sqlite=db&&!db.error?{at:db.at,size:db.size,free:db.free,total:db.total,first:db.first,last:db.last,trend:db.trend,errors:db.write.errors,lastWrite:db.write.success,hours:Object.values(db.meters).map(r=>r.hours)}:null;
    download('PV-Diagnose.json',{sqlite,version:d.version,revision:d.revision,calls:d.calls,counts:d.counts,http:d.stats?.http,runtime:d.runtime,updated:d.updated,failed_since:d.failed_since,errors:d.failures,cache:Object.keys(d.rows||{}).length,
    quality:Object.values(d.quality||{}).map(({days,mae,count,holdout})=>({days,mae,count,holdout})),sensor_ok:measurements(this.c).map(([,id,u])=>ok(reading(this.ha.states[id],u)))})
   }
  }catch(e){this.notice=e.message}
  this.draw()
 }

 action(ev){
  const k=ev.target.closest("[data-go]")?.dataset.go;
  if(!k)return;
  const key={w:"n",p:"page",d:"day"}[k[0]];
  if(!key)return;
  this.ui[key]=Number(k.slice(1));if(this.tip)this.tip.hidden=true;this.draw();
  this.el.querySelector('[data-go="'+k+'"]')?.focus({preventScroll:true});
 }
 tooltip(ev){
  const t=ev.target.closest("[data-tip]")?.dataset.tip;
  this.tip.hidden=!t;if(!t)return;
  this.tip.textContent=t;this.tip.style.left=clamp(ev.clientX+10,5,window.innerWidth-this.tip.offsetWidth-12)+"px";
  this.tip.style.top=Math.max(5,ev.clientY-this.tip.offsetHeight-13)+"px";
 }
 // Watch the actual scrolling ancestors, including HA shadow hosts.
 watchMotion(){
  this.stopMotion?.();
  const off=[];
  const on=(target,name,fn)=>{
   if(!target?.addEventListener)return;
   target.addEventListener(name,fn,{passive:true});
   off.push(()=>target.removeEventListener(name,fn));
  };
  const settle=()=>{
   clearTimeout(this.motionTimer);
   this.inMotion=true;
   this.motionTimer=setTimeout(()=>{
    this.inMotion=false;
    if(this.paintPending)this.queuePaint()
   },this.touchActive?1800:550)
  };
  const touch=ev=>{this.touchActive=!!ev.touches?.length;settle()};
  for(const name of ['touchstart','touchmove','touchend','touchcancel'])on(this,name,touch);
  on(this,'wheel',settle);
  for(let n=this;n;n=n.assignedSlot||n.parentNode||n.host)on(n,'scroll',settle);
  on(window,'scroll',settle);
  on(window.visualViewport,'scroll',settle);
  on(window.visualViewport,'resize',settle);
  this.stopMotion=()=>{
   off.forEach(f=>f());clearTimeout(this.motionTimer);
   cancelAnimationFrame(this.paintFrame);
   this.paintFrame=null;this.touchActive=this.inMotion=this.paintPending=false
  }
 }
 queuePaint(){
  if(!this.isConnected)return;
  this.paintPending=true;
  if(this.inMotion||this.paintFrame!=null)return;
  this.paintFrame=requestAnimationFrame(()=>{
   this.paintFrame=null;
   if(!this.isConnected||this.inMotion||!this.paintPending)return;
   this.paintPending=false;
   this.draw(true)
  })
 }
 connectedCallback(){
  this.watchMotion();
  this.ro=new ResizeObserver(()=>{if(this.lastWidth!==this.clientWidth){this.lastWidth=this.clientWidth;this.queuePaint()}});this.ro.observe(this);
  this.timer=setInterval(()=>this.tick(true),30000);this.tick(true);
 }
 disconnectedCallback(){this.stopMotion?.();clearTimeout(this.graceTimer);this.lastGood=null;this.renderKey=null;clearInterval(this.dbTimer);this.db440=null;this.ro?.disconnect();clearInterval(this.timer);clearTimeout(this.pending);this.pending=null}
 setConfig(raw){
  const key=JSON.stringify(raw); if(this.last===key)return;
  this.lastGood=null;this.renderKey=null;this.last=key;this.rawConfig=raw;this.c=runtime(migrate(raw,this.ha||{config:{}}),this.ha||{config:{}});this.ui.n=this.c.window;
  this.model={c:this.c,hist:new Map(),met:new Map(),notes:[]};
  this.histTime=0;this.metTime=0;this.histBusy=false;this.metBusy=false;
  this.histError="";this.metError="";this.metFailedSince=0;
  this.rev=-1;this.serverWeather=null;this.serverError="";
  this.shadowRoot.querySelector(".credits").innerHTML=this.c.weather?
   '<a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Wetterdaten von Open-Meteo</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a> · PV-Modell lokal berechnet':"";
  this.tick(true);
 }
 set hass(hass){
  if(this.inlineEditor&&(!hass.user?.is_admin||hass.user.id!==this.ha?.user?.id))this.closePlant(true);
  this.ha=hass;
  if(this.editPlant)this.editPlant.hidden=!hass.user?.is_admin;
  if(this.inlineEditor)this.inlineEditor.hass=hass;
  if(hass.config.time_zone&&local.resolvedOptions().timeZone!==hass.config.time_zone)local=new Intl.DateTimeFormat("sv-SE",{timeZone:hass.config.time_zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  if(this.pending||!this.isConnected||!this.c)return;
  const key=language(this.rawConfig,hass)+"|"+!!hass.user?.is_admin+"|"+measurements(this.c).map(r=>r[1]).map(id=>hass.states[id]?.state+"|"+hass.states[id]?.attributes?.unit_of_measurement).join(",");
  if(this.old===key&&this.model?.v)return;
  this.old=key;this.pending=setTimeout(()=>{this.pending=null;this.tick(false)},350);
 }
 tick(renew){
  if(!this.isConnected||!this.c||!this.ha)return;
  const m=this.model,c=this.c,now=Date.now();
  m.states=displayStates(this,now);m.v=live(c,m.states,now);m.now=now;
  if((renew||!this.histTime)&&!this.histBusy&&now-this.histTime>300000){
   this.histBusy=true;this.histTime=now;
   efficiencies(this.ha,c,now).then(r=>{if(c===this.c)m.eff=r}).catch(()=>{m.eff={}});
   history4(this.ha,c,now).then(data=>{
    if(m!==this.model||c!==this.c)return;m.hist=data;
    this.histError=!data.size&&(c.house||c.pv.length)?"Stundenstatistik fehlt · Recorder und state_class prüfen.":"";
   }).catch(()=>{if(m===this.model)this.histError="Home-Assistant-Statistik nicht erreichbar."})
   .finally(()=>{if(m===this.model){this.histBusy=false;if(!this.histTime)this.tick(true);else this.queuePaint()}});
  }
  if(!this.metBusy&&now-this.metTime>=30000){
   this.metBusy=true;this.metTime=now;
   rpc(this.ha,'read',{db:this.ui.page===5,revision:this.rev,stamp:this.serverWeather?.stamp??-1}).then(d=>{
    if(m!==this.model)return;
    const frameChanged=d.stamp!==this.serverWeather?.stamp;d={...this.serverWeather,...d};this.serverWeather=d;this.serverError="";
    if(!d.plant){this.serverError="Anlage im Editor einmal zentral speichern.";return}
    this.pendingCredit='<a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>';
    const changed=this.rev!==d.revision;
    if(changed){
     this.rev=d.revision;
     m.c=this.c=runtime(d.plant,this.ha);m.states=displayStates(this,Date.now());m.v=live(this.c,m.states);
     this.ui.n=this.c.window;m.eff={};this.histTime=0;m.hist=new Map();
    }
    const a=this.c;a.gridCycles=d.grid_cycles||[];m.errorByLead=d.archive?.errors;
    this.metFailedSince=d.failed_since*1000;
    if(!a.weather||!d.updated||Date.now()-d.updated*1000>=MET_MAX){m.met=new Map();m.updated=d.updated*1000;return}
    if(distanceKm(d.profile.latitude,d.profile.longitude,a.lat,a.lon)>1){m.met=new Map();throw Error("Standort im Editor prüfen")}
    if(frameChanged||changed||m.updated!==d.updated*1000){m.met=weather(a,d);m.updated=d.updated*1000}
   }).catch(e=>{if(m===this.model)this.serverError="Backend · "+(e.message||"Verbindung prüfen")})
   .finally(()=>{if(m===this.model){this.metBusy=false;if(!this.histTime&&!this.histBusy)this.tick(true);else this.queuePaint()}});
  }

  this.queuePaint();
 }
 draw(background=false){
  if(!this.model?.v||!this.isConnected||!this.clientWidth)return;
  const m=this.model;
  if(this.pendingCredit){
   const credit=this.shadowRoot.querySelector('.credits');
   if(credit.innerHTML!==this.pendingCredit)credit.innerHTML=this.pendingCredit;
   this.pendingCredit=null
  }
  const failedFor=this.metFailedSince?Date.now()-this.metFailedSince:0;
  this.metError=this.serverError||(!m.met.size&&this.c.weather?"Keine gültigen Server-Wetterdaten verfügbar.":this.metFailedSince&&failedFor>=MET_GRACE?"Open-Meteo nicht erreichbar · Servercache wird verwendet.":"");
  this.renderDiag();
  m.diagnostics=this.serverWeather||{};
  const status=timing(this.c,m.states||{},Date.now(),m.diagnostics,isEnglish(this.rawConfig,this.ha));
  m.notes=[...status.rows.filter(r=>r.issue&&!m.held?.has(r.id)).map(r=>r.name+' · '+r.issue),this.histError,this.metError,m.met.warning].filter(Boolean);
  if(m.updated&&Date.now()-m.updated>=MET_MAX){m.met=new Map();m.notes.push("Wetterdaten älter als sechs Stunden · Prognose pausiert.")}
  const focus=this.shadowRoot.activeElement?.dataset.go;
  if(!this.el.matches(":hover"))this.tip.hidden=true;
  const page=this.ui.page,d=this.serverWeather||{};
  m.lang=language(this.rawConfig,this.ha);m.en=m.lang!=='de';locale=m.en?'en-GB':'de-DE';
  if(this.consoleBox)this.consoleBox.hidden=page!==5;
  const navKey=m.lang+'/'+page;
  if(this.navKey!==navKey){
  this.navKey=navKey;
  this.nav.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===page)));
  this.nav.querySelectorAll('button').forEach((b,j)=>b.textContent=labelFor(m.lang,(m.en?['Overview','Arrays','Hours','14 days','How-To','Diagnostics']:['Übersicht','Teilflächen','Stunden','14 Tage','How-To','Diagnose'])[j]));
  this.helpButton.title=(m.en?'Help for ':'Hilfe zu ')+this.nav.querySelectorAll('button')[page].textContent;
  this.helpButton.setAttribute('aria-label',this.helpButton.title);
  }
  const admin=!!this.ha.user?.is_admin;
  this.editPlant.textContent=m.en?'⚙ Edit PV system':'⚙ Anlage bearbeiten';
  this.editPlant.hidden=!admin;
  const opened=[...this.el.querySelectorAll('details[open]')].map(e=>e.dataset.detail);
  const fresh=page===0&&d.plant===null&&!this.c.planes.length&&!this.c.pv.length&&!this.c.batteries.length;
  const loading=page===0&&!this.serverWeather&&!this.serverError&&!this.c.planes.length&&!this.c.pv.length;
  let html=page<4&&!fresh&&!loading?screen(this.clientWidth,m,this.ui):'',extra='';
  if(loading)extra='PV Optimierer …';
  else if(fresh)extra=welcome471(m.en,admin);
  else if(page===0){
    const best=planning(m,this.ui.n);
    extra='<article><small>Geräteplanung · nach Speicherreserve · '+this.ui.n+' h</small><b>'+(best?datum(best.t)+' · '+clock(best.t)+' – '+clock(best.t+this.ui.n*H)+' · '+energy(best.amount):best===false?'Kein freies Fenster':'Daten unvollständig')+'</b><small>Schätzung für flexible Lasten · Speicher in Profilreihenfolge</small></article>';
  }
  if(page===0&&!loading&&!fresh)extra=learning471(m,admin)+extra+batteryView4(m);
  if(page===0&&d.version&&d.version!=='4.7.3b1')extra='<p class="warn">'+(m.en?'Card and backend versions differ. Reload the page.':'Karte und Backend haben unterschiedliche Versionen. Bitte die Seite neu laden.')+'</p>'+extra;
  if(page===1)extra=arrayCards(this,m);
  if(page===3)html=theme+'<div class="more">'+fortnight(m)+archiveView(d,m.en,m.hist)+'</div>'+html;
  if(page===4){
    if(this.guideLang===m.lang&&this.el.querySelector('.guide'))return;
    this.guideLang=m.lang;extra=guide(m.en);
  }
  if(page===5)extra=diagnostics(this,m,d);
  if(page!==5){clearInterval(this.dbTimer);this.db440=null}
  const session=[m.lang,!!this.ha.user?.is_admin,this.rev,this.ha.user?.id].join('|');
  if(page===5&&this.db440?.host?.isConnected&&d.database?.error&&this.ha.user?.is_admin&&this.diagOwner===session){
   liveLog(this,d.logs||[],m.en);
   const output=this.db440.host.querySelector('[role=status]');
   if(output)output.textContent=m.en?'Database read failed · keeping last data':'Lesefehler · letzter Datenstand bleibt sichtbar';
   this.dbWasStale=true;return
  }
  this.diagOwner=session;
  if(this.dbWasStale){
    this.dbWasStale=false;
    const output=this.db440?.host?.querySelector('[role=status]');
    if(output)output.textContent='';
  }
  const fragment=document.createElement('template');
  fragment.innerHTML=theme+'<style>'+extrasCSS+'</style>'+html+'<div class="more">'+extra+'</div>';
  if(page===4)enhanceExamples472(fragment.content,m.en);
  const tree=fragment.content;
  if(m.en&&page!==4)translate(tree,this.c,m.lang);
  const key=[session,page,!!tree.querySelector('[data-db-nav]')].join('|');
  if(key===this.renderKey){
   updateTree(this.el,tree)
  }else{
   clearInterval(this.dbTimer);this.db440=null;
   this.el.replaceChildren(tree);this.renderKey=key;
   for(const el of this.el.querySelectorAll('details[data-detail]'))el.open=opened.includes(el.dataset.detail);
   if(page===5)dbMount(this,m);
  }
  if(page===5)liveLog(this,d.logs||[],m.en);
  if(!background&&focus&&this.shadowRoot.activeElement?.dataset.go!==focus)this.el.querySelector('[data-go="'+focus+'"]')?.focus({preventScroll:true});
 }
}
const stamp=(x,en=false)=>x?new Date(x*1000).toLocaleString(en?'en-GB':locale,{timeZone:local.resolvedOptions().timeZone}):'–';
function download(name,data){
 const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000)
}
function grid(pairs){return '<div class="grid">'+pairs.map(([label,value])=>'<div><small>'+esc(label)+'</small><b>'+esc(value)+'</b></div>').join('')+'</div>'}
function measurements(c){
 return [...(c.sources||[]).filter(s=>s.day).map(s=>[s.name+' · '+s.side,s.day,'e',false]),...fieldDefs.flatMap(([k,l,u])=>list(c[k]).map(id=>[l,id,u,c[k+'_flip']])),
 ...[...c.planes,...c.inverters,...c.batteries].flatMap(p=>['sensor','power','soc','charge','discharge','ein','eout'].filter(k=>p[k]).map(k=>[p.name+' · '+k,p[k],k==='soc'?'s':['ein','eout'].includes(k)?'e':'p',k==='power'&&p.flip]))]
}
const theme=`<style>
nav button[aria-pressed=true]{border-color:#ffce65!important;color:#ffce65!important}
.more{font:14px/1.5 system-ui;color:#e3edf8;padding:14px;overflow-wrap:anywhere}
.more .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(158px,100%),1fr));gap:8px}
.more .grid div,.more article{padding:12px;background:#172332;border:1px solid #2a3d54;border-radius:12px}
.more b,.more small{display:block}.more small{color:#afc3d9}.more h3{margin:18px 0 7px}.more article{margin:10px 0}
.more button{background:#20334b;color:white;border:1px solid #496178;border-radius:8px;padding:8px;cursor:pointer;margin:3px}
.more pre{white-space:pre-wrap;max-height:300px;overflow:auto}.more summary{padding:10px 0;font-weight:650;cursor:pointer}
.more .bar{display:grid;grid-template-columns:30% 1fr 30%;gap:9px;align-items:center;margin:8px 0;font-size:12px}.bar i{display:block;height:8px;background:#f5c264;border-radius:6px}
.more .warn{color:#ffb487}.more .ok{color:#61e5b7}
</style>`;
const metersBar=items=>{
 const max=Math.max(.001,...items.map(x=>Math.abs(x[1]||0)));
 return items.map(([l,x,foot])=>'<div class="bar"><span>'+esc(l)+'</span><span><i style="width:'+100*Math.abs((x||0)/max)+'%;background:'+(x<0?blue:sun)+'"></i></span><span>'+esc(foot)+'</span></div>').join('')
};
function fortnight(m){
 const groups=new Map(),fn=predictor(m.c,m.hist,m.met,m.now);
 for(const t of [...m.met.keys()].sort((a,b)=>a-b)){
   const k=parts(t).day;if(k<=parts(m.now).day)continue;
   if(!groups.has(k))groups.set(k,[]);
   groups.get(k).push([t,fn(t)]);
 }
 const rows=Array.from({length:14},(_,j)=>{
  const day=new Date(Date.parse(parts(m.now).day)+(j+1)*DAY).toISOString().slice(0,10),r=groups.get(day)||[];
  const full=r.length>=23&&r[0][1].h===0&&r.at(-1)[1].h===23;
  const val=full?sum(r.map(x=>x[1].pv)):null;
  const err=m.errorByLead?.[j+1];
   const band=err?.[0]>=20?'MAE '+fmt(err[3],1)+' kWh':'±'+(15+j*4)+'%';
   return [day.slice(8)+'.'+day.slice(5)+' · '+band,val,energy(val)]
 });
 return '<h3>14 Tage · PV</h3><small>± Szenario ab morgen · grobe Bandbreite, kein statistisches Intervall</small>'+metersBar(rows)
}
function scaleFor(peak){
 if(!(peak>0))return {top:1,step:.25};
 const unit=10**Math.floor(Math.log10(peak/4));
 const step=[1,1.25,1.5,2,2.5,3,4,5,6,7.5,8,10,12.5].map(x=>x*unit).find(x=>x*4>=peak*1.04);
 return {step,top:4*step};
}
function curves(m,i,day=0,large=false){
 const times=days(m.now)[day],en=m.en;
 const rows=times.map(t=>{
   const r=m.met.get(t)||{};
   return i==null?[r.base,r.manual,r.solar,m.hist.get(t)?.pv]:[r.basePlanes?.[i],r.manualPlanes?.[i],r.planes?.[i]];
 });
 const peak=Math.max(0,...rows.flat().filter(ok)),{top,step}=scaleFor(peak);
 const labels=en?['Baseline','Manual','Corrected','Measured']:['Basis','Manuell','Korrigiert','Messung'];
 const colors=['#a6b6cd',sun,mint,blue],n=rows.length;
 const W=large?660:450,L=52,R=W-20,B=176,T=16,unit=peak>0&&peak<1?'W':'kW',factor=unit==='W'?1000:1;
 const f=v=>ok(v)?(v*factor).toLocaleString(en?'en-GB':'de-DE',{maximumFractionDigits:3}):'–';
 const x=j=>L+(R-L)*j/n,y=v=>B-v/top*(B-T);
 const total=sum(rows.map(a=>a[2])),actual=rows.some(a=>ok(a[3]));
 const metric=ok(total)?total.toLocaleString(en?'en-GB':'de-DE',{minimumFractionDigits:2,maximumFractionDigits:3})+' kWh':'–';
 let svg='<svg viewBox="0 0 '+W+' 207" width="100%" style="display:block;max-height:'+(large?440:290)+'px;margin:auto" font-size="12" fill="#b9c9de">';
 for(let j=0;j<=4;j++){
  const h=y(j*step);
  svg+='<path stroke="#354658" d="M'+L+' '+h+'H'+R+'"/><text x="'+(L-7)+'" y="'+(h+4)+'" text-anchor="end">'+f(j*step)+'</text>';
 }
 for(let j=0;j<=n;j++){
  if(j<n&&parts(times[j]).h%(large?2:4))continue;
  svg+='<path stroke="#314152" d="M'+x(j)+' '+T+'V'+B+'"/><text text-anchor="middle" x="'+x(j)+'" y="196">'+(j===n?'24':clock(times[j]).slice(0,2))+'</text>';
 }
 colors.slice(0,actual?4:3).forEach((col,k)=>{
  let d='',pen=false;
  rows.forEach((v,j)=>{if(!ok(v[k])){pen=false;return}
   d+=(pen?'L':'M')+x(j+.5)+' '+y(Math.max(0,v[k]));pen=true});
  svg+='<path fill="none" stroke="'+col+'" stroke-width="'+(k===2?2.6:1.6)+'" vector-effect="non-scaling-stroke" d="'+d+'"/>';
 });
 rows.forEach((v,j)=>{
  const tip=clock(times[j])+' – '+clock(times[j]+H)+' · '+v.map((a,k)=>labels[k]+' '+f(a)+' '+unit).join(' · ');
  svg+='<rect tabindex="0" role="img" aria-label="'+esc(tip)+'" data-tip="'+esc(tip)+'" x="'+x(j)+'" y="'+T+'" width="'+(R-L)/n+'" height="'+(B-T)+'" fill="transparent"/>';
 });
 return '<div class="pvplot"><small>'+(en?'Hourly average':'Stundenmittel')+' · '+unit+'　 /　'+(en?'Daily forecast':'Tagesprognose')+' <strong>'+metric+'</strong></small>'+svg+'</svg><div class="key">'+colors.slice(0,actual?4:3).map((col,k)=>'<span style="color:'+col+'">● '+labels[k]+'</span>').join('')+'</div></div>';
}
function arrayCards(card,m){
 return '<div class="arraygrid">'+m.c.planes.map((p,j)=>{
   const open=card.zoom===j;
   return '<article class="'+(open?'wide':'')+'"><header><b>'+esc(p.name)+'</b><button data-zoom="'+j+'" aria-pressed="'+open+'">'+(open?(m.en?'Reduce':'Verkleinern'):'⤢ Zoom')+'</button></header>'+curves(m,j,card.ui.day,open)+'</article>';
 }).join('')+'</div>'
}
function logLine(r,en){
 const time=new Date(r.time).toLocaleString(en?'en-GB':'de-DE',{timeZone:local.resolvedOptions().timeZone,hourCycle:'h23'});
 return time+'  '+String(r.level||'info').toUpperCase().padEnd(7)+' ['+(r.category||'weather')+'] '+(en?english(r.message):r.message);
}
function filterLogs(rows,key,term,en){
 const query=term.toLowerCase().trim();
 return rows.filter(r=>(key==='all'||[r.level,r.category||'weather'].includes(key))&&
   (!query||(logLine(r,en)+' '+r.message).toLowerCase().includes(query)));
}
function liveLog(card,rows,en){
 let box=card.consoleBox;
 if(!box){
  box=document.createElement('section');card.consoleBox=box;box.className='terminal';card.el.after(box);
  box.innerHTML='<header><b>●　LIVE LOG</b><span></span></header><div class="filters"></div><div class="search"><input type="search"><label><input type="checkbox" checked> <span></span></label></div><div class="lines" role="log" tabindex="0"></div>';
  const bar=box.querySelector('.filters');
  for(const key of ['all','weather','config','model','debug','info','warning','error']){
   const b=document.createElement('button');b.type='button';b.dataset.filter=key;b.textContent=key;
   b.onclick=()=>{card.filter=key;box.refresh(true)};bar.append(b);
  }
  const input=box.querySelector('[type=search]'),follow=box.querySelector('[type=checkbox]'),lines=box.querySelector('.lines');
  input.oninput=()=>box.refresh(true);
  follow.onchange=()=>{if(follow.checked)lines.scrollTop=lines.scrollHeight};
  lines.onscroll=()=>{if(lines.scrollHeight-lines.clientHeight-lines.scrollTop>10)follow.checked=false};
  box.refresh=reset=>{
   const key=card.filter||'all',en=box.en,all=box.rows;
   const logs=filterLogs(all,key,input.value,en);
   const id=JSON.stringify([key,input.value,en,logs,all.length]);
   if(box.last===id)return;
   box.last=id;
   bar.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===key)));
   box.querySelector('header span').textContent=logs.length+' / '+all.length;
   const top=lines.scrollTop;
   lines.innerHTML=logs.map(r=>'<div class="l-'+esc(r.level)+'">'+esc(logLine(r,en))+'</div>').join('')||(en?'No matching entries':'Keine passenden Einträge');
   lines.scrollTop=follow.checked?lines.scrollHeight:reset?0:top;
  }
 }
 box.hidden=false;box.en=en;box.rows=rows;
 const label=en?'Search time, level or message':'Zeit, Stufe oder Meldung suchen';
 const field=box.querySelector('[type=search]');field.placeholder=label;field.setAttribute('aria-label',label);
 box.querySelector('label span').textContent=en?'Follow':'Mitlaufen';
 box.refresh(false);
}
const extrasCSS=`
[data-database] [hidden]{display:none!important}
[data-database] [aria-pressed=true]{color:#79e8cc;border-color:#50cba9;background:#123734}
.db440{overflow-wrap:anywhere;min-width:0}
.db440 .dbbar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:12px 0}
.db440 :is(input,select){background:#101b28;border:1px solid #53677f;border-radius:6px;color:#e4edf4;padding:8px;max-width:100%;margin:2px}
.db440 .dbbar span{max-width:100%}
.db440 table{font:12px/1.6 monospace;font-variant-numeric:tabular-nums;width:100%;border-spacing:0}
.db440 th{position:sticky;top:0;background:#172332}
.db440 td{padding:5px;border-bottom:1px solid #354658;text-align:center;min-width:90px}
.db440 button:disabled{opacity:.45}

.soc-layout{container:soc / inline-size;margin:10px 0}
.soc-split{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:12px}
.more .soc-split article{min-width:0;margin:0;padding:10px 12px}
.soc-card{container:plot / inline-size}
.soc-card .soc-chart{position:relative;height:clamp(105px,17cqw,148px);margin:22px 26px 30px 48px;font:12px system-ui;color:inherit;font-variant-numeric:tabular-nums}
.soc-card .soc-chart svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.soc-chart .soc-line{position:absolute;width:100%;border-top:1px solid #879bb440}
.soc-chart .soc-line span,.soc-chart .tick{white-space:nowrap;overflow-wrap:normal;word-break:normal;width:max-content;max-width:none;line-height:1.2}
.soc-line span{position:absolute;right:calc(100% + 7px);transform:translateY(-55%)}
.soc-chart .tick{position:absolute;top:calc(100% + 7px);transform:translateX(-50%)}
.soc-point{position:absolute;transform:translate(-50%,-50%);background:#3bafce;width:4px;height:4px;border-radius:50%}
.soc-point.floor{background:#f19360;width:9px;height:9px;z-index:1}
.soc-info .grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-top:8px}
.more .soc-info .grid div{padding:7px 10px;border-radius:8px}
.more .soc-info summary{font-size:13px;padding:8px 0 0}
.soc-scroll{overflow:auto;max-height:235px;margin-top:6px}
.soc-scroll table{border-spacing:0;width:100%;min-width:470px;text-align:right;font:12px/1.6 system-ui;font-variant-numeric:tabular-nums;white-space:nowrap}
.soc-scroll :is(td,th){padding:2px 5px}
.soc-scroll :is(td,th):first-child{text-align:left}
.soc-scroll th{position:sticky;top:0;background:#23364b;color:white;z-index:1}
@container soc (max-width:980px){.soc-split{grid-template-columns:minmax(0,1fr);gap:8px}}
@container plot (max-width:540px){.soc-chart .minor{display:none}}
@container plot (max-width:340px){.soc-card .soc-chart{font-size:10px;margin-inline:39px 20px}}

.arraygrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;container-type:inline-size}
.arraygrid article{margin:0;min-width:0}.arraygrid .wide{grid-column:1/-1}
@container(max-width:740px){.arraygrid article{grid-column:1/-1}}
.arraygrid header,.terminal header,.terminal .search{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.key,.filters{display:flex;flex-wrap:wrap;gap:5px 14px;font-size:12px}
.pvplot{max-width:900px;margin:6px auto;overflow-x:auto}.wide .pvplot svg{min-width:640px}.wide .pvplot{max-width:1370px}.pvplot rect:is(:hover,:focus){fill:#ffffff17}
.terminal{margin:12px 14px 28px;background:#090f17;color:#d0dfec;border:1px solid #304256;border-radius:12px;padding:14px;font:13px/1.65 ui-monospace,Consolas,monospace}
.terminal header{color:#61e5b7}.terminal .filters{gap:6px;margin:12px 0}
.terminal button,.terminal input[type=search]{font:inherit;background:#152334;color:inherit;border:1px solid #364860;border-radius:6px;padding:5px 10px;cursor:pointer}
.terminal button[aria-pressed=true]{color:#79f4cc;border-color:#50c8a9;background:#12332f}
.terminal input[type=search]{flex:1;min-width:140px;cursor:text}.terminal input{accent-color:#58d7af}
.lines{height:clamp(240px,38vh,510px);overflow:auto;overscroll-behavior:contain;white-space:pre-wrap;overflow-wrap:anywhere;border-top:1px solid #263648;margin-top:12px;padding:9px 0}
.lines div{padding:3px 4px}.lines div:hover{background:#152334}.l-debug{color:#86b9e8}.l-warning{color:#ffd172}.l-error{color:#ff8585}
.start471{max-width:780px;margin:12px auto;padding:clamp(16px,4vw,36px);background:linear-gradient(130deg,#193c49,#142132 62%);border:1px solid #365669;border-radius:18px}
.start471 h2{font-size:clamp(22px,4vw,32px);line-height:1.2;margin:8px 0}
.start471>small{color:#65dfbd;letter-spacing:2px}.start471 button{min-height:42px}
.start471 button.primary471{background:#65dfbd;color:#102637;font-weight:700}
.start471 ol{padding-left:22px;margin-top:22px}.start471 li{padding:10px 0;border-top:1px solid #395162}
.start471 li::marker{color:#65dfbd}.start471 li button{margin:0;padding:0;border:0;background:transparent;text-align:left;font-weight:bold;color:white}
.commission{background:#152535;border:1px solid #335064;border-radius:12px;padding:12px;margin:10px 0}
.commission summary{cursor:pointer;font-size:16px;font-weight:650}
.commission .checksteps{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:7px}
.commission .checksteps button{margin:0;text-align:left;min-height:62px;white-space:normal}
.commission button[aria-pressed=true]{border-color:#5ce0bc;background:#204549}
.commission button:focus-visible{outline:2px solid #ffcf69}
.guide,.guide *{-webkit-user-select:text!important;user-select:text!important}
.guide button{-webkit-user-select:none!important;user-select:none!important}
.example472{margin:12px 0;padding:12px;border:1px solid #40576b;border-radius:8px;min-width:0}
.example472 pre{font:12px/1.6 ui-monospace,monospace;white-space:pre;overflow:auto;max-width:100%;margin:8px 0;background:#101b28;padding:10px;border-radius:6px;touch-action:pan-x pan-y}
.example472 button{margin:0!important}.example472 [role=status]{display:block;margin-top:6px}
.guide{max-width:980px;margin:auto;display:grid;grid-template-columns:minmax(0,1fr);gap:16px}
.guide>header,.guide .helpbox{padding:clamp(14px,3%,25px);border:1px solid #2e435a;border-radius:14px;background:#142131}
.guide>header{background:linear-gradient(115deg,#183945,#142638);border-color:#305661}
.guide h2{margin:8px 0 16px;font-size:clamp(22px,3vw,30px);line-height:1.2}
.guide .helpbox{--accent:#70e1c0}.guide .manual{--accent:#ffd064}
.guide .helpbox h3{margin:0;color:var(--accent);display:flex;align-items:center;gap:12px;font-size:19px}
.guide details{border-top:1px solid #31465b;scroll-margin-top:94px}
.guide summary{display:flex;align-items:center;gap:12px;font-size:16px;line-height:1.4;font-weight:600;padding:14px 0}
.guide summary::-webkit-details-marker{display:none}
.guide summary ha-icon{color:var(--accent);--mdc-icon-size:20px;flex-shrink:0}
.guide summary small{font-size:13px;font-weight:400;margin-top:3px}
.guide summary::after{content:'+';margin-left:auto;color:var(--accent);font-size:20px}
.guide details[open] summary::after{content:'−'}
.guide details[open] summary{color:var(--accent)}
.guide p,.guide li,.guide aside{line-height:1.6;max-width:82ch}
.guide p{color:#c3d4e5;margin:9px 0 17px}
.guide ol{padding-left:22px;margin-top:0}
.guide li{padding-left:5px;margin-bottom:10px}
.guide li::marker{font-weight:bold;color:var(--accent)}
.guide aside{border-left:3px solid var(--accent);padding:10px 14px;background:#1f3043;border-radius:0 6px 6px 0}
.guide details button{color:var(--accent);margin:14px 0 18px;font:inherit}
.guide .helpers{--accent:#8cc9ff}
.guide .sensor-map{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,255px),1fr));gap:8px;margin:12px 0}
.guide .sensor-map section{background:#0e1928;border:1px solid #30445a;padding:12px;border-radius:9px;overflow-wrap:anywhere;line-height:1.55}
.guide .sensor-map b{display:block;color:var(--accent);margin-bottom:4px}
.guide .key-row{display:flex;align-items:center;gap:12px;margin:9px 0;line-height:1.5}
.guide .key-row i{width:32px;height:14px;flex-shrink:0;border-radius:4px;box-sizing:border-box}
.guide .guide-links{display:flex;gap:8px;flex-wrap:wrap}
.guide .guide-links button{margin:0;background:#142131;font:inherit}
.guide button:hover,.guide summary:hover{color:white;background:#253a50}
.guide :focus-visible{outline:2px solid #70e1c0;outline-offset:3px}

`;
function hybridSuggestion472(a,src){
 const devices=a.inverters.filter(v=>v.active!==false);
 const hybrids=devices.filter(v=>v.kind==='Hybrid'||v.canopy);
 const links=devices.filter(v=>src.links?.[v.id]);
 return !!a.ac&&hybrids.length===1&&links.length===1&&links[0].id===hybrids[0].id;
}
function batterySuggestion472(a,b){
 if(b.coupling==='AC'&&!b.link)return false;
 const devices=a.inverters.filter(v=>v.active!==false&&(v.kind==='Hybrid'||v.canopy));
 return !!a.ac&&b.coupling==='DC'&&devices.length===1&&b.link===devices[0].id?true:null;
}
async function copyExample472(button,pre,en){
 if(!pre)return;
 const msg=button.parentElement.querySelector('[role=status]');
 let copied=false;
 try{await navigator.clipboard.writeText(pre.textContent);copied=true}catch(e){}
 if(!copied){
  const root=button.getRootNode(),target=document.createElement('textarea');
  target.value=pre.textContent;target.setAttribute('readonly','');
  target.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.01';
  pre.parentElement.append(target);
  try{target.focus({preventScroll:true});target.select();copied=document.execCommand('copy')}catch(e){}
  target.remove();button.focus({preventScroll:true});
 }
 if(!copied){
  try{const selection=pre.getRootNode().getSelection?.()||window.getSelection();const range=document.createRange();range.selectNodeContents(pre);selection.removeAllRanges();selection.addRange(range)}catch(e){}
 }
 if(msg)msg.textContent=copied?(en?'Copied':'Kopiert'):(en?'Automatic copy unavailable. Select and copy the code manually.':'Automatisches Kopieren nicht verfügbar. Code manuell markieren und kopieren.');
}
function enhanceExamples472(root,en,editor=false){
 const pres=[...root.querySelectorAll(editor?'.example472 pre':'.guide pre')];
 for(const pre of pres){
  if(pre.closest('.example472')?.querySelector('[data-copy472]'))continue;
  let box=pre.closest('.example472');
  if(!box){box=document.createElement('div');box.className='example472';pre.before(box);box.append(pre)}
  const button=document.createElement('button');button.type='button';button.dataset.copy472='1';
  if(editor)button.dataset.act='copy472';
  button.textContent=en?'Copy code':'Code kopieren';
  const status=document.createElement('small');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  box.append(button,status)
 }
}
function templateLibrary472(en,compact=false){
 const t=(de,gb)=>en?gb:de;
 const sumTemplate=(entries,energy,sign=false)=>[
  '{% set sources = [',entries.map(([id,n])=>sign?"  ('"+id+"', "+n+")":"  '"+id+"'").join(',\n'),'] %}',
  '{% set ns = namespace(value=0, ok=true) %}',
  '{% for '+(sign?'id, sign':'id')+' in sources %}',
  "  {% set v = states(id) | float(none) %}",
  "  {% set unit = state_attr(id, 'unit_of_measurement') | default('', true) | lower %}",
  "  {% if v is none or unit not in ['"+(energy?"wh', 'kwh":"w', 'kw")+"']"+(!sign?" or v < 0":"")+" %}",
  '    {% set ns.ok = false %}','  {% else %}',
  "    {% set factor = "+(energy?"0.001 if unit == 'wh'":"1000 if unit == 'kw'")+" else 1 %}",
  '    {% set ns.value = ns.value + '+(sign?'sign * ':'')+'v * factor %}','  {% endif %}','{% endfor %}',
  energy?'{{ (ns.value | round(3)) if ns.ok else none }}':'{{ ([0, ns.value] | max | round(1)) if ns.ok and ns.value >= -50 else none }}'
 ].join('\n');
 const gridSplit=sign=>[
  "{% set id = 'sensor.grid_power' %}","{% set v = states(id) | float(none) %}","{% set unit = state_attr(id, 'unit_of_measurement') | default('', true) | lower %}",
  "{% set factor = 1000 if unit == 'kw' else 1 %}",
  "{{ ([0, "+sign+" * v * factor] | max | round(1)) if v is not none and unit in ['w', 'kw'] else none }}"
 ].join('\n');
 const energyMeta=t('kWh · Geräteklasse Energie · Zustandsklasse total_increasing','kWh · device class Energy · state class total_increasing');
 const powerMeta=t('W · Geräteklasse Leistung · Zustandsklasse measurement','W · device class Power · state class measurement');
 const examples=[
  ['pv-ac472',t('PV-Erzeugung heute · reine AC-Quellen','PV today · AC-only sources'),'sensor.pv_generation_today',energyMeta,
   t('Nur reine PV-Tageserträge addieren. Die Tageszähler müssen denselben Tageswechsel haben. Bei Hybrid-AC mit Batterie ist dieser Ertrag nicht reine PV-Erzeugung. Als gemeinsamer AC-Tagesertrag unter Messwerte zuordnen, Einzelwerte werden dadurch ersetzt.','Add PV-only daily yields. Counters must reset at the same day boundary. Hybrid AC including battery is not PV-only. Assign as whole-site AC daily yield under Meters, overriding per-source counters.'),
   sumTemplate([['sensor.inverter_1_yield_today'],['sensor.inverter_2_yield_today']],true)],
  ['pv-dc472',t('PV-Erzeugung heute · MPPT DC-Strings','PV today · DC strings'), 'sensor.hybrid_dc_yield_today',energyMeta,
   t('Zwei DC-Strings eines Hybridgeräts addieren. Nur belegte Eingänge wählen. Direkte DC-Ladung wird damit als PV-Erzeugung erfasst. DC-Tageswert bei der DC-PV-Quelle zuordnen, damit der konfigurierte Verlust einmal berücksichtigt wird. Den AC-Ertrag des Mikrowechselrichters separat zuordnen.','Add two DC strings of a hybrid device. Select only populated inputs. Direct DC charging counts as PV generation. Assign the DC daily yield to its DC source so the configured loss is applied once. Assign microinverter AC yield separately.'),
   sumTemplate([['sensor.hybrid_mppt1_yield_today'],['sensor.hybrid_mppt2_yield_today']],true)],
  ['pv-mix472',t('PV-Erzeugung heute · gemischte Rohmessung','PV today · mixed raw measurements'),'sensor.pv_raw_generation_today',energyMeta,
   t('DC1 + DC2 + AC-Ertrag eines separaten Mikrowechselrichters. Liefert eine gemischte Rohsumme zur Kontrolle. Für die AC-äquivalente Dashboard-Summe die Quellen wie im vorigen Beispiel trennen. Keine gemischte Rohsumme als gemeinsamen AC-Tagesertrag eintragen.','DC1 + DC2 and separate microinverter AC yield. This is a mixed raw reference total. For the dashboard AC-equivalent yield, keep sources separate as above. Do not assign the mixed raw total as a whole-site AC daily yield.'),
   sumTemplate([['sensor.hybrid_mppt1_yield_today'],['sensor.hybrid_mppt2_yield_today'],['sensor.micro_yield_today']],true)],
  ['home472',t('Hausleistung aktuell · Hybrid und Mikro','Home power now · hybrid and micro'),'sensor.home_power',powerMeta,
   t('Mikro-AC + saldierter Hybrid-AC + Netzsaldo. Plus Netzbezug, Minus Einspeisung. Hybrid-AC muss bei Netzladung negativ sein. Batterie und DC-PV nicht zusätzlich addieren. Bei kleinen negativen Bilanzwerten bis −50 W auf 0 begrenzen. Unter Messwerte → Hausleistung zuordnen. Dieser Helper ist keine unabhängige Bilanzmessung.','Micro AC + net hybrid AC + signed grid. Positive import, negative export. Net hybrid AC must be negative during grid charging. Do not add battery or DC PV again. Small negative balance down to −50 W is clamped to 0. Assign under Meters → Home power. This helper is not independent validation.'),
   sumTemplate([['sensor.micro_ac_power',1],['sensor.hybrid_net_ac_power',1],['sensor.grid_power',1]],false,true)],
  ['home-ac472',t('Hausleistung aktuell · PV ohne oder mit separatem AC-Speicher','Home power now · PV with or without standalone AC storage'),'sensor.home_power',powerMeta,
   t('PV-AC + Netzsaldo + Speicher-AC (Plus Entladen, Minus Laden). Ohne Speicher die dritte Zeile entfernen. Bei umgekehrtem Vorzeichen Faktor −1 setzen. Für separate Bezug-/Einspeisesensoren den Netzsaldo durch + Bezug und − Einspeisung ersetzen.','PV AC + signed grid + battery AC (positive discharge, negative charge). Remove the third line if there is no battery. For reversed polarity use factor −1. With split meters replace grid net by + import and − export.'),
   sumTemplate([['sensor.pv_ac_power',1],['sensor.grid_power',1],['sensor.battery_net_ac_power',1]],false,true)],
  ['house-day472',t('Hausverbrauch heute · AC-Tagesbilanz mit Netzladung','Home energy today · AC balance with grid charging'),'sensor.home_energy_today',t('kWh · Geräteklasse Energie · Zustandsklasse total','kWh · device class Energy · state class total'),
   t('Bezug − Einspeisung + abgegebene AC-Energie beider Wechselrichter − Batterieladung aus Netz. Nur verwenden, wenn der Hybrid-AC-Tageszähler Batterieentladung enthält und die AC-Netzladung noch nicht saldiert ist. Falls ein saldierter AC-Energiezähler verwendet wird, Netzladung nicht doppelt abziehen. Anhand einer tatsächlichen Netzladung prüfen. Alternative: Hausleistung integrieren und Verbrauchszähler täglich zurücksetzen. Unter Messwerte → Hausverbrauch heute.','Import − export + AC output energy of both inverters − battery grid charging. Use only if hybrid output includes battery discharge and grid charging has not already been netted. For net AC energy do not subtract grid charging twice. Verify during an actual grid charge. Alternative: integrate home power and use a daily utility meter. Assign under Meters → Home consumption today.'),
   sumTemplate([['sensor.grid_import_today',1],['sensor.grid_export_today',-1],['sensor.hybrid_ac_output_today',1],['sensor.micro_yield_today',1],['sensor.battery_grid_charge_today',-1]],true,true)],
  ['import472',t('Netzbezug · aus Netzsaldo','Grid import from signed meter'),'sensor.grid_import_power',powerMeta,
   t('Bei positivem Netzbezug. Bei negativem Bezug Vorzeichen der beiden Vorlagen tauschen. Für Tagesenergie anschließend Integral und täglich zurücksetzenden Verbrauchszähler anlegen.','Positive import. For negative import swap both signs. For daily energy add an integral and a daily-reset utility meter.'),gridSplit(1)],
  ['export472',t('Netzeinspeisung · aus Netzsaldo','Grid export from signed meter'),'sensor.grid_export_power',powerMeta,
   t('Liefert eine positive Einspeiseleistung. Unter Messwerte getrennte Netzsensoren ohne Negativ-Haken zuordnen oder den ursprünglichen Netzsaldo direkt verwenden.','Returns positive export power. Assign separate grid meters without inversion or use the original signed net meter directly.'),gridSplit(-1)]
 ];
 const intro='<p>'+t('Einstellungen → Geräte & Dienste → Helfer → Helfer erstellen → Template → Sensor. Name und Entitäts-ID wie im Beispiel wählen, Einheit, Geräte- und Zustandsklasse setzen. Die IDs im Template durch deine eigenen Entitäten ersetzen. Vor dem Anlegen unter Entwicklerwerkzeuge → Template ausprobieren. Unbekannte Werte ergeben keinen künstlichen Nullwert. Tageszähler auf synchronen Tageswechsel prüfen.','Settings → Devices & services → Helpers → Create helper → Template → Sensor. Choose the example name and entity ID, set unit, device and state class. Replace example IDs with your own. Test in Developer tools → Template before creating the helper. Missing values never become artificial zero readings. Check daily reset alignment.')+'</p>';
 return '<section class="'+(compact?'':'helpbox helpers')+'"><h3>'+t('Template-Sensoren · Praxisbeispiele','Template sensors · practical examples')+'</h3>'+intro+
 examples.map(([id,title,entity,meta,desc,code],i)=>'<details data-detail="'+(i===0?'setup-472':id)+'"><summary>'+esc(title)+'</summary><p>'+esc(t('Beispiel-Entität','Example entity')+' · '+entity)+'</p><p>'+esc(meta)+'</p><p>'+esc(desc)+'</p><div class="example472"><pre><code>'+esc(code)+'</code></pre></div></details>').join('')+'<details data-detail="daily472"><summary>'+t('Tagesenergie aus Leistungswert · Verbrauchszähler','Daily energy from power · utility meter')+'</summary><p>'+t('Wenn kein passender Energiezähler existiert: Helfer Integral aus dem Leistungssensor erstellen, bei W als Quelle kWh über Präfix k und Zeiteinheit h wählen. Danach Verbrauchszähler aus dem fortlaufenden Integral mit Zyklus täglich und Versatz 0 anlegen. Einheit kWh prüfen, Tageszähler unter Messwerte zuordnen. Bei 500 W über zwei Stunden sind etwa 1 kWh zu erwarten.','If no energy meter exists: create an integral helper from the power sensor. For a W source choose k prefix and h time unit for kWh. Create a utility meter from the running integral with daily cycle and zero offset. Verify kWh and assign the daily meter under Meters. At 500 W for two hours expect approximately 1 kWh.')+'</p></details></section>';
}

function guide(en){
 const chapters=[
 ['mdi:map-marker-outline','Einrichtung & Sprache','Setup & language',
 'Öffne „Anlage bearbeiten“ mit einem Administratorkonto. Für die Kartensprache nutze den HA-Karteneditor. Wähle die Sprache der Karte oder übernimm die Profilsprache. Die ausführliche Hilfe ist auf Deutsch und Englisch verfügbar. Speichere die Karte.|Unter Standort & Wetter den HA-Standort übernehmen oder eigene Koordinaten wählen. Open-Meteo aktivieren. Wenn du eigene Koordinaten verwendest, kontrolliere die Standortquelle.|Speichern & synchronisieren schreibt die Anlage sofort ins Backend. Nur beim Bearbeiten über den HA-Karteneditor anschließend auch die Karte speichern. Abbrechen im HA-Dialog nimmt eine bereits bestätigte Änderung nicht zurück.',
 'Select Edit PV system as an administrator. For language options use the HA card editor. Choose a card language or use your profile language. The full guide is available in English and German. Save the card.|Under Site & weather, use the HA location or select custom coordinates. Enable Open-Meteo. Check the location source when using custom coordinates.|Save & sync writes the plant configuration immediately. Only the HA card editor requires a separate card save. Cancelling the HA dialog cannot undo a confirmed change.'],
 ['mdi:solar-panel','Teilflächen & Wechselrichter','Arrays & inverters',
 'Unter Meine PV-Anlage kannst du mit einem Wechselrichter beginnen. Wähle eine vorhandene Fläche oder lege eine neue an. Trage je Zuordnung die tatsächlich angeschlossenen kWp ein. Wenn ein Sensor mehrere Wechselrichter zusammen misst, ordne ihnen dieselbe PV-Quelle zu. Ein Hybridgerät ohne PV kann ohne Fläche bleiben.|Du kannst zwischen Wechselrichtern und Teilflächen wechseln. Änderungen an Ausrichtung und Schatten einer gemeinsamen Fläche gelten für alle zugeordneten Geräte. Für abweichende Verschattung eine Kopie anlegen und die betroffenen kWp neu zuordnen.|Lege eine Fläche je Ausrichtung oder separat gemessenem String an. Der Azimut läuft von Nord 0° über Ost 90° und Süd 180° bis West 270°. Die Neigung zählt ab der Horizontalen.|Lege einen Wechselrichter an und trage sein AC-Limit in kW ein. Verteile die Modulleistung in kWp auf die angeschlossenen Flächen. Beispiel für einen Mikrowechselrichter mit Ost und West – je 0,45 kWp bei zusammen 0,8 kW AC-Limit.|DC1 und DC2 als eigene Strings anlegen, den MPPT benennen und dem gemeinsamen Hybridwechselrichter zuordnen. Dessen AC-Limit gilt einmal. Ein deaktivierter oder unverbundener Teil bleibt außerhalb der Prognose.',
 'Start with an inverter under My PV system. Select an existing array or create one. Allocate the connected kWp per link. Reuse one PV source for all inverters covered by the same meter. Battery-only hybrids can skip arrays.|Switch between inverter and array views. Orientation and shading changes affect all linked devices. Copy an array and reassign capacity for different shading.|Create one array per orientation or separately metered string. Azimuth runs clockwise from north 0° through east 90° and south 180° to west 270°. Tilt is measured from horizontal.|Add an inverter and enter its AC power limit in kW. Allocate the module capacity in kWp to each array. Example for an east/west microinverter — 0.45 kWp per side sharing a 0.8 kW AC limit.|Create separate strings for DC1 and DC2, identify each MPPT and assign both to the same hybrid inverter. Its AC limit applies once. Disabled or unconnected arrays are excluded.'],
 ['mdi:meter-electric-outline','Messwerte & Vorzeichen','Meters & sign conventions',
 'Wähle die gesamte reine PV-Leistung oder getrennte Wechselrichterwerte. Kombinierte AC-Messungen gehören zum Gerät. Einzelne Module oder MPPTs nur bei eigener Messung zum Lernen verwenden.|Verwende W oder kW für Leistung, Wh oder kWh für Tagesertrag und % für den Ladezustand. Ein direkter Hauszähler ist ideal. Unter Messwerte → Netzanschluss die Messmethode wählen. Ein gemeinsamer Sensor zählt Bezug positiv und Einspeisung negativ. Bei umgekehrtem Vorzeichen „Einspeisung positiv“ aktivieren. Bei getrennten Sensoren nur die negativ gemeldete Richtung umkehren. Die nicht aktive Richtung muss 0 melden. Die Vorschau zeigt die Rohwerte und den Saldo. Nicht ausgewählte Zuordnungen bleiben gespeichert. Diagnose → Netzanschluss · 24 h zeigt beide Richtungen getrennt. Bei 30 Minuten mit +1 kW und 30 Minuten mit −1 kW ergeben sich je 0,5 kWh und ein Saldo von 0 kWh.|Hybrid-AC zählt positiv bei Abgabe ins Hausnetz. Bezieht das Hybridgerät Strom aus dem Hausnetz, zählt der AC-Saldo negativ. Wähle bei umgekehrtem Sensorvorzeichen die passende Korrektur. Ein Hybrid-Saldo enthält Batterieleistung und eignet sich nicht als reiner PV-Sensor.',
 'Select total PV generation or individual inverter readings. Assign combined AC measurements to the inverter. Train on individual modules or MPPTs only when separately metered.|Use W or kW for power, Wh or kWh for daily energy and % for state of charge. Prefer a dedicated home load meter. Under Meters → Grid connection, use a signed meter with positive import by default. For separate meters, invert only the directions reporting negative power. Check the preview and Diagnostics → Grid connection · 24 h.|Hybrid AC power is positive when supplying the home. Power drawn by the hybrid inverter from the AC bus counts as negative. Reverse the sign if needed. Hybrid net power includes the battery and is unsuitable as a PV generation meter.'],
 ['mdi:battery-charging','Speicher & Bilanz','Storage & energy balance',
 'Für jeden Speicher AC- oder DC-Kopplung, gegebenenfalls den zugehörigen Wechselrichter, Brutto- und Nettokapazität, Lade- und Entladegrenze, Wirkungsgrad und SOC-Bereich eintragen. Das sind Rechenwerte. Die Geräte bleiben unverändert.|Wähle SOC und entweder den Leistungssaldo mit Entladung positiv oder getrennte positive Lade- und Entladeleistungen. Energiezähler sind optional.|Nur wenn der gemessene Hybrid-AC-Saldo die Speicherleistung bereits erfasst, „Bereits im AC-Saldo enthalten“ wählen. Für einen unabhängig gemessenen AC-Speicher außerhalb dieses Saldos ausschalten. Prüfe danach eine Lade- und eine Entladephase.',
 'Enter AC or DC coupling, associated inverter if applicable, gross and usable capacity, charge and discharge limits, efficiency and SOC range for each battery. These settings affect calculations only.|Select SOC and either net power with discharge positive or two positive charge and discharge readings. Energy counters are optional.|Enable Included in hybrid AC only when that meter already includes the battery. Disable it for independent AC storage outside this meter. Verify both charging and discharging.'],
 ['mdi:weather-partly-cloudy','Prognose & Verschattung','Forecast & shading',
 'GTI verwendet die Einstrahlung auf die geneigte Fläche. GHI schätzt die Erzeugung aus horizontaler Einstrahlung und historischen Werten. Für unterschiedliche Ausrichtungen GTI wählen.|Der Systemverlust einer Fläche ersetzt den globalen Wert. Zusatzverluste wirken zusätzlich. Für einen Laubbaum beispielsweise 14–18 Uhr, 210–300° Azimut, maximal 40° Sonnenhöhe und 30 % im Juli einstellen. Feste Verschattung dabei auf 0 lassen, wenn sie im Monatswert steckt.|Zwischen den Monatsmitten wird interpoliert. Vergleiche die graue Basis mit der goldenen manuellen und der grünen korrigierten Kurve.',
 'GTI uses irradiance on the tilted array. GHI estimates generation from global horizontal irradiance and historical readings. Choose GTI for mixed orientations.|The array system loss overrides the global setting. Additional losses apply separately. For a deciduous tree, try 14:00–18:00, azimuth 210–300°, maximum solar elevation 40° and 30% in July. Leave fixed shade at zero if already included in the monthly value.|Monthly values are interpolated between midpoints. Compare the grey baseline with the gold manual curve and the green corrected forecast.'],
 ['mdi:chart-bell-curve','Auto-Lernen & Modellvertrauen','Automatic learning & confidence',
 'Für eine gemeinsame PV-Messung aktiviere Auto-Lernen unter Prognose. Für einen Wechselrichter oder eine Teilfläche wähle dort den passenden Einzelsensor und aktiviere das Lernen an dieser Komponente. Weise einem einzelnen String keinen gemeinsamen AC-Wert zu.|Im GTI-Modus berechnet das Modell aus Wetter, Neigung, Ausrichtung, Modulgröße und Verlusten einen Vergleichswert. Es teilt die gemessene Leistung durch diesen Wert. 600 W gemessen bei 800 W erwartet ergeben den Faktor 0,75.|Der Start kann stündliche Mittelwerte aus dem Recorder nutzen. Danach sammelt das Backend minütlich Messwerte und bildet Viertelstunden. Es sucht ähnliche Sonnenstände und Uhrzeiten. Standard sind 42 Tage und mindestens fünf vergleichbare Tage. Saisonale Muster können bis zu 365 Tage zurückreichen.|Das Modell gewichtet nahe Sonnenstände und aktuelle Messungen stärker. Einzelne Ausreißer werden herausgefiltert. Bleibt die Abweichung bei vergleichbaren Bedingungen bestehen, passt sich die Prognose an. Bei zu wenigen passenden Tagen bleibt der Faktor 1,00.|Wolken, Schnee, Leistungsgrenzen und Ausfälle können zum Ausschluss führen. Ein Sperrsensor mit Leistung ungleich null blockiert das Training. Einfrieren stoppt neue Lernwerte, Reset verwirft den Modellstand beim Speichern.|Unter Diagnose siehst du die Faktoren und den mittleren absoluten Fehler (MAE) auf zurückgehaltenen Messpunkten. Ein kleinerer MAE nach der Korrektur ist für diese Stichprobe besser. Das Vertrauen hängt von der Anzahl vergleichbarer Tage und der Streuung ab.',
 'For one site-wide PV meter, enable Auto learn under Forecast. For a single inverter or array, select its own sensor and enable learning on that component. Never assign a shared AC value to one string.|In GTI mode the model estimates output from weather, tilt, orientation, module capacity and losses. It divides measured power by the estimate. A reading of 600 W against an estimate of 800 W gives a factor of 0.75.|The initial data may include hourly means from Recorder. The backend then samples every minute and builds 15-minute averages. It looks for similar solar positions and hours. Defaults are 42 days and at least five comparable days. Seasonal matches can reach back up to 365 days.|Recent observations and similar sun positions carry more weight. The model filters outliers. Repeated deviations under similar conditions adjust the forecast. With too few comparable days, the factor stays at 1.00.|Cloud, snow, clipping or outages can exclude samples. A non-zero blocking power sensor suspends training. Freeze stops new observations. Reset discards the model when saved.|Diagnostics shows factors and mean absolute error (MAE) on held-out samples. A smaller MAE after correction indicates better results for this sample. Confidence depends on the number of comparable days and their variability.'],
 ['mdi:backup-restore','Sichern & Wiederherstellen','Backup & restore',
 'Export JSON oben sichert den offenen Entwurf. Unter Wiederherstellen kannst du das zuletzt gespeicherte Profil einschließlich inaktiver Komponenten und Sensorzuordnungen herunterladen. Diese Datei enthält Standortdaten. Privat aufbewahren.|Datei laden öffnet einen Entwurf. Prüfe Zuordnungen und speichere anschließend. Ab der zweiten gespeicherten Version erscheinen bis zu zehn frühere Revisionen. Eine bestätigte Revision wird sofort zentral übernommen.|Die JSON-Datei sichert die Anlagenkonfiguration. Für Modelle, Wettercache, Recorder und Dashboard ein vollständiges Home-Assistant-Backup anlegen.',
 'Export JSON at the top saves the open draft. Restore lets you download the last saved profile including inactive components and sensor assignments. It contains location data. Keep it private.|Loading a file opens a draft. Review assignments before saving. From the second distinct version onward, up to ten previous revisions appear. Confirming a revision immediately applies it centrally.|The JSON file backs up plant settings. Use a full Home Assistant backup for models, weather cache, Recorder and dashboard.']
 ];
 const learnTopics=[
 ['mdi:transit-connection-variant','Datenverarbeitung','Data flow',
 'Open-Meteo → Anlagenmodell → manuelle Verluste → Soll-Ist-Vergleich → Lernkorrektur → Prognose. Berechnet wird lokal auf deinem Home-Assistant-Server.|Grau zeigt die Grundprognose, Gold die manuelle Korrektur und Grün das Ergebnis mit Lernfaktor. Die Geräteplanung verwendet zusätzlich Hausverbrauch und Speicher. Sie steuert keine Geräte.',
 'Open-Meteo → site model → manual losses → measured vs expected → learned adjustment → forecast. Computation runs locally on your Home Assistant server.|Grey shows baseline, gold manual corrections and green learned output. Planning also uses household load and storage. No devices are controlled.'],
 ['mdi:database-outline','Welche Daten verwendet das Modell?','Which inputs are used?',
 'GTI ist die Strahlung auf das geneigte Modul. Aus Temperatur und Wind wird die Zelltemperatur geschätzt. Standort und Zeit liefern Sonnenhöhe und Richtung. kWp, Neigung, Azimut, Schattenprofil und AC-Grenzen bestimmen die erwartete Leistung.|Als Messwert dient reine PV-Leistung in W oder kW. Für das Lernen der Gesamtanlage muss der PV-Sensor alle aktiven Erzeuger abdecken. Ein kombinierter Ost-West-Wechselrichter liefert nur einen gemeinsamen Messwert. Für die einzelnen Seiten brauchst du getrennte Messpunkte. Batterie und Hausverbrauch sind keine PV-Trainingswerte.',
 'GTI is irradiance on the tilted module. Temperature and wind estimate cell temperature. Location and time determine sun position. Capacity, tilt, azimuth, shading and AC limits determine expected output.|Use pure PV power in W or kW. For site-wide learning the PV total must cover all active generators. A combined east–west inverter gives one reading. Each side needs a separate meter for individual learning. Battery and load are not PV training inputs.'],
 ['mdi:chart-line','Wie entsteht der Faktor?','How is the factor calculated?',
 'Ist geteilt durch Soll ergibt das Verhältnis. 600 W bei erwarteten 800 W ergeben 0,75. Gesucht werden passende Werte in derselben UTC-Stunde oder einer Nachbarstunde mit höchstens 18° Unterschied im Azimut und 12° in der Sonnenhöhe.|Standardmäßig zählen 42 Tage und saisonale Vergleiche bis 365 Tage. Nahe Sonnenstände und aktuelle Werte erhalten mehr Gewicht. Der Median und die typische Abweichung davon filtern Ausreißer. Der gewichtete Faktor bleibt zwischen 0,15 und 1,25. Die Korrekturen von Fläche, Gerät und Anlage werden nicht miteinander multipliziert.',
 'Measured divided by expected gives the ratio. 600 W against 800 W gives a factor of 0.75. Matches use the same or adjacent UTC hour within 18° azimuth and 12° solar elevation.|The default window is 42 days plus seasonal matches up to 365 days. Recent and close matches receive more weight. A median-based filter removes outliers. The weighted factor stays between 0.15 and 1.25. Array, inverter and site factors are never multiplied together.'],
 ['mdi:history','Messung und Wetterhistorie','Measurements and weather history',
 'Beim Start kann der Recorder bis zu 43 Tage Stundenmittel in kW liefern. Der Dienst liest anschließend minütlich und benötigt mindestens zehn Stichproben je Viertelstunde. Das können auch wiederholte Zustände desselben Sensors sein.|Das Training wartet auf den ersten erfolgreichen Wetterstand nach dem Intervall. Fehlen Viertelstunden, dient Stundenwetter als Ersatz. Gespeichert werden Zeit, Sonnenrichtung, Höhe, Ist/Soll und Referenzleistung. Das Modellwetter kann lokal abweichen.',
 'Recorder may provide up to 43 days of hourly means in kW. The service samples every minute and needs at least ten samples per quarter hour. Some samples may repeat the same sensor state.|Training waits for the first successful weather update after the interval. Hourly weather substitutes for missing quarter hours. Stored points contain time, solar azimuth, elevation, ratio and reference power. Model weather may differ from local conditions.'],
 ['mdi:shield-check-outline','Fehler und Verschattung unterscheiden','Filtering and shade detection',
 'Kein Training bei Sonnenhöhe unter 5°, Bewölkung über 60 %, modellierter Schneehöhe über 5 mm oder aktiver Sperre. Messwerte über 15 Minuten alt, Nullleistung, Soll unter 40 W und extreme Abweichungen werden verworfen. Nahe 98 % der AC-Grenze werden betroffene Modelle übersprungen.|Ab drei getrennten Messpunkten einer Ebene werden Ist/Soll-Verhältnisse verglichen. Liegen mindestens 75 % der Gruppe unter Faktor 0,72, wird der Zeitpunkt ausgelassen. Bei normalem Gruppenmedian von 0,8 bis 1,2 gilt ein Wert unter 70 % dieses Medians als lokaler Einbruch.|Wiederholt sich das Muster bei ähnlicher Sonne, ist Schatten möglich. Ein Defekt oder Schmutz kann ähnlich aussehen. Das System trägt keine automatischen manuellen Schattenverluste ein.',
 'Training stops below 5° sun elevation, above 60% cloud cover, above 5 mm modelled snow depth or while blocked. Stale readings over 15 minutes, zero output, reference below 40 W and extreme ratios are excluded. Affected models skip near 98% of AC limits.|At least three independent meters at one level allow comparison of ratios. If 75% or more fall below 0.72, the interval is skipped. With a normal group median of 0.8 to 1.2, a reading below 70% of that median is a local dip.|Repetition at similar solar positions can indicate shade. Faults or dirt may look similar. The system never writes manual shading settings.'],
 ['mdi:percent-outline','Modellvertrauen verstehen','Understanding confidence',
 'Standardmäßig sind fünf passende Tage nötig. Vertrauen steigt mit der Zahl der Tage bis 20 und sinkt bei hoher Streuung. Es ist keine Wetterwahrscheinlichkeit.|Je geringer das Vertrauen, desto weniger verändert die Korrektur die Prognose. Beispiel bei Faktor 0,75 und 40 % Vertrauen ergibt 1 + (0,75 − 1) × 0,40 = 0,90. Aus 800 W werden 720 W. Diagnose zeigt den angewendeten Faktor.|MAE in kW bewertet die Korrektur auf geeigneten Messpunkten der letzten drei Testtage. Das Archiv vergleicht dagegen gespeicherte Vorhersagen und spätere Tageserträge in kWh.',
 'Five matching days are required by default. Confidence increases with the number of days up to 20 and decreases with scatter. It is not a weather probability.|Lower confidence reduces the effect of the correction on the forecast. For a factor of 0.75 and 40% confidence, 1 + (0.75 − 1) × 0.40 = 0.90. The estimate changes from 800 W to 720 W. Diagnostics shows the applied factor.|MAE in kW tests corrections on eligible samples from the last three test days. The archive compares stored forecasts with later daily yields in kWh.'],
 ['mdi:archive-outline','Archiv, Wetter und Bilanz','Archive, weather and balance',
 'Unter 14 Tage und Diagnose siehst du die letzten 30 Abendprognosen. Der erste vollständige GTI-Stand ab 18 Uhr Ortszeit wird je Abend einmal gesichert. Für morgen werden Stunden, Faktoren und Tageswerte gespeichert, für weitere Tage die Summen. Der alternative GHI-Modus kann davon abweichen.|Die Auswertung benötigt vollständige Recorder-Stundenwerte der PV-Leistung. MAE berücksichtigt historische Anlagenstände. Die Revisionsnummer allein schließt keinen Tag aus. Export im Diagnose-Reiter enthält die Archivdaten einschließlich Sensor-IDs. Datei vertraulich behandeln.|Der optionale GFS-Vergleich unter Standort & Wetter fragt einmal pro Archivabend zusätzlich horizontale Einstrahlung ab. Die Live-Bilanz meldet veraltete oder versetzte Werte. Der Speichervergleich benötigt kumulative Lade- und Entladeenergie sowie SOC. Er schätzt die Verluste über mindestens einen Tag bei ähnlichem SOC.',
 '14 days and Diagnostics show the last 30 evening forecasts. The first complete GTI forecast from 18:00 local time is saved once per evening. Tomorrow includes hours, factors and totals. Later days include totals. The separate GHI mode may differ.|Evaluation needs complete hourly PV statistics. MAE spans historical setups and checks technical compatibility. The admin archive export in Diagnostics contains sensor IDs. Keep it private.|Optional GFS comparison in Site & weather adds one horizontal irradiance request per archive evening. Live balance flags stale or asynchronous readings. Storage estimates need cumulative charge and discharge energy and SOC over at least one day with similar endpoint SOC.']
 ];

 const tabs=[
  ['mdi:view-dashboard-outline','Übersicht','Overview',
   'Strom für die Waschmaschine planen','Find a good time to run the washing machine',
   'Die Kacheln oben zeigen aktuelle Leistungen und Tageszähler. In Energiebilanz & Sensoren → Messwerte kann ein Anlagen-Tagesertrag hinterlegt werden. Alternativ alle PV-Quellen mit passenden Tageszählern versehen. Fehlen gültige Tageswerte, zeigen die Kacheln die bisher aufgezeichnete Energie aus SQLite mit ≈. Lücken sind gekennzeichnet; fehlende Minuten werden nicht hochgerechnet. Ein gültiger Tageszähler hat Vorrang. „PV heute übrig“ ist die geschätzte Erzeugung ab jetzt. „PV morgen“ steht für den gesamten nächsten Tag.|Wähle Heute oder Morgen. Im Diagramm für Erzeugung und Verbrauch sind Messungen durchgezogen und Prognosen gestrichelt. Mit 1 h, 2 h oder 3 h wählst du die Laufzeit deines Geräts. Das PV-Fenster sucht zusammenhängende Stunden mit Überschuss vor Batterieladung am gewählten Tag. Nur volle zukünftige Stunden zählen. Ohne durchgängigen Überschuss zeigt der gelbe Rahmen die kleinste Summe der stündlichen Fehlbeträge vor Speicher und zusätzlichem Gerät. Bei Lücken werden nur vollständige Zeitfenster verglichen.|Die Geräteplanung weiter unten durchsucht heute und morgen. Sie berücksichtigt den Ladezustand, die Grenzen und den Wirkungsgrad der Speicher in der Reihenfolge des Profils. Deshalb kann sie ein anderes Fenster empfehlen. Fehlende Verbrauchshistorie oder ein fehlender SOC können die Empfehlung verhindern.|Für dauerhafte Einstellungen öffne in Home Assistant „Dashboard bearbeiten“ und bearbeite den PV Optimierer. Unter Prognose legst du mit „Plan h“ die voreingestellte Dauer fest. Unter Messwerte wählst du die Sensoren der Übersicht.',
   'The tiles show live power and daily totals. Under Energy balance & sensors → Meters, assign a whole-site daily yield or matching daily counters for every PV source. If valid daily readings are missing, the tiles show the energy recorded in SQLite with ≈. Gaps are marked; missing minutes are not extrapolated. Valid daily counters take precedence. PV remaining estimates generation from now to midnight. PV tomorrow covers the next full day.|Choose Today or Tomorrow. Solid lines show measurements and dashed lines show forecasts in the generation and load chart. Select 1 h, 2 h or 3 h for your appliance. The PV window looks for consecutive hours with surplus before battery charging on the selected day. Only full future hours count. If no sustained surplus is available, gold marks the lowest sum of hourly deficits before storage and any extra load. Gaps restrict comparisons to complete windows.|Load planning further down checks both today and tomorrow. It accounts for state of charge, power limits and battery efficiency in profile order. It may suggest a different window. Missing load history or state of charge can prevent a recommendation.|For permanent settings, edit the dashboard in Home Assistant and open PV Optimierer. In Forecast, use Plan h to set the default duration. Select the overview sensors under Meters.',
   'Ein positiver Stundensaldo garantiert keine durchgehend ausreichende Leistung. Die Karte schaltet keine Geräte.','Positive hourly energy does not guarantee enough power at every moment. The card does not switch appliances.'],
  ['mdi:solar-panel-large','Teilflächen','Arrays',
   'Ost und West vergleichen und Verschattung erkennen','Compare east and west and check for shading',
   'Wechsle zwischen Heute und Morgen. Die Liste zeigt installierte Modulleistung in kWp und den modellierten Tagesertrag in kWh. Die Wechselrichtertabelle darunter zeigt die gemeinsame AC-Grenze. Eine Fläche kann an mehreren Geräten hängen.|Tippe auf Zoom und dann auf eine Stunde oder fahre mit der Maus darüber. Unten steht die Ortszeit, links die mittlere Leistung in W oder kW. Jede Fläche hat ihre eigene Skala ab null. Vergleiche die Zahlen auf den Achsen.|Grau zeigt das Wettermodell mit globalen Verlusten, Gold die manuelle Korrektur und Grün das Ergebnis nach verfügbaren Lernkorrekturen. Gleiche Kurven liegen übereinander. Die Linien einer einzelnen Fläche sind Modellwerte, auch wenn am Wechselrichter eine Messung vorliegt.|Im Editor änderst du Ausrichtung, Neigung und Schatten unter Teilfläche. Trage die kWp-Anteile und das AC-Limit unter Wechselrichter ein. Für einen gemeinsam gemessenen Ost-West-Wechselrichter aktiviere Lernen am Gerät.',
   'Switch between Today and Tomorrow. The list shows installed capacity in kWp and modelled daily energy in kWh. The inverter table shows the shared AC limit. An array may feed more than one device.|Select Zoom and tap or hover over an hour. Local time runs along the bottom. Average power in W or kW is on the left. Each plot starts at zero and uses its own scale. Compare the axis values.|Grey shows the weather model with system losses. Gold includes manual adjustments. Green includes available learned corrections. Identical curves overlap. The individual array lines are modelled even if inverter measurements exist.|Edit orientation, tilt and shade under Array. Enter capacity shares in kWp and the AC limit under Inverter. For an east–west inverter with one shared meter, enable learning at inverter level.',
   '900 W im Mittel über eine volle Stunde ergeben 0,9 kWh. Der Tagesertrag summiert die Energie aller Stunden.','An average of 900 W over one full hour yields 0.9 kWh. Daily yield adds up the energy of all hours.'],
  ['mdi:clock-outline','Stunden','Hours',
   'Messung und Prognose in der Tabelle unterscheiden','Read measurements and forecasts in the hourly table',
   'Wähle Heute oder Morgen. Die Uhrzeit bezeichnet den Beginn der Stunde. Die markierte aktuelle Stunde enthält die Prognose für die volle Stunde, auch wenn sie schon teilweise vergangen ist. „P“ kennzeichnet auf schmalen Bildschirmen Prognosen.|Für abgeschlossene Stunden werden Mittelwerte aus der Home-Assistant-Statistik verwendet. PV und Haus sind die Energiemengen dieser Stunde in kWh. Der Saldo ist PV minus Haus vor dem Speicher. Positive Werte sind Überschuss, negative Werte Bedarf.|Auf größeren Bildschirmen siehst du zusätzlich Bewölkung in Prozent und GHI in W/m². GHI beschreibt die Strahlung auf eine waagerechte Fläche. Für eine geneigte Fläche im GTI-Modus kann die nutzbare Einstrahlung abweichen.|Ein Strich bedeutet fehlende Daten. Prüfe bei Lücken für vergangene Stunden die Messwerte und Recorder-Statistik, bei fehlenden Zukunftswerten die Wetterabdeckung in Diagnose.',
   'Choose Today or Tomorrow. Time marks the start of the hour. The highlighted current hour shows a full-hour forecast, even when part of it has elapsed. On small screens P indicates a forecast.|Completed hours use Home Assistant statistics. PV and home load are hourly energy totals in kWh. Net is PV minus home load before storage. Positive means surplus and negative means demand.|Larger displays also show cloud cover in percent and GHI in W/m². GHI means global horizontal irradiance. Irradiance on a tilted array in GTI mode may differ.|A dash means missing data. For past gaps, check the meter settings and Recorder statistics. For future gaps, check weather coverage under Diagnostics.',
   'Von 13 bis 14 Uhr ergeben 1,40 kWh PV und 0,55 kWh Hausverbrauch einen Überschuss von 0,85 kWh vor Batterieladung.','From 13:00 to 14:00, 1.40 kWh generated and 0.55 kWh consumed leave 0.85 kWh before battery charging.'],
  ['mdi:calendar-range','14 Tage','14 days',
   'Kommende Tage planen und vergangene Erträge prüfen','Plan ahead and review recent yields',
   'Oben beginnt die Vorschau morgen. Jeder Balken zeigt die erwartete PV-Energie des ganzen Tages in kWh. Für heute verwende die Übersicht.|Ab 20 auswertbaren Tagen je Vorlauf erscheint der gemessene MAE in kWh. Bis dahin gilt die Orientierung. Die Angabe ± wächst von 15 % am ersten auf 67 % am vierzehnten Tag. Diese Spanne ist fest vorgegeben. Sie berücksichtigt weder deine bisherigen Prognosefehler noch die aktuelle Wetterlage. Prüfe das konkrete Zeitfenster am Vortag erneut.|Darunter siehst du die letzten 14 abgeschlossenen Tage bis gestern. Der Tagesvergleich summiert die stündlichen Messwerte von PV und Haus jeweils bei vollständigen Daten. Ein positiver Saldo beschreibt den rechnerischen Tagesüberschuss vor dem Speicher.|Die beiden Bereiche zeigen verschiedene Zeiträume. Um die Güte einer Vorhersage zu beurteilen, musst du den damaligen Prognosewert für genau diesen Tag aufbewahren. Das Prognosearchiv sichert dafür ab 18 Uhr den ersten vollständigen GTI-Stand.',
   'The forecast starts tomorrow. Each bar shows the expected full day of PV energy in kWh. For today, use Overview.|After 20 evaluated days per lead time, observed MAE in kWh replaces the estimate. The ± range increases from 15% for day one to 67% for day fourteen. It follows a fixed schedule independent of past errors and current weather conditions. Recheck the hourly window the day before.|Below are the last 14 completed days through yesterday. The daily comparison adds hourly PV and load measurements for each complete series. A positive balance is the daily surplus before storage.|The two sections cover different dates. To assess forecast accuracy, keep the original forecast for the exact date in question. The archive saves the first complete GTI forecast from 18:00.',
   'Ein positiver Tageswert bedeutet nicht, dass zu jeder Uhrzeit Überschuss verfügbar ist. Unter Stunden erkennst du die passenden Zeiten.','A positive daily balance can hide hours with a deficit. Use Hours to find suitable times.'],
  ['mdi:book-open-page-variant-outline','How-To','How-To',
   'Hilfe zum aktuellen Reiter öffnen','Find help for the current tab',
   'Über das Fragezeichen neben den Reitern öffnest du direkt die passende Anleitung. Mit „Reiter öffnen“ kommst du zurück zur beschriebenen Ansicht.|Im Bereich „Prognose einrichten“ findest du die dauerhaft gespeicherten Einstellungen und die Datensicherung. „Dashboard verwenden“ erklärt jede Ansicht einzeln.|Die Sprache stellst du im Karteneditor unter „Sprache der Karte“ ein. Die Auswahl gilt für diese Karte. Eine reine Sprachänderung über Home Assistant speichern.',
   'Use the question mark next to the tabs to open the relevant instructions. Open tab takes you back to the view being described.|Set up forecasts explains persistent settings and backups. Use the dashboard has a separate guide for each view.|Set Card language in the card editor. This preference applies to this card. Save language-only changes in Home Assistant.',
   'Die Hilfe liest keine zusätzlichen Wetterdaten und verändert keine Einstellungen.','Opening help does not fetch additional weather data or change any settings.'],
  ['mdi:console','Diagnose','Diagnostics',
   'Wetterdienst, Energieflüsse und Training prüfen','Check weather, energy balance and training',
   'SQLite trennt Messwerte von Dateiänderungen. Grün markiert gültige Stunden. Freie Seiten können erneut verwendet werden. Die Minutenzählung beginnt pro Stunde neu. PV-Ruhemodus im Editor pro PV-Sensor einschalten. Nur 0 W bei Sonnenhöhe bis 2° oder aktueller GHI bis 15 W/m² werden toleriert. Für unavailable bei Nacht gibt es eine Zusatzoption je PV-Quelle. Unter Prognose kann die separate GTI-Wetterkorrektur aktiviert werden. Pro Bewölkungsgruppe zählt der Tagesmedian von Ist geteilt durch Vorabendprognose vor Wetterkorrektur. Ab fünf Tagen wird die Korrektur bis maximal ±25 % eingeblendet. Standardmäßig zählen alle geeigneten archivierten Tage über Revisionen hinweg. Kontrolliere letzten Erfolg, nächsten Termin, HTTP-Status und GTI-Abdeckung. Der Rasterpunkt des Wettermodells kann vom Standort abweichen. HTTP 429 bedeutet eine Abrufpause. Warte den angezeigten Termin ab. Bei sechs Stunden alten Wetterdaten pausiert die Prognose.|Unter Sensoren siehst du Rohwert, Einheit, Umrechnung und Alter. Δ AC vergleicht die Rechnung mit einem unabhängigen Hauszähler. Bei Abweichungen prüfe zuerst Zeitstempel und Vorzeichen, danach doppelt erfasste Leistungen.|Unter Training siehst du je Messpunkt die Trainingstage, den aktuellen Faktor und das geschätzte Modellvertrauen. MAE vergleicht Fehler vor und nach der Korrektur in kW. „n“ zählt auswertbare Testpunkte. Bei n = 0 ist noch kein Vergleich möglich.|Im Live-Log kombinierst du Kategorie oder Stufe mit der Suche. Mitlaufen springt zum Ende. Admins können Debug für 30 Minuten einschalten und Wetter-JSON ansehen. Export JSON in der Diagnose speichert ausgewählte Statuswerte. Die Anlagensicherung liegt im Editor.',
   'SQLite separates power samples from file changes. Green blocks mark valid hours. Free pages can be reused after a save. The counter resets each hour. Enable PV idle mode per sensor. Only zero watts below 2° elevation or at GHI up to 15 W/m² qualify. Missing readings remain visible. Enable cloud correction under Forecast. Daily median ratios compare actual output with the previous evening before weather correction. Five matching days across compatible versions are required by default. Correction is capped at ±25%. Check last success, next request, HTTP status and GTI coverage. The weather grid point can differ from your location. HTTP 429 triggers a cooldown. Wait for the displayed time. Forecasting pauses when the weather cache reaches six hours.|Sensors shows raw readings, units, conversions and age. Δ AC compares calculated load with an independent home meter. Check timestamps and signs first, then look for double counting.|Training shows training days, current factor and estimated confidence for each meter. MAE compares errors before and after correction in kW. The value n counts eligible test samples. With n = 0 there is no comparison yet.|In the live log, combine a category or level with a search term. Follow jumps to the end. Admins can enable debug for 30 minutes and view weather JSON. Diagnostic Export JSON saves selected status values. Use the editor to back up the plant.',
   'Der Wert ×0,80 entspricht 80 % des manuell korrigierten Modells. Die Prozentangabe daneben beschreibt das Modellvertrauen.','A factor of ×0.80 means 80% of the manually adjusted prediction. The adjacent percentage describes model confidence.']
 ];
 const text=(de,gb)=>en?gb:de;
 const list=s=>'<ol>'+s.split('|').map(v=>'<li>'+esc(v)+'</li>').join('')+'</ol>';
 const topic=([icon,de,gb,d,e],i)=>'<details data-detail="setup-'+i+'"><summary><ha-icon icon="'+icon+'"></ha-icon>'+esc(text(de,gb))+'</summary>'+list(text(d,e))+'</details>';
 const map=[
 ['PV live · W / kW','Live PV · W / kW','PV-Erzeugungsquellen → reine Leistung. Ein Summenwert genügt, wenn er die gesamte PV ohne Batterie erfasst. Einzelgeräte desselben Zählers nicht erneut addieren.','PV generation sources → PV-only power. One total is enough if it covers all PV and excludes battery discharge. Do not add its individual inverters again.'],
 ['Hausleistung · W / kW','Home load · W / kW','Für das Verbrauchsprofil empfohlen. Messwerte → Hausleistung ohne Speicherladung. Alternativ ist eine vollständige AC-Bilanz möglich.','Recommended for load profiles. Meters → Home load excluding battery charging. A complete AC balance is an alternative.'],
 ['Netz · W / kW','Grid · W / kW','Für die Netzbilanz einen vorzeichenbehafteten Sensor oder zwei getrennte Leistungen wählen. Standard ist Bezug positiv.','For grid balance use one signed meter or two separate power sensors. Positive means import by default.'],
 ['Hybrid-AC · W / kW','Hybrid AC · W / kW','Nur bei passender Anlage. Der Saldo mit Batterie gehört zur Hausbilanz. Reine DC-Eingänge separat als PV-Quelle anlegen.','If applicable, use net AC including the battery for home balance. Configure PV-only DC inputs separately.'],
 ['Speicher · % und W / kW','Storage · % and W / kW','Pro Speicher den Ladestand für die 48-h-Prognose und die Lade- und Entladeleistung für die Bilanz zuordnen.','For each battery select SOC for the 48 h forecast and charging and discharging power for the balance.'],
 ['Heute · Wh / kWh','Today · Wh / kWh','Optional für Tageskacheln. Haus, Bezug, Einspeisung und PV haben eigene Zähler. Die Tageswerte ersetzen keine Live-Leistung.','Optional for daily totals. Use separate counters for home, import, export and PV. Daily energy cannot replace live power.'],
 ['Teilflächen · W / kW','Arrays · W / kW','Für individuelles Lernen ist ein passender Einzelmesswert nötig. Ein gemeinsamer Zähler genügt für das Lernen der gesamten Gruppe.','Individual learning requires a corresponding meter. A shared meter supports learning for the group.'],
 ['Wetter · °C','Weather · °C','Außentemperatur vor Ort ist optional. Für die Wetterprognose Standort, Ausrichtung, Neigung und kWp konfigurieren.','Local outdoor temperature is optional. Configure the site, orientation, tilt and kWp for weather-based forecasts.']
 ].map(([de,en,d,e])=>'<section><b>'+esc(text(de,en))+'</b>'+esc(text(d,e))+'</section>').join('');
 const helperGuide='<section class="helpbox helpers"><h3><ha-icon icon="mdi:counter"></ha-icon>'+text('Sensoren & Helfer','Sensors & helpers')+'</h3><p>'+text('Prüfe zuerst die vorhandenen Entitäten und ihre Einheiten unter Entwicklerwerkzeuge → Zustände. Lege nur fehlende Werte unter Einstellungen → Geräte & Dienste → Helfer → Helfer erstellen an. Alle sensor.…-Namen sind Platzhalter. Ersetze sie durch deine Entitäts-IDs. Die Beispiele benötigen keine YAML-Datei.','Check existing entities and units under Developer tools → States. Add missing values under Settings → Devices & services → Helpers → Create helper. Every sensor.… name is a placeholder. Substitute your own entity IDs. No YAML file is required.')+'</p>'+
 '<details data-detail="setup-50"><summary><ha-icon icon="mdi:clipboard-list-outline"></ha-icon>'+text('Welche Sensoren brauche ich?','Which sensors do I need?')+'</summary><div class="sensor-map">'+map+'</div><aside>'+text('Ein Template berechnet einen Momentanwert. Ein Integral summiert Leistung über die Zeit zu Energie. Ein Verbrauchszähler ermittelt aus einem Energiezähler den Verbrauch pro Tag.','A template can calculate instantaneous power. An integral converts power over time to energy. A utility meter tracks daily changes in an energy counter.')+'</aside></details>'
+topic(['mdi:flash','Helfer für Hausleistung','Home power helper',
 'Falls bereits eine Hausleistung ohne Speicherladung in W oder kW vorliegt, wähle sie direkt unter Messwerte. Tageszähler in kWh gehören in Hausverbrauch heute.|Einstellungen → Geräte & Dienste → Helfer → Helfer erstellen → Template → Sensor. Name Hausleistung aktuell, Geräteklasse Leistung, Einheit W, Zustandsklasse Messwert.|Die Vorlage summiert W und kW in Watt. Netzbezug zählt positiv, Einspeisung negativ. Bei getrennten positiven Sensoren zuerst Bezug minus Einspeisung bilden.|Ohne Speicher addierst du PV-AC und Netzsaldo. Entferne dafür sensor.hybrid_ac_power aus der Liste. Für einen separaten AC-Speicher ergänze dessen AC-Leistung mit Entladung positiv und Ladung negativ.|Die Vorlage zeigt einen separaten PV-Wechselrichter plus Hybridgerät. Der Hybrid-AC-Saldo enthält bereits seine PV und Batterie. Bei nur einem Hybridgerät entferne sensor.pv_ac_power. DC-Strings und enthaltene Batterien nicht erneut addieren.|Vorschau prüfen. 800 W PV plus −300 W Hybrid-AC plus 100 W Netzbezug ergeben 600 W Hausleistung. Speichern und im Karteneditor unter Messwerte → Hausleistung ohne Speicherladung auswählen. Speichern & synchronisieren. Unter Diagnose später die Zahl der SQLite-Stunden prüfen.',
 'Use an existing home power sensor excluding battery charging if available. Daily kWh belong in Home consumption today.|Settings → Devices & services → Helpers → Create helper → Template → Sensor. Home power, Power, W, Measurement.|The template sums W and kW in watts. Import is positive and export negative. With two positive meters first subtract export from import.|Without storage add PV AC and net grid power. Remove sensor.hybrid_ac_power from the list. For independent AC storage add its AC power with positive discharge and negative charging.|The template shows a separate PV inverter plus a hybrid. Net hybrid AC already includes its own PV and battery. For a hybrid alone remove sensor.pv_ac_power. Avoid counting its DC strings or battery twice.|Check 800 W PV plus −300 W hybrid AC plus 100 W import gives 600 W home load. Save and select under Meters → Home load excluding battery charging. Save & sync. Check SQLite hours in Diagnostics.'],40).replace('</details>','<pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(`{% set ids = ['sensor.pv_ac_power','sensor.hybrid_ac_power','sensor.grid_power'] %}
{% set ns = namespace(w=0, valid=true) %}
{% for id in ids %}
  {% set v = states(id) | float(none) %}
  {% set u = state_attr(id,'unit_of_measurement') | lower %}
  {% if v is none or u not in ['w','kw'] %}
    {% set ns.valid = false %}
  {% else %}
    {% set ns.w = ns.w + v * (1000 if u == 'kw' else 1) %}
  {% endif %}
{% endfor %}
{{ ([0,ns.w] | max | round(1)) if ns.valid and ns.w >= -50 else none }}`)+'</pre></details>')
 +topic(['mdi:check-circle-outline','Schnellcheck nach der Einrichtung','Quick checks after setup',
 'Öffne Diagnose → Inbetriebnahmeassistent. Grün bedeutet plausibel, Blau offen, Gelb prüfen und Rot einen konkreten Eingabefehler. Die Prüfung verändert keine Einstellungen. Vergleiche bei stabiler Last. Die Bilanz toleriert mindestens 150 W oder 10 % der größten angezeigten Leistung von PV, Haus und Netz. Ein berechneter Hauswert ist keine unabhängige Gegenprobe.|Vergleiche gleichzeitige Werte unter Diagnose. Prüfe bei fehlender Sonne und ruhendem Speicher, ob Hausleistung und Netzbezug ungefähr gleich sind. Bei einem zweiten Verbraucher sollten beide Werte steigen.|Bei 2 kW PV, 700 W Hausleistung und ruhendem Speicher erwartest du rund 1,3 kW Einspeisung. Erscheint stattdessen Bezug, prüfe die Netzrichtung. Bei zwei Sensoren muss die inaktive Richtung 0 W anzeigen.|Lädt der Speicher bei 2 kW PV und 700 W Hausleistung mit 1 kW auf der AC-Seite, bleiben etwa 300 W Einspeisung. Steigt die angezeigte Hausleistung um die Ladeleistung, prüfe den Haus-Helfer und den Hybrid-Saldo auf Doppelzählung.|Vergleiche die Tageszähler nach einem vollständigen Tag. 500 W über zwei Stunden sind 1 kWh. Bei fehlenden Werten zuerst Zeitstempel und Einheiten prüfen. Unterschiedliche Aktualisierungszeiten und Umwandlungsverluste können kleine Abweichungen erklären.',
 'Open Diagnostics → Setup assistant. Green means plausible, blue pending, amber review and red invalid input. No settings are changed. Compare under steady load. Tolerance is the larger of 150 W and 10% of the largest PV, household or absolute grid reading. Calculated home load cannot independently validate the balance.|Compare simultaneous readings in Diagnostics. With no sunlight and an idle battery, home load should roughly match grid import. Switching on another load should increase both.|With 2 kW PV, 700 W home load and idle storage, expect about 1.3 kW export. If import appears, check grid polarity. With separate sensors the idle direction must read 0 W.|At the same PV and load, charging at 1 kW on the AC side leaves about 300 W export. If home load rises by the charging power, check the home helper and hybrid balance for double counting.|Check daily counters after one full day. 500 W for two hours equals 1 kWh. For missing values check timestamps and units first. Update timing and conversion losses can explain small differences.'],56)
 +topic(['mdi:home-lightning-bolt','Hausverbrauch heute · kWh','Home consumption today · kWh',
 'Hast du bereits einen funktionierenden Tageswert wie sensor.hausverbrauch_heute, behalte ihn. Sonst verwende einen fortlaufenden Hausenergiezähler oder erstelle ihn im nächsten Schritt. Ein Netzbezugszähler allein lässt den Eigenverbrauch aus.|Helfer erstellen → Integral (Riemann-Summe). Quelle z. B. sensor.hausleistung_aktuell in W. Name „Hausenergie gesamt“, Präfix k, Zeit h, Methode links für stufenförmige Messwerte. Bei kW das Präfix weglassen. Ergebnis in kWh prüfen.|Helfer erstellen → Verbrauchszähler. Quelle „Hausenergie gesamt“, Name „Hausverbrauch heute“, Zyklus täglich, Versatz 0. Bei fortlaufenden absoluten Zählerständen Differenzwerte und regelmäßiges Zurücksetzen der Quelle ausschalten.|Im Editor unter Messwerte → Hausverbrauch heute auswählen. Bei 500 W über zwei Stunden sollte der Zähler um etwa 1 kWh steigen. Der erste angefangene Tag bleibt unvollständig.',
 'Keep an existing daily value such as sensor.hausverbrauch_heute. Otherwise use a cumulative home energy counter or create one below. Grid import alone misses self-consumed energy.|Create helper → Integral. Use home power in W, e.g. sensor.hausleistung_aktuell. Name it Home energy total. Choose prefix k, time h and left rule for step-like readings. For kW omit the prefix. Check for kWh.|Create helper → Utility meter. Choose Home energy total, name it Home consumption today, daily cycle and zero offset. Disable delta values and periodic source resets for a continuous absolute counter.|Select under Meters → Home consumption today. Two hours at 500 W should add about 1 kWh. The first partial day is incomplete.'],51)
 +topic(['mdi:transmission-tower-import','Netzbezug heute · kWh','Electricity meter · daily grid import',
 'Wähle am Zweirichtungszähler den fortlaufenden Bezug in kWh, häufig 1.8.0. Prüfe die Richtung bei laufendem Verbraucher ohne PV und Batterieentladung.|Verbrauchszähler → Quelle Bezug gesamt → täglich, Versatz 0. Name „Netzbezug heute“. Bei durchlaufendem Zähler Differenzwerte, Nettoverbrauch und regelmäßige Rücksetzung der Quelle auslassen.|Messwerte → Netzbezug heute. Beispiel sensor.grid_import_today. Dies ist nur der vom Netz gelieferte Anteil.',
 'Find cumulative imported kWh on the bidirectional meter, often 1.8.0. Check the direction with a load running and no PV or battery discharge.|Utility meter → Total import → daily, zero offset. Name it Grid import today. For a continuous total leave delta values, net consumption and periodic source resets off.|Meters → Grid import today. Example sensor.grid_import_today. This covers only the energy taken from the grid.'],52)
 +topic(['mdi:transmission-tower-export','Einspeisung heute · kWh','Electricity meter · daily grid export',
 'Verwende den fortlaufenden Einspeisezähler in kWh, häufig 2.8.0. Prüfe, dass er bei Einspeisung steigt.|Verbrauchszähler → Quelle Einspeisung gesamt → täglich, Versatz 0. Für einen durchlaufenden Zähler gelten dieselben Optionen wie beim Bezug.|Unter Messwerte → Einspeisung heute zuordnen. Beispiel sensor.grid_export_today. Hier zählt nur die ins Netz abgegebene Energie. Selbst genutzter Solarstrom gehört zum PV-Ertrag und fehlt in diesem Zähler.',
 'Use the cumulative grid export reading in kWh, often 2.8.0. Verify that it increases while exporting.|Utility meter → Total export → daily, zero offset. For continuous totals use the same options as for import.|Select Meters → Grid export today. Example sensor.grid_export_today. This meter counts only exported energy. Self-consumed solar energy contributes to PV yield but is absent here.'],53)
 +topic(['mdi:solar-power','PV-Erzeugung heute · kWh','PV generation today · kWh',
 'Ein vorhandener Tagesertrag wie sensor.pv_erzeugung_tag genügt. Prüfe, welche Wechselrichter er abdeckt.|Falls nur der fortlaufende PV-Ertrag vorliegt, wähle Verbrauchszähler → PV-Ertrag gesamt → täglich. Hast du nur W, verwende zuvor den Integral-Helfer wie bei Hausverbrauch heute. Bei Produktionsende muss die Leistung auf 0 fallen, damit kein alter positiver Wert weitergezählt wird.|Unter PV-Erzeugungsquellen den Tageswert der jeweiligen Quelle zuordnen. Bei DC-Umrechnung einen DC-Tageswert verwenden. Ein gemeinsamer AC-Tageszähler unter Messwerte ersetzt die Einzelwerte. Batterieentladung gehört nicht zum Ertrag.',
 'Use existing daily PV energy such as sensor.pv_erzeugung_tag. Check which inverters it covers.|For cumulative generation choose Utility meter → Total PV yield → daily. For W only, first create an integral as in Home consumption today. Make sure power returns to zero when generation stops to avoid accumulating a stale positive value.|Select daily yield on the corresponding PV source. Use DC energy for a converted DC source. A site-wide AC daily meter under Meters overrides individual counters. Exclude battery discharge.'],54)
 +topic(['mdi:swap-horizontal','Nur Netzleistung vorhanden? Bezug und Einspeisung trennen','Signed grid power only? Split import and export',
 'Für die Live-Bilanz reicht der vorzeichenbehaftete Sensor. Fehlen Energiezähler, erstelle für die Tageswerte zwei Template-Sensoren mit Geräteklasse Leistung, Einheit W und Zustandsklasse Messwert.|Die Beispiele unten erwarten W und positiven Bezug. Erste Vorlage für Bezug, zweite für Einspeisung. Bei umgekehrtem Vorzeichen beide Vorlagen tauschen. Ersetze die Beispiel-ID in beiden Vorlagen.|Je Richtung einen eigenen Integral-Helfer und anschließend einen täglichen Verbrauchszähler wie oben anlegen. Echte Energiezähler des Stromzählers sind vorzuziehen.',
 'In Meters → Grid connection, select one signed sensor or separate power meters. Default polarity is positive import and negative export for signed meters. Enable positive export for reversed polarity. For separate meters tick only negative directions. The idle direction must report zero. Check the preview. Inactive assignments are retained. Diagnostics → Grid connection · 24 h shows each direction. Half an hour at +1 kW and half at −1 kW gives 0.5 kWh each way and zero net. If energy counters are missing, create two template sensors with device class Power, unit W and state class Measurement.|The templates below expect W and positive import. Use the first for import and the second for export. Swap them for negative import. Replace the example ID in both.|Create a separate integral and then a daily utility meter for each direction as above. Prefer native energy counters when available.'],55).replace('</details>',[1,-1].map(sign=>'<b>'+text(sign===1?'Bezug':'Einspeisung',sign===1?'Import':'Export')+'</b><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc("{% set w = states('sensor.grid_power') | float(none) %}\n{{ [0, "+sign+" * w] | max if w is not none else none }}")+'</pre>').join('')+'</details>')+
 '<p>'+text('Nach der Zuordnung „Speichern & synchronisieren“ wählen. Unter Diagnose → Sensoren Einheiten und Vorzeichen prüfen.','After assignment use Save & sync. Check units and signs under Diagnostics → Sensors.')+'</p></section>';
 const legend='<h4>'+text('PV-Fenster · Farben und Auswahl','PV window · Colours and selection')+'</h4>'+[
 ['#54dfb4','Grün · Die PV liefert mehr als das Haus braucht. Der grüne Rahmen markiert den höchsten Überschuss über die gewählte Dauer.','Green · PV exceeds home demand. The green outline marks the highest surplus over the chosen duration.'],
 ['#463946','Rosa · Der Hausbedarf ist mindestens so hoch wie die PV-Erzeugung. Bei Gleichstand ist der Restbedarf null.','Pink · PV is below or equal to home demand. At break-even the deficit is zero.'],
 ['#463946;border:2px solid #ffd064','Gelber Rahmen · Kein durchgehender Überschuss. Hier ist die Summe der stündlichen Fehlbeträge am kleinsten.','Gold outline · No sustained surplus. This interval has the smallest sum of hourly deficits.'],
 ['#334154','Grau · Die Stunde ist vorbei. Als Start zählt nur eine volle kommende Stunde.','Grey · The hour has passed. An hour already in progress cannot be selected as a full hour.'],
 ['#273344','Dunkelblau · Für diese Stunde fehlen Prognosedaten. Sie wird beim Vergleich ausgelassen.','Dark blue · Forecast data is missing for this hour. Windows with this gap are excluded.']
 ].map(([style,de,en])=>'<div class="key-row"><i aria-hidden="true" style="background:'+style+'"></i>'+esc(text(de,en))+'</div>').join('')+
 '<p>'+text('Beispiel für 2 h ab 12 Uhr. Von 12 bis 13 Uhr fehlen 0,30 kWh. Von 13 bis 14 Uhr bleiben 0,10 kWh übrig. Angezeigt werden 0,30 kWh Restbedarf. Der spätere Überschuss gleicht den früheren Bedarf ohne Speicher nicht aus. Der Verbrauch eines zusätzlichen Geräts ist noch nicht eingerechnet.','Example for 2 h starting at noon. A 0.30 kWh deficit in the first hour followed by a 0.10 kWh surplus still gives a 0.30 kWh deficit. The later surplus cannot cover the earlier shortfall without storage. Extra appliance demand is excluded.')+'</p>';
 const page=([icon,de,gb,short,shortEn,d,e,note,noteEn],i)=>{
  const label=text(de,gb);
  const link=i===4?'<button type="button" data-guide-jump="setup-0">'+text('Zur Einrichtung','Go to setup')+' ↑</button>':
    '<button type="button" data-guide-page="'+i+'">'+text('Reiter öffnen','Open tab')+' · '+esc(label)+' →</button>';
  return '<details data-detail="tab-'+i+'"><summary><ha-icon icon="'+icon+'"></ha-icon><span>'+esc(label)+'<small>'+esc(text(short,shortEn))+'</small></span></summary>'+list(text(d,e))+(i===0?legend:'')+'<aside>'+esc(text(note,noteEn))+'</aside>'+link+'</details>';
 };
 return '<section class="guide"><header><small>PV OPTIMIERER</small><h2>'+text('Hilfe zur PV-Prognose','PV forecast guide')+'</h2><div class="guide-links">'+
  ['setup-0','setup-50','setup-472','tab-0','setup-7'].map((k,j)=>'<button type="button" data-guide-jump="'+k+'">'+(en?['First steps','Sensors & helpers','Template examples','Dashboard','How learning works']:['Erste Schritte','Sensoren & Helfer','Template-Beispiele','Dashboard','So funktioniert das Lernen'])[j]+' ↓</button>').join('')+
  '</div></header><section class="helpbox setup"><h3><ha-icon icon="mdi:cog-outline"></ha-icon>'+text('Prognose einrichten','Set up forecasts')+'</h3><p>'+text('Als Administrator oben „Anlage bearbeiten“ oder beim ersten Start „Einrichtung starten“ wählen. „Speichern & synchronisieren“ übernimmt das zentrale Profil direkt. Die Kartensprache bleibt im Home-Assistant-Karteneditor einstellbar.','As administrator select Edit PV system or Start setup. Save & sync applies the central profile directly. Card language remains in the Home Assistant card editor.')+'</p>'+
  chapters.map(topic).join('')+topic(['mdi:battery-sync','Netzladung und Live-Daten','Grid charging and live data',
'Die Diagnose zeigt mögliche BMS-Läufe bei hohem Netzbezug, geringer PV-Leistung, Ladung und steigendem SOC. Erforderlich sind Netz-, PV-, Speicherleistung und SOC. Das gilt auch für AC-Speicher. Geplante Netzladungen können ähnlich aussehen. Pausen bis 45 Minuten gehören zum selben Lauf. Betroffene Stunden werden beim Lernen ausgelassen. Die Messwerte bleiben erhalten.|Bei kurzen Aussetzern bleibt der letzte gültige Wert bis zu zehn Sekunden sichtbar. Die Diagnose zeigt längere Ausfälle. Der Wetterabruf wartet bei belegter Datenbank. Als Admin kannst du ihn unter Diagnose erneut starten. HTTP-429-Pausen bleiben aktiv.',
'Diagnostics shows possible BMS cycles when high grid import coincides with low PV, charging and rising SOC. Requires grid, PV, battery power and SOC, including for AC batteries. Scheduled charging can look similar. Pauses up to 45 minutes belong to one cycle. Affected hours are skipped for learning. Measurements are preserved.|The last valid reading stays visible for up to ten seconds during outages. Weather updates wait for background jobs. Admins can request a refresh in Diagnostics. HTTP 429 pauses still apply.'],66)+topic(['mdi:history','Historie, Wetter und Schnee','History, weather and snow',
'Der Haken für dieselbe Dachfläche ist in beiden Ansichten synchron. Der Wechselrichter hat einen eigenen Aktiv-Status. Ein Hybridgerät kann ohne aktive Dachfläche arbeiten. Für einen unabhängigen AC-Speicher WR leer lassen, Hybrid-Saldo abwählen und den Haus-Helper prüfen.|Unter Revisionen verwalten vergleichst du zwei gespeicherte Stände. Löschen entfernt nur den Wiederherstellungspunkt. Der technische Stand bleibt für alte Kurven erhalten. Diagnose → SQLite → Historie zeigt alle kompatiblen Tagesvergleiche und nach Klick die Stunden. Graue Lücken sind fehlende Werte. Keine Rückrechnung fehlender Stunden.|Unter Prognose & Lernen die GTI-Wolkenkorrektur einschalten. Unter Wetterkorrektur & Schnee Grenzen und Zeitraum wählen. Bei Schnee am Boden und zehn Minuten auffällig niedriger positiver PV kann eine vorsichtige Schätzung greifen. Kein sicherer Modulnachweis. Unter Dachflächen den Verlust für 1–168 h sofort setzen, −1 hebt ihn auf. Die alten Vorhersagen bleiben unverändert.|Unter Tabellen zeigt soc gemessene Prozentwerte. outlook enthält stündliche 48-h-Stände ab Upgrade. Zeit anklicken für JSON. Der Hintergrund verwendet direkte SQLite-Hausmesswerte. Lücken können den Verlauf verkürzen.',
'The same array has one shared active flag in both views. The inverter has its own active flag. A hybrid can operate without active arrays. For standalone AC storage leave inverter empty, clear hybrid inclusion and check the home helper.|Manage revisions compares two saved profiles. Removing a restore point retains technical history. Diagnostics → SQLite → History shows eligible comparisons. Select a day for hourly curves. Missing data stays missing.|Enable GTI cloud adjustment under Forecast. Weather & snow sets limits and lookback. Ground snow and ten minutes of low positive output may trigger a conservative estimate. Module cover is uncertain. Under Arrays set an immediate loss for 1–168 hours or −1 to cancel.|Tables → soc stores percentages. Select an outlook timestamp to download an hourly 48 h snapshot. Background estimates use direct SQLite home measurements and may be incomplete.'],61)+topic(['mdi:database-search','SQLite · Live-Browser & Sicherung','SQLite · Live browser & backup',
  'Unter Diagnose zeigt Aufzeichnung die erfassten Minuten. Eine gültige Stunde braucht mindestens 45 Messminuten. Ein unveränderter Wert kann mehrfach erfasst werden.|Als Administrator unter Tabellen zwischen power (Leistung in kW), state (gespeicherte Daten als Baum) und growth (Dateigröße) wechseln. Eigene Zeitbereiche in UTC eingeben. Live aktualisiert die Ansicht. CSV und JSON exportieren die sichtbare Seite.|Die Datenanalyse schätzt Energie aus vorhandenen Minuten. Lücken und konstante Werte prüfen. Unter Wartung die Integrität prüfen und die vollständige SQLite-Kopie privat sichern. Teilauszüge ersetzen keine Komplettsicherung.',
  'Recording shows captured minutes. A valid hour requires at least 45 minutes. Unchanged values can be sampled repeatedly.|As an administrator, open Tables to inspect power (kW), state (stored data tree) and growth (file size). Enter custom ranges in UTC. Live refreshes the view. CSV and JSON export the current page.|Analysis estimates energy from recorded minutes. Check gaps and constant values. Use Maintenance to check integrity and keep a private full SQLite snapshot. Partial exports cannot replace a full backup.'],60)+topic(['mdi:weather-night','PV-Erzeugungsquellen · PV-Ruhemodus einrichten','PV generation sources · Set up PV idle mode',
 'Karte bearbeiten → PV-Erzeugungsquellen. Verwende pro Messgruppe einen Namen und reine PV-Leistung. Wähle einen Summenzähler oder die Einzelgeräte. Markiere für das Lernen nur vollständig erfasste Wechselrichter. Deaktiviere die Summenoption für reine Vergleichsmessungen.|Beispiel mit zwei Quellen. Einen reinen PV-Wechselrichter als AC-Quelle wählen. Pausiert die DTU bei 0 W, aktiviere den PV-Ruhemodus. Meldet sie stattdessen unavailable, aktiviere zusätzlich „Nachts nicht verfügbar als 0 W werten“. Bei Sonnenhöhe ≤ 0° gilt das für Live-Anzeige und Minutenaufzeichnung. Historische Nullwerte sind danach nicht unterscheidbar. Externe HA-Templates bleiben unverändert. DC1 und DC2 als zweite Quelle mit Messseite DC wählen. „DC in AC-Äquivalent umrechnen“ aktivieren. Bei 3 % werden aus 1.000 W DC geschätzte 970 W AC. Das ist keine Messung der tatsächlichen AC-Abgabe bei direkter Batterieladung. Keine zweite Verlustkorrektur am AC-Sensor vornehmen. Wenn ihr Ertrag im Hybrid-AC enthalten ist, den entsprechenden Haken setzen. Das verhindert erneutes Addieren in der Hausbilanz. Tageszähler je Quelle auf derselben Messseite wählen oder einen gemeinsamen Tageszähler unter Messwerte eintragen.|Netz, Haus, Batterieleistung und Hybrid-AC mit Speicheranteil auslassen. Speichern & synchronisieren wählen.|Unter Diagnose → Sensorzeiten erscheint Ruhemodus bei 0 W und Sonnenhöhe bis 2° oder Globalstrahlung bis 15 W/m². Bei fehlender Entität, unknown, unavailable am Tag oder veralteter positiver Leistung bleibt die Warnung aktiv. Eine unterbrochene Verbindung bei unveränderten 0 W ist nachts nicht erkennbar.|Fehlen reine PV-Messwerte, wähle Hybrid AC · Batteriekorrektur. Ein vorzeichenbehafteter AC-Saldo je Wechselrichter (Plus Abgabe, Minus Aufnahme), genau ein aktiver Wechselrichter und seine Speicher mit Leistung, Kopplung und AC-Saldo-Zuordnung sind nötig. Den AC-Saldo auch unter Messwerte setzen. Ein DC-Akku wird am DC-Messpunkt mit dem Wechselrichterverlust in beiden Richtungen umgerechnet, ein AC-Akku direkt verrechnet. Tagesertrag nur aus einer reinen PV-Quelle. Aktuelle, zeitgleiche Werte erforderlich (180 s Alter, 60 s Versatz). Kleine Restwerte bei aktivem Akku werden toleriert (50–150 W). Schätzungen werden separat pro Minute in SQLite erfasst (pv_estimate.*). Alte Rohwerte bleiben bestehen. Diagnose meldet mögliche Batterieanteile in reinen PV-Quellen bei Dunkelheit. Die Übersicht trennt Speicherleistung und SoC.',
 'Edit card → PV generation sources. Name each group and select PV-only power. Use a total or individual meters. Link fully covered inverters for learning. Exclude comparison meters from the total.|Example with two sources. Use AC for a PV-only inverter. Enable idle mode if reporting stops at zero. For sleeping devices reporting unavailable, also enable Treat unavailable as 0 W at night. At solar elevation ≤ 0°, this affects live readings and minute history. Historical zeros are indistinguishable. External HA templates remain unchanged. Group DC1 and DC2, select DC and enable “Convert DC to AC equivalent”. At 3%, 1,000 W DC becomes an estimated 970 W AC. This does not measure AC output during direct battery charging. Leave AC meters unadjusted. If their output is included in net hybrid AC, tick that option to avoid counting it twice in home load. Select daily counters on the same side or override them with a site counter under Meters.|Leave grid, home, battery and hybrid AC meters unchecked. Select Save & sync.|Diagnostics → Sensor timing shows Idle for 0 W at solar elevation up to 2° or GHI up to 15 W/m². Missing entities, unknown, daytime unavailability and stale positive readings still trigger warnings. A connection loss at a steady zero cannot be detected during idle time.|If PV-only measurements are unavailable, select Hybrid AC · battery correction. One signed AC meter per inverter (positive output, negative input), one active linked inverter and its batteries with power, coupling and included-in-AC settings are required. Assign net AC under Meters too. DC battery flow is converted in both directions using inverter loss; AC battery flow is used directly. Daily yield must measure PV only. Recent, synchronized values required (180 s age, 60 s skew). Small residuals during storage activity are tolerated (50–150 W). Estimates are stored separately per minute in SQLite (pv_estimate.*), preserving old raw values. Diagnostics flag possible battery energy in PV-only readings at night. Overview separates battery power and SOC.'],42)+topic(['mdi:battery','48 Stunden & Verbrauch','48 hours & demand','SQLite sammelt jede Minute Leistungswerte. 45 Minuten reichen für ein Stundenmittel. Ergänzend dienen Recorder, AC-Bilanz und Differenzen des Tageszählers. n zeigt vergleichbare Stunden früherer Tage. Unter drei Werten ist die Schätzung vorläufig.|Auf breiten Karten steht die Kurve links, Speicher & Netz rechts. Auf schmalen Karten stehen sie untereinander. Öffne Stundenbilanz und scrolle in der Tabelle. Die blaue Linie zeigt den Ladezustand, die goldene Linie das gewichtete SOC-Minimum. Netzbezug und Einspeisung stehen getrennt in der Stundenbilanz. Lücken stoppen die Simulation. Keine Gerätesteuerung.','SQLite samples power every minute. Hourly averages require 45 samples. Recorder, AC balance and daily meter differences fill gaps. n counts historical hours. Estimates below three samples are preliminary.|On wide cards the plot sits on the left and Storage & grid on the right. Narrow cards stack both panels. Expand Hourly balance and scroll within the table. Blue shows SOC, gold the weighted floor. Import and export are separate. Missing values stop simulation. No device control.'],41)+'</section>'+helperGuide+templateLibrary472(en)+'<section class="helpbox manual"><h3><ha-icon icon="mdi:tab"></ha-icon>'+text('Dashboard verwenden','Use the dashboard')+'</h3><p>'+text('Wähle einen Reiter, um seine Werte, Einstellungen und Beispiele zu sehen.','Choose a tab to explore its readings, settings and examples.')+'</p>'+
  tabs.map(page).join('')+'</section><section class="helpbox"><h3><ha-icon icon="mdi:chart-bell-curve"></ha-icon>'+text('So funktioniert das Lernen','How learning works')+'</h3>'+learnTopics.map((topicData,i)=>topic(topicData,i+7)).join('')+'</section></section>';
}

function timing(c,states,now,d={},en=false){
 const t=(a,b)=>en?b:a;
 const protectedIds=list([c.ac,c.house,c.grid,c.import,c.export,...c.batteries.flatMap(b=>[b.power,b.charge,b.discharge])]);
 const pv=list([...c.pv,...c.extras.map(i=>i.sensor),...[...(c.planes||[]),...(c.inverters||[])].filter(p=>c.quiet_pv?.includes(p.sensor)).map(p=>p.sensor)]);
 const sky=d.sky,dim=sky&&Math.abs(now/1000-sky.at)<120&&['night','low'].includes(sky.mode);
 const rows=list([...pv,...protectedIds]).map(id=>{
  const s=states[id],v=reading(s,'p');
  const times=[Date.parse(s?.last_reported),Date.parse(s?.last_updated),d.reported?.[id]*1000].filter(ok);
  const ts=times.length?Math.max(...times):null,age=ts===null?null:Math.max(0,Math.floor((now-ts)/1000));
  const quiet=c.quiet_pv?.includes(id)&&pv.includes(id)&&!protectedIds.includes(id);
  const idle=!!s?.pvNightZero||quiet&&dim&&v===0;
  const name=String(s?.attributes?.friendly_name||id);
  let issue=!s||['unknown','unavailable'].includes(s.state)?t('nicht verfügbar','unavailable'):v===null?t('W/kW prüfen','check W/kW'):!ok(age)?t('Zeitstempel fehlt','timestamp missing'):'';
  return {id,name,ts,age,idle,issue:s?.pvNightZero?"":issue,v,inferred:s?.pvNightZero};
 });
 const active=rows.filter(r=>!r.idle&&ok(r.ts)),times=active.map(r=>r.ts);
 const lag=times.length?(Math.max(...times)-Math.min(...times))/1000:null;
 for(const r of active){
  const delta=Math.floor((Math.max(...times)-r.ts)/1000);
  if(!r.issue&&(now-r.ts>180000||Math.max(...times)-r.ts>60000))r.issue=t('Alter ','age ')+r.age+' s · Δ '+delta+' s';
 }
 return {rows,age:times.length?(now-Math.min(...times))/1000:null,lag,alerts:rows.filter(r=>r.issue).map(r=>r.name+' · '+r.issue)};
}
function overview43(m,d){
 const t=(a,b)=>m.en?b:a;
 const result=timing(m.c,m.states||{},m.now,d,m.en);
 const sky=d.sky||{},groups=['0–10','11–35','36–60','61–90','91–100'];
 const cutoff=days(m.now)[0][0];
 const covered=new Set([...m.hist.values()].filter(r=>ok(r.house)&&r.t<cutoff&&r.t>=cutoff-42*DAY).map(r=>r.h)).size;
 return '<article><b>'+t('Sensorzeiten','Sensor timing')+' · '+t('Sonnenhöhe','Sun elevation')+' '+fmt(sky.el,1)+'° · GHI '+fmt(sky.ghi,0)+' W/m²</b>'+
 result.rows.map(r=>'<small class="'+(r.issue?'warn':'')+'">'+esc(r.name)+' · '+esc(r.id)+' · '+(m.held?.has(r.id)?t('Aktualisierung','Updating'):r.inferred?t('Ruhemodus · nicht verfügbar → 0 W angenommen','Idle · unavailable → assumed 0 W'):r.idle?t('Ruhemodus · 0 W','Idle · 0 W'):esc(r.issue||'OK'))+' · '+stamp(r.ts/1000,m.en)+'</small>').join('')+
 '<b>'+t('Verbrauchsprofil','Load profile')+' · '+covered+'/24 h</b><progress style="width:100%" value="'+covered+'" max="24"></progress>'+
 '<b>'+t('Wetterkorrektur nach Bewölkung','Cloud cover correction')+' · '+(m.c.cloud_adjust&&m.c.mode==='roof'?t('aktiv','on'):t('aus','off'))+'</b>'+
 grid((d.bands||[]).map((b,j)=>[groups[j]+' %',b.days+' d · ×'+fmt(b.factor,3)]))+
 '<small>'+t('GTI · Mindesttage im Editor. Angezeigt wird der gelernte Faktor.','GTI · minimum days in editor. Values show learned factors.')+'</small></article>';
}
async function efficiencies(hass,c,now){
 const ids=list(c.batteries.flatMap(b=>b.ein&&b.eout&&b.soc?[b.ein,b.eout,b.soc]:[]));
 if(!ids.length)return {};
 const stats=await hass.callWS({type:'recorder/statistics_during_period',statistic_ids:ids,period:'hour',types:['sum','mean'],units:{energy:'kWh'},start_time:new Date(now-14*DAY).toISOString(),end_time:new Date(Math.floor(now/H)*H).toISOString()});
 return cycleStats(c,stats);
}
function cycleStats(c,stats){
 const result={};
 const series=(key,col)=>new Map((stats[key]||[]).filter(r=>ok(r[col])).map(r=>[typeof r.start==='string'?Date.parse(r.start):r.start,r[col]]));
 for(const b of c.batteries){
  if(!b.ein||!b.eout||!b.soc||b.ein===b.eout)continue;
  const input=series(b.ein,'sum'),out=series(b.eout,'sum'),soc=series(b.soc,'mean');
  const times=[...soc.keys()].filter(t=>input.has(t)&&out.has(t)).sort((a,b)=>a-b);
  const end=times.at(-1),first=times.find(t=>end-t>=DAY&&Math.abs(soc.get(t)-soc.get(end))<=2);
  if(!ok(first))continue;
  const charge=input.get(end)-input.get(first),discharge=out.get(end)-out.get(first);
  if(charge>=b.net*.5&&discharge>0)result[b.id]={charge,discharge,loss:charge-discharge,eff:100*discharge/charge,hours:(end-first)/H};
 }
 return result;
}
function balanceReview(c,m){
 const {age,lag}=timing(c,m.states||{},m.now,m.diagnostics);
 const en=m.en,v=m.v,t=(de,gb)=>en?gb:de;
 const hist=[...m.hist.values()].filter(r=>ok(r.residual)).sort((a,b)=>a.t-b.t).slice(-24);
 const warnings=[];
 if(age>180||lag>60)warnings.push(t('Zeitversatz oder alte Messwerte. Bilanz vorläufig.','Stale or asynchronous readings. Balance provisional.'));
 if(!ok(age))warnings.push(t('Zeitstempel unvollständig','Timestamps incomplete'));
 if(ok(v.residual)&&Math.abs(v.residual)>.25){
   warnings.push(t('Abweichung über 250 W. Summenzähler und doppelte Speicherbeiträge prüfen.','Deviation above 250 W. Check overlapping totals and battery contributions.'));
   for(const [name,x] of [['AC',v.batteryAC],['Grid',diff(v.imp,v.exp)]]){
    if(ok(x)&&Math.abs(v.residual-2*x)<.12)warnings.push(name+t(' · Vorzeichen prüfen',' · check sign'));
   }
 }
 const hybrid=sum(v.stores.filter((_,i)=>c.batteries[i].included).map(s=>s.ac));
 if(!c.vordach_aktiv&&!c.hybridOnly&&ok(hybrid)&&ok(v.batteryAC)&&Math.abs(hybrid)>.15&&v.batteryAC*hybrid<0)warnings.push(t('Batterie und Hybrid-AC haben entgegengesetzte Vorzeichen','Battery and hybrid AC signs disagree'));
 if(!c.house)warnings.push(t('Für Δ AC wird ein unabhängiger Hauszähler benötigt.','An independent load meter is required for Δ AC.'));
 return '<details data-detail="balance3"><summary>'+t('Bilanzqualität & Speicherverluste','Balance quality & storage losses')+'</summary>'+grid([['Δ t',fmt(lag,0)+' s'],[t('Alter','Age'),fmt(age,0)+' s'],['MAE Δ AC',fmt(avg(hist.map(r=>Math.abs(r.residual))),3)+' kW']])+warnings.map(x=>'<p class="warn">'+x+'</p>').join('')+
 c.batteries.map(b=>{const r=m.eff?.[b.id];return '<article>'+esc(b.name)+' · '+(r?'η ≈ '+fmt(r.eff,1)+' % · '+fmt(r.loss,2)+' kWh '+t('Verlust','loss')+' / '+fmt(r.hours,0)+' h'+(r.eff>100?' ⚠':''):t('Passende Energiezähler und vergleichbarer SOC fehlen','No matching energy counters or SOC'))+'</article>'}).join('')+
 '<h4>Δ AC · kW</h4>'+metersBar(hist.map(r=>[datum(r.t)+' '+clock(r.t),r.residual,fmt(r.residual,3)]))+'</details>';
}
function archiveView(d,en,hist=new Map()){
 const a=d.archive||{},t=(de,gb)=>en?gb:de;
 const rows=(a.rows||[]).slice().reverse();
 const windows=rows.flatMap(([day])=>{
   const peak=a.peaks?.[day];if(!peak)return [];
   const [start,n]=peak;
   const values=Array.from({length:n},(_,i)=>hist.get(start*1000+i*H));
   const net=sum(values.map(v=>diff(v?.pv,v?.house)));
   return [[day,clock(start*1000)+' – '+clock(start*1000+n*H),fmt(net,2)]];
 });
 const table=(headers,data)=>'<div style="overflow:auto"><table style="width:100%;text-align:right;white-space:nowrap"><thead><tr>'+headers.map(x=>'<th style="padding:7px">'+x+'</th>').join('')+'</tr></thead><tbody>'+data.map(row=>'<tr>'+row.map(v=>'<td style="padding:7px;border-top:1px solid #334456">'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
 return '<article><b>'+t('Prognosearchiv','Forecast archive')+' · GTI · '+(a.count||0)+'</b><small>'+t('Ab 18 Uhr · Vorabend gegen gemessenen Tagesertrag in kWh. * Anlagenwechsel oder unklare Zuordnung. Alle passenden Stände zählen.','From 18:00 · previous evening vs measured daily yield in kWh. * Plant change or unknown mapping. All compatible versions count.')+'</small>'+
 (rows.length?table([t('Tag · Stand','Day · issued'),'v',t('Basis','Base'),t('Manuell','Manual'),t('Gelernt','Learned'),t('Ist','Actual'),'Δ kWh'],rows.map(([day,at,rev,b,m,l,x,valid])=>[day+' · '+clock(at),rev,fmt(b,2),fmt(m,2),fmt(l,2),fmt(x,2)+(ok(x)&&!valid?' *':''),valid?fmt(l-x,2):'–'])):t('Noch kein vollständiger Abendstand.','No complete evening forecast yet.'))+
 '<details data-detail="peak3"><summary>'+t('Stärkstes PV-Fenster · gemessener Saldo vor Speicher','Peak PV window · measured net before storage')+'</summary>'+table([t('Tag','Day'),t('Zeitraum','Time'),'kWh'],windows)+'</details>'+
 '<details data-detail="mae3"><summary>MAE · kWh</summary>'+table([t('Vorlauf (Tage)','Lead (days)'),'n',t('Basis','Base'),t('Manuell','Manual'),t('Gelernt','Learned')],Object.entries(a.errors||{}).map(([k,[n,...v]])=>[k,n,...v.map(x=>fmt(x,3))]))+'<h4>'+t('AC-Messpunkte · MAE am Folgetag','AC meters · next-day MAE')+'</h4>'+table(['ID','n','kWh'],Object.entries(a.branches||{}).map(([k,[n,x]])=>[k,n,fmt(x,3)]))+'</details></article>';
}
function compareView(m,d){
 const t=(de,gb)=>m.en?gb:de;
 const shade=Object.entries(d.shade||{}).map(([id,r])=>[([...m.c.inverters,...m.c.planes].find(p=>p.id===id)?.name||id),r.count,r.count+' · ×'+fmt(r.relative,2)]);
 return '<details data-detail="compare3"><summary>'+t('Wetterabrufe & lokale Einbrüche','Weather requests & local dips')+'</summary><b>'+t('HTTP je Geometrie','HTTP per geometry')+' · '+(d.staged||0)+' '+t('zwischengespeichert','staged')+'</b>'+metersBar(Object.entries(d.geometry_calls||{}).map(([k,v])=>[k,v,v]))+
 (d.comparison?'<p>'+esc(d.comparison.day)+' · GHI kWh/m² · Best Match '+fmt(d.comparison.base,2)+' / GFS '+fmt(d.comparison.gfs,2)+'</p>':'')+'<b>'+t('Lokale Einbrüche · Anzahl und letztes Verhältnis zur Gruppe','Local dips · count and latest relative output')+'</b>'+metersBar(shade)+'</details>';
}

function dbPlot(points,unit,en,step=0){
 if(!points.length)return '<p>'+(en?'No data':'Keine Daten')+'</p>';
 const ys=points.map(p=>p[1]),lo=Math.min(...ys),hi=Math.max(...ys);
 const start=points[0][0],end=points.at(-1)[0];
 let path='';
 points.forEach(([ts,v],i)=>{
  const x=6+788*(ts-start)/(end-start||1), y=126-114*(hi===lo?.5:(v-lo)/(hi-lo));
  path+=(i&&(!step||ts-points[i-1][0]<=step)?'L':'M')+x.toFixed(2)+' '+y.toFixed(2)+'l.1 0 ';
 });
 return '<small>'+fmt(lo,3)+' – '+fmt(hi,3)+' '+unit+'</small><svg style="width:100%;height:145px" viewBox="0 0 800 138" preserveAspectRatio="none"><path stroke="#8194ae55" d="M0 12H800 M0 69H800 M0 126H800"/><path stroke-linecap="round" vector-effect="non-scaling-stroke" stroke="#52dbbc" stroke-width="2.4" fill="none" d="'+path+'"/></svg><small>'+stamp(start,en)+' → '+stamp(end,en)+'</small>';
}
function dbFile(name,parts,type){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(parts,{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function climate450(m,d){
 const t=(a,b)=>m.en?b:a,x=d.climate||{},h=x.weather||{},s=x.stage||[],o=x.obs||{};
 const loss=Math.max(0,...Object.values(s[3]||{}));
 return '<article><b>'+t('Wetterkorrektur & Schnee','Weather & snow')+'</b>'+grid([
 [t('Bewölkung','Clouds'),fmt(h.cloud_cover,0)+' %'],[t('Schneehöhe Boden','Ground snow'),fmt(h.snow_depth==null?null:1000*h.snow_depth,1)+' mm'],
 [t('Schneefall','Snowfall'),fmt(h.snowfall,2)+' cm'],[t('Vor Wetterkorrektur','Before weather correction'),fmt(s[1],3)+' kW'],
 [t('Wolkenfaktor','Cloud factor'),'× '+fmt(s[2],3)],[t('Schneeverlust · max. Fläche','Snow loss · max. array'),loss+' %'],
 [t('Erkennung','Detection'),!m.c.snow_auto?t('Aus','Off'):o.low>=10?t('Verdacht','Possible'):o.winter?t('Unsicher','Uncertain'):'–'],
 [t('Anlagenstände','Plant records'),x.revisions||0]])+
 '<small>'+esc(x.migration||'')+' · '+t('Wettertraining ab ','Weather training from ')+(m.c.cloud_min||5)+' d · '+t('Tage je Gruppe und verwendete Revisionen','Days per band and included versions')+'</small>'+
 (d.bands||[]).map((b,j)=>'<small>'+['0–10','11–35','36–60','61–90','91–100'][j]+' % · '+b.days+' d · '+(b.revisions||[]).map(r=>'v'+r).join(', ')+'</small>').join('')+'</article>'
}
function archive450(card,m,slot,api){
 const t=(x,y)=>m.en?y:x;
 const sel=(k,options)=>'<select aria-label="'+k+'" data-h="'+k+'">'+options.map(([v,l])=>'<option value="'+esc(v)+'">'+esc(l)+'</option>').join('')+'</select>';
 slot.innerHTML='<h3>'+t('Verlauf aller Anlagenstände','History across plant versions')+'</h3><div class="dbbar">'+
 sel('rev',[['',t('Alle Revisionen','All versions')],['same',t('Wie aktuelle PV','Same PV setup')]])+
 sel('lead',Array.from({length:14},(_,i)=>[i+1,'+'+(i+1)+' d']))+
 sel('span',[['',t('Gesamt','All')],...[7,14,30,90,365].map(v=>[v,v+' d'])])+
 '<input type="date" data-h="from" aria-label="Start"><input type="date" data-h="to" aria-label="End">'+
 sel('quality',[['',t('Alle Tage','All days')],['ok',t('Bewertbar','Eligible')],['other',t('Offen / abweichend','Pending / changed')]])+
 sel('stage',[[5,t('Endwert','Final')],[3,t('Basis','Base')],[4,t('Manuell','Manual')]])+
 '<button data-query>↻</button></div><div data-list></div><div data-curve></div>';
 const el=k=>slot.querySelector('[data-h="'+k+'"]'),get=k=>el(k).value,list=slot.querySelector('[data-list]'),curve=slot.querySelector('[data-curve]');
 let seq=0;
 const tbl=(head,rows)=>'<div style="overflow:auto;max-height:300px"><table><thead><tr>'+head.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
 async function load(day){
  const n=++seq;try{
   const r=await api({kind:'history',rev:get('rev'),from:get('from'),to:get('to'),lead:get('lead'),day});
   if(n!==seq)return;
   const index=+get('stage');
   if(day&&r.item){
    const points=r.item.hourly||[],actual=r.actual?.hourly||[];
    const peak=Math.max(.1,...points.map(x=>x[index-2]),...actual);
    const line=(arr,color)=>'<polyline points="'+arr.map((y,i)=>(8+664*i/Math.max(1,points.length-1))+','+(145-y*135/peak)).join(' ')+'" stroke="'+color+'" stroke-width="2.5" fill="none"/>';
    curve.innerHTML='<h4>'+esc(day)+' · '+stamp(r.issued,m.en)+'</h4><small style="color:#ffce62">'+t('Prognose','Forecast')+' · kWh</small> <small style="color:#59dbbd">'+t('Messung','Actual')+'</small>'+
    (points.length?'<svg viewBox="0 0 680 155" style="width:100%;max-height:190px">'+line(points.map(x=>x[index-2]),'#ffce62')+line(actual,'#59dbbd')+'</svg>'+tbl(['h','kWh',t('Ist','Actual'),'☁ %','❄ mm','×'],points.map(([ts,...v],i)=>[clock(ts*1000),fmt(v[index-3],3),fmt(actual[i],3),fmt(r.item.weather?.[i]?.cloud_cover,0),fmt((r.item.weather?.[i]?.snow_depth??NaN)*1000,1),fmt(r.item.weather_factors?.[i],3)])):t('Nur Tageswert vorhanden','Daily total only'));return
   }
   for(const e of r.events)if(![...el('rev').options].some(o=>o.value===String(e.r)))el('rev').add(new Option('v'+e.r,e.r));
   const rows=r.rows.filter(x=>!get('quality')||x[7]===(get('quality')==='ok')),valid=rows.filter(x=>x[7]);
   const avg=fn=>valid.length?fmt(valid.reduce((s,x)=>s+fn(x),0)/valid.length,3):'–';
   list.innerHTML=grid([['n',valid.length+' / '+rows.length],['MAE · kWh',avg(x=>Math.abs(x[index]-x[6]))],['Bias · kWh',avg(x=>x[index]-x[6])]])+
    tbl([t('Tag','Day'),'v','kWp','kWh',t('Ist','Actual'),'Δ','kWh/kWp'],rows.map(x=>['<button data-day="'+esc(x[0])+'">'+esc(x[0])+'</button>',x[1],fmt(x[2],3),fmt(x[index],3),fmt(x[6],3),x[7]?fmt(x[index]-x[6],3):'–',x[2]&&x[7]?fmt(x[6]/x[2],3):'–']))+
    '<details><summary>'+t('Anlagenänderungen & Schnee','Plant changes & snow')+'</summary>'+r.events.map(e=>'<p>'+stamp(e.at,m.en)+' · v'+e.r+' · '+e.kwp+' kWp · '+esc(e.changes.join(', '))+'</p>').join('')+r.snow.map(e=>'<p>'+stamp(e.start,m.en)+' · ❄ '+esc(e.array||'Auto')+' · '+esc(e.loss??e.active)+'</p>').join('')+'</details>';
   curve.innerHTML=''
  }catch(e){list.textContent=e.message||String(e)}
 }
 slot.onchange=e=>{if(e.target===el('span')){const end=new Date();el('to').value='';el('from').value=get('span')?new Date(end-(+get('span')-1)*86400000).toISOString().slice(0,10):''}load()};
 slot.onclick=e=>{if(e.target.dataset.day||e.target.hasAttribute('data-query'))load(e.target.dataset.day)};
 load()
}
async function change450(editor,op,index,k){
 const t=editor.T.bind(editor),d=editor.d,call=params=>rpc(editor.h,'browse',{params});
 const target=+index;
 try{
  if(op==='snow'){
   const p=editor.a.planes[target],root=editor.shadowRoot;
   const loss=Number(root.querySelector('[data-cover="'+target+'"]').value),hours=Number(root.querySelector('[data-duration="'+target+'"]').value);
   if(!confirm(t('Schneestatus sofort anwenden?','Apply snow status now?')))return;
   Object.assign(d,await call({kind:'snow',array:p.id,loss,hours}));editor.render();return
  }
  if(op==='resetcloud'){editor.a.cloud_reset=Math.floor(Date.now()/1000);editor.a.cloud_freeze=false;editor.render();return}
  if(op==='exportrev'||op==='diff'){
   const profile=await call({kind:'version',target});
   if(op==='exportrev')return download('PV-v'+target+'.json',profile);
   const other=+editor.shadowRoot.querySelector('[data-compare]').value,ref=await call({kind:'version',target:other});
   const lines=[];
   function compare(a,b,path){
    if(JSON.stringify(a)===JSON.stringify(b))return;
    if(a&&b&&typeof a==='object'&&typeof b==='object')for(const key of new Set([...Object.keys(a),...Object.keys(b)]))compare(a[key],b[key],path+'.'+key);
    else lines.push(path+'   '+JSON.stringify(a)+' → '+JSON.stringify(b))
   }
   compare(profile,ref,'');editor.shadowRoot.querySelector('[data-diff]').textContent='v'+target+' → v'+other+'\n'+(lines.join('\n')||'=');
   return
  }
  const opts={kind:'manage',op,target,revision:d.revision};
  if(op==='name'){opts.value=prompt(t('Name','Label'),d.events?.find(e=>e.r===target)?.name||'');if(opts.value===null)return}
  if(op==='keep'){const v=prompt(t('Ungeschützte Stände (1–100)','Unpinned versions (1–100)'),d.keep||10);if(!v)return;opts.value=Number(v)}
  if(['delete','clear','keep'].includes(op)&&!confirm(t('Betroffene ungeschützte Wiederherstellungspunkte endgültig entfernen?','Permanently remove affected unpinned restore points?')))return;
  Object.assign(d,await call(opts));editor.render()
 }catch(e){editor.note(e.message||String(e))}
}

function dbMount(card,m){
 const root=card.el.querySelector('[data-database]');
 if(!root)return;
 const en=m.en,t=(a,b)=>en?b:a;
 const admin=!!card.ha?.user?.is_admin;
 const names=t(['Übersicht','Aufzeichnung','Tabellen','Datenanalyse','Wartung','Historie'],['Overview','Recording','Tables','Analysis','Maintenance','History']);
 const db=card.db440??={tab:0};
 if(!admin&&db.tab>1)db.tab=0;
 const tab=db.tab;
 const nav=root.querySelector('[data-db-nav]');
 nav.innerHTML=names.slice(0,admin?6:2).map((s,i)=>'<button aria-pressed="'+(i===tab)+'" data-db-tab="'+i+'">'+labelFor(m.lang,s)+'</button>').join('');
 nav.onclick=e=>{
  const id=e.target.dataset.dbTab;if(id===undefined)return;
  clearInterval(card.dbTimer);card.db440={tab:+id};dbMount(card,m)
 };
 root.querySelectorAll('[data-db-part]').forEach(x=>x.hidden=+x.dataset.dbPart!==tab);
 const slot=root.querySelector('[data-db-slot]');
 slot.replaceChildren();
 if(!admin){slot.textContent=t('Weitere Werkzeuge nur für Administratoren.','Additional tools require administrator access.');return}
 if(tab===1)return;
 if(db.host&&db.en===en){slot.append(db.host);return}
 clearInterval(card.dbTimer);
 const host=db.host=document.createElement('article');slot.append(host);db.en=en;
 const visible=()=>host.isConnected&&card.ui.page===5&&card.db440===db&&card.ha.user?.is_admin;
 const api=params=>rpc(card.ha,'browse',{params});
 if(tab===5){host.className='db440';archive450(card,m,host,api);return}
 const btn=(k,label)=>'<button data-op="'+k+'">'+esc(label)+'</button>';
 const select=(key,values)=>'<select aria-label="'+key+'" data-opt="'+key+'">'+values.map(v=>{const [key,label]=Array.isArray(v)?v:[v,v];return '<option value="'+esc(key)+'">'+esc(label)+'</option>'}).join('')+'</select>';
 const sensorSelect=select('sensor',[['',t('Alle Sensoren','All sensors')]]);
 const range=select('range',[[24,'24 h'],[1,'1 h'],[168,'7 d'],[720,'30 d'],...(tab===0?[[8760,'365 d']]:tab===2?[[0,t('Alle','All')]]:[]),...(tab===0?[]:[['custom',t('Eigener Zeitraum','Custom range')]])]);
 const periods=range+'<span hidden data-custom>UTC <input aria-label="UTC start" type="datetime-local" data-opt="from"> → <input aria-label="UTC end" type="datetime-local" data-opt="to"></span>';
 let controls='';
 if(tab===0)controls='<b>'+t('Dateigröße','File size')+'</b>'+range;
 if(tab===2)controls=select('kind',['power','state','growth','soc','outlook'])+'<span data-time>'+periods+'</span><span data-power>'+sensorSelect+select('sign',[['','±'],['positive','> 0'],['negative','< 0'],['zero','= 0']])+select('unit',['kW','W'])+'</span><input data-opt="q" maxlength="100" placeholder="'+t('Suchen …','Search …')+'">'+select('limit',[50,25,100,250])+select('interval',[[0,t('Pausiert','Paused')],[10,'Live 10 s'],[30,'Live 30 s'],[60,'Live 60 s']])+btn('go','↻')+btn('prev','‹')+btn('next','›')+btn('csv','CSV')+btn('json','JSON');
 if(tab===3)controls=sensorSelect+periods+btn('go','↻');
 if(tab===4)controls='<p>'+t('Die Sicherung enthält private Messwerte und Standortdaten. Privat aufbewahren.','Backups contain private readings and location data. Keep them private.')+'</p>'+btn('check',t('Integrität prüfen','Check integrity'))+select('group',[['full',t('Komplett · SQLite','Full · SQLite')],['power',t('Messwerte · SQLite','Samples · SQLite')],['plant',t('Anlage · JSON','Plant · JSON')],['models','Models · JSON'],['archive',t('Archiv · JSON','Archive · JSON')]])+btn('backup',t('Sicherung herunterladen','Download backup'));
 host.className='db440';host.innerHTML='<div data-schema></div><div class="dbbar">'+controls+'</div><small role="status"></small><div data-result></div>';
 const find=k=>host.querySelector('[data-'+k+']'),opt=k=>host.querySelector('[data-opt="'+k+'"]'),get=k=>opt(k)?.value;
 const out=find('result'),status=host.querySelector('[role=status]');
 let offset=0,sort='',asc=false,path=[],last=null,busy=false,queued=false,seq=0;
 const error=e=>status.textContent='⚠ '+(e.message||String(e));
 async function refresh(){
  if(!visible()||tab===4)return;
  if(busy){queued=true;return}
  busy=true;
  const id=seq;
  try{
   const kind=tab===0?'overview':tab===3?'analysis':get('kind');
   const growth=kind==='growth',state=kind==='state';
   if(tab===2){opt('q').hidden=['soc','outlook'].includes(kind);find('power').hidden=kind!=='power';find('time').hidden=state}
   let end=Math.floor(Date.now()/60000)*60+(tab===3?0:60),start=0;
   if(!state&&get('range')==='custom'){
    find('custom').hidden=false;
    start=Date.parse(get('from')+'Z')/1000;end=Date.parse(get('to')+'Z')/1000;
    if(!get('from')||!get('to')||!(end>start))throw Error(t('Start und Ende in UTC wählen','Choose UTC start and end'));
   }else{
    if(find('custom'))find('custom').hidden=true;
    if(!state&&+get('range'))start=end-get('range')*3600;
   }
   if(tab===3&&!get('sensor'))throw Error(t('Sensor wählen','Select sensor'));
   status.textContent='…';
   const r=await api({kind,start,end,path,sensor:get('sensor')||'',sign:get('sign')||'',q:opt('q')?.hidden?'':get('q')||'',limit:+get('limit')||50,offset,sort,asc});
   if(!visible()||id!==seq)return;
   status.textContent=stamp(Date.now()/1000,en);
   if(tab===0){
    const pts=r.trend.map(([ts,x])=>[ts,x/1048576]);
    const span=pts.length>1?pts.at(-1)[0]-pts[0][0]:0;
    const projected=span>=7*86400?fmt(pts.at(-1)[1]+Math.max(0,pts.at(-1)[1]-pts[0][1])*365*86400/span,1)+' MiB':'–';
    out.innerHTML=dbPlot(pts,'MiB',en)+'<small>'+t('Lineare Schätzung in 365 Tagen ab 7 Tagen Verlauf','Linear estimate in 365 days after 7 days of history')+' · '+projected+'</small>';return
   }
   if(tab===3){
    out.innerHTML=grid([[t('Stichproben','Samples'),r.count],[t('Abdeckung','Coverage'),fmt(100*r.count/(r.count+r.missing||1),1)+' %'],[t('Fehlend','Missing'),r.missing+' min'],[t('Längste Lücke','Longest gap'),r.gap+' min'],['Min / Max',fmt(r.minimum,3)+' / '+fmt(r.maximum,3)+' kW'],['Ø',fmt(r.mean,3)+' kW'],['+ / −',fmt(r.positive,3)+' / '+fmt(r.reverse,3)+' kWh'],[t('Negative Werte','Negative samples'),r.negative],[t('Unverändert','Repeated'),r.same],[t('Längste konstante Phase','Longest flat period'),r.flat+' min']])+
    '<small>'+t('Rohwerte · Energie nur aus gemessenen Minuten. Zoom über Zeitraum.','Raw values · energy from sampled minutes only. Zoom via range.')+' Ø '+r.step+' min</small>'+dbPlot(r.points,'kW',en,r.step*60)+
    '<p>'+esc([r.gap>=15?t('⚠ Datenlücke ab 15 min','⚠ Gap of 15 min or more'):'',r.flat>=60?t('Konstant ≥ 1 h · Ruhemodus prüfen','Flat ≥ 1 h · check idle mode'):'',r.negative&&m.c.pv.includes(get('sensor'))&&!(m.c.sources||[]).some(s=>mixedSource(s)&&s.meters.includes(get('sensor')))?t('⚠ Negative PV-Leistung','⚠ Negative PV power'):'',m.c.ac_limit&&m.c.pv.includes(get('sensor'))&&r.maximum>m.c.ac_limit*1.1?t('⚠ Spitze über AC-Limit','⚠ Peak above AC limit'):''].filter(Boolean).join(' · '))+'</p>';return
   }
   const unit=get('unit');
   const fields=state?['Key','Value']:growth?['hour','size']:['minute','sensor','kw'];
   const rows=r.rows.map(([a,b,c,e])=>kind==='soc'?[stamp(a*60,en),b,c]:kind==='outlook'?[stamp(a,en),b,c,fmt(e,1)]:state?[a,b]:growth?[a,stamp(a*3600,en),b]:[a,stamp(a*60,en),b,c*(unit==='W'?1000:1)]);
   const headers=kind==='soc'?['Zeit / Time','Sensor','SOC %']:kind==='outlook'?['Zeit / Time','v','n','SOC %']:state?fields:growth?['hour',t('Zeit','Time'),'Bytes']:['minute',t('Zeit','Time'),'Sensor',unit];
   last={rows,headers,raw:r.rows,kind};
   status.textContent+=' · '+r.total+' · '+(r.total?Math.floor(offset/+get('limit'))+1:0)+' / '+Math.ceil(r.total/+get('limit'))+' · '+t('Export der Seite','Page export');
   host.querySelector('[data-op=prev]').disabled=!offset;
   host.querySelector('[data-op=next]').disabled=offset+rows.length>=r.total;
   const left=out.querySelector('div')?.scrollLeft||0,top=out.querySelector('div')?.scrollTop||0;
   out.innerHTML=(state?btn('up','↑ state / 1 / payload / '+path.join(' / ')):'')+'<div style="overflow:auto;max-height:380px"><table><thead><tr>'+headers.map((v,j)=>'<th>'+(state||['soc','outlook'].includes(kind)?esc(v):btn('sort'+fields[j?j-1:0],v+(sort===fields[j?j-1:0]?(asc?' ↑':' ↓'):'')))+'</th>').join('')+'</tr></thead><tbody>'+rows.map((row,i)=>'<tr>'+row.map((v,j)=>'<td>'+(kind==='outlook'&&!j?btn('plan'+i,v+' ↓ JSON'):state&&!j&&r.rows[i][2]?btn('node'+i,'▸ '+v):esc(v))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
   out.querySelector('div').scrollTop=top;out.querySelector('div').scrollLeft=left;
  }catch(e){error(e)}finally{busy=false;if(queued){queued=false;refresh()}}
 }
 host.onchange=e=>{
  const key=e.target.dataset.opt;
  if(key==='interval'){
   clearInterval(card.dbTimer);
   if(+get(key))card.dbTimer=setInterval(()=>{if(!document.hidden&&!busy&&!card.inMotion)refresh()},+get(key)*1000);
   return
  }
  if(key==='kind'){path=[];sort='';opt('q').value=''}
  offset=0;seq++;refresh()
 };
 host.onkeydown=e=>{if(e.key==='Enter'){offset=0;seq++;refresh()}};
 host.onclick=async e=>{
  const b=e.target.closest('button'),op=b?.dataset.op;if(!op)return;
  e.stopPropagation();
  try{
   if(op.startsWith('plan'))return download('PV-48h.json',await api({kind:'plan',hour:last.raw[+op.slice(4)][0]}))
   if(op==='check'){b.disabled=true;status.textContent='…';status.textContent='SQLite quick_check · '+(await api({kind:'check'})).check.join(' · ');return}
   if(op==='backup'){
    b.disabled=true;status.textContent='…';
    const group=get('group'),snap=await api({kind:'backup',group}),parts=[];
    let cursor=0;
    while(cursor<snap.size){
     const x=await api({kind:'chunk',key:snap.key,offset:cursor});
     if(x.offset<=cursor)throw Error('Export');
     parts.push(Uint8Array.from(atob(x.data),v=>v.charCodeAt(0)));cursor=x.offset;
     status.textContent=fmt(100*cursor/snap.size,0)+' %';
    }
    const sql=['full','power'].includes(group);
    dbFile('pv-'+group+'-'+Date.now()+(sql?'.sqlite3':'.json'),parts,sql?'application/octet-stream':'application/json');return
   }
   if(op==='json'||op==='csv'){
    if(!last)return;
    if(op==='json')download('pv-'+last.kind+'.json',last);
    else dbFile('pv-'+last.kind+'.csv',['\ufeff'+[last.headers,...last.rows].map(row=>row.map(x=>'"'+String(x).replace(/^[=+@-]/,v=>typeof x==='string'?"'"+v:v).replace(/"/g,'""')+'"').join(';')).join('\r\n')],'text/csv');
    return
   }
   if(op==='next')offset+=+get('limit');
   else if(op==='prev')offset=Math.max(0,offset-get('limit'));
   else if(op==='up'||op.startsWith('node')){if(op==='up')path.pop();else path.push(last.raw[+op.slice(4)][0]);offset=0;opt('q').value=''}
   else if(op.startsWith('sort')){asc=sort===op.slice(4)?!asc:true;sort=op.slice(4);offset=0}
   else offset=0;
   seq++;refresh()
  }catch(err){error(err)}finally{b.disabled=false}
 };
 if(tab===2||tab===3){
  api({kind:'schema'}).then(s=>{
   if(tab===2)find('schema').innerHTML=grid(Object.entries(s.tables).map(([k,v])=>[k+' · '+v.count,v.columns.map(x=>x.join(' ')).join(' · ')]));
   const picker=opt('sensor');
   for(const sensor of s.sensors)picker.add(new Option(sensor,sensor));
   if(tab===3)picker.value=s.sensors.includes(m.c.house)?m.c.house:s.sensors[0]||'';
   refresh()
  }).catch(error)
 }else refresh()
}

function databaseView(m,d){
 const t=(de,en)=>m.en?en:de,db=d.database;
 const heading='<h3>SQLite · '+t('Datenbank & Aufzeichnung','Database & recording')+'</h3>';
 if(!db)return heading+'<small>'+t('Warte auf Backend 4.7.3b1 …','Waiting for backend 4.7.3b1 …')+'</small>';
 if(db.error)return heading+'<p class="warn">'+t('Lesefehler','Read failed')+' · '+esc(db.error)+'</p>';
 const w=db.write||{},now=Date.now()/1000,stamp5=x=>stamp(x,m.en);
 const bytes=n=>n>=1073741824?fmt(n/1073741824,2)+' GiB':n>=1048576?fmt(n/1048576,2)+' MiB':fmt(n/1024,1)+' KiB';
 const ago=now-(w.success||db.last||0);
 const state=w.error?t('Schreibfehler','Write failed'):now-db.at>120?t('Diagnose veraltet','Stale snapshot'):
  !w.attempt?t('Erste Messung ausstehend','Waiting for first sample'):!w.count?t('Keine gültigen Werte','No valid readings'):
  ago>150?t('Aufzeichnung verzögert','Recording delayed'):Object.keys(w.reasons||{}).length?t('Teilweise erfasst','Partial sample'):t('Messwerte gespeichert','Samples saved');
 const good=w.count>0&&!w.error&&ago<=150&&now-db.at<=120&&!Object.keys(w.reasons||{}).length;
 const trend=db.trend||[],delta=trend.length?db.size-trend[0][1]:0;
 const source=m.hist.sources||{};
 const entries=Object.entries(db.meters||{}).sort(([a],[b])=>Number(b===m.c.house)-Number(a===m.c.house));
 const reason={estimate:t('Hybrid-Schätzung fehlt','Hybrid estimate unavailable'),stale:t('Veraltete Leistung','Stale power'),missing:t('Entität fehlt','Entity missing'),invalid:t('Kein Zahlenwert','Invalid value'),unit:t('W oder kW erforderlich','Expected W or kW')};
 const tog=(id,name,body)=>'<details data-detail="db-'+id+'"><summary>'+esc(name)+'</summary>'+body+'</details>';
 const meter=([id,row],idx)=>{
   const a=row.hours.slice(0,24),n=row.hours[24],complete=a.filter(x=>x>=45).length;
   const percentage=fmt(a.reduce((s,x)=>s+x,0)/14.4,1);
   const issue=w.estimated?.includes(id)?t("Hybrid-Schätzung","Hybrid estimate"):w.inferred?.includes(id)?t('Nacht · 0 W angenommen','Night · assumed 0 W'):reason[w.reasons?.[id]];
   const title=(m.c.sources?.find(s=>s.estimate_id===id)?.name?m.c.sources.find(s=>s.estimate_id===id).name+' · '+t('PV geschätzt','PV estimated'):m.states?.[id]?.attributes?.friendly_name||id);
   const strip=a.map((x,j)=>'<span title="'+clock(db.start*1000+(j-24)*H)+' · '+x+'/60" style="flex:1;background:'+(x>=45?'#43bd9e':x?'#da9d31':'#536176')+';border-radius:3px"></span>').join('');
   return '<div style="padding:10px 0;overflow-wrap:anywhere"><b>'+esc(title)+'</b> · '+n+'/45 min · '+complete+'/24 h · '+percentage+' %'+(issue?' <strong class="warn">'+issue+'</strong>':'')+
    '<small>'+esc(id)+' · '+t('Letzte Minute','Last minute')+' '+stamp5(row.last)+'</small><div style="height:12px;display:flex;gap:2px;margin:6px 0">'+strip+'</div>'+
    tog('meter'+idx,t('Stunden prüfen','Inspect hours'),'<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:4px">'+a.map((x,j)=>'<small>'+clock(db.start*1000+(j-24)*H)+' · '+x+'/60 '+(x>=45?'✓':'–')+'</small>').join('')+'</div>')+'</div>';
 };
 const h=entries.find(([id])=>id===m.c.house)?.[1]?.hours[24];
 const nowMin=Math.floor((db.at-db.start)/60);
 const progress=h==null?'':('<b>'+t('Hausleistung ab ','Home power from ')+clock(db.start*1000)+' · '+h+'/60 min</b><div style="height:9px;background:#54647855;border-radius:6px;margin:8px 0;position:relative"><div style="width:'+h*100/60+'%;height:100%;background:#48bcaa;border-radius:6px"></div><div style="position:absolute;left:75%;top:-3px;height:15px;width:2px;background:currentColor"></div></div><small>'+
 (h>=45?t('Schwelle erreicht. Auswertung nach Stundenende.','Threshold met. Evaluated after the hour.'):h+60-nowMin<45?t('Diese Stunde bleibt unter 45 Minuten.','This hour cannot reach 45 samples.'):t('Noch '+(45-h)+' Messminuten bis zur Auswertung.','Another '+(45-h)+' samples needed.'))+'</small>');
 return heading+'<div data-database><div data-db-nav></div><article data-db-part="0"><b style="color:'+(good?'#43bd9e':'#dfaa42')+'">● '+state+'</b><small>'+t('Stand','Snapshot')+' '+stamp5(db.at)+' · pv_optimizer.sqlite3</small>'+
 grid([[t('Letzte Messwertspeicherung','Last sample write'),stamp5(w.success)], [t('Sensoren im Versuch','Sensors in attempt'),w.attempt?w.count+' / '+entries.length:'–'],[t('Messwerte gesamt','All samples'),db.total.toLocaleString(m.en?'en-GB':'de-DE')],[t('Dateigröße','File size'),bytes(db.size)],[t('Belegte Seiten','Allocated pages'),bytes(db.size-db.free)],[t('Wiederverwendbar','Reusable'),bytes(db.free)]])+progress+
 '</article><article data-db-part="1" hidden><h4>'+t('Messminuten je Sensor','Samples by sensor')+'</h4><small>'+t('Laufende Stunde bis zur Schwelle · gültige Stunden · Minutenabdeckung. Letzte 24 volle Stunden, älteste links. Grün ≥ 45, Gold 1–44, Grau 0.','Current hour vs threshold · valid hours · minute coverage. Last 24 full hours, oldest first. Green ≥ 45, gold 1–44, grey 0.')+'</small>'+entries.map(meter).join('')+
 tog('space',t('Speicherplatz & Wachstum','Storage & growth'),grid([['SQLite',db.sqlite],['Journal',db.mode],[t('Seitengröße','Page size'),db.page+' B'],[t('Zustand · JSON','State · JSON'),bytes(db.payload)],[t('Dateisystem frei','Disk free'),bytes(db.disk)],[t('Änderung seit ','Change since ')+stamp5(trend[0]?.[0]),trend.length?(delta>0?'+':'')+bytes(delta):'–']])+trend.map(([x,y])=>'<small>'+stamp5(x)+' · '+bytes(y)+'</small>').join('')+'<small>'+t('Erste Stichprobe je Stunde, Zeit auf Stundenbeginn gerundet. Freie Seiten bleiben in der Datei.','First sample per hour, rounded to the hour. Free pages remain in the file.')+'</small>')+
 tog('writes',t('Schreibprotokoll seit Start','Writes since startup'),grid([[t('Versuch','Attempt'),stamp5(w.attempt)],[t('Dauer','Duration'),w.error?'–':(w.ms??'–')+' ms'],[t('Fehler','Errors'),w.errors||0],[t('Letzter Fehler','Last failure'),stamp5(w.failure)+' '+(w.lastError||'')],[t('Erster Datenpunkt','First sample'),stamp5(db.first)],[t('Letzter Datenpunkt','Latest sample'),stamp5(db.last)]]))+
 '<h4>'+t('Hausleistung · historische Stunden','Home load · historical hours')+'</h4>'+grid(Object.entries(source))+'<small>'+t('Stundenmittel ab 45 Messminuten. Quellen werden separat aktualisiert. Eine Stichprobe kann einen unveränderten Sensorwert enthalten.','Hourly averages require 45 samples. Sources refresh separately. Samples may repeat an unchanged sensor reading.')+'</small></article><div data-db-slot></div></div>';
}

function gridHistory(m){
 const t=(de,en)=>m.en?en:de;
 const end=Math.floor(m.now/H)*H;
 const rows=Array.from({length:24},(_,i)=>{
  const at=end-(i+1)*H,r=m.hist.get(at);
  return '<tr><td>'+datum(at)+' '+clock(at)+'</td><td>'+fmt(r?.imp,3)+'</td><td>'+fmt(r?.exp,3)+'</td><td>'+fmt(diff(r?.imp,r?.exp),3)+'</td></tr>';
 });
 return '<small>'+t('Letzte 24 volle Stunden · kWh. Getrennte Werte sind Stundenmittel über die verfügbaren Messungen. SQLite benötigt mindestens 45 Minuten. Ein einzelner Recorder-Saldo genügt nicht für die Aufteilung.','Last 24 complete hours · kWh. Directional energy is estimated using available samples. SQLite requires 45 minutes. A net Recorder mean alone cannot give both totals.')+'</small><div class="soc-scroll"><table><thead><tr>'+
 [t('Beginn','Start'),t('Bezug','Import'),t('Einspeisung','Export'),t('Saldo','Net')].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
}
// Live commissioning checks. Only independent, synchronized readings can support a diagnosis.
function commissioning(m,d={}){
 const {c,v,now=Date.now(),states={},en}=m,t=(a,b)=>en?b:a;
 const sections=[t('Messwerte','Readings'),t('PV & Speicher','PV & storage'),t('Haus & Netz','Home & grid'),t('Prognose','Forecast')].map(title=>({title,items:[]}));
 const add=(i,level,message,help)=>sections[i].items.push({level,message,help});
 const val=(id,k='p')=>reading(states[id],k);
 const grid=gridMode(c)==='signed'?[c.grid]:[c.import,c.export];
 const bat=c.batteries.flatMap(b=>b.power?[b.power]:[b.charge,b.discharge]);
 const pv=c.sources?c.sources.flatMap(s=>s.meters):[...c.pv,...(c.vordach_aktiv?c.extras.map(i=>i.sensor):[])];
 const core=list([...pv,...grid,...bat,c.ac,c.house]);
 const types={p:'W / kW',s:'0–100 %',t:'°C / °F',e:'Wh / kWh'};
 const active=measurements(c).filter(([,id])=>![c.grid,c.import,c.export].includes(id)||grid.includes(id));
 const seen=new Set(),pending=id=>m.held?.has(id);
 for(const [,id,k] of active){
  if(seen.has(id+k))continue;
  seen.add(id+k);
  if(pending(id)){add(0,1,id+t(' · Aktualisierung läuft',' · Updating'),50);continue}
  if(!ok(val(id,k))){
   const st=states[id],unit=st?.attributes?.unit_of_measurement;
   add(0,3,id+' · '+(st?String(st.state)+' '+(unit||''):t('Entität fehlt','Entity missing'))+t(' · erwartet ',' · expected ')+types[k],50);
  }
 }
 const times=timing(c,states,now,d,en).rows.filter(r=>core.includes(r.id));
 const late=times.filter(r=>r.issue&&ok(r.v)&&!pending(r.id));
 if(late.length)add(0,2,t('Zeitversatz prüfen · ','Check timestamps · ')+late.map(r=>r.id+' '+r.issue).join(', '),50);
 if(!sections[0].items.length)add(0,seen.size?0:1,seen.size?seen.size+t(' Messwerte mit passender Einheit',' readings with valid units'):t('Zuerst Sensoren im Karteneditor zuordnen.','Assign sensors in the card editor first.'),50);
 if(!pv.length)add(1,2,t('Reine PV-Leistung für den Ist-Vergleich zuordnen.','Assign PV-only power to compare actual production.'),50);
 const mixedIds=(c.sources||[]).filter(mixedSource).flatMap(s=>s.meters);
 const common=list(pv).filter(id=>pv.indexOf(id)!==pv.lastIndexOf(id)||[c.house,...grid,...bat].includes(id)||id===c.ac&&!mixedIds.includes(id));
 if(common.length)add(1,3,t('PV-Sensor mehrfach verwendet. Messgruppen und Hybrid-Saldo trennen · ','PV sensor reused. Separate groups and hybrid AC · ')+common.join(', '),50);
 for(const s of c.sources||[]){
  if(mixedSource(s)){
   const current=states&&mixedFresh(c,s,states,now)?mixedEstimate(c,s,val):null;
   if(!ok(current))add(1,2,s.name+t(' · Hybrid-Schätzung nicht möglich. Zuordnung, Richtung, Zeitstempel und Speicher prüfen.',' · Hybrid estimate unavailable. Check links, signs, timestamps and storage.'),50);
   else add(1,0,s.name+t(' · PV aus Hybridbilanz geschätzt',' · PV estimated from hybrid balance')+' · '+watt(current),50);
  }else if(!s.meters.length||!ok(sourceValue(s,1)))add(1,3,s.name+t(' · Messwert und DC-Umrechnung prüfen.',' · Check meter and DC conversion.'),50);
  // A positive source at night with a discharging linked battery can be a mixed meter.
  const linked=mixedBatteries(c,s);
  const output=v.gen?.find(x=>x.id===s.id)?.kw;
  if(nightPV(c,now)&&output>.1&&linked.some(b=>battery(b,val).kw>.1))
   add(1,2,s.name+(mixedSource(s)?t(' · Hybrid-Schätzung bei Dunkelheit. Wirkungsgrad, Vorzeichen und Messgrenze prüfen.',' · Hybrid estimate at night. Check efficiency, signs and meter boundary.'):t(' · PV bei Dunkelheit und Batterieentladung. Reine PV-Quelle prüfen; ggf. Hybrid AC mit Batteriekorrektur verwenden.',' · PV at night while battery discharges. Check PV-only input or use hybrid AC with battery correction.')),50);
 }
 for(const id of list(pv))if(!mixedIds.includes(id)&&val(id)<0&&!pending(id))add(1,3,id+t(' · negative PV-Leistung. Messrichtung prüfen.',' · Negative PV. Check polarity.'),2);
 for(const b of c.batteries){
  if(!b.soc||!b.power&&!(b.charge&&b.discharge))add(1,2,b.name+t(' · Ladezustand und Speicherleistung ergänzen.',' · Add SOC and battery power.'),3);
  if(b.included&&!c.ac)add(1,2,b.name+t(' · Hybrid-Saldo fehlt. Bei separatem AC-Speicher Zuordnung prüfen.',' · Missing hybrid AC. Check inclusion for standalone storage.'),3);
  if(!b.power&&b.charge&&b.discharge&&(b.charge===b.discharge||val(b.charge)<0||val(b.discharge)<0))add(1,3,b.name+t(' · Für getrennte Richtungen zwei positive Messwerte verwenden.',' · Use two distinct positive readings for split power.'),3);
 }
 if(c.sources?.some(s=>s.hybrid)&&!c.ac&&!c.house)add(1,2,t('Bei Hybrid-PV den AC-Saldo oder eine eigene Hausmessung ergänzen.','For hybrid PV add net AC or an independent home meter.'),3);
 if(!sections[1].items.length)add(1,ok(v.pv)&&!pv.some(pending)?0:1,t('PV-Quellen · ','PV sources · ')+pv.length+t(' · Speicher · ',' · Batteries · ')+c.batteries.length,3);
 if(grid.some(id=>!id))add(2,2,t('Für den Vergleich Netzsaldo oder beide Richtungen zuordnen.','Assign net grid power or both directions for comparison.'),2);
 if(grid.length===2&&grid[0]&&grid[1]){
  if(grid[0]===grid[1])add(2,3,t('Bezug und Einspeisung verwenden denselben Sensor.','Import and export share a sensor.'),2);
  if(grid.every(id=>ok(val(id))&&!pending(id))&&(!ok(v.imp)||!ok(v.exp)||Math.min(v.imp,v.exp)>.05))
   add(2,2,t('Bezug und Einspeisung prüfen. Nach Vorzeichenkorrektur muss eine Richtung null sein.','Check import and export. After polarity adjustment one direction should be zero.'),2);
 }
 const net=diff(v.imp,v.exp),charge=sum(v.stores.map(s=>ok(s.ac)?Math.max(0,-s.ac):null));
 const scale=Math.max(.15,.1*Math.max(v.pv||0,v.house||0,Math.abs(net||0)));
 const ready=!sections[2].items.length&&pv.length&&grid.every(Boolean)&&!common.length&&!late.length&&core.every(id=>ok(val(id))&&!pending(id))&&ok(v.pv)&&ok(net)&&v.stores.every(s=>ok(s.ac));
 const watts=x=>Math.round(x*1000)+' W';
 if(!ready)add(2,1,t('Für die Bilanz auf vollständige, zeitgleiche Leistungen warten.','Waiting for complete, synchronized power readings.'),56);
 else if(!c.house)add(2,1,t('Hausleistung wird berechnet. Für eine unabhängige Prüfung einen Hauszähler zuordnen.','Home load is calculated. Assign a separate home meter for validation.'),40);
 else if(!ok(v.house))add(2,3,t('Hausleistung muss positiv oder null sein.','Home load must be nonnegative.'),40);
 else {
  const err=v.residual;
  const independent=c.house!==c.grid&&!bat.includes(c.house)&&!grid.includes(c.house)&&c.house!==c.ac;
  if(!independent)add(2,3,t('Hauszähler wird auch für einen anderen Energiefluss verwendet.','Home meter reused for another flow.'),40);
  else if(grid.length===1&&Math.abs(net)>scale&&(!ok(err)||Math.abs(err)>scale)&&
          Math.abs(flow({...c,grid_flip:!c.grid_flip},val).residual??Infinity)<=scale)
   add(2,2,t('Netzrichtung möglicherweise vertauscht. Gegenprobe ohne Sonne bei ruhendem Speicher durchführen.','Grid polarity may be reversed. Recheck with no PV and idle storage.'),2);
  else if(!ok(err))add(2,2,t('Bilanz unvollständig oder negativ. Prüfe Richtung und fehlende Quellen.','Incomplete or negative balance. Check polarity and missing sources.'),56);
  else if(Math.abs(err)<=scale)add(2,0,t('Bilanz plausibel · Abweichung ','Balance plausible · difference ')+watts(err)+' · ±'+watts(scale),56);
  else if(charge>scale&&Math.abs(err+charge)<=scale)add(2,2,t('Hauswert enthält möglicherweise die Akkuladung · ','Home reading may include battery charging · ')+watts(charge),40);
  else {
   const suspect=(v.gen||[]).find(s=>s.kw>scale&&Math.abs(err-s.kw)<=scale);
   add(2,2,t('Bilanz minus Haus · ','Balance minus home · ')+watts(err)+(suspect?t(' · Mögliche Doppelzählung bei ',' · Possible duplicate in ')+suspect.name:t(' · Prüfe Messgrenzen und Vorzeichen.',' · Check meter coverage and signs.')),56);
  }
 }
 if(!c.planes.length)add(3,2,t('Aktive Dachfläche mit Wechselrichter verknüpfen.','Link an active array to an inverter.'),1);
 if(!c.weather)add(3,1,t('Wetter ist ausgeschaltet. Für die Solarprognose aktivieren.','Weather is off. Enable it for solar forecasts.'),0);
 else if(!d.updated||now-d.updated*1000>=MET_MAX||!m.met?.size)add(3,2,t('Aktuelle Wetterprognose fehlt. Letzten Abruf prüfen.','No current forecast. Check the last weather request.'),0);
 const start=days(now)[0][0],hours=new Set([...m.hist.values()].filter(r=>ok(r.house)&&r.t<start&&r.t>=start-42*DAY).map(r=>r.h)).size;
 add(3,hours===24?0:1,t('Verbrauchsprofil · ','Load profile · ')+hours+'/24 h'+(hours<24?t(' · Mindestens 45 Messminuten je Stunde sammeln.',' · Collect at least 45 minutes per hour.'):' '),60);
 return sections;
}
function assistantView(card,m,d){
 const t=(a,b)=>m.en?b:a,steps=commissioning(m,d),i=card.assistStep||0;
 const levels=steps.map(s=>Math.max(...s.items.map(r=>r.level)));
 const badge=n=>'<strong style="color:'+['#5ce0bc','#9fcaff','#ffcf69','#ff9683'][n]+'">● '+t(['Plausibel','Offen','Prüfen','Fehler'][n],['Plausible','Pending','Review','Error'][n])+'</strong>';
 return '<details data-detail="commission" class="commission"><summary>'+t('Inbetriebnahmeassistent','Setup assistant')+' · '+badge(Math.max(...levels))+'</summary><p>'+
 t('Live-Prüfung ohne Änderungen. Bei Abweichungen unter stabiler Last erneut vergleichen.','Read-only live checks. Recheck deviations under steady load.')+'</p><div class="checksteps">'+
 steps.map((s,j)=>'<button type="button" data-assist="'+j+'" aria-pressed="'+(i===j)+'">'+(j+1)+' · '+s.title+'<br>'+badge(levels[j])+'</button>').join('')+'</div><h3>'+steps[i].title+' · '+(i+1)+'/4</h3>'+
 steps[i].items.map(r=>'<p>'+badge(r.level)+' · '+esc(r.message)+' <button type="button" data-guide-jump="setup-'+r.help+'">How-to ↗</button></p>').join('')+
 '<button type="button" data-assist="'+((i+1)%4)+'">'+(i===3?t('Zum Anfang','Start over'):t('Weiter','Next'))+' →</button></details>';
}

function diagnostics(card,m,d){
 const c=m.c,v=m.v,now=Date.now()/1000,age=x=>x?fmt((now-x)/60,0)+' min':'–',left=x=>fmt(Math.max(0,(x||0)-now)/60,0)+' min';
 const km=distanceKm(c.lat,c.lon,d.profile?.latitude,d.profile?.longitude);
 const notes=m.notes.map(x=>'<p class="warn">'+esc(x)+'</p>').join('');
 const cached=Object.entries(d.rows||{}).map(([id,row])=>{
   const hours=row.hourly||{},ts=hours.time||[];
   const idx=ts.map((t,i)=>t>now&&t<=now+336*3600?i:-1).filter(i=>i>=0);
   const count=idx.filter(i=>['temperature_2m','cloud_cover','wind_speed_10m','global_tilted_irradiance'].every(k=>ok(hours[k]?.[i]))).length;
   return [id+'° · '+fmt(row.latitude,3)+' / '+fmt(row.longitude,3),count,count+' / 336 h']
 });
 const facts=[['Backend',d.version||'–'],['Uptime',age(d.start)],['Revision',d.revision],['Sync',stamp(d.synced/1000)],['HTTP Σ',d.calls],['HTTP · ms',(d.stats?.http||'–')+' · '+fmt(d.stats?.ms,0)],['429',left(d.until)],['Cache',age(d.updated)],['Fallback',d.failed_since?age(d.failed_since):'–'],['Versuch',stamp(d.attempt)],['Erfolg',stamp(d.updated)],['Next',stamp(Math.max(d.next||0,d.until||0))],['Quelle',c.location_source],['API',fmt(d.profile?.latitude,5)+' / '+fmt(d.profile?.longitude,5)],['Δ km',fmt(km,3)],['GTI',Object.keys(d.rows||{}).length+' / '+new Set(c.planes.map(p=>p.tilt+'/'+p.azimuth)).size],['Recorder',m.hist.size+' h'],['Modell',fmt(d.runtime,0)+' ms'],['Debug',left(d.debug)]];
 const detail=(k,title,x)=>'<details data-detail="'+k+'"><summary>'+esc(title)+'</summary>'+x+'</details>';
 const json=x=>'<pre>'+esc(JSON.stringify(x,null,2))+'</pre>';
 const dayDetails=detail('daily473','Tageswerte · Quelle',grid([['Solar gesamt','pv'],['Hausverbrauch','house'],['Netzbezug','imp'],['Einspeisung','exp']].map(([label,key])=>{
  const [foot,,,tip]=dailyTile(v,c,key,m.hist.dayTotals,m.now,'Tageswert fehlt','',m.states);
  return [label,foot+' · '+tip];
 })));
 const btn=(k,v)=>'<button data-cmd="'+k+'">'+esc(v)+'</button>';
 const bars=[['PV',v.pv],...(v.gen||[]).map(s=>[s.name+' · '+(mixedSource(s)?'Hybrid AC ≈ PV':s.side==='DC'?'DC −'+fmt(s.loss,1)+' % ≈ AC':'AC')+(s.hybrid?' → Hybrid AC':''),s.kw]),['Haus',v.house],['Netz',diff(v.imp,v.exp)],['Hybrid AC',v.batteryAC],...v.stores.map(s=>[s.name,s.ac]),['Δ AC',v.residual]];
 const readings=measurements(c).map(([label,id,u,flip])=>{
  const s=(m.states||card.ha.states)[id],x=reading(s,u);
  return '<article class="'+(m.held?.has(id)||ok(x)?'ok':'warn')+'">'+esc(label)+' · '+esc(s?.state??'–')+' '+esc(s?.attributes?.unit_of_measurement)+' → '+fmt(ok(x)?x*(flip?-1:1):null,3)+' '+({p:'kW',s:'%',e:'kWh',t:'°C'}[u])+(flip?' (−)':'')+'<small>'+esc(id)+' · '+esc(s?.attributes?.friendly_name)+' · '+stamp(Date.parse(s?.last_updated)/1000)+' · '+age(Date.parse(s?.last_updated)/1000)+'</small></article>'
 }).join('');

 const q=d.quality||{},objects=[...c.planes,...c.inverters,...(c.sources||[]),{id:'@',name:'PV'}];
 const model=objects.map((p,i)=>{
 const r=q[p.id],f=m.met.get(Math.floor(now/3600)*H)?.factors?.[p.id];
 return detail('f'+i,p.name+' · '+(r?.days||0)+' d · ×'+fmt(f?.[0],2)+' · '+fmt(f?.[2]*100,0)+' %', (i<c.planes.length?curves(m,i):'')+'<small>MAE kW · vorher / nachher · '+(r?.mae||[]).map(x=>fmt(x,3)).join(' / ')+' · n='+ (r?.holdout||0)+'</small><small>UTC s · Azimut · Höhe · Ist/Modell · Basis kW</small>'+json(r?.recent||[])+'<small>Wiederkehrende Einbrüche · Azimut ab ° (+15°), Höhe ab ° (+10°), Tage, Medianfaktor. Ursache offen.</small>'+json(r?.patterns||[]))
 }).join('');
 const msg={ok:['Abruf abgeschlossen','Updated'],off:['Wetter deaktiviert','Weather disabled'],busy:['Abruf läuft','Refresh in progress'],limit:['HTTP 429 · Wartezeit aktiv','HTTP 429 · backoff'],cooldown:['Bitte eine Minute warten','Wait one minute'],failed:['Abruf fehlgeschlagen · Log prüfen','Refresh failed · check log']}[card.weatherMessage];
 const refresh=card.ha?.user?.is_admin?'<button data-cmd="weatherNow" '+(card.refreshing?'disabled':'')+'>'+(card.refreshing?'…':m.en?'Refresh weather now':'Wetterdaten jetzt aktualisieren')+'</button> '+esc(msg?.[+!!m.en]||''):'';
 facts.push([m.en?'Weather check':'Wetterprüfung',stamp(d.weather_check)],['Status',d.weather_wait?(m.en?'Waiting':'Wartet') : d.weather_busy?(m.en?'Running':'Läuft'):d.until>now?'HTTP 429':!c.weather?'Aus':d.next&&now-d.next>90?(m.en?'Overdue':'Überfällig'):'–']);
 const cycles=(d.grid_cycles||[]).slice(-8).reverse().map(e=>'<small>'+esc(e.name)+' · '+stamp(e.start)+' – '+stamp(e.end)+' · '+fmt(e.initial,1)+' → '+fmt(e.peak,1)+' % · '+(e.done?(m.en?'Ended':'Beendet'):(m.en?'Active / balancing':'Aktiv / Ladepause'))+'</small>').join('');
 return '<h2>Diagnose · Live</h2>'+assistantView(card,m,d)+dayDetails+'<div style="height:3.5em;overflow:auto">'+notes+'</div><div>'+refresh+'</div>'+grid(facts)+detail('regeneration',m.en?'Grid charging · possible BMS cycle':'Netzladung · möglicher BMS-Lauf',cycles||'–')+overview43(m,d)+climate450(m,d)+databaseView(m,d)+detail('grid24',m.en?'Grid connection · 24 h':'Netzanschluss · 24 h',gridHistory(m))+detail('coverage','GTI · Neigung / Azimut · Rasterpunkt',metersBar(cached))+detail('calls','HTTP / UTC',metersBar(Object.entries(d.counts||{}).map(([k,v])=>[k,v,v])))+'<h3>Live · kW</h3>'+metersBar(bars.map(([k,x])=>[k,x,fmt(x,3)]))+v.stores.map(s=>'<article>'+esc(s.name)+' · '+fmt(s.soc,1)+' % · '+fmt(s.kw,3)+' kW · AC ≈ '+fmt(s.ac,3)+' kW · '+energy(s.free)+' frei</article>').join('')+detail('sensors','Sensoren',readings)+balanceReview(c,m)+compareView(m,d)+archiveView(d,m.en,m.hist)+(card.ha.user?.is_admin?btn('journal',m.en?'Download archive':'Archiv herunterladen'):'')+'<h3>Prognose · Training</h3>'+curves(m)+model+detail('reject','Ausgeschlossen',json(m.en?Object.fromEntries(Object.entries(d.reject||{}).map(([k,v])=>[english(k),v])):d.reject))+detail('profile','Profil',json(d.plant))+detail('versions','Revisionen',json(d.versions))+btn('export','Export JSON')+(card.ha.user?.is_admin?btn('debug','Debug 30 min')+btn('raw','API JSON'):'')+esc(card.notice)+detail('raw','API',json(card.payload))

}

const css=`
.setup472{padding:10px 0}.setup472 progress{width:100%;accent-color:var(--a)}.setup472 .steps472{font-size:12px;line-height:1.55}.setup472 [role=status],.draft472{overflow-wrap:anywhere}.draft472{border:1px solid var(--stroke);border-radius:8px;padding:8px;margin:10px 0}.draft472 h3{font-size:15px}.draft472 li{margin:6px 0}.example472{border:1px solid var(--stroke);border-radius:8px;padding:10px;margin:10px 0}.example472 pre{overflow:auto;white-space:pre;max-width:100%;-webkit-user-select:text;user-select:text;font:12px/1.6 ui-monospace,monospace}.example472 button{width:auto}.setup472 footer{bottom:0}.setup472 .setupnav472{display:flex;flex-wrap:wrap;gap:6px}.setupnav472 button{flex:1;min-width:100px}
[hidden]{display:none!important}
.sub440{padding:12px;border:1px solid var(--stroke);border-radius:11px;margin:10px 0;background:color-mix(in srgb,var(--a) 4%,transparent)}
.sub440 button{margin:4px 0}
.status440{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:7px;margin:10px 0}
.status440 span{border-radius:8px;padding:8px;background:color-mix(in srgb,var(--a) 8%,transparent);font-size:13px}

:host{display:block;color:var(--primary-text-color,#202c3b);font:14px/1.5 system-ui;--stroke:var(--divider-color,#8597ae55);--a:var(--primary-color,#1473ac)}
*{box-sizing:border-box} .wrap{padding:10px 12px 30px;max-height:72vh;overflow:auto;scrollbar-gutter:stable}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(158px,100%),1fr));gap:10px}
button,input,select{font:inherit;color:inherit;background:var(--card-background-color,#fff);padding:9px;border-radius:9px;border:1px solid var(--stroke);width:100%;min-width:0}
button,summary{cursor:pointer;font-weight:600}button:hover,button:focus{border-color:var(--a)}input[type=checkbox]{width:18px;height:18px;vertical-align:middle}input{accent-color:var(--a)}
summary{padding:12px 0}details{border-bottom:1px solid var(--stroke)}details details{background:color-mix(in srgb,var(--a) 5%,transparent);border:1px solid var(--stroke);border-radius:11px;padding:0 12px 10px;margin-bottom:10px}
label,ha-selector{display:block;min-width:0;margin:6px 0;overflow-wrap:anywhere}label{font-size:13px}
small,p{color:var(--secondary-text-color,#748399);display:block;overflow-wrap:anywhere}h2,h3{margin:8px 0}b{font-size:18px}
.hero{background:#122435;color:#fff;padding:16px;border-radius:15px;margin-bottom:12px}.hero small{color:#bed1dc}.hero .grid{grid-template-columns:repeat(2,1fr);margin-top:14px}.hero ha-icon{color:#ffca53}
.primary{background:#076688;color:white;border:0;padding:13px}.danger{color:var(--error-color,#ce5442)}footer{position:sticky;bottom:-30px;padding:10px 0;background:var(--card-background-color,#fff)}footer div{padding:5px;font-size:12px;overflow-wrap:anywhere}
`;
const at=(a,path)=>!path?a:path.split('.').reduce((x,k)=>x?.[k],a);
class PVEditor extends HTMLElement {
 constructor(){
  super();this.attachShadow({mode:'open'});
  this.shadowRoot.addEventListener('click',e=>this.clickAction(e));
  this.shadowRoot.addEventListener('input',e=>{if(e.target.dataset.path)this.edit(e.target)});
  this.shadowRoot.addEventListener('change',e=>{
    if(e.target.dataset.lang){
      this.raw={...this.raw,pv_language:e.target.value};this.render();
      this.dispatchEvent(new CustomEvent('config-changed',{detail:{config:{...this.raw}},bubbles:true,composed:true}));
    }else if(e.target.type==='file'){this.import(e.target.files[0]);e.target.value=''}
    else if(e.target.dataset.path)this.edit(e.target);
  });
 }
 setConfig(raw){this.raw=raw;this.start()}
 set hass(h){this.h=h;this.start();this.check()}
 async start(){
  if(!this.raw||!this.h||this.started)return;
  this.started=true;this.shadowRoot.textContent="PV Optimierer · …";
  try{
   this.d=await rpc(this.h,"edit");this.a=structuredClone(this.d.plant)||migrate(this.raw,this.h);
   locale=this.T('de-DE','en-GB');this.message=this.d.synced?"✓ "+stamp(this.d.synced/1000):this.T('Neue Anlage · Entwurf','New site · draft');
   this.render();
   if(this.direct){
    this.baseline=JSON.stringify(this.a);
    if(this.initialFile)await this.import(this.initialFile);
   }
  }catch(e){this.shadowRoot.textContent=e.message||"Backend 4.7.3b1?";this.started=false}finally{this.initialFile=null}
 }
 edit(el){
  const path=el.dataset.path,keys=path.split('.'),k=keys.pop(),obj=keys.reduce((x,k)=>k==="port"?(x.port??={}):x[k],this.a);
  const x=el.type==='checkbox'?el.checked:['range','number'].includes(el.type)?num(el.value):el.value;
  if((x==null||x===0&&keys.includes('parts'))&&el.type==='number')delete obj[k];else obj[k]=x;
  if(path==='pv')this.a.pv=list(x);
  if(/^sources\.\d+\.side$/.test(path)&&x==='HYBRID_AC'){
   obj.quiet=false;obj.quiet_unavailable=false;obj.convert=false;obj.hybrid=true;
   // Same raw AC sensor may serve both the estimate and the house balance.
   if(!this.a.ac&&obj.meters?.length===1)this.a.ac=obj.meters[0];
   this.render();return;
  }
  this.shadowRoot.querySelectorAll('[data-path]').forEach(other=>{if(other!==el&&other.dataset.path===path){if(other.type==='checkbox')other.checked=x;else other.value=x}});
  this.preview()
 }
 check(){
  if(!this.a)return;
  const states=idleStates(located(this.a,this.h),this.h.states,Date.now());
  this.shadowRoot.querySelectorAll('[data-path$=".quiet_unavailable"]').forEach(el=>el.disabled=!at(this.a,el.dataset.path.replace(/quiet_unavailable$/,'quiet')));
  this.checkSetup472();
  this.shadowRoot.querySelectorAll('[data-choice]').forEach(node=>{
   const w=this.a.guide440,match=node.dataset.match;
   node.hidden=match==='!skip'?w.use==='skip':w[node.dataset.choice]!==match
  });
  const mode=gridMode(this.a);
  this.shadowRoot.querySelectorAll('[data-grid-mode]').forEach(node=>node.hidden=node.dataset.gridMode!==mode);
  const target=this.shadowRoot.querySelector('[data-grid-preview]');
  if(target?.dataset){
   const t=this.T.bind(this),a=this.a;
   const val=id=>reading(states[id],'p');
   const {imp,exp}=gridFlow(a,val);
   const watts=x=>ok(x)?fmt(x*1000,1)+' W':'–';
   const raw=(mode==='signed'?['grid']:['import','export']).map(k=>watts(val(a[k]))).join(' / ');
   target.textContent=t('Rohwert','Raw')+' '+raw+' · '+t('Bezug','Import')+' '+watts(imp)+' · '+t('Einspeisung','Export')+' '+watts(exp)+' · '+t('Saldo','Net')+' '+watts(diff(imp,exp));
   if(!ok(imp)||!ok(exp))target.textContent+=t(' · Sensoren, Einheit und Vorzeichen prüfen',' · Check sensors, units and signs');
  }
  this.shadowRoot.querySelectorAll('[data-conversion]').forEach(box=>{
   const k=box.dataset.conversion,src=at(this.a,k.slice(0,-1));
   box.hidden=src.side!=='DC'&&!mixedSource(src);
   box.querySelector('[data-loss]').hidden=!src.convert&&!mixedSource(src);
   const onlyDC=box.querySelector('[data-only-dc]');
   const dcHint=box.querySelector('[data-dc-hint]');if(dcHint)dcHint.hidden=mixedSource(src);
   if(onlyDC)onlyDC.hidden=mixedSource(src);
   const mixedBox=this.shadowRoot.querySelector('[data-mixed="'+k+'"]');
   if(mixedBox)mixedBox.hidden=!mixedSource(src);
   const raw=sum(src.meters.map(id=>reading(states[id],'p')));
   const result=mixedSource(src)?(mixedFresh(this.a,src,states,Date.now())?mixedEstimate(this.a,src,id=>reading(states[id],'p')):null):sourceValue(src,raw);
   const preview=this.shadowRoot.querySelector('[data-estimate="'+k+'"]');
   preview.textContent=mixedSource(src)?(ok(result)?this.T('PV geschätzt · ','PV estimated · ')+fmt(result*1000,0)+' W':this.T('Schätzung fehlt · AC-Saldo, Speicherzuordnung und aktuelle Werte prüfen','Estimate unavailable · check net AC, battery links and recent readings')):ok(raw)?fmt(raw*1000,0)+' W '+src.side+(src.side==='DC'&&ok(result)?' → ≈ '+fmt(result*1000,0)+' W AC':''):'–';
   this.shadowRoot.querySelectorAll('[data-path]').forEach(el=>{
    if(el.dataset.path===k+'flip')el.disabled=mixedSource(src)&&src.meters.length===1&&src.meters[0]===this.a.ac;
    if(el.dataset.path===k+'quiet'||el.dataset.path===k+'quiet_unavailable')el.disabled=mixedSource(src)||el.dataset.path.endsWith('quiet_unavailable')&&!src.quiet;
   });
  });
  const panel=this.shadowRoot.querySelector('[data-pv-idle]');
  if(panel?.dataset){
   const a=this.a,ids=list([...(a.sources?[]:a.pv||[]),...a.planes.map(p=>p.sensor),...a.inverters.map(p=>p.sensor)]).filter(id=>!a.sources?.some(s=>s.meters.includes(id)));
   const key=JSON.stringify(ids.map(id=>[id,this.h?.states?.[id]?.attributes?.friendly_name]));
   if(panel.dataset.key!==key){
    panel.dataset.key=key;
    panel.innerHTML=ids.map(id=>'<label style="overflow-wrap:anywhere"><input type="checkbox" data-idle="'+esc(id)+'" '+(a.quiet_pv?.includes(id)?'checked':'')+'> '+esc(this.h?.states?.[id]?.attributes?.friendly_name||id)+'<small>'+esc(id)+'</small></label>').join('')||'<small>'+this.T('Ruhemodus für Erzeugungsquellen direkt an der Quelle einstellen.','Set idle mode directly on each generation source.')+'</small>';
    panel.onchange=ev=>{
      if(!ev.target.dataset.idle)return;
      const selected=new Set(a.quiet_pv||[]);
      if(ev.target.checked)selected.add(ev.target.dataset.idle);else selected.delete(ev.target.dataset.idle);
      a.quiet_pv=[...selected];
    };
   }
  }
  this.shadowRoot.querySelectorAll('ha-selector').forEach(el=>{el.hass=this.h});
  this.shadowRoot.querySelectorAll('[data-live]').forEach(el=>{
   const id=at(this.a,el.dataset.live),s=states[id];if(Array.isArray(id)){el.textContent=id.map(k=>k+' · '+(states[k]?.pvNightZero?this.T('0 W angenommen','assumed 0 W'):states[k]?.state??'–')+(ok(reading(states[k],'p'))?' ✓':' ⚠')).join(' / ');return}
   el.textContent=id?(ok(reading(s,el.dataset.unit))?'✓ ':'⚠ ')+(s?.state??'–')+' '+(s?.attributes?.unit_of_measurement||''):'';
  })
 }
 preview(){
  locale=this.T('de-DE','en-GB');const c=runtime(this.a,this.h);
  const states=idleStates(c,this.h.states,Date.now());
  const status=this.shadowRoot.querySelector('[data-status440]');
  if(status?.dataset){
   const a=this.a,t=this.T.bind(this);
   const active=a.planes.filter(p=>p.active!==false);
   const linked=active.filter(p=>c.inverters.some(v=>v.parts.some(part=>part.id===p.id)));
   const count=linked.length,meters=linked.filter(p=>p.sensor).length;
   const sources=c.sources||[];
   const good=sources.length&&sources.every(s=>s.meters.length&&s.meters.every(id=>ok(reading(states[id],'p'))));
   const flow=live(c,states);
   status.innerHTML=[[(c.weather&&ok(c.lat)&&ok(c.lon))?'✓':'○',t('Standort & Wetter','Site & weather')],[c.inverters.length?'✓':'○',c.inverters.length+' '+t('Wechselrichter','Inverters')],[count&&count===active.length?'✓':'⚠',count+'/'+active.length+' '+t('Flächen zugeordnet','arrays linked')],[good?'✓':'⚠',sources.length+' '+t('PV-Quellen','PV sources')],[ok(flow.house)&&ok(flow.imp)&&ok(flow.exp)?'✓':'○',t('Haus & Netz','Home & grid')],['i',meters+'/'+count+' '+t('Flächensensoren','array meters')],['○',a.planes.length-active.length+' '+t('inaktive Flächen','inactive arrays')]].map(([x,y])=>'<span>'+x+' · '+esc(y)+'</span>').join('')
  }
  if(this.a.guide440){this.check();return}
  this.shadowRoot.querySelector('.hero').innerHTML='<small>PV OPTIMIERER　/　4.7.3b1</small><h2><ha-icon icon="mdi:map-marker"></ha-icon> '+esc(c.location)+'</h2><small>'+fmt(c.lat,5)+'° · '+fmt(c.lon,5)+'°</small>'+grid([['PV',fmt(sum(c.planes.map(p=>p.kwp)),3)+' kWp'],[this.T('Flächen','Arrays'),c.planes.length],[this.T('Wechselrichter','Inverters'),c.inverters.length],[this.T('Speicher','Storage'),c.batteries.length+' · '+fmt(c.capacity,2)+' kWh']]);
  this.shadowRoot.querySelectorAll('[data-angle]').forEach(el=>{
    const p=this.a.planes[el.dataset.angle];
    el.innerHTML='<svg viewBox="0 0 300 105" width="100%"><g fill="currentColor" text-anchor="middle" font-size="11"><text x="60" y="12">N</text><text x="60" y="104">S</text><text x="12" y="59">W</text><text x="108" y="59">E</text><text x="215" y="101">'+fmt(p.tilt,0)+'°</text></g><circle cx="60" cy="55" r="34" stroke="currentColor" fill="none" opacity=".4"/><path transform="rotate('+(+p.azimuth||0)+' 60 55)" d="M60 21L50 74L60 66L70 74Z" fill="#e69f18"/><path d="M158 83H285" stroke="currentColor"/><path d="M171 80h75" transform="rotate(-'+(+p.tilt||0)+' 171 80)" stroke="#d99c27" stroke-width="8"/></svg>'
  });
  this.check();
 }
 async import(file){
  if(!file)return;
  try{
   const obj=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
   const a=migrate(obj,this.h);delete a.guide440;
   if(!Array.isArray(a.planes)||!a.planes.length||!Array.isArray(a.inverters))throw Error("Profil?");
   if(obj.schema!==2){
    for(const [k] of fieldDefs)if(!(k in obj))a[k]=this.a[k];
    for(const k of ['bat_flip','ac_flip','grid_flip','import_flip','export_flip','per_device'])if(!(k in obj))a[k]=this.a[k];
    for(const i of a.inverters)i.sensor=i.sensor||this.a.inverters.find(v=>v.name===i.name)?.sensor||"";
    if(a.batteries[0]&&this.a.batteries[0])for(const k of ['power','soc','flip'])a.batteries[0][k]=this.a.batteries[0][k];
   }
   if(!Array.isArray(a.batteries)||a.planes.some(p=>!p||!/^[-a-zA-Z0-9_]+$/.test(p.id)||['constructor','prototype','__proto__'].includes(p.id)||p.months&&!Array.isArray(p.months)))throw Error('Profil-ID / Monate');
   if(a.inverters.some(v=>!v||!/^[-a-zA-Z0-9_]+$/.test(v.id)||['constructor','prototype','__proto__'].includes(v.id)||!v.parts||typeof v.parts!=='object')||a.batteries.some(b=>!b))throw Error(this.T('Ungültige Komponenten','Invalid components'));
   const previous=this.a;
   runtime(a,this.h);this.a=a;this.message='Import · '+file.name+this.T(' · Entwurf prüfen und speichern',' · Review draft and save');try{this.render()}catch(error){this.a=previous;this.render();throw error}
  }catch(e){this.note(e.message)}
 }
 note(s){this.message=this.T(s,english(s));this.shadowRoot.querySelector('footer div').textContent=this.message}
 async save(target){
  if(this.busy||this.a?.guide440)return;
  this.busy=true;
  const form=this.shadowRoot.querySelector('.wrap');form.inert=true;this.note('…');
  try{
   if(!target){
    const a=this.a;
    if(a.grid_mode==='split'&&(!a.import||!a.export||a.import===a.export))throw Error(this.T('Zwei unterschiedliche Sensoren für Bezug und Einspeisung wählen','Select distinct import and export sensors'));
    for(const k of gridMode(a)==='signed'?['grid']:['import','export']){
     const u=this.h.states?.[a[k]]?.attributes?.unit_of_measurement;
     if(u&&!['w','kw'].includes(u.toLowerCase().trim()))throw Error(a[k]+' · W / kW');
    }
    syncIdle(this.a);
    for(const src of this.a.sources||[])if(src.active&&src.side==='DC'&&(src.count||src.learn)&&!src.convert)throw Error(src.name+' · '+this.T('DC-Umrechnung aktivieren oder Summe und Lernen abwählen','Enable conversion or disable inclusion and learning'));
    for(const src of this.a.sources||[])if(src.active)for(const id of src.meters){
     const u=this.h.states?.[id]?.attributes?.unit_of_measurement;
     if(u&&!['w','kw'].includes(u.toLowerCase().trim()))throw Error(id+' · W / kW');
    }
   }const args={revision:this.d.revision};
   const result=await rpc(this.h,target?'restore':'save',target?{...args,target}:{...args,plant:structuredClone(this.a)});
   if(!result.plant||!result.synced)throw Error('Keine Bestätigung');
   if(result.revision!==this.d.revision&&this.d.plant)this.d.versions=[...this.d.versions,[this.d.revision,this.d.synced]].slice(-10);
   this.d={...this.d,...result};this.a=structuredClone(result.plant);
   this.message='✓ '+stamp(result.synced/1000)+' · v'+result.revision+' · '+this.T('Jetzt HA-Karte speichern','Save HA card now');
   this.render();
   const config={...this.raw,central:true,sync_id:result.synced,revision:result.revision};
   for(const k of [...Object.keys(this.a),'vordach','vordach_aktiv','channels','devices','bat','soc','bat_flip','auto_learn','capacity','battery_model','battery_max_kw'])delete config[k];
   Object.assign(config,{type:this.raw.type||'custom:'+TAG,central:true,sync_id:result.synced,revision:result.revision});
   this.raw=config;this.dispatchEvent(new CustomEvent('config-changed',{detail:{config},bubbles:true,composed:true}));
  }catch(e){this.note('⚠ '+(e.message||'Backend'))}finally{form.inert=false;this.busy=false}
 }
 wizardAction(act,k,i){
  const a=this.a,t=this.T.bind(this);
  if(act==='wizard'){
   this.before440=structuredClone(a);
   a.guide440={step:1,inv:{id:uid(),active:true,name:t('Wechselrichter ','Inverter ')+(a.inverters.length+1),limit:.8,kind:'Micro',parts:{},inputs:2},mode:'none',meters:[],dc:{meters:[]},dcLoss:3,hybrid:false,signals:{}};
   this.newArray();
  }
  if(act==='cancel440'){this.a=this.before440;this.before440=null}
  if(act==='back440')a.guide440.step--;
  if(act==='next440'||act==='more440'){
   const w=a.guide440,v=w.inv;
   if(w.step===2&&(!v.name?.trim()||!(v.limit>0)||!(Number.isInteger(v.inputs)&&v.inputs>0)))return this.note(t('Name, AC-Grenze und Eingänge prüfen','Check name, AC limit and inputs'));
   if(w.step===3){
    const p=a.planes.find(x=>x.id===w.use)||w.plane;
    if(w.use!=='skip'){
     if(!p.name?.trim()||!(w.power>0)||!(p.azimuth>=0&&p.azimuth<=360&&p.tilt>=0&&p.tilt<=90))return this.note(t('Fläche und kWp prüfen','Check array and kWp'));
     if(!w.use)a.planes.push(p);
     v.parts[p.id]=w.power;
     w.signals[p.id]={sensor:p.sensor||'',side:p.side||'AC'};
     (v.port??={})[p.id]=w.channel||'';
    }
    if(!Object.keys(v.parts).length&&v.kind!=='Hybrid')return this.note(t('Mindestens eine Fläche zuordnen','Assign at least one array'));
    this.newArray();w.use='skip';
    if(act==='more440'){w.use='';this.render();return}
   }
   if(w.step===4){
    if(w.mode==='array'&&!Object.values(w.signals).some(p=>p.sensor))return this.note(t('Mindestens einen Flächensensor wählen','Choose at least one array sensor'));
    if((w.mode==='total'&&!w.meters?.length)||(w.mode==='dc'&&!w.dc?.meters?.length))return this.note(t('Gesamtzähler auswählen','Select a site meter'));
    if(w.mode==='dc'&&(!(w.dcLoss>=0&&w.dcLoss<100)||w.dcLoss===null))return this.note(t('DC-Wandlungsverlust prüfen','Check DC conversion loss'));
    if(w.mode==='own'&&!v.sensor)return this.note(t('Reine AC-Leistung auswählen','Choose PV-only AC'));
    if(w.mode==='shared'&&!a.sources.some(s=>s.id===w.source))return this.note(t('Quelle auswählen','Select source'));
    if(w.mode!=='own')delete v.sensor;
   }
   if(w.step===5){
    if(w.mode==='array')for(const p of a.planes)if(v.parts[p.id])Object.assign(p,w.signals[p.id]);
    if(w.mode==='shared')a.sources.find(s=>s.id===w.source).links[v.id]=true;
    if(['own','total','dc'].includes(w.mode)){
     const meters=w.mode==='own'?[v.sensor]:w.mode==='dc'?w.dc.meters:w.meters;
     const existing=a.sources.find(s=>s.meters.length===meters.length&&meters.every(id=>s.meters.includes(id)));
     if(existing){
      if(existing.side!==(w.mode==='dc'?'DC':'AC'))return this.note(t('Diese Sensoren sind bereits auf einer anderen Messseite zugeordnet. Quelle im Editor prüfen.','These sensors already belong to a different meter side. Review the existing source.'));
      existing.links[v.id]=true
     }else a.sources.push({...newSource(['own','dc'].includes(w.mode)?v.name:t('PV gesamt','Total PV')),meters,links:{[v.id]:true},...(w.mode==='dc'?{side:'DC',convert:true,loss:w.dcLoss,hybrid:!!w.hybrid}:{})});
    }
    a.inverters.push(v);delete a.guide440;this.before440=null;this.planeView=false;this.open=v.id;
   }else w.step++;
  }
  if(act==='view440'){this.planeView=k==='planes';this.open='plant440'}
  if(act==='jump440'){this.planeView=k==='planes';this.open=a[k][+i].id}
  if(act==='copy440'){
   const copy=structuredClone(a.planes[+i]);copy.id=uid();copy.name+=t(' · Kopie',' · Copy');
   copy.sensor='';copy.channel='';copy.learn=false;copy.freeze=false;delete copy.reset;
   a.planes.push(copy);this.planeView=true;this.open=copy.id
  }
  if(act==='link440'){
   const v=a.inverters[+i],root=this.shadowRoot;
   const choice=root.querySelector('[data-pick="'+i+'"]').value;
   const kw=Number(root.querySelector('[data-kw="'+i+'"]').value);
   if(!(kw>0))return this.note(t('Bitte kWp eingeben','Enter kWp'));
   const p=a.planes.find(p=>p.id===choice)||{id:uid(),name:'PV '+(a.planes.length+1),active:true,tilt:30,azimuth:180,months:Array(12).fill(0)};
   if(!choice)a.planes.push(p);
   v.parts[p.id]=kw;this.planeView=!choice;this.open=choice?v.id:p.id;
  }
  if(act==='unlink440'){
   const v=a.inverters[+i];delete v.parts[k];if(v.port)delete v.port[k];this.open=v.id
  }
  this.render()
 }
 newArray(){
  const w=this.a.guide440;
  w.use='';w.power='';w.channel='';
  w.plane={id:uid(),name:'PV '+(this.a.planes.length+1),active:true,tilt:30,azimuth:180,months:Array(12).fill(0)};
 }

 clickAction(e){
  const b=e.target.closest('button');if(!b)return;
  e.preventDefault();
  const {act,k,i}=b.dataset,a=this.a;
  if(act==='copy472'){copyExample472(b,b.closest('.example472')?.querySelector('pre'),language(this.raw,this.h)!=='de');return}
  if(act==='setup472'||act==='setupBack472'||act==='setupNext472'||act==='setupAdvanced472'){
   if(act==='setup472')this.setupStep=0;
   else if(act==='setupAdvanced472')this.setupStep=null;
   else this.setupStep=Math.max(0,Math.min(7,(this.setupStep??0)+(act==='setupNext472'?1:-1)));
   this.open=null;this.render();this.shadowRoot.querySelector('.wrap').scrollTop=0;return
  }
  if(act==='hybrid472'){
   const src=a.sources[+i];
   if(src&&hybridSuggestion472(a,src)){src.hybrid=true;this.render()}
   return
  }
  if(act==='battery472'){
   const bat=a.batteries[+i];
   if(bat&&batterySuggestion472(a,bat)!==null){bat.included=batterySuggestion472(a,bat);this.render()}
   return
  }
  if(act?.startsWith('v450-'))return change450(this,act.slice(5),i,k);
  if(act==='wizard'||act?.endsWith('440'))return this.wizardAction(act,k,i);
  if(act==='save')return this.save();
  if(act==='saved')return download('PV-Optimizer-v'+this.d.revision+'.json',this.d.plant);
  if(act==='revert'&&confirm(this.T('Offene Änderungen verwerfen?','Discard unsaved changes?'))){this.a=structuredClone(this.d.plant);this.message=this.T('Gespeicherten Stand geladen','Saved version loaded');this.render();return}
  if(act==='restore')return confirm(this.T('Entwurf ersetzen und sofort zentral wiederherstellen? Revision ','Replace draft and immediately restore saved revision ')+i+'?')&&this.save(+i);
  if(act==='import')return this.shadowRoot.querySelector('input[type=file]').click();
  if(act==='export')syncIdle(a);if(act==='export')return download('Meine-Anlage.json',a);
  if(act==='add'){
   a[k].push(k==='sources'?newSource('PV '+(a[k].length+1)):k==='planes'?{id:uid(),name:'PV '+(a[k].length+1),tilt:30,azimuth:180,months:Array(12).fill(0)}:k==='inverters'?{id:uid(),name:this.T('WR ','Inverter ')+(a[k].length+1),limit:.8,parts:{}}:pack(this.T('Speicher','Battery')));
   this.open=a[k].at(-1).id
  }
  if(act==='reset'){at(a,k).reset=Date.now();this.note('Reset · '+k);return}
  if(act==='delete'&&confirm(this.T('Komponente aus Entwurf entfernen?','Remove from draft?'))){
   const [old]=a[k].splice(+i,1);
   if(k==='planes')for(const v of a.inverters){delete v.parts[old.id];if(v.port)delete v.port[old.id]}
   if(k==='inverters')for(const s of a.sources)delete s.links[old.id];
   if(k==='inverters')for(const v of a.batteries)if(v.link===old.id)v.link='';
  }
  this.render()
 }
 layoutSetup472(){
  const root=this.shadowRoot,t=this.T.bind(this),step=this.setupStep,wrap=root.querySelector('.wrap');
  const titles=t('Standort & Wetter|Wechselrichter & Dachflächen|PV-Erzeugungsmessung|Speicher (optional)|Netzanschluss|Hausverbrauch & Helper|Plausibilität prüfen|Zusammenfassung','Site & weather|Inverters & arrays|PV generation meters|Storage (optional)|Grid connection|Home load & helpers|Validate|Review').split('|');
  const desc=t('Standort prüfen. Wetterdaten werden nach dem Speichern geladen.|Lege die Wechselrichter mit ihren Dachflächen an. Der Wechselrichter-Assistent führt durch Typ, Technik, Flächen und Messung. Ergänze bei Bedarf weitere Geräte.|Wähle reine AC-/DC-PV-Leistung oder Hybrid AC mit Batteriekorrektur. Der saldierte AC-Wert gehört auch zur Hausbilanz.|Ohne Speicher einfach weiter. Für einen unabhängigen AC-Speicher keine Hybrid-Zuordnung setzen.|Wähle einen vorzeichenbehafteten Sensor oder zwei getrennte Sensoren. Prüfe unten die Live-Vorschau.|Ordne einen Hausleistungssensor zu oder nutze die berechnete Bilanz. Tageszähler und Temperatur sind optional. Die Vorlagen helfen bei der Erstellung in Home Assistant.|Prüfe den noch ungespeicherten Entwurf mit den aktuellen Sensorwerten. Hinweise ändern keine Werte. Wetter und Verbrauchsprofil werden nach dem Speichern geprüft.|Kontrolliere die Zuordnungen. Erst Speichern & synchronisieren schreibt die Anlage zentral.','Check the site. Weather loads after saving.|Add inverters and their arrays. The inverter assistant covers type, hardware, arrays and meters. Add further devices if needed.|Select PV-only AC/DC or hybrid AC with battery correction. Assign signed net AC for home balance too.|Continue if there is no battery. Do not select hybrid inclusion for independent AC storage.|Choose one signed meter or two separate meters. Check the live preview below.|Assign a home meter or use calculated balance. Daily counters and temperature are optional. Example templates help you create helpers in Home Assistant.|Check the unsaved draft using current readings. Hints do not alter readings. Weather and load history are checked after saving.|Review the assignments. Only Save & sync writes the central profile.').split('|');
  const ids=['site','plant440','sources','batteries','network','meters'];
  const selected=step<6?root.getElementById(ids[step]):null;
  const panel=document.createElement('section');panel.className='setup472';
  panel.innerHTML='<header><small>'+t('Einrichtung · Schritt ','Setup · Step ')+(step+1)+'/8</small><h2>'+esc(titles[step])+'</h2><progress max="8" value="'+(step+1)+'"></progress><p>'+esc(desc[step])+'</p><p class="steps472">'+titles.map((v,i)=>i===step?'<strong>'+esc(v)+'</strong>':esc(v)).join(' · ')+'</p></header>';
  if(selected){selected.open=true;panel.append(selected)}
  if(step===2){
   const ac=root.querySelector('[data-sel=ac]')?.closest('label');
   const flip=root.querySelector('[data-path=ac_flip]')?.closest('label');
   // The existing measurement is available at the same time as the hybrid hint.
   if(this.a.inverters.some(v=>v.active!==false&&(v.kind==='Hybrid'||v.canopy))||this.a.ac){
    const box=document.createElement('div');box.className='draft472';
    box.innerHTML='<h3>'+t('Hybrid-AC · Hausbilanz','Net hybrid AC · Home balance')+'</h3><p>'+t('Saldierter AC-Wert mit Batterie. Plus bedeutet Abgabe, Minus Netzladung. Erst wenn dieser Sensor den Wechselrichter umfasst, gilt der Haken bei der PV-Quelle.','Net AC including storage. Positive means output, negative grid charging. Only enable inclusion if this sensor covers the PV source.')+'</p>';
    if(ac)box.append(ac);if(flip)box.append(flip);panel.append(box)
   }
  }
  if(step===5){
   selected?.querySelector('#network')?.remove();
   panel.insertAdjacentHTML('beforeend','<details class="draft472"><summary>'+t('Helper-Beispiele für Hausleistung und Tagesenergie','Home load and daily energy helper examples')+'</summary>'+templateLibrary472(this.T('de','en')!=='de',true)+'</details>');
  }
  if(step>=6)panel.insertAdjacentHTML('beforeend','<div class="draft472" data-draft472 role="status"></div>');
  const button=(act,txt,cls='')=>'<button type="button" class="'+cls+'" data-act="'+act+'">'+esc(txt)+'</button>';
  const footer=document.createElement('footer');
  footer.innerHTML='<div role="status">'+esc(this.message)+'</div><div class="setupnav472">'+(step?button('setupBack472',t('Zurück','Back')):'')+(step===7?button('save',t('Speichern & synchronisieren','Save & sync'),'primary'):button('setupNext472',t('Weiter','Next'),'primary'))+'</div>'+button('setupAdvanced472',t('Erweiterter Editor · Entwurf behalten','Advanced editor · Keep draft'));
  // Keep the existing hero for preview code; only the selected section is attached.
  const hero=wrap.querySelector('.hero');hero.hidden=true;
  wrap.replaceChildren(hero,panel,footer);
  if(this.open){
   const target=root.getElementById(this.open);
   for(let node=target;node;node=node.parentElement)if(node.tagName==='DETAILS')node.open=true;
  }
 }
 checkSetup472(){
  const a=this.a,t=this.T.bind(this),root=this.shadowRoot;
  if(!a||a.guide440)return;
  const update=(el,html)=>{if(el._html472!==html){el._html472=html;el.innerHTML=html}};
  root.querySelectorAll('[data-hybrid472]').forEach(el=>{
   const i=+el.dataset.hybrid472,src=a.sources[i];
   if(!src)return;
   const proposal=hybridSuggestion472(a,src);
   const detail=src.hybrid&&!a.ac?t('⚠ Hybrid-AC-Sensor fehlt. Unter Messwerte zuordnen oder Haken prüfen.','⚠ Net hybrid AC sensor missing. Assign it under Meters or review inclusion.'):src.hybrid?t('Der PV-Ertrag zählt weiterhin zur PV-Summe. In der Hausbilanz wird er über den Hybrid-AC-Saldo erfasst.','PV remains in total generation. Home balance uses net hybrid AC.'):t('Bei einem reinen AC-Wechselrichter bleibt diese Option aus.','Leave off for a PV-only AC inverter.');
   update(el,'<small>'+esc(detail)+'</small>'+(proposal&&!src.hybrid?'<p>'+t('Vorschlag: Diese Quelle ist einem Hybridgerät zugeordnet. Bestätige nur, wenn der gewählte Hybrid-AC-Sensor genau dessen Ertrag enthält.','Suggestion: linked to a hybrid inverter. Confirm only if the selected net AC sensor includes its PV output.')+'</p><button type="button" data-act="hybrid472" data-i="'+i+'">'+t('Hybrid-Zuordnung übernehmen','Apply hybrid inclusion')+'</button>':''));
  });
  root.querySelectorAll('[data-battery472]').forEach(el=>{
   const i=+el.dataset.battery472,b=a.batteries[i];if(!b)return;
   const suggestion=batterySuggestion472(a,b);
   let detail=b.coupling==='AC'&&!b.link?t('Unabhängiger AC-Speicher. Eigener Leistungssensor, Wechselrichterzuordnung optional.','Standalone AC battery. Use its own power meter; inverter link optional.'):t('Nur übernehmen, wenn die Batterieleistung bereits im ausgewählten Hybrid-AC-Saldo steckt.','Enable only when battery power is already included in the selected net hybrid AC.');
   if(b.included&&!a.ac)detail+=' '+t('⚠ Hybrid-AC-Sensor fehlt.','⚠ Net hybrid AC missing.');
   update(el,'<small>'+esc(detail)+'</small>'+(suggestion!==null&&suggestion!==!!b.included?'<button type="button" data-act="battery472" data-i="'+i+'">'+(suggestion?t('Vorschlag: im Hybrid-Saldo enthalten','Suggestion: included in net hybrid AC'):t('Vorschlag: separater Speicher','Suggestion: separate storage'))+'</button>':''));
  });
  const panel=root.querySelector('[data-draft472]');if(!panel)return;
  try{
   const c=runtime(a,this.h),states=idleStates(c,this.h.states,Date.now()),v=live(c,states),en=language(this.raw,this.h)!=='de';
   const steps=commissioning({c,v,states,en,hist:new Map(),met:new Map(),now:Date.now()},{}).slice(0,3);
   const statuses=t('Plausibel|Offen|Prüfen|Fehler','Plausible|Pending|Review|Error').split('|');
   const icons=['✓','○','⚠','!'];
   const rows=steps.map(s=>'<h3>'+esc(s.title)+'</h3><ul>'+s.items.map(r=>'<li>'+icons[r.level]+' '+esc(statuses[r.level]+' · '+r.message)+'</li>').join('')+'</ul>').join('');
   const metrics='<p>'+esc(t('PV','PV')+' '+watt(v.pv)+' · '+t('Haus','Home')+' '+watt(v.house)+' · '+t('Netzbezug','Import')+' '+watt(v.imp)+' · '+t('Einspeisung','Export')+' '+watt(v.exp))+'</p>';
   const advisory='<p>'+t('Eine aus denselben Messwerten erzeugte Hausleistung ist keine unabhängige Kontrollmessung. Prüfe Abweichungen bei gleichmäßiger Last. Hinweise sind keine automatische Korrektur.','A home helper derived from the same readings is not an independent meter. Recheck under steady load. Hints are not automatic corrections.')+'</p>';
   const review=this.setupStep===7?'<h3>'+t('Anlagenentwurf','Site draft')+'</h3><p>'+esc(c.location)+' · '+c.inverters.length+' '+t('Wechselrichter','inverters')+' · '+c.planes.length+' '+t('Flächen','arrays')+' · '+fmt(sum(c.planes.map(p=>p.kwp)),3)+' kWp · '+c.batteries.length+' '+t('Speicher','batteries')+'</p><ul>'+a.sources.filter(s=>s.active!==false).map(s=>'<li>'+esc(s.name+' · '+s.side+' · '+s.meters.join(', ')+' · '+(s.hybrid?t('im Hybrid-Saldo','included in net hybrid AC'):t('eigene PV-Quelle','separate PV source')))+'</li>').join('')+'</ul><p>'+esc(t('Hybrid-AC','Net hybrid AC')+' · '+(a.ac||'–')+' · '+t('Haus','Home')+' · '+(a.house||t('Berechnet','Calculated'))+' · '+t('Netz','Grid')+' · '+(gridMode(a)==='signed'?a.grid||'–':(a.import||'–')+' / '+(a.export||'–')))+'</p>':'';
   update(panel,review+metrics+rows+advisory+'<p>'+t('Für Wetter und Verbrauchsprofil nach dem Speichern Diagnose → Inbetriebnahmeassistent öffnen.','After saving, open Diagnostics → Setup assistant for weather and load history.')+'</p>');
  }catch(e){update(panel,'<p>'+t('Entwurf unvollständig. Bitte vorherige Schritte prüfen.','Incomplete draft. Review the earlier steps.')+'</p>')}
 }

 T(de,en){const lang=language(this.raw,this.h);return lang==='de'?de:labelFor(lang,en)}
 render(){
  const a=this.a=prepareSources(this.a,this.h),t=this.T.bind(this),root=this.shadowRoot;
  locale=t('de-DE','en-GB');
  const opened=new Set([...root.querySelectorAll('details[open]')].map(e=>e.id)),scroll=root.querySelector('.wrap')?.scrollTop||0;
  const group=(id,label,html)=>'<details id="'+esc(id)+'" '+(opened.has(id)||id===this.open?'open':'')+'><summary>'+esc(label)+'</summary>'+html+'</details>';
  const btn=(act,text,k='',i='',cl='')=>'<button type="button" class="'+cl+'" data-act="'+act+'" data-k="'+k+'" data-i="'+i+'">'+esc(text)+'</button>';
  const wrap=(...x)=>'<div class="grid">'+x.join('')+'</div>';
  const field=(k,label,type='text',limits='')=>{
    let v=at(a,k)??'';
    const opts=Array.isArray(type);
    const attrs=' data-path="'+k+'" ';
    const input=opts?'<select'+attrs+'>'+type.map(o=>{const [key,label]=Array.isArray(o)?o:[o,o];return '<option value="'+esc(key)+'" '+(key===v?'selected':'')+'>'+esc(label)+'</option>'}).join('')+'</select>':'<input '+attrs+' type="'+type+'" '+limits+' value="'+esc(v)+'" '+(type==='checkbox'&&v!==false&&v!==''?'checked':'')+'>';
    return '<label>'+(type==='checkbox'?input+' '+label:label+input)+'</label>'
  };
  const n=(k,l)=>field(k,l,'number','step="any"'),check=(k,l)=>field(k,l,'checkbox');
  const range=(k,l,max)=>n(k,l)+field(k,'','range','min="0" max="'+max+'" aria-label="'+l+'"');
  const sensor=(k,l,u='p')=>'<label>'+esc(l)+'<ha-selector data-sel="'+k+'"></ha-selector><small data-live="'+k+'" data-unit="'+u+'"></small></label>';
  const learning=k=>check(k+'learn',t('Auto-Lernen','Auto learn'))+check(k+'freeze',t('Einfrieren','Freeze'))+btn('reset','Reset',k.slice(0,-1));
  function section(k,title,make){
    const plant=['planes','inverters'].includes(k);
    const entries=a[k].map((p,j)=>{
      p.active??=true;
      const path=k+'.'+j+'.';
      return group(p.id,p.name+(p.active?'':' ○')+(k==='inverters'?' · '+(p.kind||'WR')+' · '+fmt(Object.values(p.parts).reduce((a,b)=>a+b,0),3)+' kWp':k==='planes'?' · '+p.azimuth+'° / '+p.tilt+'°':''),check(path+'active',t('Aktiv','Active'))+field(path+'name','Name')+make(p,path,j)+btn('delete',t('Entfernen','Remove'),k,j,'danger'))
    }).join('');
    const body=entries+(k==='inverters'?btn('wizard',t('+ Wechselrichter einrichten','+ Set up inverter'),'','','primary'):btn('add','+ '+(k==='sources'?t('PV-Quelle hinzufügen','Add PV source'):title),k));
    return plant?body:group(k,title+' · '+a[k].length,body)
  }
  let html='<div class="hero"></div>'+wrap(btn('import','Import JSON'),btn('export','Export JSON'))+'<input hidden type="file" accept=".json">';
  html+='<div class="status440" data-status440></div>';if(this.direct)html+=btn('setup472',t('Geführte Einrichtung öffnen','Open guided setup'));if(!this.direct)html+=group('general',t('Allgemein','General'),'<label>'+t('Sprache der Karte','Card language')+'<select data-lang="true">'+[['auto','Home Assistant'],['de','Deutsch'],['en','English'],["fr", "Français"],["es", "Español"],["it", "Italiano"],["nl", "Nederlands"],["pl", "Polski"],["pt", "Português"]].map(([k,l])=>'<option value="'+k+'" '+((this.raw.pv_language||'auto')===k?'selected':'')+'>'+l+'</option>').join('')+'</select></label>');
  html+=group('site',t('Standort & Wetter','Site & weather'),field('location',t('Ort','Site'))+field('location_source',t('Standortquelle','Location source'),[['ha','Home Assistant'],['profile',t('Eigene Koordinaten','Custom coordinates')]])+wrap(n('lat','Latitude'),n('lon','Longitude'))+check('weather','Open-Meteo')+check('gfs',t('GFS-Vergleich · ein zusätzlicher Abruf pro Archivabend','Compare GFS · one extra request per archive evening'))+'<p>'+t('Nur Standort und Winkel gehen an den Wetterdienst. Eigene Koordinaten gelten bei manueller Standortwahl.','Only site and angles go to the weather service. Coordinates apply in custom mode.')+'</p>');
  const arrays=section('planes',t('Teilfläche','Array'),(p,k,j)=>{
   p.months??=Array(12).fill(0);p.correct??=true;p.side??='AC';p.start??=0;p.end??=24;p.fromAz??=0;p.toAz??=360;p.height??=90;
   const owners=a.inverters.map((v,i)=>[v,i]).filter(([v])=>v.parts[p.id]);
   const current=this.d.snow?.[p.id];
   const snow=group('winter'+j,t('Schneebedeckung · sofort','Snow cover · immediate'),
   '<p>'+t('Verlust in % · −1 Automatik, 0 frei, 100 bedeckt. Nur für gespeicherte Flächen.','Loss % · −1 auto, 0 clear, 100 covered. Saved arrays only.')+'</p>'+
   '<label>%<input type="number" min="-1" max="100" data-cover="'+j+'" value="'+(current?.end>Date.now()/1000?current.loss:-1)+'"></label><label>h<input data-duration="'+j+'" type="number" min="1" max="168" value="12"></label>'+
   (current?.end>Date.now()/1000?'<small>'+stamp(current.end)+'</small>':'')+btn('v450-snow',t('Jetzt anwenden','Apply now'),'',j))
   return snow+(owners.length>1?'<p>⚠ '+t('Gemeinsam genutzt. Änderungen gelten für alle aufgeführten Geräte.','Shared array. Changes affect all listed units.')+'</p>':'')+owners.map(([v,i])=>wrap(btn('jump440',v.name+' →','inverters',i),n('inverters.'+i+'.parts.'+p.id,'kWp'))).join('')+btn('copy440',t('Fläche duplizieren','Duplicate array'),'',j)+'<p>'+t('Bei einem Mikro-Wechselrichter mit gleicher Ausrichtung genügt eine Fläche. Strings und MPPTs mit eigener Messung getrennt anlegen. Bei Ost und West am selben Gerät nur den gemeinsamen AC-Wert beim Wechselrichter eintragen. kWp dort je Fläche zuordnen.','One orientation per array. Split separately measured strings. Assign kWp under inverter.')+'</p><div data-angle="'+j+'"></div>'+wrap(range(k+'azimuth',t('Azimut °','Azimuth °'),360),range(k+'tilt',t('Neigung','Tilt')+' °',90))+group(p.id+'-learn',t('Messpunkt & Lernen · optional','Meter & learning · optional'),field(k+'point',t('Messpunkt','Meter'),['PV','String','MPPT','Module'])+field(k+'channel',t('DC / MPPT (optional)','DC / MPPT (optional)'))+field(k+'side','Signal',['AC','DC'])+sensor(k+'sensor',t('Nur diese Fläche','This array only'))+learning(k))+group(p.id+'-shade',t('Verschattung','Shade'),check(k+'correct',t('Korrektur aktiv','Corrections enabled'))+wrap(n(k+'loss',t('System % (leer = global)','System % (empty = global)')),n(k+'extra_loss',t('Zusatz %','Extra %')))+wrap(n(k+'start',t('Ab Stunde','From hour')),n(k+'end',t('Bis Stunde','To hour')),n(k+'fromAz',t('Azimut ≥','Azimuth ≥')),n(k+'toAz',t('Azimut <','Azimuth <')),n(k+'height',t('Sonnenhöhe bis °','Max elevation °')),n(k+'shade',t('Schatten %','Shade %')))+'<p>'+t('Monatsverluste in % gelten im selben Zeit- und Sonnenfenster. Zwischen Monatsmitten wird interpoliert.','Monthly % applies within the same time and sun window. Mid-month values interpolate.')+'</p>'+wrap(...p.months.map((_,m)=>n(k+'months.'+m,new Date(2026,m,1).toLocaleString(locale,{month:'short'})))))
  });
  const devices=section('inverters',t('Wechselrichter','Inverter'),(p,k,j)=>{

   return wrap(field(k+'kind',t('Typ','Type'),['Micro','String','Hybrid','Other']),field(k+'brand',t('Hersteller','Manufacturer')),field(k+'model',t('Modell','Model')),n(k+'limit','AC max · kW'),n(k+'inputs',t('Eingänge','Inputs')))+
    '<h3>'+t('Zugeordnete Teilflächen','Linked arrays')+'</h3>'+
    a.planes.map((x,i)=>!p.parts[x.id]?'':'<div class="sub440">'+check('planes.'+i+'.active',t('Dachfläche aktiv','Array active'))+(a.inverters.filter(v=>v.parts[x.id]).length>1?'<small>⚠ '+t('Gemeinsam für ','Shared by ')+esc(a.inverters.filter(v=>v.parts[x.id]).map(v=>v.name).join(', '))+'</small>':'')+btn('jump440',x.name+' · '+x.azimuth+'° / '+x.tilt+'° →','planes',i)+wrap(n(k+'parts.'+x.id,'kWp'),field(k+'port.'+x.id,t('DC / MPPT (optional)','DC / MPPT (optional)')))+'<small>'+t('Nur Bezeichnung, z. B. DC1. Keine Entität.','Label only, e.g. DC1. No entity.')+'</small>'+btn('unlink440',t('Zuordnung lösen','Unlink'),x.id,j)+'</div>').join('')+
    '<small>'+esc(a.batteries.filter(b=>b.link===p.id).map(b=>b.name).join(' · '))+'</small>'+
    group('assign'+p.id,t('Teilfläche hinzufügen','Add array'),'<select data-pick="'+j+'"><option value="">'+t('Neue Fläche','New array')+'</option>'+a.planes.filter(x=>!p.parts[x.id]).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join('')+'</select><label>kWp<input type="number" step="any" min="0" data-kw="'+j+'"></label>'+btn('link440',t('Zuordnen','Assign'),'',j))+
    group('meter'+p.id,t('Messung & Lernen · optional','Metering & learning · optional'),sensor(k+'sensor',t('Nur reine AC-Erzeugung dieses Geräts','PV-only AC from this device'))+learning(k));
  });
  html+=group('plant440',t('Meine PV-Anlage','My PV system'),wrap(btn('view440',t('Wechselrichter','Inverters'),'inverters','',this.planeView?'':'primary'),btn('view440',t('Dachflächen','Arrays'),'planes','',this.planeView?'primary':''))+
   '<p>'+t('Pro Gerät die installierten kWp verteilen. Einzelmessungen sind optional. Gemeinsame Zähler unter Energiebilanz zuordnen.','Allocate installed kWp per device. Individual meters are optional. Assign shared meters under Energy balance.')+'</p>'+(this.planeView?arrays:devices));

  html+=section('batteries',t('Speicher','Battery'),(b,k)=>field(k+'model',t('Modell','Model'))+field(k+'coupling',t('Kopplung','Coupling'),['AC','DC'])+field(k+'link',t('WR','Inverter'),[['','–'],...a.inverters.map(v=>[v.id,v.name])])+check(k+'included',t('Bereits im AC-Saldo enthalten','Included in hybrid AC'))+'<div data-battery472="'+k.split('.')[1]+'"></div>'+wrap(...['gross','net','in_kw','out_kw','min','max','eff'].map((x,i)=>n(k+x,(t('Brutto kWh|Netto kWh|Laden kW|Entladen kW|Min SOC|Max SOC|Wirkungsgrad %','Gross kWh|Net kWh|Charge kW|Discharge kW|Min SOC|Max SOC|Efficiency %')).split('|')[i])))+sensor(k+'soc','SOC','s')+sensor(k+'power',t('Saldo (+ Entladen)','Net (+ discharge)'))+check(k+'flip',t('Positiv bei Ladung','Positive on charge'))+'<p>'+t('Alternativ zwei positive Leistungen wählen.','Alternatively select two positive powers.')+'</p>'+sensor(k+'charge','IN')+sensor(k+'discharge','OUT')+sensor(k+'ein','IN kWh','e')+sensor(k+'eout','OUT kWh','e'));
  let energyFields=section('sources',t('PV-Erzeugungsquellen','PV generation sources'),(p,k)=>
   sensor(k+'meters',t('Leistungssensor(en) · W oder kW','Power meter(s) · W or kW'))+
   '<p>'+t('Gesamtzähler oder einzelne Geräte. DC1 und DC2 desselben Geräts gemeinsam auswählen. Für einen gemeinsamen AC-Saldo mit Batterie wähle Hybrid AC mit Batteriekorrektur.','Use a total meter or separate devices. Select DC1 and DC2 on the same unit together. For shared AC including storage select Hybrid AC with battery correction.')+'</p>'+
   field(k+'side',t('Messseite / Messart','Meter side / type'),[['AC',t('AC · reine PV','AC · PV only')],['DC',t('DC · reine PV','DC · PV only')],['HYBRID_AC',t('Hybrid AC · Batteriekorrektur','Hybrid AC · battery correction')]])+
   '<div data-conversion="'+k+'"><div data-only-dc>'+check(k+'convert',t('DC in AC-Äquivalent umrechnen','Convert DC to AC equivalent'))+'</div>'+
   '<div data-loss>'+wrap(field(k+'loss',t('Wandlungsverlust (%)','Conversion loss (%)'),'number','min="0" max="99.9" step="0.1"'),field(k+'loss','%','range','min="0" max="99.9" step="0.1"'))+'</div>'+
   '<small data-dc-hint>'+t('Schätzung für die PV-Summe. Direkte DC-Ladung und Teillast können abweichen. Ohne Umrechnung nur als Vergleich verwenden und Summe sowie Lernen abwählen.','Estimate for total PV. Direct DC charging and partial loads can differ. Without conversion, use for comparison only and disable inclusion and learning.')+'</small></div>'+
   '<div data-mixed="'+k+'"><p>'+t('Ein vorzeichenbehafteter AC-Saldo für genau einen zugeordneten Wechselrichter. Unter Speicher alle enthaltenen Akkus diesem Wechselrichter zuordnen und „Bereits im AC-Saldo enthalten“ aktivieren. Der DC-Wirkungsgrad wird in beiden Richtungen berücksichtigt; reine AC-Speicher benötigen keine zweite Umrechnung. Die Schätzung wird separat gespeichert. Abweichungen bis 50–150 W bei aktivem Speicher können als 0 gelten.','One signed AC meter for one linked inverter. Link every included battery and enable Included in hybrid AC. DC conversion is applied in both directions; AC batteries need no extra conversion. Estimates are stored separately. Residuals within 50–150 W during battery activity may count as zero.')+'</p>'+
   check(k+'flip',t('AC-Abgabe negativ (bei eigenem AC-Sensor)','Negative AC output (when using a separate meter)'))+
   '<small>'+t('Ist der Sensor identisch mit Hybrid-AC unter Messwerte, gilt dessen Vorzeichen. Tagesertrag nur aus unabhängiger PV-Energie, ohne Batterie.','When the sensor is also the net AC meter under Meters, its polarity applies. Daily energy must be independent PV energy, excluding batteries.')+'</small></div>'+
   '<p data-estimate="'+k+'"></p>'+
   sensor(k+'day',t('Optional · reiner PV-Tagesertrag (Hybrid: AC-Äquivalent)','Optional · PV-only daily yield (hybrid: AC equivalent)'),'e')+
   check(k+'count',t('Zur PV-Summe hinzufügen','Include in total PV'))+
   check(k+'hybrid',t('Bereits im Hybrid-AC-Saldo der Hausbilanz enthalten','Already included in net hybrid AC for home balance'))+
   '<div data-hybrid472="'+k.split('.')[1]+'"></div>'+
   check(k+'quiet',t('PV-Ruhemodus für alle Leistungssensoren dieser Quelle','PV idle mode for all power meters in this source'))+
   check(k+'quiet_unavailable',t('Nachts „nicht verfügbar“ als 0 W werten','Treat unavailable as 0 W at night'))+
   '<small>'+t('Nur mit PV-Ruhemodus für reine PV-Leistung. Bei Sonnenhöhe ≤ 0° zählt der angenommene Nullwert auch in der Aufzeichnung. Ein nächtlicher Ausfall bleibt dabei unerkannt.','Requires PV idle mode and PV-only power. At solar elevation ≤ 0°, assumed zeros also count in history. This may hide overnight outages.')+'</small>'+
   '<p>'+t('Welche Wechselrichter deckt die Quelle vollständig ab? Für Auto-Lernen alle zugehörigen Geräte markieren.','Which inverters are fully covered? Select all covered units for learning.')+'</p>'+
   wrap(...a.inverters.map(i=>check(k+'links.'+i.id,esc(i.name))))+learning(k));
  a.grid_mode??=gridMode(a);
  const modes=[['signed',t('Gemeinsamer Netzleistungssensor','Single signed grid meter')],['split',t('Getrennter Bezug und Einspeisung','Separate import and export')]];
  if(gridMode(a)==='split')modes.reverse();
  const connection=group('network',t('Netzanschluss','Grid connection'),
   field('grid_mode',t('Messmethode','Meter arrangement'),modes)+
   '<div data-grid-mode="signed">'+sensor('grid',t('Netzleistung mit Vorzeichen','Signed grid power'))+
   check('grid_flip',t('Einspeisung positiv / Bezug negativ','Positive export / negative import'))+
   '<p>'+t('Ohne Haken bedeutet Plus Bezug und Minus Einspeisung.','Unchecked means positive import and negative export.')+'</p></div>'+
   '<div data-grid-mode="split">'+sensor('import',t('Netzbezug · W / kW','Grid import · W / kW'))+
   check('import_flip',t('Bezug wird negativ gemeldet','Import is reported as negative'))+
   sensor('export',t('Einspeisung · W / kW','Grid export · W / kW'))+
   check('export_flip',t('Einspeisung wird negativ gemeldet','Export is reported as negative'))+
   '<p>'+t('Positive Einzelwerte ohne Haken übernehmen. Die jeweils inaktive Richtung muss 0 liefern.','Leave positive readings unchecked. The idle direction must report zero.')+'</p></div>'+
   '<p data-grid-preview style="padding:10px;border:1px solid #6093ac;border-radius:8px;font-variant-numeric:tabular-nums"></p>'+
   '<small>'+t('Saldo = Bezug − Einspeisung. Nur die gewählte Messmethode zählt. Tageszähler bleiben positiv.','Net = import − export. Only the selected method is used. Daily energy counters stay positive.')+'</small>');
  energyFields+=group('meters',t('Messwerte','Meters'),connection+sensor('site_day',t('Optional · Tagesertrag der gesamten Anlage (ersetzt Quellenzähler)','Optional · whole-site daily yield (overrides source counters)'),'e')+fieldDefs.filter(([x])=>!['grid','import','export','bat','soc','pv','pv_day','canopy_pv','canopy_day'].includes(x)).map(([x,l,u])=>sensor(x,t(x==='pv'?'PV gesamt':l,meterNames[x]||x),u)).join('')+check('ac_flip',t('Laden positiv','Charge positive')));
  energyFields+=group('quiet',t('PV-Ruhemodus','PV idle mode'),'<p>'+t('Nur Sensoren markieren, die bei 0 W nicht mehr senden. Bei Dunkelheit oder geringer Strahlung wird ein alter Nullwert toleriert.','Select PV sensors reporting only during production. Stale zero readings are tolerated in low light or darkness.')+'</p><div data-pv-idle></div>');
  html+=group('energy440',t('Energiebilanz & Sensoren','Energy balance & sensors'),energyFields);
  html+=group('learn',t('Prognose & Lernen','Forecast & learning'),field('mode',t('Modell','Model'),[['roof','GTI'],['learn','GHI']])+wrap(n('loss','System %'),n('ac_limit','AC max kW'),n('days',t('Tage','Days')),n('minimum',t('Mindesttage','Min days')),n('window','Plan h'))+sensor('block',t('Sperre bei Leistung ≠ 0','Block if power ≠ 0'))+learning('')+check('cloud_adjust',t('Wetterkorrektur nach Bewölkung · GTI','Cloud cover correction · GTI')));
  html+=group('climate450',t('Wetterkorrektur & Schnee','Weather & snow'),check('snow_auto',t('Schnee automatisch schätzen · GTI','Estimate snow · GTI'))+check('cloud_freeze',t('Wolkenfaktoren einfrieren','Freeze cloud factors'))+
   wrap(n('cloud_min',t('Mindesttage · 5','Min days · 5')),n('cloud_days',t('Zeitraum in Tagen · 0 = alle','Days · 0 = all')),n('cloud_up',t('Anhebung % · 25','Increase % · 25')),n('cloud_down',t('Absenkung % · 25','Decrease % · 25')))+btn('v450-resetcloud',t('Wetterlernen ab jetzt · Entwurf','Restart weather learning · draft'))+
   '<p>'+t('Leere Felder verwenden die angegebenen Standardwerte. Schneestatus je Dachfläche ändern.','Blank fields use shown defaults. Set snow status per array.')+'</p>');
  const versions=this.d.versions||[];
  html+=group('versions',t('Sicherung & Wiederherstellung','Backup & restore'),
   '<p>'+t('Gespeicherte Anlage','Saved plant')+' · '+(this.d.plant?'v'+this.d.revision+' · '+stamp(this.d.synced/1000,isEnglish(this.raw,this.h)):t('Noch nicht gespeichert','Not saved yet'))+'</p>'+
   wrap(this.d.plant?btn('saved',t('Anlage sichern · JSON','Back up plant · JSON')):'',btn('import',t('Sicherung laden · JSON','Load backup · JSON')),this.d.plant?btn('revert',t('Entwurf verwerfen','Discard draft')):'')+
   '<p>'+t('JSON enthält die Anlage mit Sensoren und inaktiven Komponenten. Nach dem Laden prüfen und speichern. Für Lernmodelle und Historie ein HA-Backup verwenden.','JSON includes sensors and inactive components. Review and save after loading. Use an HA backup for models and history.')+'</p>'+
   (versions.length?'<b>'+t('Vorherige Stände · direkt wiederherstellen','Previous versions · restore immediately')+'</b>'+versions.slice().reverse().map(([r,time])=>btn('restore','v'+r+' · '+stamp(time/1000,isEnglish(this.raw,this.h)),'',r)).join(''):'<p>'+t('Noch keine ältere Revision. Bei der nächsten gespeicherten Anlagenänderung erscheint der vorherige Stand hier.','No earlier revision yet. The next saved plant change adds the previous version here.')+'</p>'));
  html+=group('manage450',t('Revisionen verwalten','Manage revisions'),
    '<p>'+t('Sofort wirksam. Die Messhistorie bleibt erhalten. Vergleich mit','Immediate. Measurement history is retained. Compare against')+'</p>'+
    '<select data-compare>'+[this.d.revision,...versions.map(v=>v[0])].map(r=>'<option value="'+r+'">v'+r+'</option>').join('')+'</select><pre data-diff style="white-space:pre-wrap;max-height:210px;overflow:auto"></pre>'+
    wrap(btn('v450-keep',t('Limit ändern · ','Change limit · ')+(this.d.keep||10)),btn('v450-clear',t('Ungeschützte löschen','Clear unpinned')))+versions.slice().reverse().map(([r,ts])=>{
    const v=this.d.events?.find(e=>e.r===r)||{};
    return '<p><b>v'+r+' · '+esc(v.name)+' · '+stamp(ts/1000)+'</b><br>'+esc(v.changes?.join(', '))+'</p>'+wrap(...[['name','Name'],['pin',v.pin?'🔒 → 🔓':'🔓 → 🔒'],['diff',t('Vergleich','Compare')],['exportrev','JSON'],...(v.pin?[]:[['delete',t('Löschen','Delete')]])].map(([key,l])=>btn('v450-'+key,l,'',r)))
   }).join(''));
  const w=a.guide440;
  if(w){
   const v=w.inv,assigned=a.planes.filter(p=>v.parts[p.id]),title=t(['Typ','Technik','Teilflächen','Messung','Prüfen'],['Type','Hardware','Arrays','Meters','Review']);
   const review=assigned.map(p=>'<p>'+esc(p.name)+' · '+fmt(v.parts[p.id],3)+' kWp · '+esc(v.port?.[p.id]||'')+' · '+fmt(p.azimuth,0)+'° / '+fmt(p.tilt,0)+'°</p>').join('');
   const choices=[['none',t('Ohne eigene Messung','No dedicated meter')],['total',t('Gemeinsamer PV-Zähler · AC','Shared PV meter · AC')],['own',t('Wechselrichter · reine AC-Leistung','Inverter · PV-only AC')],['array',t('String, MPPT oder Modul','String, MPPT or module')]];
   if(v.kind!=='Micro')choices.push(['dc',t('Reine DC-Eingänge gemeinsam · AC-Äquivalent','PV-only DC inputs together · AC equivalent')]);
   if(a.sources.length)choices.push(['shared',t('Vorhandene Erzeugungsquelle','Existing generation source')]);
   html='<div class="hero"><small>'+w.step+' / 5 · '+t('Meine PV-Anlage','My PV system')+'</small><h2>'+title[w.step-1]+'</h2><progress max="5" value="'+w.step+'" style="width:100%"></progress></div>';
   const pan=(key,value,body)=>'<div data-choice="'+key+'" data-match="'+value+'">'+body+'</div>';
   if(w.step===1)html+=field('guide440.inv.kind',t('Wechselrichtertyp','Inverter type'),['Micro','String','Hybrid','Other'])+'<p>'+t('Micro für Mikro-Wechselrichter. Hybrid ist auch ohne aktive PV-Anschlüsse möglich.','Choose Micro for microinverters. Hybrid also supports storage-only installations.')+'</p>';
   if(w.step===2)html+=field('guide440.inv.name','Name')+wrap(field('guide440.inv.brand',t('Hersteller','Manufacturer')),field('guide440.inv.model',t('Modell','Model')),n('guide440.inv.limit','AC max · kW'),n('guide440.inv.inputs',t('Anzahl Eingänge','Input count')));
   if(w.step===3)html+=review+field('guide440.use',t('Fläche wählen','Select array'),[['',t('Neue Teilfläche','New array')],...a.planes.filter(p=>!v.parts[p.id]).map(p=>[p.id,p.name+(p.active===false?' ○':'')]),...(assigned.length||v.kind==='Hybrid'?[['skip',t('Ohne weitere Fläche','No further array')]]:[])])+
    pan('use','',field('guide440.plane.name','Name')+wrap(n('guide440.plane.azimuth',t('Azimut °','Azimuth °')),n('guide440.plane.tilt',t('Neigung °','Tilt °'))))+
    pan('use','!skip',wrap(n('guide440.power',t('Anteil an diesem Gerät · kWp','Capacity on this unit · kWp')),field('guide440.channel',t('DC / MPPT (optional)','DC / MPPT (optional)')))+btn('more440',t('Übernehmen und weitere Fläche hinzufügen','Apply and add another array')))+
    '<p>'+t('Süd = 180°, Ost = 90°. Verschattung später über Dachflächen einstellen.','South = 180°, east = 90°. Configure shade later under Arrays.')+'</p>';
   if(w.step===4)html+=field('guide440.mode',t('Wie wird gemessen?','Metering method'),choices)+
    pan('mode','own',sensor('guide440.inv.sensor',t('Reine PV-Leistung des Geräts','PV-only device output')))+
    pan('mode','total',sensor('guide440.meters',t('Gesamtleistung ohne Batterie','Total excluding storage')))+
    pan('mode','dc',sensor('guide440.dc.meters',t('DC1 / DC2 / MPPT · nur PV-Leistung','DC1 / DC2 / MPPT · PV only'))+n('guide440.dcLoss',t('Wandlungsverlust %','Conversion loss %'))+(v.kind==='Hybrid'?check('guide440.hybrid',t('Dieser PV-Ertrag steckt im separat zugeordneten Hybrid-AC-Saldo','This PV output is included in separately assigned net hybrid AC')):'')+'<small>'+t('DC-Äquivalent ist eine Schätzung. Für Hybrid-AC muss ein eigener saldierter Sensor unter Messwerte gesetzt sein.','DC equivalent is an estimate. Assign a separate net hybrid AC sensor under Meters.')+'</small>')+
    pan('mode','shared',field('guide440.source',t('Quelle','Source'),[['','–'],...a.sources.map(s=>[s.id,s.name])]))+
    pan('mode','array',assigned.map(p=>{const k='guide440.signals.'+p.id+'.';return sensor(k+'sensor',p.name+(a.inverters.some(i=>i.parts[p.id])?t(' · gemeinsam genutzt',' · shared') : ''))+field(k+'side','Signal',['AC','DC'])}).join(''))+
    '<p>'+t('Einzelmessungen dienen dem Lernen. Reine DC-Eingänge für die Summe unter Energiebilanz als DC-Quelle ergänzen. Einen gemischten Hybrid-Saldo nur für die Hausbilanz verwenden.','Individual readings support learning. Add DC inputs under Energy balance as a DC source for total PV. Use hybrid net AC for home balance only.')+'</p>';
   if(w.step===5)html+=grid([['Name',v.name],[v.kind,v.limit+' kW'],['PV',fmt(assigned.reduce((sum,p)=>sum+v.parts[p.id],0),3)+' kWp']])+review+'<p>'+esc(choices.find(r=>r[0]===w.mode)?.[1])+' · '+esc(w.mode==='own'?v.sensor:w.mode==='dc'?w.dc.meters.join(', '):w.mode==='total'?w.meters.join(', '):w.mode==='shared'?a.sources.find(s=>s.id===w.source)?.name:w.mode==='array'?assigned.map(p=>w.signals[p.id].sensor).filter(Boolean).join(', '):'')+'</p><p>'+t('Im Entwurf prüfen, dann unten speichern.','Review the draft before saving.')+'</p>';
   html+='<footer><div role="status"></div>'+wrap(btn('cancel440',t('Abbrechen','Cancel')),w.step>1?btn('back440',t('Zurück','Back')):'',btn('next440',w.step===5?t('In Entwurf übernehmen','Apply to draft'):t('Weiter','Next'),'','','primary'))+'</footer>';
  }

  if(w)root.innerHTML='<style>'+css+'</style><div class="wrap">'+html+'</div>';
  else root.innerHTML='<style>'+css+'</style><div class="wrap">'+html+'<p>'+t('Speichern und Wiederherstellen ändern die zentrale Anlage sofort. Abbrechen in Home Assistant macht das nicht rückgängig.','Save and restore apply immediately. Cancelling in Home Assistant does not undo them.')+'</p><footer><div role="status">'+esc(this.message)+'</div>'+btn('save',t('Speichern & synchronisieren','Save & sync'),'','','primary')+'</footer></div>';
  if(!w&&this.setupStep!==null&&this.setupStep!==undefined)this.layoutSetup472();
  enhanceExamples472(root,this.T('de','en')!=='de',true);
  root.querySelectorAll('ha-selector').forEach(el=>{
    const k=el.dataset.sel;
    if(!customElements.get('ha-selector')){
     const pick=document.createElement('select');pick.dataset.sel=k;pick.multiple=(k==='pv'||k.endsWith('.meters'));
     pick.innerHTML='<option value="">–</option>'+list([...Object.keys(this.h.states),...list(at(a,k))]).sort().map(id=>'<option value="'+esc(id)+'" '+(list(at(a,k)).includes(id)?'selected':'')+'>'+esc(id)+'</option>').join('');
     pick.addEventListener('change',()=>{const keys=k.split('.'),last=keys.pop();keys.reduce((v,key)=>v[key],a)[last]=pick.multiple?list([...pick.selectedOptions].map(o=>o.value)):pick.value;this.preview()});
     el.replaceWith(pick);return;
    }
    el.hass=this.h;el.selector={entity:{domain:'sensor',multiple:(k==='pv'||k.endsWith('.meters'))}};el.value=at(a,k)||undefined;
    el.addEventListener('value-changed',ev=>{ev.stopPropagation();const keys=k.split('.'),last=keys.pop();keys.reduce((v,key)=>v[key],a)[last]=ev.detail.value||((k==='pv'||k.endsWith('.meters'))?[]:'');el.value=ev.detail.value;this.preview()})
  });
  this.preview();root.querySelector('.wrap').scrollTop=w?0:scroll;
  if(this.open){
   const target=root.getElementById(this.open);
   for(let node=target?.parentElement;node;node=node.parentElement)if(node.tagName==='DETAILS')node.open=true;
   target?.scrollIntoView({block:'nearest'})
  }
  this.open=null
 }
}


 const words={'Speicherfüllstand':'State of charge','Speicherleistung':'Battery power','Entladung · ≈ AC':'Discharge · ≈ AC','Ladung · ≈ AC':'Charge · ≈ AC','Solar gesamt ≈':'Solar total ≈','Hybrid-Schätzung':'Hybrid estimate','Übersicht':'Overview','Teilflächen':'Arrays','Stunden':'Hours','14 Tage':'14 days','Diagnose':'Diagnostics','Gesamtsensor':'Total meter','Anlage im Editor einmal zentral speichern.':'Save plant once in editor.','Solar gesamt':'Total PV','Hausverbrauch':'Home use','Einspeisung':'Export','Netzbezug':'Grid import','PV heute übrig':'PV remaining','PV morgen':'PV tomorrow','Tagesprognose':'Daily forecast','Temperatur':'Temperature','Laden max.':'Max. charge','Ruhezustand':'Idle','Entlädt':'Discharging','Lädt':'Charging','Ab jetzt':'From now','Heute':'Today','Morgen':'Tomorrow','morgen':'tomorrow','Bestes PV-Fenster':'Best PV window','PV-Fenster':'PV window','Speicher gesamt':'Total storage','Speicher':'Storage','Hausleistung':'Home load','Haus':'Home','Anlage':'Plant','Datenlücke':'Gap','Daten unvollständig':'Missing inputs','Prognose unvollständig':'Incomplete forecast','Leistung fehlt':'Power missing','Verbrauch':'Consumption','Leistung':'Power','Geräteplanung':'Load planning','nach Speicherreserve':'after storage','Schätzung für flexible Lasten':'Estimate for flexible loads','in Profilreihenfolge':'in profile order','Kein freies Fenster':'No available window','vor Speicherladung':'before charging','Messwerte':'Readings','Netz':'Grid','Gestrichelt':'Dashed','Szenario ab':'Scenario from','grobe Bandbreite, kein statistisches Intervall':'illustrative range, not a statistical interval','Blasse Balken':'Light bars','vergangen':'past','Tagesmodell':'Daily model','Verlust':'Loss','Wechselrichter':'Inverter','Neigung':'Tilt','Jetzt':'Now','Messung':'Actual','Uhr':'','abgeschlossene Tage':'completed days','Tagesvergleich':'Daily comparison','Fläche':'Array','frei':'free','Quelle':'Source','Revisionen':'Revisions','Versuch':'Attempt','Erfolg':'Success','Sensoren':'Sensors','Ausgeschlossen':'Excluded','Profil':'Profile','Modell':'Model','Grau Basis':'Grey baseline','Gold manuell':'Gold manual','Grün korrigiert':'Green adjusted','Blau Messung':'Blue actual','vorher / nachher':'before / after','Prognose':'Forecast'};
const moreWords={
'Verbrauchsprognose lückenhaft · Stundenmittel prüfen.':'Load forecast incomplete. Check hourly means.',
'Alle Geräte einzeln und ohne doppelte IDs zuordnen.':'Assign a unique sensor to every inverter.',
'Separater PV-Zweig · separaten PV-Sensor ohne Speicheranteil wählen.':'Separate PV branch. Choose a separate PV meter excluding storage.',
'Parameter der Teilflächen prüfen.':'Check array settings.',
'Anlage im Karteneditor einrichten.':'Configure the plant in the card editor.',
'Wetterhistorie teilweise fehlend · Kalibrierung eingeschränkt.':'Partial weather history. Calibration limited.',
'Wetterdaten teilweise fehlend · PV-Prognose lückenhaft.':'Weather data and forecast incomplete.',
'Verbindung prüfen':'Check connection','Standort im Editor prüfen':'Check location in editor',
'Servercache fehlt für mindestens eine Modulfläche':'Missing weather cache for one or more arrays',
'Wetter · Open-Meteo':'Weather · Open-Meteo','Wetterhistorie':'Weather history','Modelle':'Models',
'AC-Limit':'AC limit','Netzleistung mit Vorzeichen · Grid Power':'Signed grid power',
'PV heute gesamt ca.':'Estimated PV today','Wechselrichter':'Inverter','Stundenwerte':'Hourly data',
'heute':'today','Motiv':'Reason','Blasse Balken = vergangene Stunden':'Faded bars = past hours',
'Vor Akku · Grün = Überschuss':'Before storage · Green = surplus',
'Ab jetzt':'From now','Vor Speicherladung':'Before storage','in Profilreihenfolge':'in profile order',
'Stundenmittel · Gestrichelt = Prognose · Blasse Balken = vergangene Stunden · Saldo vor Speicherladung':'Hourly means · Dashed = forecast · Faded = past hours · Net before storage',
'Wetter ·':'Weather ·','Strom':'Power','Simulation · keine Live-Werte':'Simulation · no live readings',
'Beispiel für die sieben Teilflächen':'Sample with seven arrays','geplant':'planned','Nach Ausbau':'After expansion',
'Wetterdaten von Open-Meteo':'Weather data by Open-Meteo','PV-Modell lokal berechnet':'PV model computed locally',
'Gesamtsensor':'Total meter','Flächen':'Arrays','Wiederherstellen':'Restore','Grad':'Degrees',
'Wetterhistorie nicht vollständig aktualisiert':'Weather history update incomplete',

'Erzeugung & Verbrauch':'Generation & load','PV-Prognose':'PV forecast','Verbrauchsprognose':'Load forecast','Wetter & Einstrahlung':'Weather & irradiance','Globalstrahlung horizontal':'Global horizontal irradiance','Globalstrahlung':'Global irradiance','Bewölkung':'Cloud cover','Speicher gesamt':'Total storage','Letzte 24 volle Stunden':'Last 24 complete hours','Letzte 24 h':'Last 24 h','Entladung / Ladung':'Discharge / charge','Ladestand':'State of charge','Speicherstatistik fehlt':'No battery statistics','PV minus Haus':'PV minus load','PV-Überschuss & Restbedarf':'PV surplus & deficit','Überschuss / Bedarf vor Speicher':'Surplus / deficit before storage','Überschuss / Bedarf':'Surplus / deficit','Saldo':'Net','PV- oder Hauswerte fehlen':'PV or home readings missing','Keine Wetterdaten':'No weather data','Noch keine Werte':'No readings yet','PV-Ertrag je Teilfläche':'Yield by array','PV-Flächen':'PV arrays','Flächen':'Arrays','AC-Leistung jetzt':'AC power now','Stundenwerte':'Hourly readings','Uhrzeit':'Time','Daten':'Data','Wolken':'Clouds','Tag':'Day','Nur Tage mit vollständigen Stundenwerten':'Complete days only','P = Prognose für die volle Stunde':'P = full-hour forecast','pro voller Stunde':'per full hour','Saldo vor Speicher':'Net before storage','Wettermodell mit horizontaler Globalstrahlung':'Global horizontal irradiance','Wetterabfrage aus':'Weather disabled','Wetterabruf':'Weather update','Wetter':'Weather','PV Optimierer':'PV Optimizer','PV heute gesamt ca.':'Estimated PV today','Stundenmittel':'Hourly mean','Blass':'Faded','vergangene Stunden':'past hours','Fläche':'Array','Azimut':'Azimuth','aktuell':'now','gesamt':'total','AC-Bilanz':'AC balance','Netzbezug':'Grid import','Mit separatem PV-Zweig':'Including separate PV branch','Ins Netz':'To grid','Aus dem Netz':'From grid','Ab ':'From ','Außen':'Outdoor','Wettermodell':'Weather model','bewölkt':'cloud cover',' von ':' of ','Kapazität':'Capacity','aktiv':'active','Akku':'Battery','Kein volles Zeitfenster':'No full window','Grün = Überschuss':'Green = surplus','Rosa = Bedarf':'Pink = deficit','Grau = vergangen':'Grey = past','Vor Akku':'Before storage','Prognosesaldo':'Forecast net','Beispieldaten':'Sample data','Einrichtung':'Setup','Anlage im Karteneditor einrichten.':'Configure plant in card editor.','Wetterabfrage im Karteneditor aktivieren.':'Enable weather in the card editor.','Wetterdaten werden geladen …':'Loading weather data …','Karte bearbeiten · Solar gesamt und Hausleistung zuordnen.':'Edit the card and assign PV and home power.','Sensor oder Einheit prüfen':'Check sensor or unit','Stundenstatistik fehlt · Recorder und state_class prüfen.':'Check Recorder and state_class. Hourly statistics missing.','Home-Assistant-Statistik nicht erreichbar.':'HA statistics unavailable.','Keine gültigen Server-Wetterdaten verfügbar.':'No valid weather data available.','Wetterdaten älter als sechs Stunden · Prognose pausiert.':'Weather older than six hours. Forecast paused.','Open-Meteo nicht erreichbar · Servercache wird verwendet.':'Open-Meteo unavailable. Using cached data.','Rasterpunkt':'Grid point','Wiederkehrende Einbrüche':'Recurring dips','Höhe ab':'Elevation from','Azimut ab':'Azimuth from','Tage':'Days','Medianfaktor':'Median factor','Ursache offen.':'Cause unknown.','Ist/Modell':'Actual/model','Basis':'Baseline','Höhe':'Elevation','HTTP 429 – Abrufpause':'HTTP 429 – cooldown','Zentraler Wetterabruf gestartet':'Weather request started','Prognose vollständig gespeichert':'Forecast saved','Wetterhistorie ergänzt':'Weather history updated','gespeichert':'saved','Open-Meteo wieder erreichbar.':'Open-Meteo available again.','Abruf fehlgeschlagen':'Request failed','erneut in':'retry in','Open-Meteo seit zwei Stunden nicht erreichbar.':'Open-Meteo unavailable for two hours.','Wettercache älter als sechs Stunden.':'Weather cache older than six hours.','Debug 30 min':'Debug 30 min','Entitäts-ID':'Entity ID','Anlage im Editor einmal zentral speichern.':'Save the plant in the editor first.','Revision geändert. Editor erneut öffnen.':'Revision changed. Reopen the editor.','Doppelte Leistungssensoren in der Bilanz':'Duplicate power sensors in balance','außerhalb des Bereichs':'outside range','Keine aktive Teilfläche mit kWp':'No active array with assigned kWp','Name fehlt':'Missing name','Sensor-ID prüfen':'Check sensor ID','Speicherzuordnung prüfen':'Check battery assignment','Speicherleistung doppelt':'Duplicate battery power','AC-Sensoren fehlen':'Missing AC sensors','Monate prüfen':'Check monthly values','Standort prüfen':'Check location','Doppelter Wechselrichterwert':'Duplicate inverter meter','kWp oder Zuordnung prüfen':'Check kWp or assignment','Nur Anlagendaten zulässig':'Only plant settings are allowed','Teilflächensensor mehrfach verwendet':'Duplicate array sensor','Gesamtwert als Teilfläche':'Total meter assigned to an array','Gruppenmesswert als Teilfläche':'Group meter assigned to an array','Ertragszähler doppelt':'Duplicate energy meter','Gesamterzeugung enthält separaten Zweig':'Total generation includes separate branch','Keine Bestätigung':'No confirmation','Profil-ID / Monate':'Profile ID / months','Sperre / fehlender Messwert':'Blocked / missing reading','Wolken / Schnee':'Cloud / snow','Wetterlücke':'Weather gap','Sonnenhöhe':'Solar elevation','Wetterqualität':'Weather quality','Kleinleistung / Ausfall':'Low power / outage','Ausreißer':'Outlier','Geometrie':'Geometry'
};
const meterNames={pv:'Total PV generation',canopy_pv:'Separate PV power',canopy_day:'Separate PV yield today',house:'Home load excluding battery charging',ac:'Hybrid AC net power for balance',grid:'Signed grid power',import:'Separate grid import',export:'Separate grid export',pv_day:'PV yield today',house_day:'Home consumption today',import_day:'Grid import today',export_day:'Grid export today',outdoor:'Outdoor temperature'};

const languages=["fr", "es", "it", "nl", "pl", "pt"];
const uiLabels={
 "Overview": [
  "Vue générale",
  "Resumen",
  "Panoramica",
  "Overzicht",
  "Przegląd",
  "Resumo"
 ],
 "Arrays": [
  "Surfaces",
  "Superficies",
  "Superfici",
  "Dakvlakken",
  "Połacie",
  "Superfícies"
 ],
 "Hours": [
  "Heures",
  "Horas",
  "Ore",
  "Uren",
  "Godziny",
  "Horas"
 ],
 "14 days": [
  "14 jours",
  "14 días",
  "14 giorni",
  "14 dagen",
  "14 dni",
  "14 dias"
 ],
 "How-To": [
  "Guide",
  "Guía",
  "Guida",
  "Handleiding",
  "Instrukcja",
  "Guia"
 ],
 "Diagnostics": [
  "Diagnostic",
  "Diagnóstico",
  "Diagnostica",
  "Diagnose",
  "Diagnostyka",
  "Diagnóstico"
 ],
 "Total PV": [
  "PV total",
  "FV total",
  "FV totale",
  "PV totaal",
  "Suma PV",
  "FV total"
 ],
 "Home use": [
  "Consommation",
  "Consumo",
  "Consumo",
  "Verbruik",
  "Zużycie",
  "Consumo"
 ],
 "Storage": [
  "Batterie",
  "Batería",
  "Batteria",
  "Accu",
  "Magazyn",
  "Bateria"
 ],
 "Export": [
  "Injection",
  "Vertido",
  "Immissione",
  "Teruglevering",
  "Oddawanie",
  "Injeção"
 ],
 "Grid import": [
  "Soutirage",
  "De la red",
  "Prelievo",
  "Netafname",
  "Pobór z sieci",
  "Da rede"
 ],
 "PV remaining": [
  "PV restant",
  "FV restante",
  "FV residuo",
  "PV resterend",
  "Pozostałe PV",
  "FV restante"
 ],
 "PV tomorrow": [
  "PV demain",
  "FV mañana",
  "FV domani",
  "PV morgen",
  "PV jutro",
  "FV amanhã"
 ],
 "Daily forecast": [
  "Prévision du jour",
  "Previsión diaria",
  "Previsione giornaliera",
  "Dagprognose",
  "Prognoza dzienna",
  "Previsão diária"
 ],
 "Outdoor": [
  "Extérieur",
  "Exterior",
  "Esterno",
  "Buiten",
  "Na zewnątrz",
  "Exterior"
 ],
 "Today": [
  "Aujourd’hui",
  "Hoy",
  "Oggi",
  "Vandaag",
  "Dzisiaj",
  "Hoje"
 ],
 "Tomorrow": [
  "Demain",
  "Mañana",
  "Domani",
  "Morgen",
  "Jutro",
  "Amanhã"
 ],
 "Now": [
  "Maintenant",
  "Ahora",
  "Ora",
  "Nu",
  "Teraz",
  "Agora"
 ],
 "From now": [
  "Dès maintenant",
  "Desde ahora",
  "Da ora",
  "Vanaf nu",
  "Od teraz",
  "A partir de agora"
 ],
 "From": [
  "Dès",
  "Desde",
  "Dalle",
  "Vanaf",
  "Od",
  "A partir de"
 ],
 "Home": [
  "Maison",
  "Casa",
  "Casa",
  "Huis",
  "Dom",
  "Casa"
 ],
 "Readings": [
  "Mesures",
  "Mediciones",
  "Misure",
  "Metingen",
  "Pomiary",
  "Medições"
 ],
 "Gap": [
  "Lacune",
  "Sin datos",
  "Dati assenti",
  "Geen data",
  "Brak danych",
  "Sem dados"
 ],
 "Charging": [
  "Charge",
  "Cargando",
  "In carica",
  "Laden",
  "Ładowanie",
  "A carregar"
 ],
 "Discharging": [
  "Décharge",
  "Descargando",
  "In scarica",
  "Ontladen",
  "Rozładowanie",
  "A descarregar"
 ],
 "Idle": [
  "Au repos",
  "En reposo",
  "A riposo",
  "In rust",
  "Spoczynek",
  "Em repouso"
 ],
 "Max. charge": [
  "Charge max.",
  "Carga máx.",
  "Carica max",
  "Max. laden",
  "Maks. ładowanie",
  "Carga máx."
 ],
 "Best PV window": [
  "Meilleur créneau PV",
  "Mejor intervalo FV",
  "Fascia FV migliore",
  "Beste PV-periode",
  "Najlepszy czas PV",
  "Melhor período FV"
 ],
 "PV window": [
  "Créneau PV",
  "Intervalo FV",
  "Fascia FV",
  "PV-periode",
  "Okno PV",
  "Período FV"
 ],
 "Total storage": [
  "Stockage total",
  "Batería total",
  "Accumulo totale",
  "Totale opslag",
  "Łączny magazyn",
  "Bateria total"
 ],
 "Estimated PV today": [
  "Estimation PV du jour",
  "FV prevista hoy",
  "FV stimato oggi",
  "PV-raming vandaag",
  "Prognoza PV dziś",
  "FV estimada hoje"
 ],
 "Before storage · Green = surplus · Pink = deficit": [
  "Avant stockage · Vert = surplus · Rose = déficit",
  "Antes de la batería · Verde = excedente · Rosa = déficit",
  "Prima della batteria · Verde = surplus · Rosa = deficit",
  "Vóór opslag · Groen = overschot · Roze = tekort",
  "Przed magazynem · Zielony = nadwyżka · Różowy = niedobór",
  "Antes da bateria · Verde = excedente · Rosa = défice"
 ],
 "Generation & load": [
  "Production et consommation",
  "Producción y consumo",
  "Produzione e consumo",
  "Productie en verbruik",
  "Produkcja i zużycie",
  "Produção e consumo"
 ],
 "Weather & irradiance": [
  "Météo et rayonnement",
  "Tiempo e irradiancia",
  "Meteo e irraggiamento",
  "Weer en instraling",
  "Pogoda i promieniowanie",
  "Tempo e irradiância"
 ],
 "PV surplus & deficit": [
  "Surplus et déficit PV",
  "Excedente y déficit FV",
  "Surplus e deficit FV",
  "PV-overschot en tekort",
  "Nadwyżka i niedobór PV",
  "Excedente e défice FV"
 ],
 "Surplus": [
  "Surplus",
  "Excedente",
  "Surplus",
  "Overschot",
  "Nadwyżka",
  "Excedente"
 ],
 "Deficit": [
  "Déficit",
  "Déficit",
  "Deficit",
  "Tekort",
  "Niedobór",
  "Défice"
 ],
 "PV forecast": [
  "Prévision PV",
  "Previsión FV",
  "Previsione FV",
  "PV-prognose",
  "Prognoza PV",
  "Previsão FV"
 ],
 "Load forecast": [
  "Consommation prévue",
  "Consumo previsto",
  "Consumo previsto",
  "Verbruiksprognose",
  "Prognoza zużycia",
  "Consumo previsto"
 ],
 "Global horizontal irradiance": [
  "Rayonnement global horizontal",
  "Irradiancia global horizontal",
  "Irraggiamento orizzontale globale",
  "Globale horizontale instraling",
  "Całkowite promieniowanie poziome",
  "Irradiância global horizontal"
 ],
 "Cloud cover": [
  "Nébulosité",
  "Nubosidad",
  "Nuvolosità",
  "Bewolking",
  "Zachmurzenie",
  "Nebulosidade"
 ],
 "Battery": [
  "Batterie",
  "Batería",
  "Batteria",
  "Accu",
  "Akumulator",
  "Bateria"
 ],
 "Discharge / charge": [
  "Décharge / charge",
  "Descarga / carga",
  "Scarica / carica",
  "Ontladen / laden",
  "Rozładowanie / ładowanie",
  "Descarga / carga"
 ],
 "State of charge": [
  "État de charge",
  "Estado de carga",
  "Stato di carica",
  "Laadniveau",
  "Poziom naładowania",
  "Estado de carga"
 ],
 "Last 24 complete hours": [
  "24 dernières heures complètes",
  "Últimas 24 horas completas",
  "Ultime 24 ore complete",
  "Laatste 24 volledige uren",
  "Ostatnie 24 pełne godziny",
  "Últimas 24 horas completas"
 ],
 "Surplus / deficit before storage": [
  "Surplus / déficit avant stockage",
  "Excedente / déficit antes de la batería",
  "Surplus / deficit prima della batteria",
  "Overschot / tekort vóór opslag",
  "Nadwyżka / niedobór przed magazynem",
  "Excedente / défice antes da bateria"
 ],
 "General": [
  "Général",
  "General",
  "Generale",
  "Algemeen",
  "Ogólne",
  "Geral"
 ],
 "Card language": [
  "Langue de la carte",
  "Idioma de la tarjeta",
  "Lingua della scheda",
  "Kaarttaal",
  "Język karty",
  "Idioma do cartão"
 ],
 "Site & weather": [
  "Lieu et météo",
  "Ubicación y tiempo",
  "Località e meteo",
  "Locatie en weer",
  "Lokalizacja i pogoda",
  "Localização e tempo"
 ],
 "Site": [
  "Lieu",
  "Ubicación",
  "Località",
  "Locatie",
  "Lokalizacja",
  "Localização"
 ],
 "Location source": [
  "Source de la localisation",
  "Origen de la ubicación",
  "Origine della posizione",
  "Locatiebron",
  "Źródło lokalizacji",
  "Origem da localização"
 ],
 "My PV system": [
  "Mon installation PV",
  "Mi sistema FV",
  "Il mio impianto FV",
  "Mijn PV-installatie",
  "Moja instalacja PV",
  "O meu sistema FV"
 ],
 "Inverter": [
  "Onduleur",
  "Inversor",
  "Inverter",
  "Omvormer",
  "Falownik",
  "Inversor"
 ],
 "Inverters": [
  "Onduleurs",
  "Inversores",
  "Inverter",
  "Omvormers",
  "Falowniki",
  "Inversores"
 ],
 "Array": [
  "Surface",
  "Superficie",
  "Superficie",
  "Dakvlak",
  "Połać",
  "Superfície"
 ],
 "Model": [
  "Modèle",
  "Modelo",
  "Modello",
  "Model",
  "Model",
  "Modelo"
 ],
 "Sensors": [
  "Capteurs",
  "Sensores",
  "Sensori",
  "Sensoren",
  "Czujniki",
  "Sensores"
 ],
 "Forecast": [
  "Prévision",
  "Previsión",
  "Previsione",
  "Prognose",
  "Prognoza",
  "Previsão"
 ],
 "PV generation sources": [
  "Sources de production PV",
  "Fuentes de producción FV",
  "Fonti di produzione FV",
  "PV-bronnen",
  "Źródła produkcji PV",
  "Fontes de produção FV"
 ],
 "Save & sync": [
  "Enregistrer et synchroniser",
  "Guardar y sincronizar",
  "Salva e sincronizza",
  "Opslaan en synchroniseren",
  "Zapisz i synchronizuj",
  "Guardar e sincronizar"
 ],
 "Refresh weather now": [
  "Actualiser la météo",
  "Actualizar el tiempo",
  "Aggiorna il meteo",
  "Weer bijwerken",
  "Odśwież pogodę",
  "Atualizar meteorologia"
 ],
 "Weather check": [
  "Contrôle météo",
  "Control del tiempo",
  "Controllo meteo",
  "Weercontrole",
  "Kontrola pogody",
  "Verificação do tempo"
 ],
 "Recording": [
  "Enregistrement",
  "Registro",
  "Registrazione",
  "Registratie",
  "Rejestracja",
  "Registo"
 ],
 "Tables": [
  "Tables",
  "Tablas",
  "Tabelle",
  "Tabellen",
  "Tabele",
  "Tabelas"
 ],
 "Analysis": [
  "Analyse",
  "Análisis",
  "Analisi",
  "Analyse",
  "Analiza",
  "Análise"
 ],
 "Maintenance": [
  "Maintenance",
  "Mantenimiento",
  "Manutenzione",
  "Onderhoud",
  "Konserwacja",
  "Manutenção"
 ],
 "History": [
  "Historique",
  "Historial",
  "Cronologia",
  "Geschiedenis",
  "Historia",
  "Histórico"
 ],
 "Meters": [
  "Compteurs",
  "Medidores",
  "Contatori",
  "Meters",
  "Liczniki",
  "Contadores"
 ],
 "Energy balance & sensors": [
  "Bilan énergétique et capteurs",
  "Balance energético y sensores",
  "Bilancio energetico e sensori",
  "Energiebalans en sensoren",
  "Bilans energii i czujniki",
  "Balanço energético e sensores"
 ],
 "Forecast & learning": [
  "Prévision et apprentissage",
  "Previsión y aprendizaje",
  "Previsioni e apprendimento",
  "Prognose en leren",
  "Prognoza i uczenie",
  "Previsão e aprendizagem"
 ],
 "Weather & snow": [
  "Météo et neige",
  "Tiempo y nieve",
  "Meteo e neve",
  "Weer en sneeuw",
  "Pogoda i śnieg",
  "Tempo e neve"
 ],
 "Manage revisions": [
  "Gérer les versions",
  "Gestionar versiones",
  "Gestisci revisioni",
  "Versies beheren",
  "Zarządzaj wersjami",
  "Gerir versões"
 ],
 "Active": [
  "Actif",
  "Activo",
  "Attivo",
  "Actief",
  "Aktywne",
  "Ativo"
 ],
 "Name": [
  "Nom",
  "Nombre",
  "Nome",
  "Naam",
  "Nazwa",
  "Nome"
 ],
 "Auto learn": [
  "Apprentissage automatique",
  "Aprendizaje automático",
  "Apprendimento automatico",
  "Automatisch leren",
  "Automatyczne uczenie",
  "Aprendizagem automática"
 ],
 "Freeze": [
  "Figer",
  "Congelar",
  "Blocca",
  "Bevriezen",
  "Zamroź",
  "Fixar"
 ],
 "Delete": [
  "Supprimer",
  "Eliminar",
  "Elimina",
  "Verwijderen",
  "Usuń",
  "Eliminar"
 ],
 "Cancel": [
  "Annuler",
  "Cancelar",
  "Annulla",
  "Annuleren",
  "Anuluj",
  "Cancelar"
 ],
 "Next": [
  "Suivant",
  "Siguiente",
  "Avanti",
  "Volgende",
  "Dalej",
  "Seguinte"
 ],
 "Back": [
  "Retour",
  "Atrás",
  "Indietro",
  "Terug",
  "Wstecz",
  "Voltar"
 ]
};
function language(raw,h){
 const code=String((!raw?.pv_language||raw.pv_language==='auto')?h?.language||'de':raw.pv_language).toLowerCase().split(/[-_]/)[0];
 return code==='de'||code==='en'||languages.includes(code)?code:'en'
}
function labelFor(lang,text){
 const i=languages.indexOf(lang);
 if(i<0||typeof text!=='string')return text;
 const k=text.trim();
 if(Object.hasOwn(uiLabels,k))return text.replace(k,uiLabels[k][i]);
 const prefix=/^(Today|From|Charging|Discharging|Surplus|Deficit) (?=\d)/.exec(k);
 return prefix?text.replace(prefix[1],uiLabels[prefix[1]][i]):text;
}
function isEnglish(raw,h){return language(raw,h)!=='de'}
const dict={'Tageswerte · Quelle':'Daily totals · source','Heute ≈':'Today ≈','SQLite · Lücken':'SQLite · gaps','Tageszähler nicht vollständig zugeordnet.':'Daily counters not fully assigned.','Tageszähler prüfen:':'Check daily counters:','Tageszähler:':'Daily counters:','Tageswert fehlt':'Daily total missing','Unvollständig, keine Hochrechnung.':'Incomplete, no extrapolation.','Aufgezeichnete Minuten.':'Recorded minutes.', 'Erzeugung & Verbrauch':'Generation & load','Wetter & Einstrahlung':'Weather & irradiance','PV-Überschuss & Restbedarf':'PV surplus & deficit','Überschuss':'Surplus','Gelb = geringster Restbedarf vor Speicher':'Gold = lowest deficit before storage','Vor Speicher · Grün = Überschuss · Rosa = Bedarf':'Before storage · Green = surplus · Pink = deficit','Keine vollen Stunden':'No full hours left','Zu spät':'Too late','Lücken':'Gaps','Restbedarf':'Deficit','Datenlücke':'Data gap',...words,...moreWords,...Object.fromEntries(fieldDefs.map(([k,v])=>[v,meterNames[k]||v]))};
const lex=new RegExp(Object.keys(dict).sort((a,b)=>b.length-a.length).map(x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|'),'g');
function english(s){return String(s??'').replace(lex,x=>dict[x])}
function translate(root,c,lang='en'){
 const keep=[c.location,...[...c.planes,...c.inverters,...c.batteries].map(v=>v.name)].filter(Boolean);
 const tree=document.createTreeWalker(root,4);
 while(tree.nextNode()){
  const n=tree.currentNode;
  if(n.parentElement?.closest('style,pre,script,.guide,.pvplot,.arraygrid,[data-detail="sensors"] article small')||!n.data.trim())continue;
  const name=keep.find(v=>n.data===v||n.data.startsWith(v+' '));
  const source=n.data.slice(name?.length||0);
  n.data=(name||'')+labelFor(lang,english(source));
 }
 root.querySelectorAll('[data-tip]').forEach(n=>{if(!n.closest('.pvplot'))n.dataset.tip=english(n.dataset.tip)});
}

class PVStrategy extends HTMLElement {
 static configRequired=true;
 static getCreateSuggestions(){return {title:"PV Optimierer",icon:"mdi:solar-power"}}
 static getConfigElement(){return document.createElement(TAG+"-editor")}
 static async generate(settings={}){
  const opts={...settings,type:"custom:"+TAG};
  return {title:"PV Optimierer",views:[{type:"panel",title:"PV Optimierer",icon:"mdi:solar-power",path:"uebersicht",cards:[opts]}]};
 }
}
if(!customElements.get(TAG)){
 customElements.define(TAG+"-editor",PVEditor);
 customElements.define(TAG,PVCard);
 window.customCards=window.customCards||[];
 window.customCards.push({type:TAG,name:"PV Optimierer",preview:true,documentationURL:"https://github.com/lukastripp/pv-optimierer-ha",description:"Verbrauch, Speicher und PV-Vorhersage. Anlagendatei und Entitäten im Editor wählen."});
}
if(!customElements.get("ll-strategy-dashboard-"+TAG)){
 customElements.define("ll-strategy-dashboard-"+TAG,PVStrategy);
 window.customStrategies=window.customStrategies||[];
 window.customStrategies.push({type:TAG,strategyType:"dashboard",name:"PV Optimierer",description:"Anlagendatei laden und Sensoren für Erzeugung, Verbrauch und Speicher auswählen."});
}
})();

