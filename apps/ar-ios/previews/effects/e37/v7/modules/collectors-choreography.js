// v7 3D spherical-shell orbital choreography at constant orbital altitude R_orbit around Earth center.
export const burnTimes=[120,180,150,210,140,200],lockTimes=[2120,2180,2220,2270,2310,2360];
export const inclinations=[-32,32,-6,6,28,-28];
// k=0,1: Top 2 (far z<0, emerge from behind Earth's far horizon limb along curved orbital arcs)
// k=2,3: Middle 2 (mid z=0, slide in from left/right screen edges parallel to Earth's horizon curvature)
// k=4,5: Bottom 2 (near z>0, sweep up from bottom screen edge in foreground along inclined orbital arcs)
export const targets=[[.14,-.37],[.14,.37],[-.11,-.45],[-.11,.45],[-.34,-.32],[-.34,.32]];
export const starts=[
  [-.72,-.06],[-.72,.06],   // Top 2: start behind Earth's upper limb near center-flanks and curve outward & up over the limb
  [-.26,-.82],[-.26,.82],   // Middle 2: enter from left/right edges along the horizon-parallel orbital arc
  [-.82,-.58],[-.82,.58]    // Bottom 2: enter from bottom-left/bottom-right foreground and sweep inward & up
];
export const controls=[
  [-.18,-.48],[-.18,.48],   // Top 2: wide orbital arc curving around Earth's far horizon into top slots
  [-.09,-.66],[-.09,.66],   // Middle 2: horizon-parallel orbital curve into mid slots
  [-.56,-.48],[-.56,.48]    // Bottom 2: foreground orbital curve rising from below into lower slots
];
const startScales=[.42,.42,.90,.90,1.28,1.28];
const endScales=[.84,.84,.98,.98,1.14,1.14];
const depths=[-.22,-.22,0,0,.22,.22];
const arrivalTypes=['earth-masked-far-orbit','earth-masked-far-orbit','lateral-orbital-slide','lateral-orbital-slide','foreground-bottom-orbit','foreground-bottom-orbit'];
const clamp=u=>Math.max(0,Math.min(1,u));
const easeOutCubic=u=>1-(1-clamp(u))**3;
export function bezier(k,u){
  const a=starts[k],b=controls[k],d=targets[k],v=1-u;
  return {
    p:[v*v*a[0]+2*v*u*b[0]+u*u*d[0],v*v*a[1]+2*v*u*b[1]+u*u*d[1],depths[k]],
    v:[2*v*(b[0]-a[0])+2*u*(d[0]-b[0]),2*v*(b[1]-a[1])+2*u*(d[1]-b[1]),0]
  };
}
export function collectorPoint(k,t){
  const rawU=clamp((t-burnTimes[k])/(lockTimes[k]-burnTimes[k]));
  const u=rawU<.70?rawU*(.76/.70):.76+.24*easeOutCubic((rawU-.70)/.30);
  return {...bezier(k,u),u,rawU};
}
export function collectorsState(S,t){
  return targets.map((_,k)=>{
    const {p,v,u,rawU}=collectorPoint(k,t);
    const aim=Math.atan2(-p[1],-p[0]),travel=Math.atan2(v[1],v[0]);
    const turn=clamp((rawU-.74)/.26),pivot=turn*turn*(3-2*turn);
    const d=Math.atan2(Math.sin(aim-travel),Math.cos(aim-travel));
    const heading=rawU>=1?aim:travel+d*pivot;
    const s0=startScales[k],s1=endScales[k],scale=s0+(s1-s0)*u;
    const thrusterPower=rawU>0&&rawU<1?Math.sin(Math.PI*clamp(rawU/.98))*(.85+.15*Math.sin(t*.09+k*1.7)):0;
    return {
      k,x:p[0]*S,y:p[1]*S,z:p[2]*S,vx:v[0]*S,vy:v[1]*S,u:rawU,orbitProgress:u,
      scale,heading,travel,aim,bankAngle:heading-aim,
      tBurn:burnTimes[k],tLock:lockTimes[k],
      maneuvering:rawU>0&&rawU<1,
      thrusterJetActive:thrusterPower>.02,
      thrusterPower,
      layer:k<2?'far':k<4?'mid':'near',
      behindEarth:k<2&&rawU<.38,
      arrivalType:arrivalTypes[k],
      distanceFromEmitter:Math.hypot(p[0],p[1])*S
    };
  });
}
export function earthPose(S,t,ar=false){
  const u=clamp(t/2200),v=u<.5?4*u*u*u:1-(-2*u+2)**3/2;
  return {x:-(ar?1.46:1.65)*S,y:0,rotation:-.42*v,spinProgress:v};
}
