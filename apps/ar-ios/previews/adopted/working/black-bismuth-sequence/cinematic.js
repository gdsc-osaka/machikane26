// Canvas light transport: CSS-pixel dimensions, additive halo / body / white core.
import {clamp,starIgnitionTime,planetPose,easeOutCubic,decodeText} from './timing.js?v=20261015c';
export {clamp} from './timing.js?v=20261015c';
export function lightPath(ctx,path,color,dpr=1,strength=1,coreWidth=1.5) {
  ctx.save();ctx.globalCompositeOperation='lighter';
  const base=ctx.globalAlpha;
  for(const [width,alpha,blur,tint] of [[14,.10,18,color],[3.5,.28,5,color],[coreWidth,1,0,'#ffffff']]) {
    ctx.lineWidth=width*dpr;ctx.globalAlpha=Math.min(1,base*alpha*strength);
    ctx.strokeStyle=tint;ctx.stroke(path);
  }
  ctx.restore();
}
export function ignition(y,bounds,progress) {
  const crossed=starIgnitionTime(y,bounds)/1000;
  const age=(progress-crossed)*1000;
  return {crossed,age,flash:age>=0&&age<220?1-age/220:0,ring:age>=0&&age<420?age/420:null};
}
export function lineReveal(a,b,bounds,progress) {
  if(progress>=1)return {amount:1,reverse:false};
  const reverse=b.y<a.y,first=reverse?b:a;
  const start=clamp((first.y-bounds.top)/(bounds.bottom-bounds.top));
  return {amount:clamp((progress-start)/Math.min(.20,1-start)),reverse};
}
export function drawLightStar(ctx,p,key,color,dpr,fire={flash:0,ring:null},flash=0) {
  ctx.save();ctx.globalCompositeOperation='lighter';
  const base=ctx.globalAlpha;
  const size=(key?2.2:1.25)*dpr*(1+1.5*fire.flash),r=size*7;
  const halo=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,r);
  halo.addColorStop(0,color);halo.addColorStop(.16,color+'a0');halo.addColorStop(1,color+'00');
  ctx.globalAlpha*=.5+.5*fire.flash;ctx.fillStyle=halo;ctx.fillRect(p.x-r,p.y-r,r*2,r*2);
  ctx.globalAlpha=base;
  ctx.fillStyle=color;ctx.beginPath();ctx.arc(p.x,p.y,size*1.7,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#ffffff';ctx.beginPath();ctx.arc(p.x,p.y,size*(1+flash*.3),0,Math.PI*2);ctx.fill();
  if(key||fire.flash>.1) {
    const cross=new Path2D(),n=(key?12:6)*dpr*(1+fire.flash);
    cross.moveTo(p.x-n,p.y);cross.lineTo(p.x+n,p.y);cross.moveTo(p.x,p.y-n);cross.lineTo(p.x,p.y+n);
    lightPath(ctx,cross,color,dpr,.55);
  }
  if(fire.ring!==null) {
    ctx.globalAlpha=base*(1-fire.ring);const ring=new Path2D();ring.arc(p.x,p.y,(5+29*fire.ring)*dpr,0,Math.PI*2);
    lightPath(ctx,ring,color,dpr,.55);
  }
  ctx.restore();
}
export function constellationBrightness(pose) {return pose?.proxima?1-.75*easeOutCubic((pose.elapsed-3100)/600):1;}
export function drawSparks(ctx,p,age,color,dpr,seed){
 if(age<0||age>450)return;ctx.save();ctx.globalCompositeOperation='lighter';
 const t=age/450;ctx.globalAlpha=1-t;
 for(let i=0;i<8;i++){
   const angle=i*Math.PI/4+seed*.03,r=(10+((seed+i*13)%19))*dpr*t;
   const line=new Path2D();line.moveTo(p.x+Math.cos(angle)*r,p.y+Math.sin(angle)*r);
   line.lineTo(p.x+Math.cos(angle)*(r+3*dpr),p.y+Math.sin(angle)*(r+3*dpr));lightPath(ctx,line,color,dpr,.6);
 }ctx.restore();
}
export function drawTelemetry(ctx,pt,pose,dpr,coordinates){
 if(!pose?.proxima)return;
 const color='#ff2a4b',age=pose.elapsed-3100,flash=1-clamp(age/600),rx=Math.min(120*dpr,ctx.canvas.width*.25),ry=rx*.48,tilt=-.4;
 ctx.save();
 drawLightStar(ctx,pt,false,color,dpr,{flash,ring:age<600?age/600:null});
 if(flash>0){const flare=new Path2D();flare.moveTo(pt.x-(15+75*flash)*dpr,pt.y);flare.lineTo(pt.x+(15+75*flash)*dpr,pt.y);lightPath(ctx,flare,color,dpr,flash);}
 ctx.font=`${10*dpr}px monospace`;ctx.fillStyle='#ffbdc7';ctx.textAlign='left';ctx.textBaseline='top';
 if(ctx.canvas.width/dpr>=620||!pose.planet)ctx.fillText(decodeText('PROXIMA CENTAURI',age,380,70890),pt.x+12*dpr,pt.y+18*dpr);
 ctx.save();ctx.globalAlpha=.18*clamp(age/600);ctx.setLineDash([3*dpr,5*dpr]);
 const guide=new Path2D();guide.ellipse(pt.x,pt.y,rx,ry,tilt,0,Math.PI*2);lightPath(ctx,guide,color,dpr,.5);ctx.restore();
 if(!pose.planet){ctx.restore();return;}
 const motion=planetPose(pose.elapsed),orbit=new Path2D();orbit.ellipse(pt.x,pt.y,rx,ry,tilt,0,Math.PI*2*motion.orbit);
 lightPath(ctx,orbit,color,dpr,.45);
 const x=rx*Math.cos(motion.angle),y=ry*Math.sin(motion.angle);
 const planet={x:pt.x+x*Math.cos(tilt)-y*Math.sin(tilt),y:pt.y+x*Math.sin(tilt)+y*Math.cos(tilt)};
 ctx.save();ctx.globalAlpha=pose.planetAlpha;drawLightStar(ctx,planet,false,color,dpr);ctx.restore();
 if(motion.age<900){ctx.restore();return;}
 // First targeting rings belong exclusively to the stopped planet, never the mother star.
 for(let i=0;i<2;i++){
   const r=(78+(20+i*7-78)*motion.lock)*dpr,arcs=new Path2D(),rotation=(motion.age-900)*.001*(i?-.9:1.2)*(1-motion.lock);
   for(let k=0;k<8;k++){const a=rotation+k*Math.PI/4;arcs.moveTo(planet.x+r*Math.cos(a),planet.y+r*Math.sin(a));arcs.arc(planet.x,planet.y,r,a,a+.28);}
   lightPath(ctx,arcs,i?'#ff8b35':color,dpr,i?.5:.8);
 }
 const cross=new Path2D();for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){cross.moveTo(planet.x+dx*9*dpr,planet.y+dy*9*dpr);cross.lineTo(planet.x+dx*32*dpr,planet.y+dy*32*dpr);}lightPath(ctx,cross,color,dpr,.4);
 if(!motion.locked||pose.showTelemetry===false){ctx.restore();return;}
 const elapsed=motion.age-1350,w=Math.min(216*dpr,ctx.canvas.width-24*dpr),h=44*dpr;
 const panelX=Math.max(12*dpr,Math.min(ctx.canvas.width-w-12*dpr,planet.x+45*dpr));
 const panelY=Math.max(12*dpr,Math.min(ctx.canvas.height-h-12*dpr,planet.y-62*dpr));
 const leader=new Path2D(),f=easeOutCubic(elapsed/250),endX=panelX,endY=panelY+h*.75;
 const startX=planet.x+20*dpr,startY=planet.y-8*dpr,kneeX=endX-12*dpr,kneeY=endY;
 leader.moveTo(startX,startY);
 if(f<.75)leader.lineTo(startX+(kneeX-startX)*f/.75,startY+(kneeY-startY)*f/.75);
 else{leader.lineTo(kneeX,kneeY);leader.lineTo(kneeX+(endX-kneeX)*(f-.75)/.25,endY);}
 lightPath(ctx,leader,color,dpr,.4);
 ctx.globalCompositeOperation='source-over';ctx.fillStyle='rgba(5,6,10,.9)';ctx.fillRect(panelX,panelY,w,h);ctx.strokeStyle='#ff2a4b88';ctx.lineWidth=.7*dpr;ctx.strokeRect(panelX,panelY,w,h);
 const lines=['LOCKED // PROXIMA CENTAURI b','HZ ORBIT 0.0485 AU // P=11.18d',`RA ${coordinates.raDegrees.toFixed(4)}° / DEC ${coordinates.decDegrees.toFixed(4)}°`];
 lines.forEach((line,i)=>{ctx.font=`${i===0?'bold ':''}${(i===0?10:9)*dpr}px monospace`;ctx.fillStyle=['#ffffff','#ffbdc7','#ffd874'][i];ctx.fillText(decodeText(line,elapsed-i*70,380,i),panelX+7*dpr,panelY+(5+i*12)*dpr,w-14*dpr);});
 ctx.canvas.dataset.targetPanelCssSize='216x44';
 ctx.restore();
}
