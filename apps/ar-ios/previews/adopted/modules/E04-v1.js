import { createE04Surface } from './E04-surface.js';
export const durationMs=8000;
export const loopHoldMs=2000;
export const fixtures=['demo','none','blue','red','blue-after-a','red-after-b'];
const instances=new WeakMap();
const icons={none:'<circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="2 2"/>',blue:'<path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" fill="currentColor"/>',red:'<path d="M4.7 2.3 11.3 2.3 14.5 8 11.3 13.7 4.7 13.7 1.5 8Z" fill="currentColor"/>'};
export function render(host,{timeMs=0,fixture='demo',seed=1,manual=false,onAction,reducedMotion=false}={}){
 timeMs=Math.max(0,Math.min(Number(timeMs)||0,durationMs));
 let inst=instances.get(host);
 if(!inst){
  const root=document.createElement('div');root.className='e04-stage';
  root.style.cssText='position:relative;width:100%;height:100%;overflow:hidden;box-sizing:border-box;background:radial-gradient(ellipse at 50% 48%,#090f1d,#030509);color:#c2c7cd;font-family:monospace;container-type:inline-size;--filter:#92989f;';
   root.innerHTML=`<style>.e04-stage *{box-sizing:border-box}.e04-stage header{background:none;border:0;padding:0;backdrop-filter:none;position:absolute;z-index:2;top:clamp(6px,2cqi,12px);left:clamp(10px,2.5cqi,18px);right:clamp(10px,2.5cqi,18px);display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:clamp(9px,2.2cqi,11px);letter-spacing:.12em;color:#7e8790}.e04-stage .e04-readout{color:var(--filter);display:flex;align-items:center;gap:5px;font-size:clamp(9px,2.2cqi,11px)}.e04-stage .e04-icon{width:13px;height:13px;flex:none}.e04-stage footer{position:absolute;z-index:2;bottom:clamp(6px,2cqi,12px);left:50%;transform:translateX(-50%);width:min(90%,380px);display:flex;align-items:center;justify-content:center;border-top:1px solid #555b6240;padding-top:6px;gap:clamp(8px,3cqi,24px)}.e04-stage .e04-footer-label{font-size:clamp(9px,2.2cqi,11px);letter-spacing:.14em;color:#606a74;flex:none}.e04-stage button{font:clamp(10px,2.4cqi,12px) monospace;letter-spacing:.08em;display:flex;align-items:center;gap:5px;border:0;border-bottom:2px solid transparent;border-radius:0;background:none;color:#69737c;padding:3px 0 5px;white-space:nowrap}.e04-stage button[aria-pressed="true"]{color:var(--filter);border-bottom-color:currentColor}.e04-stage button:focus-visible{outline:1px solid currentColor;outline-offset:4px}.e04-stage button:disabled{opacity:1}.e04-stage .e04-guide{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1}</style>
   <header><span>分光観測</span><span class="e04-readout"><svg class="e04-icon" viewBox="0 0 16 16"></svg><span class="e04-label"></span></span></header>
   <svg class="e04-guide" viewBox="0 0 400 300" aria-hidden="true"><path d="M16 24h12M16 24v12M384 24h-12M384 24v12M16 276h12M16 276v-12M384 276h-12M384 276v-12" fill="none" stroke="#505760" stroke-width="1.2" opacity=".35"/></svg>
   <footer aria-label="観測フィルター"><span class="e04-footer-label">FILTER</span>${['none','blue','red'].map(f=>`<button type="button" data-fixture="${f}" aria-label="FILTER ${f.toUpperCase()}"><svg class="e04-icon" viewBox="0 0 16 16" aria-hidden="true">${icons[f]}</svg>${f.toUpperCase()}</button>`).join('')}</footer>`;
   host.appendChild(root);inst={root,surface:createE04Surface(root),label:root.querySelector('.e04-label'),icon:root.querySelector('.e04-readout svg'),buttons:[...root.querySelectorAll('button')]};instances.set(host,inst);
  }
  let state=fixture;
  if(!fixtures.includes(state))state='none';
  if(state==='demo')state=reducedMotion?'red':timeMs<2500?'none':timeMs<5000?'blue':'red';
  const filter=state.includes('blue')?'blue':state.includes('red')?'red':'none';
  const tint=filter==='blue'?[0,.88,1]:filter==='red'?[1,.16,.26]:[0,0,0];
  let excitation=1;
  if(fixture==='demo'&&!reducedMotion&&filter!=='none'){
   const progress=Math.max(0,Math.min(1,(timeMs-(filter==='blue'?2500:5000))/900));
   excitation=progress<=0?0:progress>=1?1:progress*progress*(3-2*progress);
  }
  const sweep=0;
  inst.root.style.setProperty('--filter',filter==='blue'?'#00e0ff':filter==='red'?'#ff2942':'#92989f');
  inst.label.textContent=filter.toUpperCase();inst.icon.innerHTML=icons[filter];
  for(const button of inst.buttons){button.disabled=!manual;button.style.cursor=manual?'pointer':'default';button.setAttribute('aria-pressed',String(button.dataset.fixture===filter));button.onclick=manual?()=>{if(typeof onAction==='function')onAction('fixture',{fixture:button.dataset.fixture,manual:true,timeMs})}:null;}
  host.dataset.phase=state;host.dataset.appliedFilter=filter.toUpperCase();host.dataset.meshTriangles='3352';host.dataset.gpuResources='1';host.dataset.excitation=excitation.toFixed(3);
  inst.surface.draw({framing:{scale:1.65,center:[.5,.48]},tint,emission:filter==='none'?0:.9,layerA:filter==='none'||state==='blue-after-a'||state==='red-after-b'?0:1,layerB:filter==='none'||state==='red-after-b'?0:1,layerStars:filter==='none'?0:1,sweep,excitation});
 }
export function dispose(host){const inst=instances.get(host);if(!inst)return;inst.surface.dispose();inst.root.remove();host.dataset.gpuResources='0';instances.delete(host);}
