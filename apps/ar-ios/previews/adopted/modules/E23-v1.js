// E23 Browser comparison fixture. Fixed completed anchors; bounded display-only slip.
// No game judgement, network event, autonomous clock, or target-device completion.
import {createE23Surface,disposeE23Surface} from './E23-surface.js';
export const durationMs=12000;
export const loopHoldMs=2000;
export const fixtures=['timeline','step1-slip','step2-slip','step1-nominal','step2-nominal'];
const contexts=new WeakMap();
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function ease(a,b,x){const p=clamp((x-a)/(b-a),0,1);return p*p*(3-2*p);}
const safeZero=x=>(Object.is(x,-0)||Math.abs(x)<0.0001)?0:x;
const fixed=x=>{const val=safeZero(x);return Number.isInteger(val)?String(val):val.toFixed(1);};
const check='<svg viewBox="0 0 8 8" width="7" height="7" aria-hidden="true"><path d="M1 4l2 2 4-4" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
// Pure seekable state derived from the comparison timeline. 35/65 are anchors;
// 31.4/61.2 are study display values, not a confirmed production penalty rule.
function stateAt(timeMs,fixture,reducedMotion){
 let t=clamp(Number.isFinite(timeMs)?timeMs:0,0,durationMs),step=1,display=35,peelB=0,sync=false;
 if(fixture==='step1-slip'){display=31.4;}
 else if(fixture==='step1-nominal'){}
 else if(fixture==='step2-slip'){step=2;display=61.2;peelB=1;}
 else if(fixture==='step2-nominal'){step=2;display=65;peelB=1;}
 else{
  if(reducedMotion)t=durationMs;
  if(t<3000){}
  else if(t<4500)display=35-3.6*ease(3000,4500,t);
  else if(t<6000)display=31.4;
  else if(t<7200){const p=ease(6000,7200,t);display=31.4+3.6*p;peelB=p;sync=true;}
  else{step=2;peelB=1;display=t<8200?65:t<9500?65-3.8*ease(8200,9500,t):61.2;}
 }
 const anchor=step===1?35:65;
 const shown=safeZero(Math.round(display*10)/10);
 const deltaPt=safeZero(Math.max(0,Math.round((anchor-shown)*10)/10));
 return {step,anchor,display:shown,deltaPt,alert:deltaPt>0,peelB,sync,shaderTime:reducedMotion||fixture!=='timeline'?9500:Math.min(t,9500)};
}
export function render(host,{timeMs=0,fixture='timeline',seed=1,manual=false,onAction,reducedMotion=false}={}){
 let ctx=contexts.get(host);
 if(ctx&&ctx.seed!==seed){dispose(host);ctx=null;}
 if(!ctx){
  host.style.position='relative';host.style.overflow='hidden';host.style.background='#030509';
  const root=document.createElement('div');root.className='e23-overlay';
  root.innerHTML='<style>'+
  '.e23-overlay{position:absolute;inset:0;z-index:2;pointer-events:none;color:#c7f5fc;font:11px system-ui;box-sizing:border-box}'+
  '.e23-top{position:absolute;left:10px;right:10px;top:8px;display:flex;justify-content:space-between;gap:8px;line-height:14px;letter-spacing:.04em}'+
  '.e23-filter{display:flex;gap:5px;align-items:center;color:#00e0ff}'+
  '.e23-warning{color:#9cb4c4}.e23-warning[data-alert="true"]{color:#f2b86b;border-bottom:1px solid #b57a3e}'+
  '.e23-bottom{position:absolute;left:12px;right:12px;bottom:8px;height:44px;font-variant-numeric:tabular-nums}'+
  '.e23-readout{display:flex;justify-content:space-between;gap:7px;white-space:nowrap;line-height:14px}'+
  '.e23-anchor-text{color:#00e0ff}.e23-display{color:#b5d4de}.e23-delta{color:#f2b86b;margin-left:5px}'+
  '.e23-rail{position:absolute;top:19px;left:0;right:0;height:3px;background:#263441;border-radius:1.5px}'+
  '.e23-base{height:3px;background:#00bcd6;border-radius:1.5px}'+
  '.e23-difference{position:absolute;top:0;height:3px;background:#f2b86b;border-radius:1.5px}'+
  '.e23-cursor{position:absolute;top:-3px;width:2px;height:9px;background:#f2b86b;transform:translateX(-50%);border-radius:1px;z-index:2}'+
  '.e23-cursor[data-alert="true"]{background:#f2b86b}'+
  '.e23-anchor{position:absolute;top:-4px;width:2px;height:11px;background:#00e0ff;transform:translateX(-50%);border-radius:1px;z-index:3}'+
  '.e23-notch{position:absolute;top:11px;font-size:9px;line-height:11px;transform:translateX(-50%);color:#637c8c;white-space:nowrap}'+
  '.e23-notch[data-complete="true"]{color:#00e0ff}.e23-notch:last-child{transform:translateX(-100%)}'+
  '</style>'+
  '<div class="e23-top"><span class="e23-filter"><svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true"><polygon points="5,0 10,5 5,10 0,5" fill="currentColor"/></svg>BLUE</span><span class="e23-warning">観測</span></div>'+
  '<div class="e23-bottom"><div class="e23-readout"><span class="e23-anchor-text"></span><span class="e23-display"></span></div><div class="e23-rail"><div class="e23-base"></div><div class="e23-difference"></div><span class="e23-cursor"></span><span class="e23-anchor"></span><span class="e23-notch" style="left:35%" data-step="1">S1 35%</span><span class="e23-notch" style="left:65%" data-step="2">S2 65%</span><span class="e23-notch" style="left:100%" data-step="3">S3 100%</span></div></div>';
  host.append(root);
  const surface=createE23Surface(host),find=s=>root.querySelector(s);
  ctx={root,surface,seed,warning:find('.e23-warning'),anchorText:find('.e23-anchor-text'),displayText:find('.e23-display'),base:find('.e23-base'),difference:find('.e23-difference'),cursor:find('.e23-cursor'),anchor:find('.e23-anchor'),notches:[...root.querySelectorAll('.e23-notch')]};
  contexts.set(host,ctx);
 }
 const s=stateAt(timeMs,fixtures.includes(fixture)?fixture:'timeline',reducedMotion);
 let warnText='観測';
 if(s.alert){
  if(s.sync){
   warnText=(s.peelB>0&&s.peelB<1)?'表示復元・B剥離':'表示を復元中';
  }else{
   warnText='表示に干渉';
  }
 }
 ctx.warning.textContent=warnText;
 ctx.warning.dataset.alert=String(s.alert);
 ctx.anchorText.textContent='確定 '+s.anchor+'%';
 ctx.displayText.innerHTML='表示 '+fixed(s.display)+'%'+(s.alert?'<span class="e23-delta">−'+s.deltaPt.toFixed(1)+'pt</span>':'');
 // Completed baseline always extends to the locked anchor, never to the slipping cursor.
 ctx.base.style.width=s.anchor+'%';
 ctx.anchor.style.left=s.anchor+'%';
 ctx.cursor.style.left=s.display+'%';ctx.cursor.dataset.alert=String(s.alert);
 ctx.difference.style.left=s.display+'%';ctx.difference.style.width=s.deltaPt+'%';ctx.difference.hidden=!s.alert;
 ctx.notches.forEach((n,i)=>{n.dataset.complete=String(i<s.step);n.innerHTML=(i<s.step?check:'')+'S'+(i+1)+' '+[35,65,100][i]+'%';});
 ctx.surface.draw({layerA:0,layerB:s.step===1?1:0,peelB:s.peelB,starGlow:1,interference:s.alert?Math.min(1,s.deltaPt/3.8):0,timeMs:s.shaderTime,seed,filterColor:[0,.88,1]});
 Object.assign(host.dataset,{effectId:'E23',completedStep:String(s.step),layerA:'0',layerB:s.step===1?'1':'0',peelB:String(s.peelB),starGlow:'1',anchorProgress:String(s.anchor),displayProgress:s.display.toFixed(1),deltaPt:s.deltaPt.toFixed(1),alert:String(s.alert),baselineWidth:ctx.base.style.width,deltaWidth:ctx.difference.style.width,phase:s.sync?'sync':s.alert?'display-interference':'nominal'});
}
export function dispose(host){
 const ctx=contexts.get(host);if(!ctx)return;
 disposeE23Surface(host);ctx.root.remove();contexts.delete(host);
 for(const key of ['effectId','completedStep','layerA','layerB','peelB','starGlow','anchorProgress','displayProgress','deltaPt','alert','baselineWidth','deltaWidth','phase','meshTriangles','stars','edges'])delete host.dataset[key];
}

