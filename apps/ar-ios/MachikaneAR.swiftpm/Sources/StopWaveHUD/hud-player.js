// Native clock owns the sequence. After it ends, only the remaining particles
// drift and fade for three seconds; the completed HUD then stays visible.
let state={active:false,elapsed:0,duration:15},ready=false,stamp=performance.now(),raf=0,lastFrame=0,lastSceneTime=-1,lastTail=-1,tailStart=null;
const tailDurationMs=3000;
const panel=document.getElementById('panel'),scene=document.getElementById('scene'),light=document.getElementById('openingLight');
window.updateStopWave=s=>{
 const now=performance.now();
 if(s.active&&tailStart!==null&&Number(s.elapsed)<Number(s.duration)-.5)tailStart=null;
 state=s;stamp=now;
 if(!s.active){if(raf)cancelAnimationFrame(raf);raf=0;panel.style.opacity=0;lastSceneTime=-1;lastTail=-1;tailStart=null;drawNativeHud(light,false,0,0);return}
 if(!raf)raf=requestAnimationFrame(draw);
};
// The HUD is mounted hidden before startedAt. Draw one frame while hidden so the opening does not pay for it.
StopWave.preloadAssets().then(()=>{ready=true;if(state.active){if(!raf)raf=requestAnimationFrame(draw)}else StopWave.render(scene,{timeMs:0,fixture:'ar-aim-launch',seed:37,reducedMotion:false,afterglowTailMs:0})});
function draw(now){
 raf=0;if(!state.active)return;
 if(now-lastFrame<1000/30){raf=requestAnimationFrame(draw);return}lastFrame=now;
 const duration=Math.max(.1,state.duration),elapsed=Math.max(0,state.elapsed+(now-stamp)/1000),e=Math.min(duration,elapsed);
 if(elapsed>=duration&&tailStart===null)tailStart=now-(elapsed-duration)*1000;
 const tail=tailStart===null?0:Math.min(tailDurationMs,Math.max(0,now-tailStart));
 const pw=Math.min(innerWidth*.88,innerHeight*.69*16/9),ph=pw*9/16+53;
 panel.style.left=(innerWidth-pw)/2+'px';panel.style.right='auto';panel.style.width=pw+'px';panel.style.height=ph+'px';panel.style.opacity=1;
 const open=Math.max(0,Math.min(1,e/.22)),q=open*open*(3-2*open);
 panel.style.clipPath='inset('+((1-q)*49.7)+'% 0)';
 const time=Math.min(15000,Math.max(0,(e-.3)*15000/Math.max(.1,duration-.3)));
 if(ready&&(time!==lastSceneTime||tail!==lastTail)){StopWave.render(scene,{timeMs:time,fixture:'ar-aim-launch',seed:37,reducedMotion:false,afterglowTailMs:tail});lastSceneTime=time;lastTail=tail}
 drawNativeHud(light,true,q,e*1000);
 if(e<duration||tail<tailDurationMs||!ready)raf=requestAnimationFrame(draw);
}
