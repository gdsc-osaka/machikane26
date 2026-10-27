import {createRenderer,config} from './renderer.js';
import {drawProgress,disposeProgress,slipProgress} from './progress-hud.js';
export const durationMs=7000,loopHoldMs=1800,fixtures=['step1-slip','step2-slip','step1-stable','step2-stable'];
const hosts=new WeakMap(),clamp=v=>Math.max(0,Math.min(1,v)),smooth=v=>{v=clamp(v);return v*v*(3-2*v)};
export function render(host,{timeMs=0,fixture='step1-slip',seed=1,reducedMotion=false,pose={}}={}){
 let s=hosts.get(host);if(!s){host.style.position='relative';s={renderer:createRenderer(host)};hosts.set(host,s)}
 const step=fixture.startsWith('step2')?2:1,stable=fixture.endsWith('stable')||reducedMotion,target=config.targets[step===1?'B':'C'],t=reducedMotion?durationMs:Math.max(0,Math.min(durationMs,timeMs));
 // Finish the turn, hold the angle; the NEXT scan earns the lost progress back.
 const transition=stable?1:smooth(t/6500),startYaw=config.targets[step===1?'A':'B'].yawDeg,yaw=startYaw+(target.yawDeg-startYaw)*transition;
 const r=s.renderer.draw({yaw,elevation:45,distance:1.1,filter:step===1?'RED':'PURPLE',layers:step===1?['B','C']:['C'],peels:[1,step===1?0:1],...pose});
 const error=Math.abs(((r.effectiveLocalYaw-target.yawDeg+540)%360)-180),progress=slipProgress(step,t,{stable,aligned:error<.000001});drawProgress(host,progress);
 s.state={...r,pose:{yaw:r.yaw,elevation:r.elevation,distance:r.distance,placementYaw:r.placementYaw},completedStep:step,confirmedProgress:step===1?35:65,displayProgress:progress.value,progress,angleError:error,warning:progress.phase==='slipping',timeMs:t};return s.state;
}
export function getState(host){return hosts.get(host)?.state||null}
export function dispose(host){const s=hosts.get(host);if(!s)return;s.renderer.dispose();disposeProgress(host);hosts.delete(host)}
