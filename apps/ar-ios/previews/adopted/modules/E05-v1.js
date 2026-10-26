import {createSubstance} from './E05-surface.js';
export const durationMs=10000;
export const loopHoldMs=2500;
export const fixtures=['demo','blue-recognized','blue-applied','red-recognized','mix-selected','purple-result','reset'];
const instances=new WeakMap();
const icons={NONE:'<circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="2 2"/>',BLUE:'<path d="M10 2 18 10 10 18 2 10Z" fill="currentColor"/>',RED:'<path d="M5.5 2.2 14.5 2.2 19 10 14.5 17.8 5.5 17.8 1 10Z" fill="currentColor"/>',PURPLE:'<path d="M7 2 14 9 7 16 0 9Z" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M10 5 16 5 19 10 16 15 10 15 7 10Z" fill="currentColor" fill-opacity=".65" stroke="currentColor" stroke-width=".7"/>'};
const colors={NONE:'#92989f',BLUE:'#00e0ff',RED:'#ff2942',PURPLE:'#bc78ff'};
function resolveState({timeMs,fixture,manual,reducedMotion}){
 if(reducedMotion)return {phase:'purple-result',progress:1};
 if(fixture!=='demo'){
  if(!fixtures.includes(fixture))return {phase:'reset',progress:0};
  return {phase:fixture,progress:fixture==='mix-selected'?.5:1};
 }
 if(timeMs<1000)return {phase:'reset',progress:timeMs/1000};
 if(timeMs<2200)return {phase:'blue-recognized',progress:(timeMs-1000)/1200};
 if(timeMs<4200)return {phase:'blue-applied',progress:(timeMs-2200)/2000};
 if(timeMs<6000)return {phase:'red-recognized',progress:(timeMs-4200)/1800};
 if(timeMs<8200)return {phase:'mix-selected',progress:(timeMs-6000)/2200};
 return {phase:'purple-result',progress:(timeMs-8200)/1800};
}
function mount(host){
 const root=document.createElement('div');root.className='e05-stage';root.style.cssText='position:relative;width:100%;height:100%;overflow:hidden;background:#040711;font-family:monospace;color:#bec6ce;container-type:inline-size;';host.appendChild(root);
 const substance=createSubstance(root);root.insertAdjacentHTML('beforeend',`<style>.e05-stage *{box-sizing:border-box}.e05-stage header{background:none;border:0;padding:0;backdrop-filter:none;position:absolute;z-index:2;top:clamp(8px,2.4cqi,18px);left:clamp(10px,2.8cqi,20px);right:clamp(10px,2.8cqi,20px);display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(12px,4cqi,40px)}.e05-stage .e05-frame{min-width:0;padding-bottom:5px;border-bottom:1px solid #57616b70}.e05-stage .e05-frame small{display:block;font:clamp(8px,2.2cqi,10px) monospace;letter-spacing:.1em;color:#858f98;margin-bottom:3px}.e05-stage .e05-state{display:flex;align-items:center;gap:6px;font-size:clamp(11px,2.8cqi,15px);letter-spacing:.08em;min-width:0}.e05-stage .e05-standby .e05-state{font-size:clamp(10px,2.5cqi,13px)}.e05-stage .e05-icon{width:16px;height:16px;flex:none}.e05-stage .e05-standby .e05-icon{width:14px;height:14px}.e05-stage .e05-standby{opacity:.7}.e05-stage footer{position:absolute;z-index:2;left:clamp(10px,2.8cqi,20px);right:clamp(10px,2.8cqi,20px);bottom:clamp(6px,2cqi,16px);border-top:1px solid #57616b60;padding-top:5px;display:flex;gap:8px;align-items:center;justify-content:space-between;min-height:28px}.e05-stage .e05-instruction{font-size:clamp(10px,2.5cqi,12px);color:#969fa7;letter-spacing:.05em;margin:0}.e05-stage .e05-actions{display:flex;align-items:center;gap:8px}.e05-stage button{font:clamp(10px,2.5cqi,12px) monospace;color:#bdc5cc;border:0;border-bottom:1px solid #8e98a2;background:none;border-radius:0;padding:3px 0;white-space:nowrap;cursor:pointer}.e05-stage button:disabled{cursor:default;opacity:.5}.e05-stage button:focus-visible{outline:1px solid currentColor;outline-offset:4px}.e05-stage .e05-btn-reset{font-size:clamp(9px,2.3cqi,11px);color:#8d969e;border-bottom-color:#52606b}.e05-stage [hidden]{display:none!important}</style>
 <header><div class="e05-frame e05-applied"><small>適用 / APPLIED</small><div class="e05-state"><svg class="e05-icon" viewBox="0 0 20 20" aria-hidden="true"></svg><span></span></div></div><div class="e05-frame e05-standby"><small>認識待機 / STANDBY</small><div class="e05-state"><svg class="e05-icon" viewBox="0 0 20 20" aria-hidden="true"></svg><span></span></div></div></header>
 <footer><p class="e05-instruction"></p><div class="e05-actions"><button type="button" class="e05-btn-apply" aria-label="APPLY BLUE">適用する</button><button type="button" class="e05-btn-mix" aria-label="MIX FILTERS">混色する</button><button type="button" class="e05-btn-reset" aria-label="RESET">RESET</button></div></footer>`);
 const inst={root,substance,applied:root.querySelector('.e05-applied'),standby:root.querySelector('.e05-standby'),instruction:root.querySelector('.e05-instruction'),apply:root.querySelector('.e05-btn-apply'),mix:root.querySelector('.e05-btn-mix'),reset:root.querySelector('.e05-btn-reset')};instances.set(host,inst);return inst;
}
function setFrame(el,filter){el.style.color=colors[filter];el.querySelector('svg').innerHTML=icons[filter];el.querySelector('.e05-state span').textContent=filter;el.dataset.filter=filter;}
export function render(host,{timeMs=0,fixture='demo',seed=1,manual=false,onAction,reducedMotion=false}={}){
 const inst=instances.get(host)||mount(host);timeMs=Math.max(0,Math.min(Number(timeMs)||0,durationMs));const {phase,progress}=resolveState({timeMs,fixture,manual,reducedMotion});
 const applied=phase==='purple-result'?'PURPLE':(phase==='reset'||phase==='blue-recognized')?'NONE':'BLUE';
 const standby=phase==='blue-recognized'?'BLUE':(phase==='red-recognized'||phase==='mix-selected')?'RED':'NONE';
 // The mixed symbol becomes visible only after the mix action (or its demo timeline phase).
 setFrame(inst.applied,applied);setFrame(inst.standby,standby);
 const prompts={reset:'カードを提示','blue-recognized':'適用を待機','blue-applied':'別カードを提示','red-recognized':'RED認識・混色待機','mix-selected':'混色中','purple-result':'混色完了'};inst.instruction.textContent=prompts[phase];
 inst.apply.hidden=phase!=='blue-recognized';inst.mix.hidden=phase!=='red-recognized';inst.reset.hidden=phase==='reset'||phase==='mix-selected';
 inst.apply.disabled=!manual;inst.mix.disabled=!manual;inst.reset.disabled=!manual;
 const action=(name,filter,fixture,action)=>()=>{if(manual&&typeof onAction==='function')onAction(name,{fixture,filter,action,timestamp:timeMs})};
 inst.apply.onclick=action('apply','BLUE','blue-applied','APPLY_BLUE');inst.mix.onclick=action('mix','PURPLE','purple-result','MIX_PURPLE');inst.reset.onclick=action('reset','NONE','reset','RESET_FILTER');
 const emitting=applied!=='NONE';const tint=(applied==='PURPLE'||phase==='mix-selected')?[.65,.15,.95]:[0,.88,1];
 const mixProgressVal=phase==='mix-selected'?progress:-1;
 inst.substance.draw({framing:{scale:1.48,center:[.5,.54]},tint,emission:emitting?.9:0,mixProgress:mixProgressVal,layerA:1,layerB:1});
 host.dataset.phase=phase;host.dataset.appliedFilter=applied;host.dataset.standbyFilter=standby;host.dataset.mixProgress=String(mixProgressVal);host.dataset.meshTriangles='3352';host.dataset.gpuResources='1';host.dataset.stars='17';
}
export function dispose(host){const inst=instances.get(host);if(!inst)return;inst.substance.dispose();inst.root.remove();host.dataset.gpuResources='0';instances.delete(host);}
