import {createRenderer,patterns,frames,surfacePointForUV} from '../revised/renderer.js';
import {computeObserverMatrices} from '/modules/E06-surface.js';
import {drawProgress,disposeProgress,scanProgress} from '../revised/progress-hud.js';
import * as stopwave from '../e37/v7/modules/E37-v7-ready.js';

// One mineral, camera and chart survive hold -> identification -> hologram.
export const durationMs=15300,loopHoldMs=2000,preserveHostBetweenFixtures=true;
export const fixtures=['hologram-stopwave','constellation-hold','identification'];
const hosts=new WeakMap();let serial=0;
const clamp=v=>Math.max(0,Math.min(1,v)),smooth=v=>{v=clamp(v);return v*v*(3-2*v)};
export function sampleTransition(timeMs,fixture){
 const t=Math.max(0,timeMs),hologram=fixture==='hologram-stopwave',hold=fixture==='constellation-hold';
 const chartTime=hold?0:hologram?6650:Math.min(6650,t);
 const chartAlpha=hold?0:hologram?1:smooth((t-700)/1000);
 const grow=hologram?smooth((t-20)/200):0;
 return {chartTime,chartAlpha,emission:1-chartAlpha,windowAlpha:hologram?smooth(t/80):0,
  windowScale:1,windowTilt:0,windowProgress:grow,
  movieTime:hologram?Math.max(0,Math.min(stopwave.durationMs,t-300)):0,
  stageDim:hologram?.45*smooth(t/220):0,hologram,hold};
}
function mount(host){
 host.style.position='relative';
 const base=document.createElement('div');base.style.cssText='position:absolute;inset:0';host.append(base);
 const renderer=createRenderer(base),frame=document.createElement('iframe');
 frame.title='同じAR観測位置での星図照合と発信源同定';frame.src='/finale/chart/?embed=1&effect=FULL&adopted=1';
 frame.style.cssText='position:absolute;inset:0;width:100%;height:100%;border:0;background:transparent;pointer-events:none;opacity:0';host.append(frame);
 const veil=document.createElement('div');veil.style.cssText='position:absolute;inset:0;background:#020916;pointer-events:none;opacity:0';host.append(veil);
 const light=document.createElement('canvas');light.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:5';host.append(light);
 const panel=document.createElement('div');panel.className='stopwave-hologram';
 panel.style.cssText='position:absolute;opacity:0;pointer-events:none;border:1px solid #75ecffb0;border-radius:3px;background:#071523cc;box-shadow:0 0 2px #d5ffff,0 0 18px #00bfff32;overflow:hidden;will-change:clip-path,opacity';
 panel.innerHTML='<div style="height:28px;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 12px;border-bottom:1px solid #5dbfd966;color:#b3eef9;background:linear-gradient(90deg,#133349e8,#071925d9);font:9px monospace;letter-spacing:.1em"><span>◈ ORBITAL ARRAY / LIVE LINK</span><span style="color:#64ebd9">● UPLINK SECURE</span></div><div class="stopwave-content" style="position:absolute;top:28px;bottom:25px;left:0;right:0;overflow:hidden"></div><div style="position:absolute;bottom:0;height:25px;left:0;right:0;padding:7px 12px;box-sizing:border-box;border-top:1px solid #5dbfd933;background:#06121fd9;color:#91b9cb;font:8px monospace;letter-spacing:.06em">PROXIMA b · AZ 214.80° / EL −43.20°<span style="float:right;color:#70cfdd">STOP-WAVE TRANSMISSION</span></div>';
 host.append(panel);const movie=panel.querySelector('.stopwave-content'),sceneId='finale-'+(++serial);
 const s={base,renderer,frame,veil,light,panel,movie,sceneId,ready:false,chartTime:0,state:null};
 s.listener=e=>{if(e.origin!==location.origin||e.source!==frame.contentWindow)return;if(e.data?.type==='CENTAURUS_PREVIEW_RENDERED'){frame.dataset.renderedTime=String(e.data.timeMs);return}if(e.data?.type!=='CENTAURUS_PREVIEW_READY')return;s.ready=true;frame.dataset.previewReady='true';sendChart(s)};
 window.addEventListener('message',s.listener);hosts.set(host,s);return s;
}
function sendChart(s){if(s.ready)s.frame.contentWindow.postMessage({type:'CENTAURUS_PREVIEW_TIME',timeMs:s.chartTime},location.origin)}
function drawFinalScan(s,r,w,h,t){
 const cv=s.light,dpr=Math.min(devicePixelRatio||1,1.5);if(cv.width!==Math.round(w*dpr)||cv.height!==Math.round(h*dpr)){cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr)}const c=cv.getContext('2d');c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);
 if(t<=450||t>=3650)return;
 const m=computeObserverMatrices({azimuthDeg:r.effectiveLocalYaw,elevationDeg:45,distanceM:r.distance,viewportAspect:w/h,scale:1.96*Math.min(1,(4/3)/(w/h)),center:[.5,.43]}).mvp;
 const project=p=>{const z=m[3]*p[0]+m[7]*p[1]+m[11]*p[2]+m[15];return z>0?[w*(.5+.5*(m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12])/z),h*(.5-.5*(m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13])/z)]:null};
 // Highlight the ORIGINAL constellation stars in order, without changing PURPLE.
 for(let i=0;i<patterns.C.points.length;i++){const age=t-(450+i/(patterns.C.points.length-1)*2600);if(age<0||age>580)continue;const point=surfacePointForUV(patterns.C.points[i],frames.C,r.distance);if(!point)continue;const q=project(point);if(!q)continue;
  const a=Math.sin(Math.PI*age/580),radius=2+4*(1-age/580);c.strokeStyle='rgba(148,236,255,'+a*.6+')';c.fillStyle='rgba(229,254,255,'+a*.85+')';c.shadowColor='#58dfff';c.shadowBlur=8;c.beginPath();c.arc(q[0],q[1],radius,0,Math.PI*2);c.stroke();c.fillRect(q[0]-.8,q[1]-.8,1.6,1.6);
 }
}
function drawHudOpening(s,tr,w,h,t){
 const dpr=Math.min(devicePixelRatio||1,1.5),cv=s.light;if(cv.width!==Math.round(w*dpr)||cv.height!==Math.round(h*dpr)){cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr)}
 const c=cv.getContext('2d');c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);
 if(!tr.hologram||t<=0||t>=520)return;
 const pw=Math.min(w*.88,h*.69*16/9),ph=pw*9/16+53,left=(w-pw)/2,top=h*.105,mid=top+ph*.5;
 // All light stays on the HUD: no source ray, travelling data or compass pulse.
 c.save();c.beginPath();c.rect(left-1,top-1,pw+2,ph+2);c.clip();
 c.strokeStyle='#b9f9ff';c.shadowColor='#38cfff';c.shadowBlur=12;c.lineWidth=1.4;
 if(t<230){const spread=smooth(t/65),fade=1-smooth((t-70)/160);c.globalAlpha=fade*.9;c.beginPath();c.moveTo(w*.5-pw*.5*spread,mid);c.lineTo(w*.5+pw*.5*spread,mid);c.stroke()}
 if(t<250){const extent=ph*(.003+.497*tr.windowProgress),fade=1-smooth((t-170)/80);
  const g=c.createLinearGradient(left,0,left+pw,0);g.addColorStop(0,'#49d9ff22');g.addColorStop(.18,'#64e6ff');g.addColorStop(.5,'#efffff');g.addColorStop(.82,'#64e6ff');g.addColorStop(1,'#49d9ff22');
  for(const y of [mid-extent,mid+extent]){c.globalAlpha=fade*.16;c.lineWidth=7;c.strokeStyle='#3bd4ff';c.beginPath();c.moveTo(left,y);c.lineTo(left+pw,y);c.stroke();c.globalAlpha=fade*.9;c.lineWidth=1.1;c.strokeStyle=g;c.stroke()}
 }
 if(t>=185){const pulse=smooth((t-185)/35)*(1-smooth((t-240)/280));c.globalAlpha=pulse*.85;c.strokeStyle='#d3ffff';c.lineWidth=1.5;
  for(const [x,y,sx,sy] of [[left+1,top+1,1,1],[left+pw-1,top+1,-1,1],[left+1,top+ph-1,1,-1],[left+pw-1,top+ph-1,-1,-1]]){c.beginPath();c.moveTo(x+sx*19,y);c.lineTo(x,y);c.lineTo(x,y+sy*19);c.stroke()}
 }
 c.restore();
}
export function render(host,{timeMs=0,fixture=fixtures[0],seed=37,reducedMotion=false,pose=null}={}){
 const s=hosts.get(host)||mount(host),t=reducedMotion?durationMs:Math.max(0,timeMs),tr=sampleTransition(t,fixture);
 const r=s.renderer.draw({yaw:0,elevation:45,distance:1.1,filter:'PURPLE',layers:['C'],peels:[1,1],emission:tr.emission,...(pose||{})});
 s.chartTime=tr.chartTime;sendChart(s);s.frame.style.opacity=String(tr.chartAlpha*(1-.65*tr.windowProgress));s.base.style.opacity=String(1-.20*tr.windowProgress);s.veil.style.opacity=String(tr.stageDim);
 const w=host.clientWidth||1,h=host.clientHeight||1,pw=Math.min(w*.88,h*.69*16/9),ph=pw*9/16+53;
 Object.assign(s.panel.style,{left:(w-pw)/2+'px',top:h*.105+'px',width:pw+'px',height:ph+'px',opacity:String(tr.windowAlpha),transform:'none',clipPath:`inset(${(1-tr.windowProgress)*49.7}% 0 round 3px)`});
 if(tr.hologram)stopwave.render(s.movie,{timeMs:tr.movieTime,fixture:'ar-aim-launch',seed,reducedMotion});
 drawHudOpening(s,tr,w,h,t);
 if(tr.hold)drawFinalScan(s,r,w,h,t);
 const progress=scanProgress(3,tr.hold?t:4500);
 drawProgress(host,progress,{opacity:tr.hold?1:tr.hologram?0:1-smooth(t/500)});
 const status=s.panel.firstElementChild.lastElementChild;status.textContent=t<220?'● LINKING':'● UPLINK SECURE';status.style.color=t>=200&&t<450?'#d9ffff':'#64ebd9';
 s.state={...tr,progress,displayProgress:progress.value,openingEffect:'hud-slit-edge-lock',pose:{yaw:0,elevation:45,distance:1.1,placementYaw:r.placementYaw},sceneId:s.sceneId,timeMs:t,fixture,windowMode:'flat-hud',beamDirection:'right',compassPlacement:'right',hardwareOutput:false};
 Object.assign(host.dataset,{finaleSceneId:s.sceneId,fixture,chartTime:String(tr.chartTime),chartAlpha:String(tr.chartAlpha),windowAlpha:String(tr.windowAlpha),windowProgress:String(tr.windowProgress),movieTime:String(tr.movieTime),view:'ar',beamDirection:'right',compassPlacement:'right'});
 return s.state;
}
export function getState(host){return hosts.get(host)?.state||null}
export function dispose(host){const s=hosts.get(host);if(!s)return;window.removeEventListener('message',s.listener);stopwave.dispose(s.movie);s.renderer.dispose();disposeProgress(host);for(const el of [s.base,s.frame,s.veil,s.light,s.panel])el.remove();hosts.delete(host)}
