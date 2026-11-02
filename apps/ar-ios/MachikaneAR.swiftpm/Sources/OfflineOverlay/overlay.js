const Timing=(()=>{const clamp=v=>Math.max(0,Math.min(1,v));
const easeInOutCubic=t=>{t=clamp(t);return t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;};
const inverseCubic=y=>{y=clamp(y);return y<.5?Math.cbrt(y/4):1-Math.cbrt((1-y)/4);};
const easeOutCubic=t=>1-Math.pow(1-clamp(t),3);
function easeOutBack(t){t=clamp(t);return 1+2.70158*Math.pow(t-1,3)+1.70158*Math.pow(t-1,2);}
const laserAperture=p=>easeInOutCubic(p/.08)*easeInOutCubic((1-p)/.08);
const starIgnitionTime=(y,bounds)=>inverseCubic((y-bounds.top)/(bounds.bottom-bounds.top))*1000;
function decodeText(text,elapsed,duration=380,seed=0){
 const t=clamp(elapsed/duration),alphabet='0123ΔΛΞΠΣ#%';
 if(t>=1)return text;if(t<=0)return '';
 const confirmed=Math.floor(text.length*t),visible=Math.min(text.length,confirmed+3);
 return [...text].slice(0,visible).map((c,i)=>i<confirmed||c===' '?c:alphabet[(seed+i*7+Math.floor(elapsed/32))%alphabet.length]).join('');
}
function planetPose(elapsed){
 const age=Math.max(0,elapsed-4100),settle=easeOutCubic(age/900),angle=2.6+(-.9-2.6)*settle;
 return {age,angle,orbit:easeOutCubic(age/550),lock:easeOutCubic((age-900)/450),locked:age>=1350};
}
;return{clamp,easeInOutCubic,inverseCubic,easeOutCubic,easeOutBack,laserAperture,starIgnitionTime,decodeText,planetPose};})();
const Light=(()=>{const{clamp,starIgnitionTime,planetPose,easeOutCubic,decodeText}=Timing;// Canvas light transport: CSS-pixel dimensions, additive halo / body / white core.
function lightPath(ctx,path,color,dpr=1,strength=1,coreWidth=1.5) {
  ctx.save();ctx.globalCompositeOperation='lighter';
  const base=ctx.globalAlpha;
  for(const [width,alpha,blur,tint] of [[14,.10,18,color],[3.5,.28,5,color],[coreWidth,1,0,'#ffffff']]) {
    ctx.lineWidth=width*dpr;ctx.globalAlpha=Math.min(1,base*alpha*strength);
    ctx.strokeStyle=tint;ctx.stroke(path);
  }
  ctx.restore();
}
function ignition(y,bounds,progress) {
  const crossed=starIgnitionTime(y,bounds)/1000;
  const age=(progress-crossed)*1000;
  return {crossed,age,flash:age>=0&&age<220?1-age/220:0,ring:age>=0&&age<420?age/420:null};
}
function lineReveal(a,b,bounds,progress) {
  if(progress>=1)return {amount:1,reverse:false};
  const reverse=b.y<a.y,first=reverse?b:a;
  const start=clamp((first.y-bounds.top)/(bounds.bottom-bounds.top));
  return {amount:clamp((progress-start)/Math.min(.20,1-start)),reverse};
}
function drawLightStar(ctx,p,key,color,dpr,fire={flash:0,ring:null},flash=0) {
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
function constellationBrightness(pose) {return pose?.proxima?1-.75*easeOutCubic((pose.elapsed-3100)/600):1;}
function drawSparks(ctx,p,age,color,dpr,seed){
 if(age<0||age>450)return;ctx.save();ctx.globalCompositeOperation='lighter';
 const t=age/450;ctx.globalAlpha=1-t;
 for(let i=0;i<8;i++){
   const angle=i*Math.PI/4+seed*.03,r=(10+((seed+i*13)%19))*dpr*t;
   const line=new Path2D();line.moveTo(p.x+Math.cos(angle)*r,p.y+Math.sin(angle)*r);
   line.lineTo(p.x+Math.cos(angle)*(r+3*dpr),p.y+Math.sin(angle)*(r+3*dpr));lightPath(ctx,line,color,dpr,.6);
 }ctx.restore();
}
function drawTelemetry(ctx,pt,pose,dpr,coordinates){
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
 const elapsed=motion.age-1350,w=Math.min(300*dpr,ctx.canvas.width-24*dpr),h=78*dpr;
 const panelX=Math.max(12*dpr,Math.min(ctx.canvas.width-w-12*dpr,planet.x+45*dpr));
 const panelY=Math.max(12*dpr,Math.min(ctx.canvas.height-h-125*dpr,planet.y-88*dpr));
 ctx.globalAlpha*=easeOutCubic(elapsed/250);
 const leader=new Path2D(),f=easeOutCubic(elapsed/250),endX=panelX,endY=panelY+h*.75;
 const startX=planet.x+20*dpr,startY=planet.y-8*dpr,kneeX=endX-12*dpr,kneeY=endY;
 leader.moveTo(startX,startY);
 if(f<.75)leader.lineTo(startX+(kneeX-startX)*f/.75,startY+(kneeY-startY)*f/.75);
 else{leader.lineTo(kneeX,kneeY);leader.lineTo(kneeX+(endX-kneeX)*(f-.75)/.25,endY);}
 lightPath(ctx,leader,color,dpr,.4);
 ctx.globalCompositeOperation='source-over';ctx.fillStyle='rgba(5,6,10,.9)';ctx.fillRect(panelX,panelY,w,h);ctx.strokeStyle='#ff2a4b88';ctx.lineWidth=.7*dpr;ctx.strokeRect(panelX,panelY,w,h);
 const lines=['LOCKED // PROXIMA CENTAURI b','HZ ORBIT 0.0485 AU // P=11.18d'];
 lines.forEach((line,i)=>{ctx.font=`${i===0?'bold ':''}${(i===0?15:12)*dpr}px monospace`;ctx.fillStyle=i===0?'#ffffff':'#ffbdc7';ctx.fillText(decodeText(line,elapsed-i*70,380,i),panelX+7*dpr,panelY+(8+i*18)*dpr,w-14*dpr);});
 // Drop fractional degrees towards zero: -62.679... is displayed as -62°.
 // Full-precision catalogue values remain unchanged for projection and calculations.
 ctx.font=`bold ${15*dpr}px monospace`;ctx.fillStyle='#ffd874';
 const ra=`RA ${Math.trunc(coordinates.raDegrees)}°`,dec=`DEC ${Math.trunc(coordinates.decDegrees)}°`;
 ctx.fillText(decodeText(ra,elapsed-140,380,2),panelX+7*dpr,panelY+48*dpr,w*.46);
 ctx.fillText(decodeText(dec,elapsed-140,380,3),panelX+w*.51,panelY+48*dpr,w*.46-7*dpr);
 ctx.canvas.dataset.targetPanelCssSize='300x78';
 ctx.restore();
}
;return{lightPath,ignition,lineReveal,drawLightStar,constellationBrightness,drawSparks,drawTelemetry};})();
const Telemetry=(()=>{const{clamp,easeOutBack,decodeText}=Timing;
const MAJOR=new Set([71683,68702,68933,65109,68002,66657,61932,59196,71352]);
const names={56480:'A Cen',56561:'λ Cen',59196:'δ Cen',60823:'σ Cen',61932:'γ Cen',65109:'ι Cen',65936:'d Cen',66657:'ε Cen',67464:'ν Cen',67472:'μ Cen',68002:'ζ Cen',68282:'υ¹ Cen',68702:'β Cen',68933:'θ Cen',71352:'η Cen',71683:'α Cen A',73334:'κ Cen'};
const preferred={67464:[1,-38],67472:[-1,4],68282:[1,24],68002:[-1,26],68933:[-1,-32],65109:[1,-32],71683:[-1,30],68702:[1,-28],71352:[-1,-20],73334:[-1,28],61932:[1,-38],59196:[1,-24],66657:[-1,26]};
function angularSeparation(a,b){
 const r=Math.PI/180,da=(b.decDegrees-a.decDegrees)*r,dr=(b.raDegrees-a.raDegrees)*r;
 const h=Math.sin(da/2)**2+Math.cos(a.decDegrees*r)*Math.cos(b.decDegrees*r)*Math.sin(dr/2)**2;
 return 2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))))/r;
}
function labelLines(star){
 const mag=Number.isFinite(star.vMagnitude)?`${star.vMagnitude>=0?'+':''}${star.vMagnitude.toFixed(2)}m`:'V —';
 return MAJOR.has(star.id)?[`[ ${names[star.id]} ]`,`${star.properName||names[star.id].toUpperCase()} ${mag} // HIP ${star.id}`]:[`${names[star.id]} ${mag}`];
}
// Allocate every label before revealing any: positions cannot jump as the beam advances.
const layoutCache=new WeakMap();
function layoutLabels(ctx,stars,dpr){
 const key=[ctx.canvas.width,ctx.canvas.height,dpr,...stars.flatMap(s=>[s.star.id,s.pt?.x,s.pt?.y])].join('|');
 const cached=layoutCache.get(ctx);if(cached?.key===key)return cached.layout;
 const occupied=[],layout=new Map(),W=ctx.canvas.width,H=ctx.canvas.height;
 for(const {star,pt} of [...stars].filter(s=>s.pt).sort((a,b)=>a.pt.y-b.pt.y)){
  const lines=labelLines(star),major=MAJOR.has(star.id);ctx.font=`${8*dpr}px monospace`;
  const w=Math.max(ctx.measureText(lines.at(-1)).width,major?90*dpr:0)+8*dpr,h=(major?34:18)*dpr;
  const [side,dy]=preferred[star.id]||[pt.x<W*.5?-1:1,0];let best=null;
  for(const direction of [side,-side])for(const offset of [0,-24,24,-48,48,-72,72,-96,96,-120,120]){
   const x=Math.max(5*dpr,Math.min(W-w-5*dpr,pt.x+direction*22*dpr-(direction<0?w:0)));
   const y=Math.max(6*dpr,Math.min(H-h-6*dpr,pt.y+(dy+offset)*dpr));
   const overlaps=occupied.reduce((n,b)=>n+(x<b.x+b.w+4*dpr&&x+w+4*dpr>b.x&&y<b.y+b.h+3*dpr&&y+h+3*dpr>b.y?1:0),0);
   const covers=stars.reduce((n,s)=>n+(s.pt&&s.star.id!==star.id&&s.pt.x>x-5*dpr&&s.pt.x<x+w+5*dpr&&s.pt.y>y-5*dpr&&s.pt.y<y+h+5*dpr?1:0),0);
   const score=overlaps*10000+covers*1200+Math.abs(offset)+(direction!==side?15:0);
   if(!best||score<best.score)best={x,y,w,h,direction,score};
  }
  occupied.push(best);layout.set(star.id,best);
 }layoutCache.set(ctx,{key,layout});return layout;
}
function drawStarTelemetry(ctx,pt,star,dpr,elapsed,box){
 const major=MAJOR.has(star.id),radius=(major?22-12*easeOutBack(elapsed/280):5)*dpr;
 ctx.save();ctx.strokeStyle=major?'#9ee8f699':'#9ee8f666';ctx.lineWidth=.6*dpr;
 ctx.beginPath();ctx.arc(pt.x,pt.y,radius,0,Math.PI*2);ctx.stroke();
 if(major){ctx.beginPath();for(let i=0;i<4;i++){const a=i*Math.PI/2;ctx.moveTo(pt.x+Math.cos(a)*radius,pt.y+Math.sin(a)*radius);ctx.lineTo(pt.x+Math.cos(a)*(radius+3*dpr),pt.y+Math.sin(a)*(radius+3*dpr));}ctx.stroke();}
 const f=clamp(elapsed/280),endX=box.direction>0?box.x:box.x+box.w,endY=box.y+7*dpr;
 ctx.beginPath();ctx.moveTo(pt.x+box.direction*(major?10:5)*dpr,pt.y);
 ctx.lineTo(pt.x+(endX-pt.x)*f,pt.y+(endY-pt.y)*f);ctx.stroke();
 ctx.textAlign='left';ctx.textBaseline='top';
 ctx.fillStyle='#03091388';ctx.fillRect(box.x,box.y-2*dpr,box.w,box.h);
 labelLines(star).forEach((line,i)=>{
  ctx.font=`${major&&i===0?'bold ':''}${(major?(i===0?13:9.5):11)*dpr}px monospace`;
  ctx.fillStyle=major?(i===0?'#ecfeff':'#b2edf2dd'):'#b2edf2bb';
  ctx.fillText(decodeText(line,elapsed-i*40,380,star.id+i),box.x+4*dpr,box.y+(i?18:0)*dpr);
 });ctx.restore();
}
function drawAnalysis(ctx,stars,edges,data,bounds,dpr,clip,progress,elapsed,brightness,labels){
 if(progress<=0)return;const byId=new Map(stars.map(s=>[s.star.id,s]));ctx.save();clip(ctx,bounds,progress);
 ctx.globalAlpha=brightness;ctx.strokeStyle='#00f0ff35';ctx.lineWidth=.6*dpr;ctx.setLineDash([3*dpr,5*dpr]);
 // Missing requested π is deliberately not substituted by a different star.
 for(const [a,b] of [[68933,71352],[65109,61932],[61932,68702],[71683,68282]]){
  const p=byId.get(a)?.pt,q=byId.get(b)?.pt;if(!p||!q)continue;
  ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(q.x,q.y);ctx.stroke();
 }
 ctx.setLineDash([]);ctx.font=`${8*dpr}px monospace`;ctx.textAlign='center';ctx.textBaseline='middle';
 for(const e of edges){const a=byId.get(e.a),b=byId.get(e.b);if(!a?.pt||!b?.pt||!MAJOR.has(e.a)&&!MAJOR.has(e.b))continue;
  const x=(a.pt.x+b.pt.x)/2,middle=(a.pt.y+b.pt.y)/2,label=`${angularSeparation(a.star,b.star).toFixed(1)}°`;
  const y=[-9,9,-19,19,-29,29].map(dy=>middle+dy*dpr).find(y=>![...labels.values()].some(r=>x+15*dpr>r.x&&x-15*dpr<r.x+r.w&&y+5*dpr>r.y&&y-5*dpr<r.y+r.h));
  if(y===undefined)continue;
  ctx.fillStyle='#030913aa';ctx.fillRect(x-15*dpr,y-5*dpr,30*dpr,10*dpr);ctx.fillStyle='#79c7cf88';ctx.fillText(label,x,y);
 }
 ctx.restore();
}
function drawGraticule(ctx,data,map,bounds,dpr,clip,progress){
 if(progress<=0)return;ctx.save();clip(ctx,bounds,progress);ctx.setLineDash([3*dpr,5*dpr]);ctx.lineWidth=.6*dpr;ctx.strokeStyle='#00f0ff1f';ctx.fillStyle='#7dcbd466';ctx.font=`${8*dpr}px monospace`;ctx.textAlign='left';ctx.textBaseline='top';
 for(const ra of [180,195,210,225]){const a=map(ra,-64),b=map(ra,-30);if(!a||!b)continue;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.fillText(`RA ${ra/15}h`,b.x+3*dpr,b.y+3*dpr);}
 for(const dec of [-30,-40,-50,-60]){const a=map(173,dec),b=map(227,dec);if(!a||!b)continue;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.fillText(`DEC ${dec}°`,b.x+2*dpr,b.y-11*dpr);}
 ctx.setLineDash([]);
 for(const ra of [180,195,210,225])for(const dec of [-30,-40,-50,-60]){const p=map(ra,dec);if(!p)continue;ctx.beginPath();ctx.moveTo(p.x-2*dpr,p.y);ctx.lineTo(p.x+2*dpr,p.y);ctx.moveTo(p.x,p.y-2*dpr);ctx.lineTo(p.x,p.y+2*dpr);ctx.stroke();}
 ctx.restore();
}
function drawScanTelemetry(ctx,stars,bounds,dpr,progress,boundary){
 ctx.save();ctx.font=`${8*dpr}px monospace`;ctx.textAlign='left';ctx.textBaseline='top';ctx.fillStyle='#8beaf0aa';
 const count=stars.filter(s=>s.pt&&progress>0&&s.pt.y<=boundary).length;
 ctx.fillText(`J2000 // HIP CATALOG`,10*dpr,12*dpr);
 ctx.fillText(`RESOLVED ${String(count).padStart(2,'0')} / 17`,10*dpr,25*dpr);
 ctx.fillText(progress===0?'SIGNAL LOCKED':progress>=1?'ASTROMETRY MATCHED':`CATALOG DECODE // ${Math.round(progress*100)}%`,10*dpr,38*dpr);
 ctx.strokeStyle='#64d9e655';ctx.lineWidth=.6*dpr;ctx.beginPath();
 for(let i=0;i<=20;i++){const y=bounds.top+(bounds.bottom-bounds.top)*i/20;ctx.moveTo(8*dpr,y);ctx.lineTo((i%5===0?17:12)*dpr,y);}ctx.stroke();
 if(progress>0&&progress<1){ctx.fillStyle='#dffeff';ctx.fillText(`${Math.round(progress*100)}%`,19*dpr,boundary-4*dpr);}
 ctx.restore();
}
;return{layoutLabels,drawStarTelemetry,drawAnalysis,drawGraticule,drawScanTelemetry};})();
const Scan=(()=>{const{easeInOutCubic,laserAperture}=Timing;const{lightPath}=Light;// Pure geometry/timing shared by both review panes.
const SCAN_DURATION_MS=1000;
function scanBounds(points,padding) {
  if(!points.length) return null;
  return {left:Math.min(...points.map(p=>p.x))-padding,right:Math.max(...points.map(p=>p.x))+padding,
    top:Math.min(...points.map(p=>p.y))-padding,bottom:Math.max(...points.map(p=>p.y))+padding};
}
function scanBoundary(bounds,progress) {
  return bounds.top+(bounds.bottom-bounds.top)*easeInOutCubic(progress);
}
function scanAtTime(start,now) {
  return Math.max(0,Math.min(1,(now-start)/SCAN_DURATION_MS));
}
function clipObservationUI(ctx,bounds,progress) {
  if(progress>=1) return;
  ctx.beginPath();
  ctx.rect(0,0,ctx.canvas.width,progress<=0||!bounds?0:Math.max(0,scanBoundary(bounds,progress)));
  ctx.clip();
}
function drawScanLaser(ctx,bounds,progress,dpr) {
  if(!bounds || progress<=0 || progress>=1) return;
  const y=scanBoundary(bounds,progress);
  const aperture=laserAperture(progress),mid=(bounds.left+bounds.right)/2;
  bounds={...bounds,left:mid+(bounds.left-mid)*aperture,right:mid+(bounds.right-mid)*aperture};
  ctx.save();ctx.globalCompositeOperation='lighter';
  ctx.globalAlpha=aperture;
  for(let dy=-40;dy<40;dy+=2){
    const falloff=Math.pow(1-Math.abs(dy)/40,1.5)*.38;
    const trail=ctx.createLinearGradient(bounds.left,0,bounds.right,0);
    const color=dy<0?`rgba(138,43,226,${falloff})`:`rgba(0,240,255,${falloff})`;
    trail.addColorStop(0,'transparent');trail.addColorStop(.12,color);trail.addColorStop(.88,color);trail.addColorStop(1,'transparent');
    ctx.fillStyle=trail;ctx.fillRect(bounds.left,y+dy*dpr,bounds.right-bounds.left,2*dpr);
  }
  const beam=new Path2D();beam.moveTo(bounds.left,y);beam.lineTo(bounds.right,y);lightPath(ctx,beam,'#00f0ff',dpr,1,1.5);
  // Deterministic, narrow boundary detail. Passed UI never jitters.
  ctx.strokeStyle='rgba(117,229,255,0.22)';ctx.lineWidth=0.5*dpr;
  for(let i=0;i<7;i++) {
    const x=bounds.left+(bounds.right-bounds.left)*((i*0.173+progress*0.13)%1);
    const dy=(i%3-1)*5*dpr;
    ctx.beginPath();ctx.moveTo(x,y+dy);ctx.lineTo(x+8*dpr,y+dy);ctx.stroke();
    ctx.fillStyle=i%2?'#8a2be242':'#00f0ff44';
    ctx.fillRect(x+Math.sin(progress*90+i)*9*dpr,y+dy,(12+i*3)*dpr,1.5*dpr);
  }
  ctx.restore();
}
;return{scanBounds,scanBoundary,scanAtTime,clipObservationUI,drawScanLaser};})();
const Identification=(()=>{const clamp=v=>Math.max(0,Math.min(1,v));
const REVIEW_SCENES={locked:0,scan:1200,matched:2200,proxima:3500,planet:6600};
function identificationAt(ms) {
  const t=Math.max(0,ms);
  const elapsed=t;
  if(t<700) return {elapsed,scene:'locked',scan:0,status:'SIGNAL LOCKED · 100%',proxima:false,planet:false,flash:0};
  if(t<1700) return {elapsed,scene:'scan',scan:(t-700)/1000,status:'SCANNING / CENTAURUS SECTOR',proxima:false,planet:false,flash:0};
  if(t<3100) return {elapsed,scene:'matched',scan:1,status:'PATTERN MATCHED : CENTAURUS SECTOR',proxima:false,planet:false,flash:Math.max(0,1-(t-1700)/250)};
  if(t<4100) return {elapsed,scene:'proxima',scan:1,status:'PROXIMA CENTAURI',proxima:true,planet:false,lock:clamp((t-3100)/700),flash:0};
  return {elapsed,scene:'planet',scan:1,status:t<5450?'ACQUIRING / PROXIMA CENTAURI b':'PROXIMA CENTAURI b / SIGNAL SOURCE IDENTIFIED',proxima:true,planet:true,lock:1,flash:0,
    planetAlpha:0.35+0.65*(0.5+0.5*Math.cos((t-4100)*Math.PI*2/800)),planetAngle:(t-4100)*Math.PI*2/4000};
}
function effectPresentation(ms,effect='FULL'){
 const mapped=effect==='E26'?Math.min(3099,Math.max(0,ms)):effect==='E27'?3100+Math.max(0,ms):effect==='E28'?5450+Math.max(0,ms):ms;
 const pose=identificationAt(mapped);
 if(effect==='E27'){pose.showTelemetry=false;pose.status=pose.planet?(mapped>=5450?'PROXIMA CENTAURI b / TARGET LOCKED':'PROXIMA CENTAURI b / TARGET ACQUISITION'):'PROXIMA CENTAURI';}
 return pose;
}
;return{identificationAt,effectPresentation};})();
const ChartData={"stars":[{"id":56480,"name":"* A Cen","raDegrees":173.69023485487747,"decDegrees":-54.26409310423222,"xy":[0.11321711300375142,-0.030861515127332102],"vMagnitude":4.607,"index":0},{"id":56561,"name":"* lam Cen","raDegrees":173.94532537821,"decDegrees":-63.01983499360999,"xy":[0.1120867589795019,-0.09],"vMagnitude":3.14,"index":1},{"id":59196,"name":"* del Cen","raDegrees":182.08957348875,"decDegrees":-50.722427392777774,"xy":[0.0759980658129757,-0.006940213340787597],"vMagnitude":2.52,"index":2},{"id":60823,"name":"* sig Cen","raDegrees":187.00992548273499,"decDegrees":-50.23063797449278,"xy":[0.05419506190492616,-0.0036185438076702667],"vMagnitude":3.91,"index":3},{"id":61932,"name":"* gam Cen","raDegrees":190.37933367081536,"decDegrees":-48.959871515023295,"xy":[0.03926458132501287,0.004964532759627959],"vMagnitude":2.17,"index":4},{"id":65109,"name":"* iot Cen","raDegrees":200.14922006503957,"decDegrees":-36.712304581225,"xy":[-0.00402762043105542,0.08768768300690993],"vMagnitude":2.73,"index":5},{"id":65936,"name":"* d Cen","raDegrees":202.76106914624998,"decDegrees":-39.40730527555556,"xy":[-0.015601214311022023,0.06948496988366784],"vMagnitude":3.88,"index":6},{"id":66657,"name":"* eps Cen","raDegrees":204.97190723090242,"decDegrees":-53.466391146088995,"xy":[-0.025397853140656235,-0.02547363529024123],"vMagnitude":2.3,"index":7},{"id":67464,"name":"* nu. Cen","raDegrees":207.37615211559708,"decDegrees":-41.68770852979139,"xy":[-0.0360515138301736,0.0540825522407019],"vMagnitude":3.386,"index":8},{"id":67472,"name":"* mu. Cen","raDegrees":207.40411953020498,"decDegrees":-42.47373340873611,"xy":[-0.03617544269760826,0.04877354233608073],"vMagnitude":3.43,"index":9},{"id":68002,"name":"* zet Cen","raDegrees":208.88494019857197,"decDegrees":-47.28837451101241,"xy":[-0.04273723723161622,0.01625424430381241],"vMagnitude":2.55,"index":10},{"id":68282,"name":"* ups01 Cen","raDegrees":209.66978618791669,"decDegrees":-44.80358582416666,"xy":[-0.04621503723328662,0.03303713261017913],"vMagnitude":3.87,"index":11},{"id":68702,"name":"* bet Cen","raDegrees":210.95585562281522,"decDegrees":-60.373035161541594,"xy":[-0.05191385247036599,-0.07212284763445895],"vMagnitude":0.58,"properName":"HADAR","index":12},{"id":68933,"name":"* tet Cen","raDegrees":211.670614682339,"decDegrees":-36.369954742511496,"xy":[-0.05508108412110187,0.09],"vMagnitude":2.05,"properName":"MENKENT","index":13},{"id":71352,"name":"* eta Cen","raDegrees":218.8767673375,"decDegrees":-42.15782521722222,"xy":[-0.08701290011608517,0.050907265787620684],"vMagnitude":2.31,"index":14},{"id":71683,"name":"* alf Cen A","raDegrees":219.90205833170774,"decDegrees":-60.83399268831004,"xy":[-0.09155615709870078,-0.07523627081071882],"vMagnitude":0.01,"properName":"RIGIL KENTAURUS","index":15},{"id":73334,"name":"* kap Cen","raDegrees":224.79035390916664,"decDegrees":-42.10419636638889,"xy":[-0.11321711300375162,0.05126948854656164],"vMagnitude":3.11,"index":16}],"edges":[{"a":71683,"b":68702,"indices":[17,18,19,20,21,22,23,24,25,26,27,28,29]},{"a":68702,"b":66657,"indices":[30,31,32,33,34,35,36,37,38,39,40,41,42]},{"a":66657,"b":68002,"indices":[43,44,45,46,47,48,49,50,51,52,53,54,55]},{"a":68002,"b":68282,"indices":[56,57,58,59,60,61,62,63,64,65,66,67,68]},{"a":68282,"b":67472,"indices":[69,70,71,72,73,74,75,76,77,78,79,80,81]},{"a":67472,"b":67464,"indices":[82,83,84,85,86,87,88,89,90,91,92,93,94]},{"a":67464,"b":65936,"indices":[95,96,97,98,99,100,101,102,103,104,105,106,107]},{"a":65936,"b":65109,"indices":[108,109,110,111,112,113,114,115,116,117,118,119,120]},{"a":67464,"b":68933,"indices":[121,122,123,124,125,126,127,128,129,130,131,132,133]},{"a":67472,"b":71352,"indices":[134,135,136,137,138,139,140,141,142,143,144,145,146]},{"a":71352,"b":73334,"indices":[147,148,149,150,151,152,153,154,155,156,157,158,159]},{"a":68002,"b":61932,"indices":[160,161,162,163,164,165,166,167,168,169,170,171,172]},{"a":61932,"b":60823,"indices":[173,174,175,176,177,178,179,180,181,182,183,184,185]},{"a":60823,"b":59196,"indices":[186,187,188,189,190,191,192,193,194,195,196,197,198]},{"a":59196,"b":56480,"indices":[199,200,201,202,203,204,205,206,207,208,209,210,211]},{"a":56480,"b":56561,"indices":[212,213,214,215,216,217,218,219,220,221,222,223,224]}],"proxima":{"id":70890,"name":"Proxima Centauri","catalog":"HIP 70890 / Gaia DR3 5853498713190525696 / * alf Cen C","raDegrees":217.4289422216058,"decDegrees":-62.67949018907556,"xy":[-0.08059731507285994,-0.08770122551249841],"epoch":"J2000 (ICRS ep=J2000,eq=2000)","note":"Proxima Centauri is kept strictly separate from the 17 constellation stars as an independent target marker (initial state: OFF).","index":225},"grids":[{"label":"RA 12h","indices":[226,227]},{"label":"RA 13h","indices":[228,229]},{"label":"RA 14h","indices":[230,231]},{"label":"RA 15h","indices":[232,233]},{"label":"DEC -30°","indices":[234,235]},{"label":"DEC -40°","indices":[236,237]},{"label":"DEC -50°","indices":[238,239]},{"label":"DEC -60°","indices":[240,241]}],"projectionPoints":[{"uv":[0.11321711300375142,-0.030861515127332102],"plane":false},{"uv":[0.1120867589795019,-0.09],"plane":false},{"uv":[0.0759980658129757,-0.006940213340787597],"plane":false},{"uv":[0.05419506190492616,-0.0036185438076702667],"plane":false},{"uv":[0.03926458132501287,0.004964532759627959],"plane":false},{"uv":[-0.00402762043105542,0.08768768300690993],"plane":false},{"uv":[-0.015601214311022023,0.06948496988366784],"plane":false},{"uv":[-0.025397853140656235,-0.02547363529024123],"plane":false},{"uv":[-0.0360515138301736,0.0540825522407019],"plane":false},{"uv":[-0.03617544269760826,0.04877354233608073],"plane":false},{"uv":[-0.04273723723161622,0.01625424430381241],"plane":false},{"uv":[-0.04621503723328662,0.03303713261017913],"plane":false},{"uv":[-0.05191385247036599,-0.07212284763445895],"plane":false},{"uv":[-0.05508108412110187,0.09],"plane":false},{"uv":[-0.08701290011608517,0.050907265787620684],"plane":false},{"uv":[-0.09155615709870078,-0.07523627081071882],"plane":false},{"uv":[-0.11321711300375162,0.05126948854656164],"plane":false},{"uv":[-0.09155615709870078,-0.07523627081071882],"plane":false},{"uv":[-0.08825263171300622,-0.07497681887936383],"plane":false},{"uv":[-0.08494910632731165,-0.07471736694800885],"plane":false},{"uv":[-0.08164558094161709,-0.07445791501665386],"plane":false},{"uv":[-0.07834205555592252,-0.07419846308529886],"plane":false},{"uv":[-0.07503853017022795,-0.07393901115394387],"plane":false},{"uv":[-0.07173500478453339,-0.07367955922258888],"plane":false},{"uv":[-0.06843147939883883,-0.0734201072912339],"plane":false},{"uv":[-0.06512795401314425,-0.07316065535987891],"plane":false},{"uv":[-0.06182442862744969,-0.07290120342852391],"plane":false},{"uv":[-0.05852090324175512,-0.07264175149716892],"plane":false},{"uv":[-0.05521737785606056,-0.07238229956581393],"plane":false},{"uv":[-0.05191385247036599,-0.07212284763445895],"plane":false},{"uv":[-0.05191385247036599,-0.07212284763445895],"plane":false},{"uv":[-0.04970418585955685,-0.0682354132724408],"plane":false},{"uv":[-0.0474945192487477,-0.06434797891042265],"plane":false},{"uv":[-0.04528485263793855,-0.060460544548404514],"plane":false},{"uv":[-0.043075186027129404,-0.056573110186386374],"plane":false},{"uv":[-0.04086551941632026,-0.05268567582436823],"plane":false},{"uv":[-0.038655852805511114,-0.04879824146235008],"plane":false},{"uv":[-0.03644618619470197,-0.04491080710033195],"plane":false},{"uv":[-0.034236519583892816,-0.0410233727383138],"plane":false},{"uv":[-0.03202685297308368,-0.03713593837629566],"plane":false},{"uv":[-0.029817186362274525,-0.033248504014277515],"plane":false},{"uv":[-0.027607519751465383,-0.029361069652259375],"plane":false},{"uv":[-0.025397853140656235,-0.02547363529024122],"plane":false},{"uv":[-0.025397853140656235,-0.02547363529024123],"plane":false},{"uv":[-0.0268428018149029,-0.021996311990736758],"plane":false},{"uv":[-0.028287750489149565,-0.01851898869123229],"plane":false},{"uv":[-0.02973269916339623,-0.01504166539172782],"plane":false},{"uv":[-0.031177647837642895,-0.01156434209222335],"plane":false},{"uv":[-0.03262259651188956,-0.008087018792718881],"plane":false},{"uv":[-0.03406754518613622,-0.004609695493214411],"plane":false},{"uv":[-0.03551249386038289,-0.0011323721937099435],"plane":false},{"uv":[-0.036957442534629556,0.0023449511057945273],"plane":false},{"uv":[-0.03840239120887622,0.005822274405298998],"plane":false},{"uv":[-0.03984733988312288,0.009299597704803465],"plane":false},{"uv":[-0.04129228855736955,0.012776921004307933],"plane":false},{"uv":[-0.04273723723161622,0.016254244303812407],"plane":false},{"uv":[-0.04273723723161622,0.01625424430381241],"plane":false},{"uv":[-0.04302705389842208,0.01765281832934297],"plane":false},{"uv":[-0.04331687056522795,0.01905139235487353],"plane":false},{"uv":[-0.043606687232033814,0.02044996638040409],"plane":false},{"uv":[-0.04389650389883969,0.02184854040593465],"plane":false},{"uv":[-0.04418632056564555,0.02324711443146521],"plane":false},{"uv":[-0.04447613723245142,0.024645688456995773],"plane":false},{"uv":[-0.044765953899257284,0.02604426248252633],"plane":false},{"uv":[-0.04505577056606315,0.027442836508056893],"plane":false},{"uv":[-0.04534558723286902,0.028841410533587453],"plane":false},{"uv":[-0.04563540389967489,0.030239984559118013],"plane":false},{"uv":[-0.045925220566480754,0.03163855858464858],"plane":false},{"uv":[-0.04621503723328662,0.03303713261017913],"plane":false},{"uv":[-0.04621503723328662,0.03303713261017913],"plane":false},{"uv":[-0.04537840435531342,0.0343485000873376],"plane":false},{"uv":[-0.044541771477340224,0.035659867564496066],"plane":false},{"uv":[-0.04370513859936703,0.03697123504165453],"plane":false},{"uv":[-0.042868505721393835,0.038282602518813],"plane":false},{"uv":[-0.04203187284342064,0.039593969995971465],"plane":false},{"uv":[-0.04119523996544744,0.04090533747312993],"plane":false},{"uv":[-0.04035860708747424,0.0422167049502884],"plane":false},{"uv":[-0.03952197420950104,0.043528072427446864],"plane":false},{"uv":[-0.038685341331527845,0.04483943990460533],"plane":false},{"uv":[-0.037848708453554654,0.046150807381763796],"plane":false},{"uv":[-0.037012075575581456,0.04746217485892226],"plane":false},{"uv":[-0.03617544269760826,0.04877354233608073],"plane":false},{"uv":[-0.03617544269760826,0.04877354233608073],"plane":false},{"uv":[-0.0361651152919887,0.0492159598281325],"plane":false},{"uv":[-0.036154787886369145,0.04965837732018426],"plane":false},{"uv":[-0.036144460480749596,0.05010079481223602],"plane":false},{"uv":[-0.03613413307513004,0.050543212304287786],"plane":false},{"uv":[-0.036123805669510484,0.050985629796339554],"plane":false},{"uv":[-0.03611347826389093,0.051428047288391315],"plane":false},{"uv":[-0.03610315085827137,0.051870464780443076],"plane":false},{"uv":[-0.036092823452651815,0.052312882272494844],"plane":false},{"uv":[-0.03608249604703226,0.05275529976454661],"plane":false},{"uv":[-0.03607216864141271,0.05319771725659837],"plane":false},{"uv":[-0.03606184123579315,0.053640134748650134],"plane":false},{"uv":[-0.0360515138301736,0.0540825522407019],"plane":false},{"uv":[-0.0360515138301736,0.0540825522407019],"plane":false},{"uv":[-0.034347322203577633,0.0553660870442824],"plane":false},{"uv":[-0.03264313057698167,0.05664962184786289],"plane":false},{"uv":[-0.030938938950385703,0.057933156651443385],"plane":false},{"uv":[-0.02923474732378974,0.05921669145502388],"plane":false},{"uv":[-0.027530555697193773,0.06050022625860438],"plane":false},{"uv":[-0.02582636407059781,0.061783761062184875],"plane":false},{"uv":[-0.024122172444001846,0.06306729586576537],"plane":false},{"uv":[-0.022417980817405883,0.06435083066934585],"plane":false},{"uv":[-0.02071378919080992,0.06563436547292635],"plane":false},{"uv":[-0.019009597564213953,0.06691790027650685],"plane":false},{"uv":[-0.017305405937617986,0.06820143508008734],"plane":false},{"uv":[-0.015601214311022023,0.06948496988366784],"plane":false},{"uv":[-0.015601214311022023,0.06948496988366784],"plane":false},{"uv":[-0.014636748154358139,0.07100186264393801],"plane":false},{"uv":[-0.013672281997694255,0.07251875540420819],"plane":false},{"uv":[-0.012707815841030373,0.07403564816447836],"plane":false},{"uv":[-0.011743349684366489,0.07555254092474854],"plane":false},{"uv":[-0.010778883527702603,0.07706943368501872],"plane":false},{"uv":[-0.009814417371038723,0.07858632644528889],"plane":false},{"uv":[-0.008849951214374839,0.08010321920555906],"plane":false},{"uv":[-0.007885485057710955,0.08162011196582923],"plane":false},{"uv":[-0.0069210189010470696,0.08313700472609942],"plane":false},{"uv":[-0.005956552744383186,0.08465389748636959],"plane":false},{"uv":[-0.0049920865877193035,0.08617079024663976],"plane":false},{"uv":[-0.004027620431055421,0.08768768300690993],"plane":false},{"uv":[-0.0360515138301736,0.0540825522407019],"plane":false},{"uv":[-0.03763731135441762,0.057075672887310074],"plane":false},{"uv":[-0.03922310887866164,0.06006879353391825],"plane":false},{"uv":[-0.040808906402905666,0.06306191418052642],"plane":false},{"uv":[-0.04239470392714969,0.0660550348271346],"plane":false},{"uv":[-0.04398050145139371,0.06904815547374277],"plane":false},{"uv":[-0.04556629897563773,0.07204127612035095],"plane":false},{"uv":[-0.04715209649988175,0.07503439676695912],"plane":false},{"uv":[-0.048737894024125775,0.0780275174135673],"plane":false},{"uv":[-0.0503236915483698,0.08102063806017548],"plane":false},{"uv":[-0.05190948907261382,0.08401375870678365],"plane":false},{"uv":[-0.053495286596857844,0.08700687935339182],"plane":false},{"uv":[-0.05508108412110187,0.09],"plane":false},{"uv":[-0.03617544269760826,0.04877354233608073],"plane":false},{"uv":[-0.040411897482481335,0.04895135262370906],"plane":false},{"uv":[-0.04464835226735441,0.049129162911337385],"plane":false},{"uv":[-0.04888480705222749,0.049306973198965716],"plane":false},{"uv":[-0.05312126183710056,0.04948478348659405],"plane":false},{"uv":[-0.05735771662197364,0.04966259377422238],"plane":false},{"uv":[-0.06159417140684671,0.04984040406185071],"plane":false},{"uv":[-0.0658306261917198,0.050018214349479034],"plane":false},{"uv":[-0.07006708097659287,0.050196024637107366],"plane":false},{"uv":[-0.07430353576146595,0.0503738349247357],"plane":false},{"uv":[-0.07853999054633902,0.05055164521236402],"plane":false},{"uv":[-0.08277644533121209,0.05072945549999235],"plane":false},{"uv":[-0.08701290011608517,0.050907265787620684],"plane":false},{"uv":[-0.08701290011608517,0.050907265787620684],"plane":false},{"uv":[-0.08919658452339072,0.05093745101753243],"plane":false},{"uv":[-0.09138026893069624,0.05096763624744417],"plane":false},{"uv":[-0.09356395333800178,0.050997821477355924],"plane":false},{"uv":[-0.09574763774530733,0.05102800670726767],"plane":false},{"uv":[-0.09793132215261285,0.05105819193717941],"plane":false},{"uv":[-0.1001150065599184,0.051088377167091165],"plane":false},{"uv":[-0.10229869096722394,0.05111856239700291],"plane":false},{"uv":[-0.10448237537452947,0.051148747626914653],"plane":false},{"uv":[-0.10666605978183501,0.0511789328568264],"plane":false},{"uv":[-0.10884974418914055,0.05120911808673814],"plane":false},{"uv":[-0.11103342859644608,0.051239303316649894],"plane":false},{"uv":[-0.11321711300375162,0.05126948854656164],"plane":false},{"uv":[-0.04273723723161622,0.01625424430381241],"plane":false},{"uv":[-0.03590375235189713,0.015313435008463706],"plane":false},{"uv":[-0.029070267472178037,0.014372625713115001],"plane":false},{"uv":[-0.022236782592458947,0.013431816417766298],"plane":false},{"uv":[-0.015403297712739857,0.012491007122417594],"plane":false},{"uv":[-0.008569812833020767,0.011550197827068887],"plane":false},{"uv":[-0.0017363279533016765,0.010609388531720186],"plane":false},{"uv":[0.005097156926417407,0.009668579236371481],"plane":false},{"uv":[0.011930641806136504,0.008727769941022777],"plane":false},{"uv":[0.0187641266858556,0.0077869606456740705],"plane":false},{"uv":[0.025597611565574684,0.006846151350325366],"plane":false},{"uv":[0.032431096445293774,0.005905342054976663],"plane":false},{"uv":[0.039264581325012864,0.00496453275962796],"plane":false},{"uv":[0.03926458132501287,0.004964532759627959],"plane":false},{"uv":[0.04050878804000564,0.004249276379019774],"plane":false},{"uv":[0.04175299475499842,0.003534019998411588],"plane":false},{"uv":[0.04299720146999119,0.002818763617803403],"plane":false},{"uv":[0.04424140818498397,0.002103507237195217],"plane":false},{"uv":[0.04548561489997674,0.001388250856587032],"plane":false},{"uv":[0.04672982161496951,0.0006729944759788463],"plane":false},{"uv":[0.04797402832996229,-0.000042261904629339354],"plane":false},{"uv":[0.04921823504495506,-0.000757518285237525],"plane":false},{"uv":[0.05046244175994784,-0.0014727746658457106],"plane":false},{"uv":[0.05170664847494061,-0.0021880310464538954],"plane":false},{"uv":[0.052950855189933387,-0.002903287427062082],"plane":false},{"uv":[0.05419506190492616,-0.0036185438076702667],"plane":false},{"uv":[0.05419506190492616,-0.0036185438076702667],"plane":false},{"uv":[0.05601197889726362,-0.003895349602096711],"plane":false},{"uv":[0.05782889588960108,-0.004172155396523155],"plane":false},{"uv":[0.05964581288193854,-0.004448961190949599],"plane":false},{"uv":[0.061462729874276006,-0.004725766985376043],"plane":false},{"uv":[0.06327964686661347,-0.005002572779802488],"plane":false},{"uv":[0.06509656385895093,-0.005279378574228931],"plane":false},{"uv":[0.0669134808512884,-0.005556184368655376],"plane":false},{"uv":[0.06873039784362586,-0.00583299016308182],"plane":false},{"uv":[0.07054731483596331,-0.006109795957508265],"plane":false},{"uv":[0.07236423182830078,-0.0063866017519347085],"plane":false},{"uv":[0.07418114882063824,-0.006663407546361152],"plane":false},{"uv":[0.0759980658129757,-0.006940213340787597],"plane":false},{"uv":[0.0759980658129757,-0.006940213340787597],"plane":false},{"uv":[0.07909965307887368,-0.008933655156332973],"plane":false},{"uv":[0.08220124034477166,-0.010927096971878348],"plane":false},{"uv":[0.08530282761066964,-0.012920538787423722],"plane":false},{"uv":[0.08840441487656761,-0.014913980602969099],"plane":false},{"uv":[0.09150600214246558,-0.01690742241851447],"plane":false},{"uv":[0.09460758940836356,-0.01890086423405985],"plane":false},{"uv":[0.09770917667426154,-0.020894306049605224],"plane":false},{"uv":[0.10081076394015952,-0.0228877478651506],"plane":false},{"uv":[0.10391235120605749,-0.024881189680695977],"plane":false},{"uv":[0.10701393847195548,-0.02687463149624135],"plane":false},{"uv":[0.11011552573785344,-0.02886807331178673],"plane":false},{"uv":[0.11321711300375142,-0.030861515127332102],"plane":false},{"uv":[0.11321711300375142,-0.030861515127332102],"plane":false},{"uv":[0.11312291683506397,-0.03578972220005443],"plane":false},{"uv":[0.11302872066637651,-0.04071792927277675],"plane":false},{"uv":[0.11293452449768904,-0.04564613634549908],"plane":false},{"uv":[0.11284032832900158,-0.050574343418221396],"plane":false},{"uv":[0.11274613216031412,-0.05550255049094373],"plane":false},{"uv":[0.11265193599162666,-0.060430757563666046],"plane":false},{"uv":[0.1125577398229392,-0.06535896463638838],"plane":false},{"uv":[0.11246354365425175,-0.0702871717091107],"plane":false},{"uv":[0.11236934748556429,-0.07521537878183301],"plane":false},{"uv":[0.11227515131687682,-0.08014358585455535],"plane":false},{"uv":[0.11218095514818936,-0.08507179292727768],"plane":false},{"uv":[0.1120867589795019,-0.09],"plane":false},{"uv":[-0.08059731507285994,-0.08770122551249841],"plane":false},{"uv":[0.0852573584402243,-0.09662028119780874],"plane":true},{"uv":[0.0852573584402243,0.13302427788975926],"plane":true},{"uv":[0.018789540889661196,-0.09662028119780874],"plane":true},{"uv":[0.018789540889661196,0.13302427788975926],"plane":true},{"uv":[-0.04767827666090191,-0.09662028119780874],"plane":true},{"uv":[-0.04767827666090191,0.13302427788975926],"plane":true},{"uv":[-0.11414609421146502,-0.09662028119780874],"plane":true},{"uv":[-0.11414609421146502,0.13302427788975926],"plane":true},{"uv":[0.11627567329715374,0.13302427788975926],"plane":true},{"uv":[-0.12300846988487342,0.13302427788975926],"plane":true},{"uv":[0.11627567329715374,0.0654817605110628],"plane":true},{"uv":[-0.12300846988487342,0.0654817605110628],"plane":true},{"uv":[0.11627567329715374,-0.002060756867633675],"plane":true},{"uv":[-0.12300846988487342,-0.002060756867633675],"plane":true},{"uv":[0.11627567329715374,-0.06960327424633014],"plane":true},{"uv":[-0.12300846988487342,-0.06960327424633014],"plane":true}],"starCount":17,"projectionReference":{"heightCM":0,"modelCenter":[0,0,-0.25],"method":"floor camera at target AZ/EL, aimed at mineral center; original UV coordinates preserved","targets":{"A":{"filter":"BLUE","yawDeg":90,"elevationDeg":45},"B":{"filter":"RED","yawDeg":135,"elevationDeg":45},"C":{"filter":"PURPLE","yawDeg":135,"elevationDeg":45}}}};
// Uses the adopted chart's original drawing helpers with positions from ARView.project.
const cv=document.getElementById('overlay'),c=cv.getContext('2d');
let state={active:false,valid:false,projection:{}},lastStamp=performance.now(),lastFrame=0,raf=0;
window.updateOffline=s=>{state=s;lastStamp=performance.now();if(!s.active){if(raf)cancelAnimationFrame(raf);raf=0;c.clearRect(0,0,cv.width,cv.height);return}if(!raf)raf=requestAnimationFrame(frame)};
const pAt=(index,w,h)=>{const p=state.projection?.points?.[index];return p&&p.every(Number.isFinite)?{x:p[0]*w,y:p[1]*h}:null};
function chart(w,h,dpr,elapsed){
 if(!state.valid)return;
 const points=ChartData.stars.map(star=>({star,pt:pAt(star.index,w,h)}));
 const bounds=Scan.scanBounds(points.map(s=>s.pt).filter(Boolean),24*dpr);if(!bounds)return;
 // Stars and constellation strokes now light on the RealityKit mesh itself.
 // Only chart annotations remain in this independent screen-space overlay.
 // Begin at the scan boundary, because the stars have already appeared during 65–100%.
 const t=state.mode===5?6650:Math.max(0,elapsed*1000)+700,pose=Identification.identificationAt(t),scan=pose.scan;
 if(!state.showCoordinates)pose.showTelemetry=false;
 const edges=ChartData.edges.map(e=>({a:e.a,b:e.b,points:e.indices.map(i=>pAt(i,w,h))}));
 const labels=Telemetry.layoutLabels(c,points,dpr),brightness=Light.constellationBrightness(pose);
 c.save();if(state.mode===5)c.globalAlpha=.35;
 for(const grid of ChartData.grids){const a=pAt(grid.indices[0],w,h),b=pAt(grid.indices[1],w,h);if(!a||!b||scan<=0)continue;c.save();Scan.clipObservationUI(c,bounds,scan);c.strokeStyle='#00f0ff22';c.setLineDash([3*dpr,5*dpr]);c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke();c.font=`${8*dpr}px monospace`;c.fillStyle='#7dcbd477';c.fillText(grid.label,b.x+3*dpr,b.y+3*dpr);c.restore()}
 c.save();c.globalAlpha*=brightness;
 Telemetry.drawAnalysis(c,points,edges,ChartData,bounds,dpr,Scan.clipObservationUI,scan,Math.max(0,t-700),brightness,labels);
 for(const{star,pt}of points){if(!pt)continue;const age=t-700-Timing.starIgnitionTime(pt.y,bounds),passed=age>=0;
  if(passed){c.save();c.globalAlpha*=Math.max(0,Math.min(1,age/250));if(pose.proxima&&star.id!==71683&&star.id!==68702)c.globalAlpha*=Math.max(0,1-(t-3100)/350);Telemetry.drawStarTelemetry(c,pt,star,dpr,age,labels.get(star.id));c.restore();}
 }
 Telemetry.drawScanTelemetry(c,points,bounds,dpr,scan,Scan.scanBoundary(bounds,scan));
 c.restore();Scan.drawScanLaser(c,bounds,scan,dpr);
 const proxima=pAt(ChartData.proxima.index,w,h);if(proxima)Light.drawTelemetry(c,proxima,pose,dpr,{...ChartData.proxima,raDegrees:state.raDegrees,decDegrees:state.decDegrees});
 c.fillStyle='#bce7ef';c.font=`${11*dpr}px ui-monospace,monospace`;c.textAlign='center';c.fillText(pose.status,w*.5,h-119*dpr);
 c.restore();
}
function frame(now){
 raf=0;if(!state.active)return;
 if(now-lastFrame<1000/30){raf=requestAnimationFrame(frame);return}lastFrame=now;
 const dpr=Math.min(devicePixelRatio||1,1.25),w=Math.round(innerWidth*dpr),h=Math.round(innerHeight*dpr);
 if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h}c.clearRect(0,0,w,h);
 const age=Math.min(.15,(now-lastStamp)/1000),elapsed=state.elapsed+age;
 if(state.mode>=4)chart(w,h,dpr,elapsed);
 if(state.valid&&state.opening<4.65){c.save();c.textAlign='center';c.fillStyle='#b4f7ef';c.font=`600 ${22*dpr}px monospace`;c.globalAlpha=state.opening<4.25?1:Math.max(0,1-(state.opening-4.25)/.4);c.fillText(state.opening<3.5?'SCANNING...':'COMPLETED'.slice(0,Math.min(9,Math.floor((state.opening-3.5)/.065)+1)),w*.5,h*.43);c.restore()}
 if(state.mode===4||state.opening<4.65)raf=requestAnimationFrame(frame);
}
