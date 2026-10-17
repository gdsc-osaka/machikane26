// Pure geometry/timing shared by both review panes.
export const SCAN_DURATION_MS=1000;
import {easeInOutCubic,laserAperture} from './timing.js?v=20261015c';
export function scanBounds(points,padding) {
  if(!points.length) return null;
  return {left:Math.min(...points.map(p=>p.x))-padding,right:Math.max(...points.map(p=>p.x))+padding,
    top:Math.min(...points.map(p=>p.y))-padding,bottom:Math.max(...points.map(p=>p.y))+padding};
}
export function scanBoundary(bounds,progress) {
  return bounds.top+(bounds.bottom-bounds.top)*easeInOutCubic(progress);
}
export function scanAtTime(start,now) {
  return Math.max(0,Math.min(1,(now-start)/SCAN_DURATION_MS));
}
export function clipObservationUI(ctx,bounds,progress) {
  if(progress>=1) return;
  ctx.beginPath();
  ctx.rect(0,0,ctx.canvas.width,progress<=0||!bounds?0:Math.max(0,scanBoundary(bounds,progress)));
  ctx.clip();
}
import {lightPath} from './cinematic.js?v=20261015c';
export function drawScanLaser(ctx,bounds,progress,dpr) {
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
