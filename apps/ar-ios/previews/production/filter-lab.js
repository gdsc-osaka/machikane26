import{createRenderer}from'./revised/renderer.js';
const $=id=>document.getElementById(id),transmissions={RED:[.92,.1,.48],BLUE:[.48,.18,.94],YELLOW:[.95,.83,.12],GREEN:[.16,.78,.26]};
const renderer=createRenderer($('model'));renderer.draw({yaw:90,filter:'NONE',nextFilter:'NONE'});
const pointers=new Map();let held=[],forming=[],applied=[],start=null,completed=null,pending=null,fraction=0,release=null,releaseFraction=0,latched=false,open=false,lastActivity=0;
const key=a=>[...a].sort().join(','),color=a=>a.reduce((t,c)=>t.map((x,i)=>x*transmissions[c][i]),[1,1,1]);
const filter=a=>a.length===0?'NONE':a.length===1?a[0]:key(a)==='BLUE,RED'?'PURPLE':'NON-RESONANT';
function setHeld(next){if(key(next)===key(held))return;held=next;lastActivity=performance.now();if(pending)return;
 if(latched){if(!held.length){latched=false;start=null;release=lastActivity;releaseFraction=fraction}return}
 if(!held.length){release=lastActivity;releaseFraction=fraction;start=null}else{forming=[...held];start=lastActivity;fraction=0;release=null;completed=null}
}
function cancel(){start=null;completed=null;pending=null;fraction=0;forming=[];latched=false;release=null;held=[];pointers.clear()}
function close(){open=false;document.body.classList.remove('open');cancel()}
$('badge').onclick=()=>{if(pointers.size)return;cancel();open=true;lastActivity=performance.now();document.body.classList.add('open')};$('close').onclick=close;$('backdrop').onclick=close;
$('off').onclick=()=>{close();applied=[];apply()};
function apply(){const f=filter(applied);$('badge').textContent='FILTER · '+(f==='NONE'?'OFF':f==='NON-RESONANT'?'—':f);$('off').hidden=!applied.length;$('tint').style.background='rgb('+color(applied).map(x=>Math.pow(x,.3)*255).join(' ')+')';renderer.draw({filter:f,nextFilter:f});$('notice').textContent=f==='NON-RESONANT'?'この波長は共鳴しません':f==='NONE'?'フィルターを解除しました':f+' FILTER 適用完了';}
$('nodes').addEventListener('pointerdown',e=>{const node=e.target.closest('[data-channel]');if(!node||!open)return;e.preventDefault();e.target.setPointerCapture(e.pointerId);pointers.set(e.pointerId,node.dataset.channel);setHeld([...new Set(pointers.values())])});
window.addEventListener('pointerup',e=>{pointers.delete(e.pointerId);setHeld([...new Set(pointers.values())])});window.addEventListener('pointercancel',e=>{pointers.delete(e.pointerId);setHeld([...new Set(pointers.values())])});
window.addEventListener('blur',close);document.addEventListener('visibilitychange',()=>{if(document.hidden)close()});
$('scan').onclick=()=>{$('notice').textContent='このページは操作設計のプレビューです。ゲーム進行やServer送信はしません。'};
function draw(now){
 if(start!==null&&held.length&&!latched){fraction=Math.max(0,Math.min(1,(now-start)/1350));if(fraction>=1){latched=true;completed=start+1350;pending=[...held]}}
 else if(release!==null&&!pending)fraction=releaseFraction*Math.max(0,1-(now-release)/300);
 if(pending&&now-completed>=480){applied=[...pending];pending=null;open=false;document.body.classList.remove('open');apply();}
 const age=completed===null?null:(now-completed)/480,visible=age===null?fraction>.001||held.length:age<1;
 $('plane').style.display=visible?'block':'none';document.body.classList.toggle('hold',open||held.length>0||pending!==null);
 document.querySelectorAll('[data-channel]').forEach(b=>b.classList.toggle('held',held.includes(b.dataset.channel)));
 const trayOpacity=completed===null?1:Math.max(0,1-(now-completed)/180);$('drawer').style.opacity=trayOpacity;$('notice').style.opacity=open?'0':'1';
 if(visible){const rgb=color(forming),css='rgb('+rgb.map(x=>x*255).join(' ')+')';$('plane').style.setProperty('--plane-color',css);let q=age===null?0:Math.max(0,Math.min(1,age));q=q*q*(3-2*q);const scale=1/Math.max(.012,1-q);$('plane').style.transform=`translate(-50%,-50%) scale(${scale})`;
  $('percent').textContent=age===null?'フィルター形成 '+Math.round(fraction*100)+'%':'';
  const ctx=$('plane').querySelector('canvas').getContext('2d');ctx.clearRect(0,0,296,208);ctx.fillStyle=css;ctx.globalAlpha=.36;
  const gridFade=age===null?1:Math.max(0,1-age*480/80);$('plane').style.borderColor='rgb('+rgb.map(x=>x*255).join(' ')+' / '+(1-q)+')';
  for(let y=0;y<8;y++)for(let x=0;x<12;x++){const threshold=x/12,formed=fraction>=1?1:Math.max(0,Math.min(1,(fraction-threshold)*14));ctx.globalAlpha=.36*formed;ctx.fillRect(x*296/12+.6*gridFade,y*208/8+.6*gridFade,296/12-1.2*gridFade,208/8-1.2*gridFade)}
  if(fraction<1){ctx.globalAlpha=.8;ctx.strokeStyle='#e8f6fa';ctx.beginPath();ctx.moveTo(296*fraction,0);ctx.lineTo(296*fraction,208);ctx.stroke()}
 }
 if(open&&!held.length&&!pending&&now-lastActivity>3500)close();
 window.filterLabState={open,held:[...held],applied:[...applied],filter:filter(applied),fraction,pending:!!pending,visible:!!visible};requestAnimationFrame(draw);
}requestAnimationFrame(draw);window.filterLabReady=true;
