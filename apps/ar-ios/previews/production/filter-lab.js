import{createRenderer}from'./revised/renderer.js';
const $=id=>document.getElementById(id),transmissions={RED:[.98,.10,.25],BLUE:[.12,.16,.98],YELLOW:[.95,.83,.12],GREEN:[.16,.78,.26]},palette={RED:[1,.22,.18],BLUE:[.15,.58,1],YELLOW:[.96,.80,.22],GREEN:[.24,.79,.50]};
const renderer=createRenderer($('model'));renderer.draw({yaw:90,filter:'NONE',nextFilter:'NONE'});
const pointers=new Map();let held=[],forming=[],applied=[],start=null,completed=null,pending=null,fraction=0,release=null,releaseFraction=0,latched=false,open=false,lastActivity=0,openedAt=0,closedAt=-1000,closeFrom=0;
const key=a=>[...a].sort().join(','),transmission=a=>a.reduce((t,c)=>t.map((x,i)=>x*transmissions[c][i]),[1,1,1]);
const color=a=>{if(a.length===1)return palette[a[0]];const t=transmission(a);return a.length?t.map(x=>x*.82/Math.max(...t)):[1,1,1]},css=(rgb,a=1)=>`rgb(${rgb.map(x=>x*255).join(' ')} / ${a})`,clamp=x=>Math.max(0,Math.min(1,x)),smooth=x=>x*x*(3-2*x);
const filter=a=>a.length===0?'NONE':a.length===1?a[0]:key(a)==='BLUE,RED'?'PURPLE':'NON-RESONANT';
function setHeld(next){if(key(next)===key(held))return;held=next;lastActivity=performance.now();if(pending)return;
 if(latched){if(!held.length){latched=false;start=null;release=lastActivity;releaseFraction=fraction}return}
 if(!held.length){release=lastActivity;releaseFraction=fraction;start=null}else{forming=[...held];start=lastActivity;fraction=0;release=null;completed=null}
}
function cancel(){start=null;completed=null;pending=null;fraction=0;forming=[];latched=false;release=null;held=[];pointers.clear()}
function close(){closeFrom=clamp((performance.now()-openedAt)/220);closedAt=performance.now();open=false;document.body.classList.remove('open');$('badge').setAttribute('aria-expanded','false');cancel()}
$('badge').onclick=()=>{if(pointers.size)return;if(open){close();return}cancel();open=true;openedAt=lastActivity=performance.now();document.body.classList.add('open');$('badge').setAttribute('aria-expanded','true')};$('backdrop').onclick=close;
$('off').onclick=()=>{close();applied=[];apply()};
function apply(){const f=filter(applied),rgb=color(applied);$('badge').textContent='FILTER · '+(f==='NONE'?'OFF':f==='NON-RESONANT'?'—':f);$('off').hidden=!applied.length;
 $('tint').style.background=css(transmission(applied).map(x=>Math.pow(x,.55)));$('veil').style.background=applied.length?`radial-gradient(ellipse at center,${css(rgb,.14)} 20%,${css(rgb,.30)} 100%)`:'none';
 renderer.draw({filter:f,nextFilter:f});$('notice').textContent=f==='NON-RESONANT'?'この波長は共鳴しません':f==='NONE'?'FILTERを開き、色のノードを長押し':f+' FILTER 適用中';
}
$('nodes').addEventListener('pointerdown',e=>{const node=e.target.closest('[data-channel]');if(!node||!open||pending)return;e.preventDefault();node.setPointerCapture(e.pointerId);pointers.set(e.pointerId,node.dataset.channel);setHeld([...new Set(pointers.values())])});
for(const type of['pointerup','pointercancel'])window.addEventListener(type,e=>{pointers.delete(e.pointerId);setHeld([...new Set(pointers.values())])});
window.addEventListener('blur',close);document.addEventListener('visibilitychange',()=>{if(document.hidden)close()});window.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
$('scan').onclick=()=>{$('notice').textContent='操作設計プレビュー：ゲーム進行・Server送信は行いません'};
function cutout(rect){const w=innerWidth,h=innerHeight,{x,y,width:a,height:b}=rect;const path=`path(evenodd, "M0 0H${w}V${h}H0Z M${x} ${y}H${x+a}V${y+b}H${x}Z")`;for(const id of['tint','veil'])$(id).style.clipPath=path}
function draw(now){
 if(start!==null&&held.length&&!latched){fraction=clamp((now-start)/1350);if(fraction>=1){latched=true;completed=start+1350;pending=[...held]}}
 else if(release!==null&&!pending)fraction=releaseFraction*Math.max(0,1-(now-release)/300);
 if(pending&&now-completed>=480){applied=[...pending];pending=null;open=false;closedAt=now;closeFrom=0;document.body.classList.remove('open');$('badge').setAttribute('aria-expanded','false');apply()}
 const age=completed===null?null:Math.max(0,now-completed),approach=age===null?0:clamp(age/480),q=smooth(approach),scale=1/Math.max(.012,1-q),op=open?clamp((now-openedAt)/220):closeFrom*(1-clamp((now-closedAt)/160)),visible=age===null?op>0||fraction>.001:age<480;
 const trayOpacity=op*(age===null?1:1-clamp(age/180)),pw=innerWidth*.26,ph=innerHeight*.26,cx=innerWidth/2,cy=innerHeight*.46;
 $('drawer').style.display=op>0?'block':'none';$('drawer').style.opacity=trayOpacity;$('drawer').style.transform=`translateX(-50%) translateY(${(1-smooth(op))*12}px)`;$('drawer').style.setProperty('--rail',clamp(op*220/70));
 $('assembly').style.display=visible?'block':'none';$('assembly').style.width=pw+'px';$('assembly').style.height=ph+'px';$('assembly').style.opacity=age===null?clamp((op*220-70)/150):1;
 $('plane').style.transform=`scale(${scale},${scale*(age===null?Math.max(.03,smooth(clamp((op*220-80)/140))):1)})`;
 $('notice').style.opacity=open?'0':'1';document.body.classList.toggle('hold',open||held.length>0||pending!==null);document.querySelectorAll('[data-channel]').forEach(b=>b.classList.toggle('held',held.includes(b.dataset.channel)));
 if(age!==null&&age<480)cutout({x:cx-pw*scale/2,y:cy-ph*scale/2,width:pw*scale,height:ph*scale});else for(const id of['tint','veil'])$(id).style.clipPath='none';
 const filled=clamp((fraction*1350-200)/1150),rgb=color(forming),plane=$('plane'),cv=plane.querySelector('canvas'),ctx=cv.getContext('2d');plane.style.setProperty('--plane-color',css(rgb));
 cv.width=Math.round(pw*2);cv.height=Math.round(ph*2);ctx.scale(2,2);const backing=age===null?1:1-clamp(age/80),grid=backing;
 ctx.fillStyle=`rgb(8 11 16 / ${backing})`;ctx.fillRect(0,0,pw,ph);
 const y=ph*(1-filled);ctx.fillStyle=css(rgb,age===null?.32:.14);ctx.fillRect(0,y,pw,ph-y);
 ctx.save();ctx.beginPath();ctx.rect(0,y,pw,ph-y);ctx.clip();for(let row=0;row<ph;row+=3){ctx.fillStyle=css(rgb,.23*grid);ctx.fillRect(0,row,pw,1)}for(let x=0;x<pw;x+=pw/16){ctx.fillStyle=css(rgb,.10*grid);ctx.fillRect(x,0,.5,ph)}ctx.restore();
 if(age===null&&filled>0){ctx.fillStyle=css(rgb,.9);ctx.fillRect(0,y,pw,1.5);ctx.fillStyle='#e4f4ff';ctx.fillRect(pw*.34,y,pw*.32,.65)}
 ctx.strokeStyle=`rgb(214 232 241 / ${.38*(1-q)})`;ctx.lineWidth=.7;ctx.strokeRect(.5,.5,pw-1,ph-1);ctx.strokeStyle=css(rgb,(forming.length?1:.3)*(1-q));ctx.lineWidth=1.5;
 for(const[x,yy,sx,sy]of[[0,0,1,1],[pw,0,-1,1],[0,ph,1,-1],[pw,ph,-1,-1]]){ctx.beginPath();ctx.moveTo(x+sx*10,yy);ctx.lineTo(x,yy);ctx.lineTo(x,yy+sy*10);ctx.stroke()}
 $('percent').textContent=age===null&&fraction>0?Math.round(filled*100)+'%':'';
 const pc=$('packets');pc.width=innerWidth;pc.height=innerHeight;const pctx=pc.getContext('2d');let packetCount=0;
 if(open&&age===null&&op>.9){const bar=$('nodes').getBoundingClientRect();pctx.strokeStyle='#c6d7df1f';pctx.lineWidth=.6;pctx.beginPath();pctx.moveTo(cx,bar.y);pctx.lineTo(cx,cy+ph/2+5);pctx.stroke();
 if(start!==null&&held.length){const elapsed=now-start;for(const c of held){const node=document.querySelector(`[data-channel="${c}"]`).getBoundingClientRect(),sx=node.x+node.width/2,sy=node.y+30;
  for(let emission=Math.max(0,Math.floor((elapsed-200)/40));emission<=Math.floor(elapsed/40);emission++){const t=(elapsed-emission*40)/200;if(t<0||t>1)continue;const ex=cx+(emission%7-3)*pw*.09,ey=cy+ph/2,x=sx+(ex-sx)*t,yy=sy+(ey-sy)*t;pctx.strokeStyle=css(palette[c],.8);pctx.lineWidth=1.8;pctx.beginPath();pctx.moveTo(x-(ex-sx)*.04,yy-(ey-sy)*.04);pctx.lineTo(x,yy);pctx.stroke();packetCount++}
 }}}
 if(open&&!held.length&&!pending&&now-lastActivity>3500)close();
 window.filterLabState={open,held:[...held],forming:[...forming],applied:[...applied],filter:filter(applied),fraction,filledFraction:filled,pending:!!pending,visible:!!visible,packetCount,formingColor:css(rgb),openingProgress:op,planeScale:scale};requestAnimationFrame(draw);
}apply();requestAnimationFrame(draw);window.filterLabReady=true;
