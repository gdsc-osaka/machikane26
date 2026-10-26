import {clamp,easeOutBack,decodeText} from './timing.js?v=20261015c';

export const MAJOR=new Set([71683,68702,68933,65109,68002,66657,61932,59196,71352]);
const names={56480:'A Cen',56561:'λ Cen',59196:'δ Cen',60823:'σ Cen',61932:'γ Cen',65109:'ι Cen',65936:'d Cen',66657:'ε Cen',67464:'ν Cen',67472:'μ Cen',68002:'ζ Cen',68282:'υ¹ Cen',68702:'β Cen',68933:'θ Cen',71352:'η Cen',71683:'α Cen A',73334:'κ Cen'};
const preferred={67464:[1,-38],67472:[-1,4],68282:[1,24],68002:[-1,26],68933:[-1,-32],65109:[1,-32],71683:[-1,30],68702:[1,-28],71352:[-1,-20],73334:[-1,28],61932:[1,-38],59196:[1,-24],66657:[-1,26]};
export function angularSeparation(a,b){
 const r=Math.PI/180,da=(b.decDegrees-a.decDegrees)*r,dr=(b.raDegrees-a.raDegrees)*r;
 const h=Math.sin(da/2)**2+Math.cos(a.decDegrees*r)*Math.cos(b.decDegrees*r)*Math.sin(dr/2)**2;
 return 2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))))/r;
}
export function labelLines(star){
 const mag=Number.isFinite(star.vMagnitude)?`${star.vMagnitude>=0?'+':''}${star.vMagnitude.toFixed(2)}m`:'V —';
 return MAJOR.has(star.id)?[`[ ${names[star.id]} ]`,`${star.properName||names[star.id].toUpperCase()} ${mag} // HIP ${star.id}`]:[`${names[star.id]} ${mag}`];
}
// Allocate every label before revealing any: positions cannot jump as the beam advances.
const layoutCache=new WeakMap();
export function layoutLabels(ctx,stars,dpr){
 const key=[ctx.canvas.width,ctx.canvas.height,dpr,...stars.flatMap(s=>[s.star.id,s.pt?.x,s.pt?.y])].join('|');
 const cached=layoutCache.get(ctx);if(cached?.key===key)return cached.layout;
 const occupied=[],layout=new Map(),W=ctx.canvas.width,H=ctx.canvas.height;
 for(const {star,pt} of [...stars].filter(s=>s.pt).sort((a,b)=>a.pt.y-b.pt.y)){
  const lines=labelLines(star),major=MAJOR.has(star.id);ctx.font=`${8*dpr}px monospace`;
  const w=Math.max(ctx.measureText(lines.at(-1)).width,major?70*dpr:0)+8*dpr,h=(major?27:15)*dpr;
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
export function drawStarTelemetry(ctx,pt,star,dpr,elapsed,box){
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
  ctx.font=`${major&&i===0?'bold ':''}${(major?(i===0?10.5:8):9)*dpr}px monospace`;
  ctx.fillStyle=major?(i===0?'#ecfeff':'#b2edf2dd'):'#b2edf2bb';
  ctx.fillText(decodeText(line,elapsed-i*40,380,star.id+i),box.x+4*dpr,box.y+(i?15:0)*dpr);
 });ctx.restore();
}
export function drawAnalysis(ctx,stars,edges,data,bounds,dpr,clip,progress,elapsed,brightness,labels){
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
export function drawGraticule(ctx,data,map,bounds,dpr,clip,progress){
 if(progress<=0)return;ctx.save();clip(ctx,bounds,progress);ctx.setLineDash([3*dpr,5*dpr]);ctx.lineWidth=.6*dpr;ctx.strokeStyle='#00f0ff1f';ctx.fillStyle='#7dcbd466';ctx.font=`${8*dpr}px monospace`;ctx.textAlign='left';ctx.textBaseline='top';
 for(const ra of [180,195,210,225]){const a=map(ra,-64),b=map(ra,-30);if(!a||!b)continue;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.fillText(`RA ${ra/15}h`,b.x+3*dpr,b.y+3*dpr);}
 for(const dec of [-30,-40,-50,-60]){const a=map(173,dec),b=map(227,dec);if(!a||!b)continue;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.fillText(`DEC ${dec}°`,b.x+2*dpr,b.y-11*dpr);}
 ctx.setLineDash([]);
 for(const ra of [180,195,210,225])for(const dec of [-30,-40,-50,-60]){const p=map(ra,dec);if(!p)continue;ctx.beginPath();ctx.moveTo(p.x-2*dpr,p.y);ctx.lineTo(p.x+2*dpr,p.y);ctx.moveTo(p.x,p.y-2*dpr);ctx.lineTo(p.x,p.y+2*dpr);ctx.stroke();}
 ctx.restore();
}
export function drawScanTelemetry(ctx,stars,bounds,dpr,progress,boundary){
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
