// Current E26 adapter: same scientific preview in gallery/controller and full-screen view.
export const durationMs=1200,loopHoldMs=1500;
export const fixtures=['matched','staff-rescue','duplicate','late-rejoin'];
const instances=new WeakMap();
export function render(host,{timeMs=0,reducedMotion=false,fixture='matched'}={}){
 let inst=instances.get(host);
 if(!inst){
   const frame=document.createElement('iframe');frame.title='E28 SIGNAL SOURCE IDENTIFIED';
   frame.src=new URL('/approved/centaurus/telemetry-20261015/preview/index.html?embed=1&effect=E28',import.meta.url).href;
   frame.style.cssText='width:100%;height:100%;border:0;display:block';
   host.replaceChildren(frame);inst={frame,ready:false,time:0,lastDraw:-Infinity};instances.set(host,inst);
   inst.listener=e=>{if(e.origin!==location.origin||e.source!==frame.contentWindow||e.data?.type!=='CENTAURUS_PREVIEW_READY')return;inst.ready=true;frame.contentWindow.postMessage({type:'CENTAURUS_PREVIEW_TIME',timeMs:inst.time},location.origin);};
   window.addEventListener('message',inst.listener);
 }
 inst.time=reducedMotion?durationMs:Math.max(fixture==='late-rejoin'?durationMs:0,Math.min(durationMs,Number(timeMs)||0));
 const now=performance.now();
 if(inst.ready&&(now-inst.lastDraw>=16||timeMs===0||timeMs===durationMs)){
   inst.frame.contentWindow.postMessage({type:'CENTAURUS_PREVIEW_TIME',timeMs:inst.time},location.origin);inst.lastDraw=now;
 }
 host.dataset.timeMs=String(inst.time);host.dataset.previewVersion='E28-telemetry-20261015';
}
export function dispose(host){const inst=instances.get(host);if(!inst)return;window.removeEventListener('message',inst.listener);inst.frame.remove();instances.delete(host);}
