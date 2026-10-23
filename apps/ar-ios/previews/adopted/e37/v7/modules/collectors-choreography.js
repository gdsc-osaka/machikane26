// v7 3D spherical-shell satellite orbit choreography:
// Every pod glides along a horizon-concentric satellite orbit arc with nose-first attitude (dish pointing forward along the climb,
// rear thruster firing backward), then executes a crisp 40..66 deg pivot turn at station to aim at muzzle E (0,0).
export const burnTimes=[120,180,150,210,140,200],lockTimes=[2120,2180,2220,2270,2310,2360];
export const inclinations=[-32,32,-18,18,28,-28];
export const spriteMap=[0,1,2,3,4,5];
// Perspective 3D ring: Top 2 (far z<0) are narrower in perspective (±0.28), Mid 2 (z=0) are widest (±0.46), Bottom 2 (near z>0) are at (±0.33).
export const targets=[[.15,-.28],[.15,.28],[-.11,-.46],[-.11,.46],[-.34,-.33],[-.34,.33]];
export const starts=[
  [-.80,-.58],[-.80,.58],   // Top 2 (far z<0): start inside Earth disk (r=1.036 < 1.05), emerge over horizon shoulders and climb diagonally inward (↗ / ↖)
  [-.46,-.94],[-.46,.94],   // Middle 2 (mid z=0): enter from left/right off-screen along the horizon-parallel orbital curve (↗ / ↖)
  [-.90,-.68],[-.90,.68]    // Bottom 2 (near z>0): rise from below the bottom screen edge along the foreground orbital curve (↗ / ↖)
];
export const controls=[
  [-.14,-.46],[-.14,.46],   // Top 2: diagonal satellite orbit climb over Earth's horizon into top slots
  [-.18,-.70],[-.18,.70],   // Middle 2: orbital curve concentric with Earth's horizon into mid slots
  [-.54,-.52],[-.54,.52]    // Bottom 2: foreground orbital curve into bottom slots
];
const startScales=[.42,.42,.90,.90,1.28,1.28];
const endScales=[.84,.84,.98,.98,1.14,1.14];
const depths=[-.22,-.22,0,0,.22,.22];
const arrivalTypes=['earth-masked-far-orbit','earth-masked-far-orbit','lateral-orbital-slide','lateral-orbital-slide','foreground-bottom-orbit','foreground-bottom-orbit'];
const clamp=(u,a=0,b=1)=>Math.max(a,Math.min(b,u));
const smooth=u=>{u=clamp(u);return u*u*(3-2*u);};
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
  const u=rawU<.68?rawU*(.76/.68):.76+.24*easeOutCubic((rawU-.68)/.32);
  return {...bezier(k,u),u,rawU};
}
export function collectorsState(S,t){
  return targets.map((_,k)=>{
    const {p,v,u,rawU}=collectorPoint(k,t);
    const aim=Math.atan2(-p[1],-p[0]),travel=Math.atan2(v[1],v[0]);
    const sign=k%2===1?-1:1;
    // Continuous orbital attitude:
    // Top 2 (k=0,1): climb at ±52 deg from vertical (+38 deg above horizontal ↗/↖) and pivot 66 deg downward-inward to aim (±118 deg ↘/↙)
    // Mid 2 (k=2,3): glide in at ±42 deg from vertical (+48 deg above horizontal ↗/↖) and pivot 35 deg to aim (±77 deg →↗/←↖)
    // Bottom 2 (k=4,5): rise at ±26 deg from vertical (+64 deg above horizontal ↑↗/↑↖) and pivot 20 deg to aim (±44 deg ↗/↖)
    const startHeading=k<2?sign*(.88+.18*rawU):k<4?sign*(.72+.16*rawU):sign*(.44+.10*rawU);
    const pivot=smooth((rawU-.52)/.48);
    const d=Math.atan2(Math.sin(aim-startHeading),Math.cos(aim-startHeading));
    const heading=rawU>=1?aim:startHeading+d*pivot;
    const s0=startScales[k],s1=endScales[k],scale=s0+(s1-s0)*u;
    const thrusterPower=rawU>0&&rawU<1?Math.sin(Math.PI*clamp(rawU/.98))*(.85+.15*Math.sin(t*.09+k*1.7)):0;
    return {
      k,assetIndex:k,
      x:p[0]*S,y:p[1]*S,z:p[2]*S,vx:v[0]*S,vy:v[1]*S,u:rawU,orbitProgress:u,
      scale,heading,travel,aim,bankAngle:heading-aim,
      tBurn:burnTimes[k],tLock:lockTimes[k],
      maneuvering:rawU>0&&rawU<1,
      thrusterJetActive:thrusterPower>.02,
      thrusterPower,
      layer:k<2?'far':k<4?'mid':'near',
      behindEarth:k<2&&rawU<.26,
      arrivalType:arrivalTypes[k],
      distanceFromEmitter:Math.hypot(p[0],p[1])*S
    };
  });
}
export function earthPose(S,t,ar=false){
  const u=clamp(t/2200),v=u<.5?4*u*u*u:1-(-2*u+2)**3/2;
  return {x:-(ar?1.46:1.65)*S,y:0,rotation:-.42*v,spinProgress:v};
}
