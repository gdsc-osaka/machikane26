import {createE07Surface} from './E34-surface.js';
export const durationMs=10000;
export const loopHoldMs=2400;
export const fixtures=['timeline','prepared-only','future-start','late-rejoin','after-end','reconnect-future','delayed-comparison'];
export const fixtureEpoch=1800000000000;
const contexts=new WeakMap();
const clamp=x=>Math.max(0,Math.min(1,x));
export function resolveWave(now,event){
 if(!event?.started)return {phase:'PREPARED',progress:0,elapsedMs:0};
 const start=typeof event.startedAt==='number'?event.startedAt:Date.parse(event.startedAt),end=typeof event.endsAt==='number'?event.endsAt:Date.parse(event.endsAt);
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return {phase:'PREPARED',progress:0,elapsedMs:0,invalid:true};
 return {phase:now<start?'SCHEDULED':now>=end?'STABLE':'RADIATING',progress:clamp((now-start)/(end-start)),elapsedMs:Math.max(0,Math.min(end-start,now-start)),startedAt:start,endsAt:end};
}
export function fromStateSync(sync){return {started:sync.stopWaveEffectStarted,startedAt:sync.stopWaveEffectStartedAt,endsAt:sync.stopWaveEffectEndsAt};}
export function resolveState(fixture='timeline',timeMs=0){
 let now=fixtureEpoch+Math.max(0,timeMs),event={started:true,startedAt:fixtureEpoch+2000,endsAt:fixtureEpoch+10000};
 if(fixture==='prepared-only')event=null;
 if(fixture==='future-start'||fixture==='reconnect-future')event={started:true,startedAt:fixtureEpoch+6000,endsAt:fixtureEpoch+10000};
 if(fixture==='reconnect-future')event=fromStateSync({phase:'FINAL_TRANSMISSION',stopWaveEffectStarted:true,stopWaveEffectStartedAt:event.startedAt,stopWaveEffectEndsAt:event.endsAt});
 if(fixture==='late-rejoin')now+=6000;
 if(fixture==='after-end')now+=11000;
 return {...resolveWave(now,event),now};
}
export function compareReceivers(timeMs=0){return [0,650,3200].map(receivedAfterMs=>({receivedAfterMs,...(timeMs<receivedAfterMs?resolveWave(fixtureEpoch+timeMs,null):resolveState('timeline',timeMs))}));}
function create(host){
 host.style.cssText+=';position:relative;overflow:hidden;background:#03070e;isolation:isolate;';
 const root=document.createElement('div');root.style.cssText='position:absolute;inset:0;font-family:system-ui,sans-serif;color:#dbeff4;pointer-events:none;background:radial-gradient(ellipse at 50% 70%,#112132 0,transparent 60%);';
 root.innerHTML='<div style="position:absolute;inset:0" data-surface></div><svg viewBox="0 0 600 600" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%"><defs><linearGradient id="e34ray" x1="0" y1="1" x2="0" y2="0"><stop stop-color="#86eafa" stop-opacity=".04"/><stop offset=".5" stop-color="#86eafa" stop-opacity=".24"/><stop offset="1" stop-color="#86eafa" stop-opacity=".02"/></linearGradient></defs><g fill="none" stroke="#68a1ad" stroke-opacity=".18"><ellipse cx="300" cy="414" rx="220" ry="63"/><ellipse cx="300" cy="414" rx="185" ry="50"/><path d="M80 414H520M300 351V477"/><ellipse cx="300" cy="170" rx="85" ry="25"/><path d="M300 125V215M200 170H400"/></g><path data-beam d="M165 410L270 170H330L435 410Z" fill="#86eafa" fill-opacity=".16" opacity="0"/><g data-rings fill="none" stroke="#9aeaff"></g><ellipse data-end cx="300" cy="170" rx="85" ry="25" fill="none" stroke="#d7f8fb" stroke-width="2" opacity="0"/></svg><div style="position:absolute;left:6%;right:6%;top:5%;display:flex;justify-content:space-between;align-items:center;gap:12px"><span style="font-size:12px;letter-spacing:.18em">停止波送信装置</span><span data-lamp style="font-size:10px;letter-spacing:.13em;color:#7eb7c2">LINK ESTABLISHED</span></div><div style="position:absolute;left:6%;right:6%;bottom:6%;border-top:1px solid #4d778766;padding-top:15px"><div data-title style="font-size:clamp(19px,4.5cqi,28px);letter-spacing:.08em;font-weight:500"></div><p data-copy style="margin:8px 0 14px;font-size:12px;color:#a5bec8;line-height:1.7"></p><div style="height:2px;background:#203543"><div data-bar style="height:100%;background:#a5edf6;width:0"></div></div><div data-status style="margin-top:8px;font-size:10px;letter-spacing:.15em;color:#8db5c1"></div></div>';
 host.append(root);const surfaceHost=root.querySelector('[data-surface]'),surface=createE07Surface(surfaceHost);
 const review=document.createElement('div');review.style.cssText='position:absolute;bottom:0;left:0;right:0;min-height:90px;padding:10px 6%;font:11px system-ui;color:#c5d8e4;background:#14212d;white-space:pre-line;display:none';host.append(review);return {root,review,surface,surfaceHost,els:Object.fromEntries(['title','copy','status','lamp','beam','rings','end','bar'].map(k=>[k,root.querySelector('[data-'+k+']')]))};
}
export function render(host,{timeMs=0,fixture='timeline',seed=1,manual=false,onAction,reducedMotion=false}={}){
 let c=contexts.get(host);if(!c){c=create(host);contexts.set(host,c);}c.onAction=onAction; const comparison=manual&&fixture==='delayed-comparison'; c.review.style.display=comparison?'block':'none'; c.root.style.bottom=comparison?'96px':'0'; if(comparison)c.review.textContent='REVIEW / AR受信遅延比較（同じ現在時刻）\n'+compareReceivers(timeMs).map((r,i)=>'AR'+(i+1)+' / '+r.receivedAfterMs+'ms / '+r.phase+' / '+Math.round(r.progress*100)+'%').join('  |  ');
 const s=resolveState(fixture,timeMs),p=s.progress,active=s.phase==='RADIATING',stable=s.phase==='STABLE',fired=active||stable;
 const titles={PREPARED:'送信準備完了',SCHEDULED:'一斉送信を待機',RADIATING:'停止波を放射中',STABLE:'放射シーケンス完了'};
 const copies={PREPARED:'装置は待機しています。管制からの開始指示を待ってください。',SCHEDULED:'全装置との接続を保持。まもなく放射を開始します。',RADIATING:'共通の信号経路へ、停止波を送り出しています。',STABLE:'送信出力は安定状態へ移行しました。'};
 c.els.title.textContent=titles[s.phase];c.els.copy.textContent=copies[s.phase];c.els.status.textContent=stable?'OUTPUT STABLE':active?'TRANSMITTING · '+Math.round(p*100)+'%':s.phase==='SCHEDULED'?'SYNCHRONIZED STANDBY':'AWAITING CONTROL';
 c.els.bar.style.width=(p*100)+'%';c.els.lamp.textContent=stable?'OUTPUT STABLE':'LINK ESTABLISHED';
 c.els.beam.setAttribute('opacity',active?(reducedMotion?.25:.35+Math.sin(p*Math.PI)*.65):stable?.18:0);
 let rings='';
 if(active&&!reducedMotion)for(let i=0;i<5;i++){const q=clamp((p*1.8-i*.13));if(q<=0||q>=1)continue;const y=410-q*240,rx=185-q*100;const alpha=Math.sin(q*Math.PI)*.65;rings+='<ellipse cx="300" cy="'+y+'" rx="'+rx+'" ry="'+(rx*.29)+'" stroke-opacity="'+alpha+'" stroke-width="'+(1.3+q)+'"/>';}
 c.els.rings.innerHTML=rings;c.els.end.setAttribute('opacity',stable?.7:active?p*.7:0);
 c.surface.draw({layerA:0,layerB:0,starGlow:fired?1.1:.55,timeMs:0,seed,framing:{scale:1.05*Math.min(1,(4/3)/(c.surfaceHost.clientWidth/c.surfaceHost.clientHeight)),center:[.5,.49]}});
 host.dataset.phase=s.phase;host.dataset.progress=String(p);host.dataset.elapsedMs=String(s.elapsedMs);host.dataset.now=String(s.now);host.dataset.startedAt=String(s.startedAt||'');host.dataset.endsAt=String(s.endsAt||'');host.dataset.meshTriangles=c.surfaceHost.dataset.meshTriangles;host.dataset.stars='17';host.dataset.edges='16';host.dataset.gpuResources='1';
}
export function dispose(host){const c=contexts.get(host);if(!c)return;c.surface.dispose();c.root.remove();c.review.remove();contexts.delete(host);host.dataset.gpuResources='0';}




