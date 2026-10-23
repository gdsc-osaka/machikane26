import {createE29Surface} from './E29-surface.js';
export const durationMs=7000;
export const loopHoldMs=2500;
export const fixtures=['timeline','result-pending','rejected','accepted','staff-step1','staff-step2','staff-step3','state-sync','duplicate','reopen'];
const hosts=new WeakMap();
// Demonstration values only; production coordinates remain undecided.
const local={ra:12,dec:35};
function stateFor(f,t,rm,manual){
 if(f==='result-pending'||f==='rejected'||f==='staff-step1'||f==='staff-step2')return {reveal:false,rejected:f==='rejected',p:0};
 if(f==='timeline'){
  if(manual)return {reveal:false,p:0};
  const end=rm?durationMs:t;
  return {reveal:end>=1800,p:Math.max(0,Math.min(1,(end-1800)/2000))};
 }
 return {reveal:true,p:1};
}
export function render(host,options={}){
 const opts={timeMs:0,fixture:'timeline',manual:false,reducedMotion:false,...options};
 let s=hosts.get(host);
 if(!s){
  host.style.position='relative';host.style.overflow='hidden';
  const root=document.createElement('div');root.className='e29';
  root.innerHTML=`<style>
  .e29{position:absolute;inset:0;container-type:inline-size;color:#e2f6ff;background:radial-gradient(ellipse at 50% 25%,#102736,#03080f 70%);font-family:system-ui,'Yu Gothic',sans-serif;overflow:hidden;box-sizing:border-box}
  .e29 *{box-sizing:border-box}.e29 canvas{opacity:.18}.e29 .grid{position:absolute;inset:0;background-image:linear-gradient(#38768718 1px,transparent 1px),linear-gradient(90deg,#38768718 1px,transparent 1px);background-size:42px 42px;pointer-events:none}
  .e29 .layout{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:space-between;padding:clamp(18px,4cqi,36px);gap:18px}
  .e29 .top{display:flex;justify-content:space-between;align-items:center;gap:10px;border-bottom:1px solid #72dae93a;padding-bottom:16px}
  .e29 .brand{font:600 clamp(11px,1.5cqi,14px) monospace;letter-spacing:.15em;color:#92b8c9}.e29 button{color:#bcf6ff;border:1px solid #548794;background:#0b202d;padding:9px 14px;font-size:12px;cursor:pointer;white-space:nowrap}
  .e29 .main{position:relative;flex:1;display:flex;flex-direction:column;justify-content:center;gap:clamp(18px,3cqi,30px);min-height:0}
  .e29 .eyebrow{font:12px monospace;letter-spacing:.2em;color:#78d7e7}.e29 h2{font-size:clamp(26px,4.5cqi,42px);line-height:1.15;margin:10px 0 0;font-weight:500}
  .e29 .coords{display:grid;grid-template-columns:1fr 1fr;gap:clamp(12px,3cqi,30px)}
  .e29 .block{background:linear-gradient(135deg,#173443e8,#07141de8);border-top:2px solid #91dfed;border-bottom:1px solid #56828c;padding:clamp(16px,3cqi,28px);min-width:0}
  .e29 .label{font-size:clamp(13px,2cqi,18px);color:#9fcbd5;letter-spacing:.08em}.e29 .value{font:500 clamp(40px,8cqi,94px)/1.2 monospace;letter-spacing:-.05em;white-space:nowrap;margin-top:14px}.e29 .unit{font:400 .45em monospace;color:#8adbe9;letter-spacing:0}
  .e29 .reading{font-size:clamp(12px,1.5cqi,15px);color:#a5c4cf;margin-top:8px}
  .e29 .guide{font-size:clamp(14px,2cqi,18px);line-height:1.8;max-width:42em;color:#bed5df}
  .e29 .bottom{border-top:1px solid #72dae93a;padding-top:16px;display:flex;justify-content:space-between;gap:10px;font:11px monospace;letter-spacing:.08em;color:#7c9cae;flex-wrap:wrap}
  .e29 .hidden-panel{display:none}.e29 .summary{display:none;color:#b5d5df;font-size:20px;line-height:1.8}
  .e29 .rail{height:2px;background:#27404c;overflow:hidden}.e29 .rail i{display:block;height:100%;background:#a7efff;transform-origin:left}
  @container (max-width:480px){.e29 .coords{gap:12px}.e29 .block{padding:14px 10px}.e29 .value{font-size:42px}.e29 .label{font-size:13px}.e29 .brand{max-width:190px;line-height:1.6}.e29 .reading{font-size:11px}.e29 h2{font-size:28px}}
  </style><div class="grid"></div><div class="layout"><div class="top"><div class="brand">OBSERVATORY<br>TRACE / COORDINATES</div><button type="button">閉じる</button></div><main class="main"><div class="eyebrow">OBSERVATION RESULT</div><h2>観測結果を照合中</h2><div class="rail"><i></i></div><div class="coords"><section class="block"><div class="label">赤経 / RA</div><div class="value ra">— <span class="unit">h</span></div><div class="reading">時 / HOURS</div></section><section class="block"><div class="label">赤緯 / DEC</div><div class="value dec">— <span class="unit">°</span></div><div class="reading">度 / DEGREES</div></section></div><div class="guide"></div></main><div class="summary">観測結果を保持しています。<br>「再表示」で読み返せます。</div><footer class="bottom"><span class="status"></span><span>OBSERVATION LINK</span></footer></div>`;
  host.append(root);s={root,closed:false,opts:null,surface:createE29Surface(root),lastFixture:null,overrides:new Set()};hosts.set(host,s);
  root.querySelector('button').addEventListener('click',()=>{
   s.closed=!s.closed;
   s.opts.onAction?.({type:s.closed?'close':'reopen',coordinatesRetained:s.revealed});
   render(host,s.opts);
  });
 }
 s.opts=opts;
 if(s.lastFixture!==opts.fixture){s.closed=false;s.lastFixture=opts.fixture;s.overrides.clear();}
 if(opts.fixture==='duplicate'){s.overrides.add('staff-3');s.overrides.add('staff-3');}
 const r=stateFor(opts.fixture,Math.max(0,Math.min(durationMs,opts.timeMs)),opts.reducedMotion,opts.manual);
 s.revealed=r.reveal;
 const q=x=>s.root.querySelector(x);
 q('h2').textContent=r.reveal?'目標座標を確保':r.rejected?'受理を確認できません':'観測結果を照合中';
 q('.ra').innerHTML=r.reveal?local.ra+' <span class="unit">h</span>':'— <span class="unit">h</span>';
 q('.dec').innerHTML=r.reveal?'+'+local.dec+' <span class="unit">°</span>':'— <span class="unit">°</span>';
 q('.guide').textContent=r.reveal?'赤経12時、赤緯プラス35度。Web入力担当へ読み上げ、表示された座標を手入力してください。':r.rejected?'座標はまだ公開されていません。スタッフに受理状態の確認を依頼してください。':'完了確認を待っています。座標が表示されたら、Web入力担当へ伝えてください。';
 q('.status').textContent=r.reveal?'COORDINATES / RETAINED':r.rejected?'RESULT / UNCONFIRMED':'RESULT / PENDING';
 q('i').style.transform='scaleX('+r.p+')';
 q('.main').style.display=s.closed?'none':'flex';q('.summary').style.display=s.closed?'block':'none';q('button').textContent=s.closed?'再表示':'閉じる';
 s.root.dataset.revealed=String(r.reveal);s.root.dataset.overrideCount=String(s.overrides.size);
 s.surface.draw({layerA:0,layerB:0,starGlow:r.reveal?.7:.18,timeMs:0,seed:opts.seed||1});
}
export function dispose(host){const s=hosts.get(host);if(!s)return;s.surface.dispose();s.root.remove();hosts.delete(host);}

