(function(){const clamp=x=>Math.max(0,Math.min(1,x)),smooth=x=>{x=clamp(x);return x*x*(3-2*x)};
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

window.drawNativeHud=(canvas,active,progress,t)=>drawHudOpening({light:canvas},{hologram:active,windowProgress:progress},innerWidth,innerHeight,t);})();