import {createSubstance} from './E21-surface.js';
export const durationMs=6400,loopHoldMs=2400;
export const fixtures=['timeline','aligned-no-scan','wrong-filter','wrong-angle','scan-accepted','completed'];
export const version='E21-round2-20261018';
const states=new WeakMap();const clamp=v=>Math.max(0,Math.min(1,v));
// Local comparison fixture only. Neither the calibration camera nor these fixture conditions define game answers.
export function render(host,options={}){
 const {timeMs=0,fixture='timeline',seed=1,onAction,reducedMotion=false}=options;
 let s=states.get(host);
 if(!s){host.style.position='relative';host.style.containerType='inline-size';const surface=createSubstance(host),hud=document.createElement('div');hud.className='E21-hud';hud.style.cssText='position:absolute;inset:0;pointer-events:none;color:#ccecf5;font:12px system-ui,sans-serif;z-index:2;overflow:hidden;box-sizing:border-box';
 hud.innerHTML=`<style>.E21-hud .E21-top{position:absolute;top:8px;left:10px;right:10px;display:flex;justify-content:space-between;align-items:flex-start;gap:8px;font-size:12px}.E21-hud .E21-bottom{position:absolute;bottom:8px;left:10px;right:10px;display:flex;justify-content:space-between;align-items:flex-end;gap:10px}.E21-hud button{pointer-events:auto;background:#0c1e2e;color:#ccecf5;border:1px solid #528292;border-radius:6px;padding:6px 14px;font:12px system-ui,sans-serif;font-weight:600;letter-spacing:0.04em;min-height:32px;min-width:68px;cursor:pointer}.E21-hud button:disabled{opacity:.6;cursor:default}.E21-hud .E21-pct{font-size:clamp(26px,7cqi,36px);font-weight:700;text-align:right;line-height:1;color:#e6f7fc}.E21-hud .next{font-size:12px;display:block;margin-top:4px;color:#9ec2cf;text-align:right}.E21-hud .filter-box{display:flex;flex-direction:column;gap:2px}.E21-hud .filter{display:flex;align-items:center;gap:6px;font-weight:600}.E21-hud .condition-line{font-size:12px;color:#8ab4c2;letter-spacing:0.02em}.E21-hud .shape{width:12px;height:12px;background:#16b8e0;border-radius:0;clip-path:polygon(50% 9.375%,90.625% 50%,50% 90.625%,9.375% 50%);display:inline-block}.E21-hud .red .shape{background:#eb746f;border-radius:0;clip-path:polygon(29.375% 14.375%,70.625% 14.375%,90.625% 50%,70.625% 85.625%,29.375% 85.625%,9.375% 50%)}.E21-hud .status{font-size:12px;font-weight:500;text-align:right;color:#ccecf5}</style><div class="E21-top"><div class="filter-box"><span class="filter"><i class="shape"></i><span class="filter-name">RED</span></span><span class="condition-line">角度: ±0°</span></div><span class="status">Step 2: 観測待機</span></div><div class="E21-bottom"><button type="button">SCAN</button><div><div class="E21-pct">35%</div><span class="next">SCANで観測開始</span></div></div>`;
 host.append(hud);s={surface,hud,fixture:null,seed:null,lastTime:0,start:null,accepted:false,feedback:false,options};states.set(host,s);
 hud.querySelector('button').onclick=()=>{if(s.accepted||s.fixture==='scan-accepted'||s.fixture==='completed')return;const rejected=s.fixture==='wrong-filter'||s.fixture==='wrong-angle';if(rejected){s.feedback=true;render(host,s.options);s.onAction?.('scan-rejected',{type:'local-scan-rejected',step:2,fixture:s.fixture,reason:s.fixture==='wrong-filter'?'wrong-filter':'wrong-angle'});return;}s.accepted=true;s.start=s.lastTime;render(host,s.options);s.onAction?.('scan',{type:'local-step-success',step:2,progress:65,fixture:'scan-accepted'});};
 }
 // Fixture/seed changes and reverse seeks discard local button state. Explicit accepted fixtures remain reproducible at any seek.
 if(s.fixture!==fixture||s.seed!==seed){s.accepted=false;s.start=null;s.feedback=false;s.fixture=fixture;s.seed=seed;}else if(timeMs<s.lastTime){s.accepted=false;s.start=null;}
 s.lastTime=timeMs;s.options={...options,timeMs,fixture,seed};s.onAction=onAction;
 const accepted=fixture==='scan-accepted'||fixture==='completed'||s.accepted;
 const elapsed=fixture==='completed'?2400:fixture==='scan-accepted'?Math.max(0,timeMs):s.accepted?Math.max(0,timeMs-s.start):0;
 const p=accepted?(reducedMotion?1:clamp(elapsed/2400)):0,pct=Math.round(35+30*p),done=p===1;
 const isWrongAngle=fixture==='wrong-angle',isWrongFilter=fixture==='wrong-filter';
 s.hud.querySelector('.condition-line').textContent=isWrongAngle?'角度: +12°':'角度: ±0°';
 s.hud.querySelector('.E21-pct').textContent=pct+'%';
 const btn=s.hud.querySelector('button');
 btn.textContent=done?'完了':accepted?'SCANNING':'SCAN';
 btn.disabled=accepted;
 s.hud.querySelector('.status').textContent=done?'Step 2: 分離完了':accepted?'Step 2: 分離中':s.feedback?(isWrongFilter?'Step 2: フィルタ不一致':'Step 2: 角度不一致'):'Step 2: 観測待機';
 s.hud.querySelector('.next').textContent=done?'残存信号を観測':accepted?'信号を解析中...':s.feedback?(isWrongFilter?'REDフィルタを確認してSCAN':'観測角度を確認してSCAN'):'SCANで観測開始';
 const red=!isWrongFilter;
 s.hud.querySelector('.filter').classList.toggle('red',red);
 s.hud.querySelector('.filter-name').textContent=red?'RED':'BLUE';
 s.surface.draw({peel:p,baseA:0,baseB:1,tint:red?[1,.16,.26]:[0,.88,1]});
 Object.assign(host.dataset,{effectId:'E21',phase:done?'completed':accepted?'peeling':s.feedback?'rejected':'waiting',progress:String(pct),layerA:'0',layerB:String(1-p),starGain:'1',scanTrigger:accepted?(s.accepted?'button':'local-accepted-fixture'):'none'});
}
export function dispose(host){const s=states.get(host);if(s){s.hud.querySelector('button').onclick=null;s.surface.dispose();s.hud.remove();states.delete(host)}for(const key of ['effectId','phase','progress','layerA','layerB','starGain','scanTrigger','meshTriangles','stars','edges'])delete host.dataset[key]}

