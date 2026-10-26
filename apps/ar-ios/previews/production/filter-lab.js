import{createRenderer}from'./revised/renderer.js';
import{clamp,paintAssembly,supplyFX,passFX}from'./film-vfx.js';
const $=id=>document.getElementById(id),transmissions={RED:[.98,.10,.25],BLUE:[.12,.16,.98],YELLOW:[.95,.83,.12],GREEN:[.16,.78,.26]},palette={RED:[1,.22,.18],BLUE:[.15,.58,1],YELLOW:[.96,.80,.22],GREEN:[.24,.79,.50]};
const renderer=createRenderer($('model')),incomingRenderer=createRenderer($('next-model'));
for(const r of[renderer,incomingRenderer])r.draw({yaw:90,filter:'NONE',nextFilter:'NONE'});
const pointers=new Map();let held=[],forming=[],applied=[],start=null,completed=null,pending=null,fraction=0,release=null,releaseFraction=0,latched=false,open=false,lastActivity=0,openedAt=0,closedAt=-1000,closeFrom=0;
const key=a=>[...a].sort().join(','),transmission=a=>a.reduce((t,c)=>t.map((x,i)=>x*transmissions[c][i]),[1,1,1]);
const color=a=>{if(a.length===1)return palette[a[0]];const t=transmission(a);return a.length?t.map(x=>x*.82/Math.max(...t)):[1,1,1]},css=(rgb,a=1)=>`rgb(${rgb.map(x=>x*255).join(' ')} / ${a})`,smooth=x=>x*x*(3-2*x);
const filter=a=>a.length===0?'NONE':a.length===1?a[0]:key(a)==='BLUE,RED'?'PURPLE':'NON-RESONANT';
function setHeld(next){
 if(key(next)===key(held))return;held=next;lastActivity=performance.now();if(pending)return;
 if(latched){if(!held.length){latched=false;start=null;release=lastActivity;releaseFraction=fraction}return}
 if(!held.length){release=lastActivity;releaseFraction=fraction;start=null}
 else{forming=[...held];start=lastActivity;fraction=0;release=null;completed=null;paintFilter('next-',forming);const f=filter(forming);incomingRenderer.draw({filter:f,nextFilter:f})}
}
function cancel(){start=null;completed=null;pending=null;fraction=0;forming=[];latched=false;release=null;held=[];pointers.clear()}
function close(){closeFrom=clamp((performance.now()-openedAt)/220);closedAt=performance.now();open=false;document.body.classList.remove('open');$('badge').setAttribute('aria-expanded','false');cancel()}
$('badge').onclick=()=>{if(pointers.size)return;if(open){close();return}cancel();open=true;openedAt=lastActivity=performance.now();document.body.classList.add('open');$('badge').setAttribute('aria-expanded','true')};$('backdrop').onclick=close;
$('off').onclick=()=>{close();applied=[];apply()};
// Both worlds use exactly this function, at viewport size. The gradient never scales with the card.
function paintFilter(prefix,channels){const rgb=color(channels);$(prefix+'tint').style.background=css(transmission(channels).map(x=>Math.pow(x,.55)));$(prefix+'veil').style.background=channels.length?`radial-gradient(ellipse at center,${css(rgb,.14)} 20%,${css(rgb,.30)} 100%)`:'none'}
function apply(){const f=filter(applied);$('badge').textContent='FILTER · '+(f==='NONE'?'OFF':f==='NON-RESONANT'?'—':f);$('off').hidden=!applied.length;paintFilter('',applied);renderer.draw({filter:f,nextFilter:f});$('notice').textContent=f==='NON-RESONANT'?'この波長は共鳴しません':f==='NONE'?'FILTERを開き、色のノードを長押し':f+' FILTER 適用中'}
$('nodes').addEventListener('pointerdown',e=>{const node=e.target.closest('[data-channel]');if(!node||!open||pending)return;e.preventDefault();node.setPointerCapture(e.pointerId);pointers.set(e.pointerId,node.dataset.channel);setHeld([...new Set(pointers.values())])});
for(const type of['pointerup','pointercancel'])window.addEventListener(type,e=>{pointers.delete(e.pointerId);setHeld([...new Set(pointers.values())])});
window.addEventListener('blur',close);document.addEventListener('visibilitychange',()=>{if(document.hidden)close()});window.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
window.addEventListener('resize',()=>{renderer.draw();incomingRenderer.draw()});
$('scan').onclick=()=>{$('notice').textContent='操作設計プレビュー：ゲーム進行・Server送信は行いません'};
function revealIncoming(rect){const{x,y,width:w,height:h}=rect;$('incoming').style.clipPath=`inset(${Math.max(0,y)}px ${Math.max(0,innerWidth-x-w)}px ${Math.max(0,innerHeight-y-h)}px ${Math.max(0,x)}px)`;$('incoming').style.visibility='visible'}
function draw(now){
 if(start!==null&&held.length&&!latched){fraction=clamp((now-start)/1350);if(fraction>=1){latched=true;completed=start+1350;pending=[...held]}}
 else if(release!==null&&!pending)fraction=releaseFraction*Math.max(0,1-(now-release)/300);
 if(pending&&now-completed>=480){applied=[...pending];pending=null;open=false;closedAt=now;closeFrom=0;document.body.classList.remove('open');$('badge').setAttribute('aria-expanded','false');apply()}
 const age=completed===null?null:Math.max(0,now-completed),approach=age===null?0:clamp(age/480),scale=1/Math.max(.012,1-smooth(approach)),op=open?clamp((now-openedAt)/220):closeFrom*(1-clamp((now-closedAt)/160));
 const filled=clamp((fraction*1350-200)/1150),passing=age!==null&&age<480,formingVisible=age===null&&filled>0;
 const trayOpacity=op*(age===null?1:1-clamp(age/180)),pw=innerWidth*.26,ph=innerHeight*.26,cx=innerWidth/2,cy=innerHeight*.46;
 const rect={x:cx-pw*scale/2,y:cy-ph*scale/2,width:pw*scale,height:ph*scale};
 const activeRect=passing?rect:formingVisible?{x:rect.x,y:rect.y+ph*(1-filled),width:pw,height:ph*filled}:null;
 if(activeRect)revealIncoming(activeRect);else $('incoming').style.visibility='hidden';
 $('drawer').style.display=op>0?'block':'none';$('drawer').style.opacity=trayOpacity;$('drawer').style.transform=`translateX(-50%) translateY(${(1-smooth(op))*12}px)`;$('drawer').style.setProperty('--rail',clamp(op*220/70));
 $('assembly').style.display=formingVisible?'block':'none';$('assembly').style.width=pw+'px';$('assembly').style.height=ph+'px';$('assembly').style.opacity=1;$('plane').style.transform='none';
 $('notice').style.opacity=open?'0':'1';document.body.classList.toggle('hold',open||held.length>0||pending!==null);document.querySelectorAll('[data-channel]').forEach(b=>b.classList.toggle('held',held.includes(b.dataset.channel)));
 const rgb=color(forming),plane=$('plane'),cv=plane.querySelector('canvas');plane.style.setProperty('--plane-color',css(rgb));
 cv.width=Math.round(pw*2);cv.height=Math.round(ph*2);const ctx=cv.getContext('2d');ctx.scale(2,2);if(formingVisible)paintAssembly(ctx,pw,ph,filled,rgb,now);
 $('percent').textContent=formingVisible?Math.round(filled*100)+'%':'';
 const pc=$('packets');pc.width=innerWidth;pc.height=innerHeight;const pctx=pc.getContext('2d');let fx={packets:0,impacts:0};
 if(open&&age===null&&start!==null&&held.length){const nodes=[...document.querySelectorAll('[data-channel]')].map(b=>{const r=b.getBoundingClientRect();return{channel:b.dataset.channel,x:r.x+r.width/2,y:r.y+30}});fx=supplyFX(pctx,{nodes,rect,held,palette,elapsed:now-start,filled})}
 if(passing)passFX(pctx,rect,rgb,age);
 if(open&&!held.length&&!pending&&now-lastActivity>3500)close();
 window.filterLabState={open,held:[...held],forming:[...forming],applied:[...applied],filter:filter(applied),fraction,filledFraction:filled,pending:!!pending,visible:formingVisible||passing,packetCount:fx.packets,impactCount:fx.impacts,formingColor:css(rgb),openingProgress:op,planeScale:scale,age,activeRect,incomingFilter:incomingRenderer.getState().filter};requestAnimationFrame(draw);
}apply();requestAnimationFrame(draw);window.filterLabReady=true;
