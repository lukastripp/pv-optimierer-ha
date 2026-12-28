const fs=require("fs"),assert=require("node:assert/strict");
global.window=global;global.HTMLElement=class{};global.customElements={get(){},define(){}};
eval(fs.readFileSync("custom_components/pv_optimizer/frontend/pv-optimierer.js","utf8").replace(/\}\)\(\);\s*$/,"global.api={PVCard,runtime,displayStates,updateTree,live,screen,diagnostics,predictor};})();"));
const {PVCard,runtime,displayStates,updateTree,live,screen,diagnostics}=api;
const parent=new EventTarget(),c=new EventTarget();Object.assign(c,{isConnected:true,parentNode:{host:parent},queuePaint:api.PVCard.prototype.queuePaint});
let frames=[],draws=0,timeout;
global.requestAnimationFrame=f=>frames.push(f);
global.cancelAnimationFrame=()=>{};
global.setTimeout=(f,t)=>{timeout=f;return 1};global.clearTimeout=()=>{};
c.draw=bg=>{assert(bg);draws++};
api.PVCard.prototype.watchMotion.call(c);
c.queuePaint();parent.dispatchEvent(new Event('scroll'));frames.shift()();
for(let i=0;i<60;i++){c.queuePaint();parent.dispatchEvent(new Event('scroll'))}
assert.equal(draws,0);assert.equal(frames.length,0);timeout();frames.shift()();assert.equal(draws,1);
c.dispatchEvent(new Event('touchstart'));c.queuePaint();assert.equal(frames.length,0);
c.dispatchEvent(new Event('touchend'));parent.dispatchEvent(new Event('scroll'));timeout();frames.shift()();assert.equal(draws,2);
c.stopMotion();parent.dispatchEvent(new Event('scroll'));assert(!c.inMotion);
console.log('OK parent scroll, touch, queued paint, coalescing, cleanup')
