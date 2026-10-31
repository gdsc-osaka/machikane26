const Collectors=(()=>{// v7 3D spherical-shell satellite orbit choreography:
// Every pod glides along a horizon-concentric satellite orbit arc with nose-first attitude (dish pointing forward along the climb,
// rear thruster firing backward), then executes a crisp 40..66 deg pivot turn at station to aim at muzzle E (0,0).
const burnTimes=[120,180,150,210,140,200],lockTimes=[2120,2180,2220,2270,2310,2360];
const inclinations=[-32,32,-18,18,28,-28];
const spriteMap=[0,1,2,3,4,5];
// Perspective 3D ring: Top 2 (far z<0) are narrower in perspective (±0.28), Mid 2 (z=0) are widest (±0.46), Bottom 2 (near z>0) are at (±0.33).
const targets=[[.15,-.28],[.15,.28],[-.11,-.46],[-.11,.46],[-.34,-.33],[-.34,.33]];
const starts=[
  [-.80,-.58],[-.80,.58],   // Top 2 (far z<0): start inside Earth disk (r=1.036 < 1.05), emerge over horizon shoulders and climb diagonally inward (↗ / ↖)
  [-.46,-.94],[-.46,.94],   // Middle 2 (mid z=0): enter from left/right off-screen along the horizon-parallel orbital curve (↗ / ↖)
  [-.90,-.68],[-.90,.68]    // Bottom 2 (near z>0): rise from below the bottom screen edge along the foreground orbital curve (↗ / ↖)
];
const controls=[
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
function bezier(k,u){
  const a=starts[k],b=controls[k],d=targets[k],v=1-u;
  return {
    p:[v*v*a[0]+2*v*u*b[0]+u*u*d[0],v*v*a[1]+2*v*u*b[1]+u*u*d[1],depths[k]],
    v:[2*v*(b[0]-a[0])+2*u*(d[0]-b[0]),2*v*(b[1]-a[1])+2*u*(d[1]-b[1]),0]
  };
}
function collectorPoint(k,t){
  const rawU=clamp((t-burnTimes[k])/(lockTimes[k]-burnTimes[k]));
  const u=rawU<.68?rawU*(.76/.68):.76+.24*easeOutCubic((rawU-.68)/.32);
  return {...bezier(k,u),u,rawU};
}
function collectorsState(S,t){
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
function earthPose(S,t,ar=false){
  const u=clamp(t/2200),v=u<.5?4*u*u*u:1-(-2*u+2)**3/2;
  return {x:-(ar?1.46:1.65)*S,y:0,rotation:-.42*v,spinProgress:v};
}
;return{collectorsState,collectorPoint,bezier,lockTimes,earthPose};})();
window.StopWave=(()=>{const{collectorsState,collectorPoint,bezier,lockTimes,earthPose}=Collectors;const durationMs=15000,loopHoldMs=2000;
const fixtures=['web-aim-launch','ar-aim-launch','timeline-compare','reduced-motion-check'];
const instances=new WeakMap(),TAU=Math.PI*2;
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),mix=(a,b,u)=>a+(b-a)*u;
const smooth=x=>{x=clamp(x);return x*x*(3-2*x);};
function rnd(seed,id){let x=((seed|0)^Math.imul(id+1,0x9e3779b9))>>>0;x=Math.imul(x^(x>>>16),0x21f0aaad);x=Math.imul(x^(x>>>15),0x735a2d97);return ((x^(x>>>15))>>>0)/4294967296;}
const images=new Map(),footprints=new Map();let manifest,assetsReady=false;
const names=[...Array.from({length:4},(_,i)=>`central_ring${i}.png`),'central_base.png','central_charged.png',...Array.from({length:6},(_,k)=>`sub_pod_${k}.png`)];
manifest={"schema":"e37.satellite-assets.v6","generator":"build_e37_satellites.py","blender_version":"5.2.2 LTS","blend":"C:\\Dev\\dsh_test\\e37\\v6\\blender\\e37_satellites_v6.blend","render_engine":"CYCLES","samples":48,"seed":37,"uv_origin":"top-left","assets":[{"file":"central_ring0.png","width":1200,"height":1200,"alpha":"straight","projection":"perspective","camera_world":[0.0031785964965820312,-33.046607971191406,10.177431106567383],"camera_euler_radians":[1.2529780864715576,0.1493324339389801,-0.04890445992350578],"origin_uv":[0.4962487518787384,0.4771971106529236],"emitter_E_uv":[0.460651159286499,0.25248610973358154],"muzzle_uv":[0.460651159286499,0.25248610973358154],"emitter_E_px":[552.7813911437988,302.98333168029785],"role":"flagship","phase":"ring0","ring_0_uv":[0.5061681270599365,0.5398135781288147],"ring_1_uv":[0.49266257882118225,0.4545592665672302],"ring_2_uv":[0.4786377549171448,0.3660270571708679]},{"file":"central_ring1.png","width":1200,"height":1200,"alpha":"straight","projection":"perspective","camera_world":[0.0031785964965820312,-33.046607971191406,10.177431106567383],"camera_euler_radians":[1.2529780864715576,0.1493324339389801,-0.04890445992350578],"origin_uv":[0.4962487518787384,0.4771971106529236],"emitter_E_uv":[0.460651159286499,0.25248610973358154],"muzzle_uv":[0.460651159286499,0.25248610973358154],"emitter_E_px":[552.7813911437988,302.98333168029785],"role":"flagship","phase":"ring1","ring_0_uv":[0.5061681270599365,0.5398135781288147],"ring_1_uv":[0.49266257882118225,0.4545592665672302],"ring_2_uv":[0.4786377549171448,0.3660270571708679]},{"file":"central_ring2.png","width":1200,"height":1200,"alpha":"straight","projection":"perspective","camera_world":[0.0031785964965820312,-33.046607971191406,10.177431106567383],"camera_euler_radians":[1.2529780864715576,0.1493324339389801,-0.04890445992350578],"origin_uv":[0.4962487518787384,0.4771971106529236],"emitter_E_uv":[0.460651159286499,0.25248610973358154],"muzzle_uv":[0.460651159286499,0.25248610973358154],"emitter_E_px":[552.7813911437988,302.98333168029785],"role":"flagship","phase":"ring2","ring_0_uv":[0.5061681270599365,0.5398135781288147],"ring_1_uv":[0.49266257882118225,0.4545592665672302],"ring_2_uv":[0.4786377549171448,0.3660270571708679]},{"file":"central_ring3.png","width":1200,"height":1200,"alpha":"straight","projection":"perspective","camera_world":[0.0031785964965820312,-33.046607971191406,10.177431106567383],"camera_euler_radians":[1.2529780864715576,0.1493324339389801,-0.04890445992350578],"origin_uv":[0.4962487518787384,0.4771971106529236],"emitter_E_uv":[0.460651159286499,0.25248610973358154],"muzzle_uv":[0.460651159286499,0.25248610973358154],"emitter_E_px":[552.7813911437988,302.98333168029785],"role":"flagship","phase":"ring3","ring_0_uv":[0.5061681270599365,0.5398135781288147],"ring_1_uv":[0.49266257882118225,0.4545592665672302],"ring_2_uv":[0.4786377549171448,0.3660270571708679]},{"file":"central_base.png","width":1200,"height":1200,"alpha":"straight","projection":"perspective","camera_world":[0.0031785964965820312,-33.046607971191406,10.177431106567383],"camera_euler_radians":[1.2529780864715576,0.1493324339389801,-0.04890445992350578],"origin_uv":[0.4962487518787384,0.4771971106529236],"emitter_E_uv":[0.460651159286499,0.25248610973358154],"muzzle_uv":[0.460651159286499,0.25248610973358154],"emitter_E_px":[552.7813911437988,302.98333168029785],"role":"flagship","phase":"ring0","ring_0_uv":[0.5061681270599365,0.5398135781288147],"ring_1_uv":[0.49266257882118225,0.4545592665672302],"ring_2_uv":[0.4786377549171448,0.3660270571708679]},{"file":"central_charged.png","width":1200,"height":1200,"alpha":"straight","projection":"perspective","camera_world":[0.0031785964965820312,-33.046607971191406,10.177431106567383],"camera_euler_radians":[1.2529780864715576,0.1493324339389801,-0.04890445992350578],"origin_uv":[0.4962487518787384,0.4771971106529236],"emitter_E_uv":[0.460651159286499,0.25248610973358154],"muzzle_uv":[0.460651159286499,0.25248610973358154],"emitter_E_px":[552.7813911437988,302.98333168029785],"role":"flagship","phase":"ring3","ring_0_uv":[0.5061681270599365,0.5398135781288147],"ring_1_uv":[0.49266257882118225,0.4545592665672302],"ring_2_uv":[0.4786377549171448,0.3660270571708679]},{"file":"sub_pod_0.png","width":1200,"height":1200,"alpha":"straight","projection":"perspective","camera_world":[-0.016747117042541504,-11.13780403137207,3.573490619659424],"camera_euler_radians":[1.2566370964050293,0,0],"origin_uv":[0.5021476149559021,0.494462788105011],"role":"collector","view_index":0,"yaw_degrees":58.503298974071576,"pitch_degrees":-10.695249307294231,"roll_degrees":-8,"target_slot":[0.14,-0.35,-0.18],"feed_uv":[0.7292972207069397,0.5848248302936554],"feed_F_uv":[0.7292972207069397,0.5848248302936554],"rear_uv":[0.28978317975997925,0.4099823832511902],"dish_axis_world":[0.8378577828407288,-0.5133735537528992,-0.1855851411819458]},{"file":"sub_pod_1.png","width":1200,"height":1200,"alpha":"straight","projection":"perspective","camera_world":[-0.0036622285842895508,-11.136176109313965,3.5887017250061035],"camera_euler_radians":[1.2566370964050293,0,0],"origin_uv":[0.5004695057868958,0.4963834881782532],"role":"collector","view_index":1,"yaw_degrees":-58.503298974071576,"pitch_degrees":-10.695249307294231,"roll_degrees":8,"target_slot":[0.14,0.35,-0.18],"feed_uv":[0.27358949184417725,0.5868686735630035],"feed_F_uv":[0.27358949184417725,0.5868686735630035],"rear_uv":[0.7125905156135559,0.41178447008132935],"dish_axis_world":[-0.8378577828407288,-0.5133735537528992,-0.1855851411819458]},{"file":"sub_pod_2.png","width":1200,"height":1200,"alpha":"straight","projection":"perspective","camera_world":[-0.07683122158050537,-11.591992378234863,4.17121696472168],"camera_euler_radians":[1.2566370964050293,0,0],"origin_uv":[0.5093593001365662,0.5468921065330505],"role":"collector","view_index":2,"yaw_degrees":71.94301168257718,"pitch_degrees":19.038446529236005,"roll_degrees":6,"target_slot":[-0.11,-0.45,-0.19],"feed_uv":[0.7383391261100769,0.49408072233200073],"feed_F_uv":[0.7383391261100769,0.49408072233200073],"rear_uv":[0.28995123505592346,0.5974958539009094],"dish_axis_world":[0.8987426161766052,-0.2930077910423279,0.32620254158973694]},{"file":"sub_pod_3.png","width":1200,"height":1200,"alpha":"straight","projection":"perspective","camera_world":[0.12080931663513184,-11.678050994873047,4.208632469177246],"camera_euler_radians":[1.2566370964050293,0,0],"origin_uv":[0.4853942394256592,0.5476260185241699],"role":"collector","view_index":3,"yaw_degrees":-71.94301168257718,"pitch_degrees":19.038446529236005,"roll_degrees":-6,"target_slot":[-0.11,0.45,-0.19],"feed_uv":[0.2579136788845062,0.49528437852859497],"feed_F_uv":[0.2579136788845062,0.49528437852859497],"rear_uv":[0.7035723328590393,0.5978271961212158],"dish_axis_world":[-0.8987426161766052,-0.2930077910423279,0.32620254158973694]},{"file":"sub_pod_4.png","width":1200,"height":1200,"alpha":"straight","projection":"perspective","camera_world":[0.2341923713684082,-10.207967758178711,3.7042980194091797],"camera_euler_radians":[1.2566370964050293,0,0],"origin_uv":[0.4676322638988495,0.5509389042854309],"role":"collector","view_index":4,"yaw_degrees":78.32479555129123,"pitch_degrees":49.231915080451664,"roll_degrees":10,"target_slot":[-0.34,-0.32,-0.18],"feed_uv":[0.6506510376930237,0.3576311469078064],"feed_F_uv":[0.6506510376930237,0.3576311469078064],"rear_uv":[0.29392316937446594,0.7344135940074921],"dish_axis_world":[0.6394886374473572,-0.13214313983917236,0.7573589086532593]},{"file":"sub_pod_5.png","width":1200,"height":1200,"alpha":"straight","projection":"perspective","camera_world":[-0.2341923713684082,-10.216239929199219,3.7118144035339355],"camera_euler_radians":[1.2566370964050293,0,0],"origin_uv":[0.5323373675346375,0.5515252351760864],"role":"collector","view_index":5,"yaw_degrees":-78.32479555129123,"pitch_degrees":49.231915080451664,"roll_degrees":-10,"target_slot":[-0.34,0.32,-0.18],"feed_uv":[0.3495000898838043,0.3584521412849426],"feed_F_uv":[0.3495000898838043,0.3584521412849426],"rear_uv":[0.705896258354187,0.7348005473613739],"dish_axis_world":[-0.6394886374473572,-0.13214313983917236,0.7573589086532593]}],"lookdev":["../evidence/lookdev/central-rings-cascade-lookdev.png"],"review_status":"pending Argon image inspection","orbital_animation":"v6 deterministic collectors-choreography.js, separate initial orbits; Browser Use verification pending","orbit_contract":{"type":"separate inclined initial orbits to 3D aperture","inclinations_degrees":[44,-26,18,-48,32,-16]},"ring_0_uv":[0.5061681270599365,0.5398135781288147],"ring_1_uv":[0.49266257882118225,0.4545592665672302],"ring_2_uv":[0.4786377549171448,0.3660270571708679],"muzzle_uv":[0.460651159286499,0.25248610973358154],"origin_uv":[0.4962487518787384,0.4771971106529236]};const bakedFootprints={"central_ring0.png":[-0.613127472308381,-0.3494348402916473,0.005633696870757576,0.35297763729953646],"central_ring1.png":[-0.613127472308381,-0.3494348402916473,0.005633696870757576,0.35297763729953646],"central_ring2.png":[-0.613127472308381,-0.3494348402916473,0.005633696870757576,0.35297763729953646],"central_ring3.png":[-0.613127472308381,-0.3494348402916473,0.005633696870757576,0.35297763729953646],"central_base.png":[-0.613127472308381,-0.3494348402916473,0.005633696870757576,0.35297763729953646],"central_charged.png":[-0.613127472308381,-0.3494348402916473,0.005633696870757576,0.35297763729953646],"sub_pod_0.png":[-0.32345387856165564,-0.4158976149559021,0.21904612143834434,0.27660238504409795],"sub_pod_1.png":[-0.3240331784884135,-0.27671950578689575,0.21846682151158653,0.39911382754643754],"sub_pod_2.png":[-0.23602456013361617,-0.38227596680323284,0.29564210653305056,0.24022403319676722],"sub_pod_3.png":[-0.23362398147583008,-0.23831090609232586,0.2930426851908366,0.39002242724100744],"sub_pod_4.png":[-0.3719777623812358,-0.3705489305655162,0.33885557095209756,0.34361773610115054],"sub_pod_5.png":[-0.3513914314905803,-0.3435873675346375,0.3386085685094198,0.37057929913202925]};
const assetsPromise=Promise.all(names.map(async name=>{const img=new Image();img.src=new URL('assets/'+name,location.href).href;await img.decode();const surf=surface(img.naturalWidth,img.naturalHeight);surf.c.drawImage(img,0,0);images.set(name,surf.canvas);footprints.set(name,bakedFootprints[name]);})).then(()=>{assetsReady=true;return{count:images.size}});
assetsPromise.catch(()=>{});
function preloadAssets(){return assetsPromise;}
const easeInOutCubic=u=>{u=clamp(u);return u<.5?4*u*u*u:1-(-2*u+2)**3/2;};
const easeOutCubic=u=>1-(1-clamp(u))**3;
function charge(t){return smooth((t-2600)/1600);}
function overflowLevel(t){return t<3500?0:smooth((t-3500)/1450);}
// Pre-launch "グググ" zoom-in build-up (3800..5000ms -> up to +7.8% zoom) that snaps open on launch (5000..5240ms).
function preLaunchZoom(t,reduced=false){
  if(reduced||t<3600||t>=5260)return 1;
  if(t<=5000)return 1+.078*Math.pow(smooth((t-3600)/1400),1.5);
  return 1+.078*(1-easeOutCubic((t-5000)/260));
}
// Pre-launch "グググ" accelerating screen shake (2600..5000ms, peaking at ±7.8px right before launch).
function preLaunchShake(t,reduced=false){
  if(reduced||t<2600||t>=5250)return {x:0,y:0,amp:0};
  const build=t<=5000?smooth((t-2600)/900)*(.12+.88*Math.pow(smooth((t-3550)/1450),1.75)):(1-easeOutCubic((t-5000)/250))*.6;
  const amp=7.8*build;
  return {
    x:amp*(.64*Math.sin(t*.23)+.36*Math.cos(t*.41)),
    y:amp*(.64*Math.cos(t*.29)+.36*Math.sin(t*.37)),
    amp
  };
}
// Immediate camera acceleration at 5000ms, high-speed chase 5320..8000ms, deceleration 8000..9300ms into a slow inertial float (9300..15000ms).
function camera(t){
  if(t<=5000)return {position:0,speed:0};
  const V=2.6,vDrift=.045;
  if(t<5320){const u=(t-5000)/320;return {position:V*.32*(u**3-.5*u**4),speed:V*smooth(u)};}
  if(t<=8000)return {position:V*.16+V*(t-5320)/1000,speed:V};
  if(t<9300){
    const u=(t-8000)/1300,s=smooth(u);
    const pos8000=V*.16+V*2.68;
    // Integral of mix(V, vDrift, smooth(u)) over 1.3s
    const integral=1.3*(V*(u-u**3+.5*u**4)+vDrift*(u**3-.5*u**4));
    return {position:pos8000+integral,speed:mix(V,vDrift,s)};
  }
  const pos9300=V*2.84+1.3*.5*(V+vDrift);
  return {position:pos9300+vDrift*(t-9300)/1000,speed:vDrift};
}
// Beam head stays in-frame (~0.44F ahead of camera) during the 5.2s..8.0s chase, then outruns the decelerating camera and exits off-screen!
function beamDistance(t){
  if(t<5000)return 0;
  const cam=camera(t).position;
  if(t<=8000){
    const lead=.44*(1-Math.exp(-(t-5000)/70))+.022*Math.sin((t-5200)*.006);
    return cam+lead;
  }
  const cam8000=2.6*2.84,lead8000=.44*(1-Math.exp(-3000/70))+.022*Math.sin(2800*.006);
  const dt=(t-8000)/1000;
  return cam8000+lead8000+2.6*dt+.45*dt*dt;
}
// Extended thin-beam tail schedule: keeps the beam spanning the screen through 10.2s, then flows the long tapered tail out between 10.2s and 12.35s!
function beamTailDistance(t){
  if(t<=8200)return 0;
  if(t<=10400)return mix(5.80,8.42,smooth((t-8200)/2200));
  return 8.42+.62*(t-10400)/1000;
}
function lateral(t){
  if(t<=5050||t>=9300)return 0;
  const knots=[[5050,0],[5850,.15],[6750,-.14],[7650,.10],[8600,.025],[9300,0]];
  for(let i=1;i<knots.length;i++)if(t<knots[i][0])return mix(knots[i-1][1],knots[i][1],smooth((t-knots[i-1][0])/(knots[i][0]-knots[i-1][0])));
  return 0;
}
// Extended two-stage beam thinning (8000ms -> 12450ms): narrows to a sleek, persistent thin beam (9.2s..11.2s) before vanishing at 12.45s!
function beamThinFactor(t){
  if(t<5000)return 0;
  if(t<=8000)return 1;
  if(t<=9500)return mix(1,.36,smooth((t-8000)/1500));
  if(t<=11200)return mix(.36,.16,smooth((t-9500)/1700));
  if(t>=12450)return 0;
  return .16*Math.pow(1-smooth((t-11200)/1250),1.3);
}
function skyState(t,ar,reduced=false){
  const u=clamp(t/2200),v=easeInOutCubic(u),velocity=u>0&&u<1?12*(u<.5?u*u:(1-u)**2):0;
  const sh=preLaunchShake(t,reduced);
  return {azimuthDeg:168.4+46.4*v,elevationDeg:-43.2,slewRaw:u,slewProgress:v,slewVelocity:reduced?0:velocity,panX:-110*v+sh.x,panY:sh.y,shakeX:sh.x,shakeY:sh.y,shakeAmp:sh.amp,roll:0,streakDx:-16*velocity,streakDy:0,starStreakLength:reduced?0:16*velocity};
}
function compassDegToX(q,deg){return q.x+(deg-q.currentAz)*q.pxPerDeg;}
function compassDegToY(q,deg){return q.y+(deg-q.currentAz)*q.pxPerDeg;}
function skyAffine(s){return {a:1,b:0,c:0,d:1,e:s.sky.panX,f:s.sky.panY};}
function skyPoint(s,x,y){return {x:x+s.sky.panX,y:y+s.sky.panY};}
function applySky(c,s){c.translate(s.sky.panX,s.sky.panY);}
function sampleState({timeMs=0,fixture=fixtures[0],seed=37,width=390,height=844,reducedMotion=false}={}){
 const raw=clamp(Number(timeMs)||0,0,durationMs),W=Math.max(1,Number(width)||390),H=Math.max(1,Number(height)||844),reduced=!!(reducedMotion||fixture===fixtures[3]),t=reduced?8200:raw;
 if(fixture===fixtures[2]){const w=Math.floor(W/2),panels=[sampleState({timeMs:raw,fixture:fixtures[0],seed,width:w,height:H,reducedMotion:reduced}),sampleState({timeMs:raw,fixture:fixtures[1],seed,width:W-w,height:H,reducedMotion:reduced})];return {...panels[0],fixture,width:W,height:H,view:'compare',panels};}
 const ar=fixture===fixtures[1],S=Math.min(W,H)*.72,F=ar?W:H,cam=camera(t),u=clamp(t/2200),settle=clamp((t-1850)/350);
 const swayX=t>=2200||reduced?0:18*Math.sin(Math.PI*u)*(1-settle)+3*Math.sin(settle*2*Math.PI)*(1-settle),swayY=t>=2200||reduced?0:7*Math.sin(2*Math.PI*u)*(1-u);
 const axis=ar?Math.round(.50*H):Math.round(.50*W),cx=ar?Math.round(.26*W):axis,cy=ar?axis:.74*H,offset=S*.82*Math.hypot(.460651159286499-.4962487518787384,.25248610973358154-.4771971106529236);
 const Ex=ar?cx+offset+swayX:cx+swayX,Ey=ar?cy+swayY:cy-offset+swayY;
 const latScale=(ar?H:W)*.36,q=reduced?0:lateral(t),beamAxis=axis-q*latScale;
 const head=beamDistance(t),thin=beamThinFactor(t),tail=beamTailDistance(t),project=v=>(ar?Ex:Ey)+(ar?1:-1)*(v-cam.position)*F;
 const sky=skyState(t,ar,reduced),ep=earthPose(S,t,ar),zoom=preLaunchZoom(t,reduced);
 const earthScreen=ar?{x:cx+offset+ep.x-cam.position*F,y:cy}:{x:cx,y:cy-offset-ep.x+cam.position*F};
 const gateScroll=t<=5000?0:cam.position*F*.58,gateAlpha=t<=5050?1:1-smooth((t-5050)/950);
 const baseGateX=ar?Math.round(W-148*W/844):axis,baseGateY=ar?axis:Math.round(148*H/844);
 const gate={x:ar?baseGateX-gateScroll:baseGateX,y:ar?baseGateY:baseGateY+gateScroll,baseX:baseGateX,baseY:baseGateY,scrollPx:gateScroll,alpha:gateAlpha,openU:easeInOutCubic((t-4350)/450),width:84,orientation:ar?'vertical-rails':'horizontal-rails'};
 const consoleW=Math.min(Math.round(ar?.86*H:.90*W),660),phase=t<2200?'azimuth-slew-and-vernier':t<2400?'coaxial-vector-lock':t<4350?'three-ring-cascade':t<5000?'aperture-gate-and-gugugu-strain':t<8000?'tip-chase-with-lateral-sway':t<12450?'sustained-thin-beam-and-tapered-tail-exit':'lingering-plasma-embers-aftermath';
 const pods=collectorsState(S,t).map(p=>({...p,wingDeployment:smooth((t-(p.tLock-130))/260),supplyActive:t>=2400+p.k*140,screen:ar?{x:Ex+p.x-cam.position*F,y:Ey+p.y}:{x:Ex+p.y,y:Ey-p.x+cam.position*F}}));
 const clearance=Math.min(Math.hypot(cx-earthScreen.x,cy-earthScreen.y)-S*1.05,...pods.filter(p=>!p.behindEarth).map(p=>Math.hypot(p.screen.x-earthScreen.x,p.screen.y-earthScreen.y)-S*1.05));
 const afterglowFade=t<8800?0:smooth((t-8800)/900)*(1-.35*smooth((t-13200)/1800));
 return {timeMs:raw,visualTimeMs:t,fixture,width:W,height:H,seed:seed|0,view:ar?'ar':'web',scale:S,forwardScale:F,lateralScale:latScale,emitterX:Ex,emitterY:Ey,mainCenter:{x:cx+swayX,y:cy+swayY},emitterAxisX:ar?null:axis,beamAxisY:ar?axis:null,beamAxisScreen:beamAxis,beamAngleDeg:ar?0:-90,mainRollDeg:0,swayX,swayY,swayMagnitude:Math.hypot(swayX,swayY),preLaunchZoom:zoom,preLaunchShakeAmp:sky.shakeAmp,rcsSide:t>=50&&t<950?'left':t>=1650&&t<2300?'right':null,sky,gate,console:{x:ar?gate.x:W/2,y:gate.y,baseX:ar?baseGateX:W/2,baseY:baseGateY,alpha:gateAlpha,orientation:ar?'vertical-right':'horizontal-top',length:consoleW,width:ar?54:consoleW,height:ar?consoleW:54,pxPerDeg:.42*consoleW/46.4,tx:(ar?gate.x:W/2)+(214.80-sky.azimuthDeg)*(.42*consoleW/46.4),ty:gate.y+(214.80-sky.azimuthDeg)*(.42*consoleW/46.4),targetOffset:(214.80-sky.azimuthDeg)*(.42*consoleW/46.4),deltaAz:46.4*(1-sky.slewProgress),currentAz:sky.azimuthDeg,vernier:t>=1650&&t<2200,locked:t>=2200,textUpright:true},phase,ringStage:t<2600?0:t<3180?1:t<3760?2:3,flashActive:!reduced&&Math.floor(raw*30/1000)===150,overflow:overflowLevel(t),sightLaserActive:t>=4550&&t<5000,sightLaserWidth:1.5,beamActive:t>=5000&&t<12450&&thin>.002,beamThinFactor:thin,beamHeadScreen:project(head),beamTailScreen:project(tail),beamHead:head,beamTail:tail,cameraPosition:cam.position,cameraSpeed:cam.speed,cameraLateral:q,phaseRingCount:t>=5000&&t<8500?Math.floor((t-5000)/250)+1:0,warpMoteCount:0,beamLayers:['pure-white-spine','additive-magenta-bloom-and-core-streaks','plasma-tendrils-and-sparks','anisotropic-lens-flare-and-shock-veil'],wakeActive:t>=8800&&t<=15000,afterglowEmberCount:t>=9000?68:0,afterglowFade,purified:false,completionText:'',warningActive:false,reducedMotion:reduced,representative:reduced,hwCue:'PREVIEW_ONLY // SILENT // NO HARDWARE OUTPUT',orbitalRadius:S*1.27,maxAltitudeDeviationPx:0,earthClearancePx:clearance,earthPose:ep,earthRadius:S*1.05,earthCenter:earthScreen,earthCenterDriftPx:0,orbitGuideLines:false,chargedAlpha:charge(t),collectors:pods};
}
function surface(w,h){const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;return {canvas,c:canvas.getContext('2d',{willReadFrequently:true})};}
function line(c,x,y,X,Y,col,w=1){c.beginPath();c.moveTo(x,y);c.lineTo(X,Y);c.strokeStyle=col;c.lineWidth=w;c.stroke();}
function glow(c,x,y,r,col,alpha=1){if(r<=0)return;c.save();c.globalAlpha*=alpha;const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00');c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r);c.restore();}
function sprites(){const a=['#ff174d','#ce16bd','#7022c7'].map(col=>{const b=surface(64,64);glow(b.c,32,32,31,col);return b.canvas;});a.corona=surface(1024,192);return a;}
function starfield(c,s){
 const {width:W,height:H,seed}=s,ar=s.view==='ar',F=s.forwardScale;
 const g=c.createRadialGradient(W*.5,H*.3,0,W*.5,H*.4,Math.max(W,H));g.addColorStop(0,'#080e22');g.addColorStop(1,'#01030a');c.fillStyle=g;c.fillRect(0,0,W,H);
 c.save();
 const nebChase=s.cameraPosition*F*.12;
 for(let i=0;i<8;i++){
  const x=rnd(seed,8000+i*2)*W+s.sky.panX-(ar?nebChase:0),y=rnd(seed,8001+i*2)*H+s.sky.panY+(ar?0:nebChase);
  glow(c,x,y,Math.max(W,H)*(.12+.12*rnd(seed,i)),i%2?'#40155a14':'#173c6314');
 }
 const spanW=W*3,spanH=H*3;
 for(let i=0;i<220;i++){
  const id=i*7,layer=i%3,parallax=[.18,.44,.85][layer],chaseShift=s.cameraPosition*F*parallax,latShift=s.cameraLateral*s.lateralScale*parallax;
  const baseX=(rnd(seed,id)*spanW)+s.sky.panX-(ar?chaseShift:latShift);
  const baseY=(rnd(seed,id+1)*spanH)+s.sky.panY+(ar?-latShift:chaseShift);
  const pX=((baseX%spanW)+spanW)%spanW-W,pY=((baseY%spanH)+spanH)%spanH-H;
  if(pX<-40||pX>W+40||pY<-40||pY>H+40)continue;
  const r=(.35+rnd(seed,id+3)*.85)*(.8+.2*layer);
  c.globalAlpha=.28+rnd(seed,id+2)*.66;
  const chaseStreak=!s.reducedMotion&&s.cameraSpeed>.12?s.cameraSpeed*[3.5,11,24][layer]*(.65+.5*rnd(seed,id+4)):0;
  if(s.sky.starStreakLength>0){
   line(c,pX,pY,pX+s.sky.streakDx,pY+s.sky.streakDy,'#a8cce8',r*.85);
  }else if(chaseStreak>1.2){
   const dx=ar?chaseStreak:0,dy=ar?0:-chaseStreak;
   const sg=c.createLinearGradient(pX,pY,pX+dx,pY+dy);
   const col=layer===2&&i%5===0?'#e0c8ff':'#cce4ff';
   sg.addColorStop(0,col);sg.addColorStop(1,'rgba(140,180,240,0)');
   line(c,pX,pY,pX+dx,pY+dy,sg,Math.max(.65,r*.9));
   c.beginPath();c.arc(pX,pY,r*.7,0,TAU);c.fillStyle='#ffffff';c.fill();
  }else{
   c.beginPath();c.arc(pX,pY,r,0,TAU);c.fillStyle='#c4d8f1';c.fill();
  }
 }
 if(s.timeMs<2350){c.save();applySky(c,s);c.globalAlpha=.10*(1-smooth((s.timeMs-1850)/500));c.strokeStyle='#00f0ff';c.lineWidth=.6;c.setLineDash([3,9]);for(let k=-2;k<6;k++){line(c,k*W/4,-H,k*W/4,2*H,'#00f0ff',.6);line(c,-W,k*H/4,2*W,k*H/4,'#00f0ff',.6);}c.restore();}
 c.restore();
}
function noise(seed,x,y){const X=Math.floor(x),Y=Math.floor(y),u=smooth(x-X),v=smooth(y-Y),h=(a,b)=>rnd(seed,Math.imul(a,374761393)^Math.imul(b,668265263));return mix(mix(h(X,Y),h(X+1,Y),u),mix(h(X,Y+1),h(X+1,Y+1),u),v);}
function fbm(seed,x,y){let n=0,a=.54;for(let k=0;k<5;k++){n+=a*noise(seed+k*101,x,y);x=x*2.03+13.7;y=y*2.03-9.2;a*=.48;}return n;}
function earthTextures(seed){const N=440,base=surface(N,N),cloud=surface(N,N),b=base.c.createImageData(N,N),cl=cloud.c.createImageData(N,N);for(let y=0;y<N;y++)for(let x=0;x<N;x++){const nx=(x+.5-N/2)/(N/2),ny=(y+.5-N/2)/(N/2),rr=nx*nx+ny*ny;if(rr>=1)continue;const z=Math.sqrt(1-rr),lon=Math.atan2(nx,z),lat=Math.asin(ny),u=lon*2.05+8.7,v=lat*2.6+5.3,wx=fbm(seed+17,u*.72,v*.72)-.5,wy=fbm(seed+41,u*.72+9,v*.72)-.5,ln=fbm(seed,u+wx*.95,v+wy*.8),land=smooth((ln-.455)/.065),coast=1-smooth(Math.abs(ln-.472)/.035),day=smooth((nx*.72-ny*.40+z*.32+.17)/.86),light=.14+.48*day,terrain=fbm(seed+53,u*4,v*4),o=(y*N+x)*4;b.data[o]=(7+land*(10+terrain*8))*light;b.data[o+1]=(22+land*(8+terrain*8))*light;b.data[o+2]=(60+z*27-land*12)*light;const population=fbm(seed+97,u*9,v*9),city=rnd(seed+313,y*N+x);if(land>.26&&day<.72&&population>.48&&city>(coast>.5?.91:.983)){const a=(1-day)*(.4+.6*city);b.data[o]=mix(b.data[o],238,a);b.data[o+1]=mix(b.data[o+1],153,a);b.data[o+2]=mix(b.data[o+2],54,a);}b.data[o+3]=255;const spin=lat*1.45,dx=u-10.1,dy=v-5,twist=1.1*Math.exp(-(dx*dx+dy*dy)*.42),cs=Math.cos(twist+spin*.13),sn=Math.sin(twist+spin*.13),cu=dx*cs-dy*sn+10.1+wx*1.8,cv=dx*sn+dy*cs+5+wy*1.45,field=fbm(seed+151,cu*2.7,cv*2.7),gaps=fbm(seed+211,u*1.7-4,v*1.7+6),density=smooth((field-.43)/.19)*smooth((gaps-.29)/.27);cl.data[o]=34;cl.data[o+1]=76;cl.data[o+2]=145;cl.data[o+3]=density*(.32+.68*day)*175;}base.c.putImageData(b,0,0);cloud.c.putImageData(cl,0,0);for(let y=1;y<N-1;y+=2)for(let x=1;x<N-1;x+=2){const o=(y*N+x)*4;if(b.data[o]>90&&b.data[o+1]>65&&b.data[o+2]<75)glow(base.c,x,y,2.7,'#e69a3528');}return {base:base.canvas,cloud:cloud.canvas};}
function earth(c,s,t,textures){const S=s.scale,r=s.earthRadius,reflection=smooth((t-2600)/1600);c.save();const ep=s.earthPose;c.translate(ep.x,ep.y);
 for(const [w,col]of [[.09,'#124ac015'],[.042,'#2168e32b'],[.014,'#22bded77'],[.003,'#a4efffc0']]){c.beginPath();c.arc(0,0,r,0,TAU);c.lineWidth=S*w;c.strokeStyle=col;c.stroke();}
 c.save();c.beginPath();c.arc(0,0,r,0,TAU);c.clip();
 c.save();c.rotate(ep.rotation);c.drawImage(textures.base,-r,-r,2*r,2*r);c.restore();
 c.save();c.rotate(ep.rotation*1.18);c.drawImage(textures.cloud,-r,-r,2*r,2*r);c.restore();
 c.save();c.globalAlpha=.26;c.rotate(ep.rotation*1.32-.04);c.drawImage(textures.cloud,-r*1.007,-r*1.007,r*2.014,r*2.014);c.restore();
 if(reflection>0){const g=c.createLinearGradient(r*.3,0,r,0);g.addColorStop(0,'#b81b8600');g.addColorStop(1,'#d82a9e35');c.globalAlpha=reflection;c.fillStyle=g;c.fillRect(-r,-r,2*r,2*r);}
 c.restore();
 if(reflection>0){c.save();c.globalAlpha=reflection;for(const [w,col]of [[.07,'#991d9420'],[.026,'#e62aa84a'],[.003,'#ef70d4b0']]){c.beginPath();c.arc(0,0,r,-.8,.8);c.strokeStyle=col;c.lineWidth=S*w;c.stroke();}c.restore();}
 c.restore();}
function meta(name){return manifest.assets.find(a=>a.file===name);}
function sprite(c,name,size,uv,alpha=1){const img=images.get(name);if(!img)return;c.save();c.globalAlpha*=alpha;c.drawImage(img,-uv[0]*size,-uv[1]*size,size,size);c.restore();}
function gasJet(c,x,y,angle,length,width,power){if(power<=0)return;c.save();c.translate(x,y);c.rotate(angle);c.globalAlpha*=power;const g=c.createLinearGradient(0,0,length,0);g.addColorStop(0,'#efffff');g.addColorStop(.2,'#83eaffbb');g.addColorStop(1,'#00bfff00');c.fillStyle=g;c.beginPath();c.moveTo(0,-width*.18);c.lineTo(length,-width);c.lineTo(length,width);c.lineTo(0,width*.18);c.closePath();c.fill();c.restore();}
function propulsionJet(c,p,S,t,seed,rx,ry,jetAngle){
 if(!p.thrusterJetActive||p.thrusterPower<=0)return;
 const power=p.thrusterPower;
 const len=S*(.16+.06*Math.sin(t*.07+p.k))*p.scale*power,w=S*.024*p.scale*(.8+.2*power);
 c.save();c.translate(rx,ry);c.rotate(jetAngle);c.globalCompositeOperation='lighter';
 const gOuter=c.createLinearGradient(0,0,len,0);
 gOuter.addColorStop(0,'rgba(120,240,255,0.85)');gOuter.addColorStop(.28,'rgba(0,210,255,0.55)');gOuter.addColorStop(.68,'rgba(30,110,255,0.20)');gOuter.addColorStop(1,'rgba(10,40,180,0)');
 c.fillStyle=gOuter;c.beginPath();c.moveTo(0,-w*.28);c.quadraticCurveTo(len*.35,-w*1.15,len,0);c.quadraticCurveTo(len*.35,w*1.15,0,w*.28);c.closePath();c.fill();
 const gInner=c.createLinearGradient(0,0,len*.52,0);
 gInner.addColorStop(0,'#ffffff');gInner.addColorStop(.45,'#a8f8ff');gInner.addColorStop(1,'rgba(0,240,255,0)');
 c.fillStyle=gInner;c.beginPath();c.moveTo(0,-w*.16);c.lineTo(len*.52,0);c.lineTo(0,w*.16);c.closePath();c.fill();
 glow(c,0,0,w*1.6,'#80f4ff',.85*power);
 for(let i=0;i<6;i++){
  const u=((t*.0065+i/6+rnd(seed,p.k*71+i))%1),px=len*(.18+.95*u),py=(rnd(seed,p.k*97+i)-.5)*w*1.7*u,pr=Math.max(.5,S*.0038*(1-u)*p.scale);
  c.globalAlpha=(1-u)*.75*power;c.fillStyle=i%2?'#d8ffff':'#38e8ff';c.beginPath();c.arc(px,py,pr,0,TAU);c.fill();
 }
 c.restore();
}
function ringLocal(S,i){const m=meta('central_ring0.png'),uv=m.muzzle_uv,r=m[`ring_${i}_uv`],a=-Math.atan2(uv[1]-m.origin_uv[1],uv[0]-m.origin_uv[0]),x=(r[0]-uv[0])*S*.82,y=(r[1]-uv[1])*S*.82;return {x:x*Math.cos(a)-y*Math.sin(a),y:x*Math.sin(a)+y*Math.cos(a)};}
function central(c,S,t,seed=37){if(!assetsReady)return;const m=meta('central_ring0.png'),uv=m.muzzle_uv,a=-Math.atan2(uv[1]-m.origin_uv[1],uv[0]-m.origin_uv[0]);c.save();c.rotate(a);sprite(c,'central_ring0.png',S*.82,uv);
 for(let i=1;i<=3;i++)sprite(c,`central_ring${i}.png`,S*.82,uv,smooth((t-[0,2600,3180,3760][i])/180));
 c.restore();
 const over=overflowLevel(t);
 for(let i=0;i<3;i++){
  const on=smooth((t-[2600,3180,3760][i])/320);if(on<=0)continue;
  const p=ringLocal(S,i),pulse=.65+.35*Math.sin(t*.014+i*1.4)+.55*over;
  glow(c,p.x,p.y,S*(.048+.032*over),'#ff1eadcc',Math.min(1,on*pulse));
  c.save();c.globalCompositeOperation='lighter';c.globalAlpha=Math.min(1,on*(.55+.45*over));
  c.strokeStyle=i===2&&over>.5?'#ffffff':'#ff6bda';c.lineWidth=1+1.2*over;
  c.beginPath();c.ellipse(p.x,p.y,S*(.012+.006*over),S*(.07+.018*over),0,0,TAU);c.stroke();
  c.restore();
 }
 if(over>0){
  c.save();c.globalCompositeOperation='lighter';
  const bucket=Math.floor(t/45);
  for(let k=0;k<8;k++){
   const ringIdx=k%3,rp=ringLocal(S,ringIdx),side=k%2?1:-1;
   const x0=rp.x+(rnd(seed,bucket*41+k)-.5)*S*.04,y0=rp.y+side*S*(.03+.04*rnd(seed,bucket*53+k));
   const x1=mix(x0,0,.45+.45*rnd(seed,bucket*67+k)),y1=y0+side*S*(.025+.055*over*(rnd(seed,bucket*79+k)-.2));
   const xm=(x0+x1)*.5+(rnd(seed,bucket*89+k)-.5)*S*.03,ym=(y0+y1)*.5+side*S*.028*over;
   const a=over*(.55+.4*rnd(seed,bucket*97+k)),col=k%4===0?'#00f0ff':k%2?'#ffffff':'#ff45d8';
   c.beginPath();c.moveTo(x0,y0);c.lineTo(xm,ym);c.lineTo(x1,y1);
   c.globalAlpha=a*.32;c.strokeStyle='#ff1ead';c.lineWidth=4.2;c.stroke();
   c.globalAlpha=a;c.strokeStyle=col;c.lineWidth=k%2?1.3:.9;c.stroke();
  }
  for(let j=0;j<18;j++){
   const u=((t*.0024+j/18)%1),x=mix(-S*.22,S*.03,u),y=(rnd(seed,9100+j)-.5)*S*.14*(1-.5*u);
   const r=S*(.0025+.004*over)*(1-.4*u);
   glow(c,x,y,r*4,j%5===0?'#00f0ff':'#ff2aa3',over*(1-u)*.85);
   c.globalAlpha=over*(1-u);c.fillStyle='#ffffff';c.beginPath();c.arc(x,y,r,0,TAU);c.fill();
  }
  c.restore();
 }
}
function compressionCore(c,s,t){
 if(t<3400)return;
 const S=s.scale,power=smooth((t-3400)/1500),finalSurge=smooth((t-4400)/600);
 c.save();c.globalCompositeOperation='lighter';
 for(let r=0;r<4;r++){
  const cycle=((t-1800)/520+r/4)%1,rad=S*(.16+.09*power)*(1-cycle*.75);
  c.globalAlpha=power*Math.sin(Math.PI*cycle)*(.45+.55*power);
  c.strokeStyle=r===0?'#00f0ff':r%2?'#ff1ead':'#ffd6ff';
  c.lineWidth=Math.max(.8,S*(.003+.002*finalSurge));
  c.beginPath();c.ellipse(0,0,rad*.38,rad,0,0,TAU);c.stroke();
 }
 const flare=S*(.38+.32*finalSurge)*power*(.95+.10*Math.sin(t*.11));
 if(flare>0){
  for(const [width,len,rgb,opacity]of [[.028,1.1,'255,23,107',.24],[.014,1,'255,30,173',.52],[.0055,.92,'0,240,255',.78],[.0028,.65,'255,255,255',.96]]){
   const flareW=flare*len,w=S*width*(1+.55*finalSurge),g=c.createLinearGradient(0,-flareW,0,flareW);
   for(const [u,a]of [[0,0],[.15,.03],[.32,.24],[.45,.72],[.5,1],[.55,.72],[.68,.24],[.85,.03],[1,0]])g.addColorStop(u,`rgba(${rgb},${a*opacity*power})`);
   c.fillStyle=g;c.beginPath();c.moveTo(0,-flareW);c.bezierCurveTo(w*.08,-flareW*.5,w,-flareW*.12,w,0);c.bezierCurveTo(w,flareW*.12,w*.08,flareW*.5,0,flareW);c.bezierCurveTo(-w*.08,flareW*.5,-w,flareW*.12,-w,0);c.bezierCurveTo(-w,-flareW*.12,-w*.08,-flareW*.5,0,-flareW);c.closePath();c.fill();
  }
 }
 glow(c,0,0,S*(.045+.085*power+.075*finalSurge),'#ff176b',.88*power);
 glow(c,0,0,S*(.025+.050*finalSurge),'#ff70df',.96*power);
 glow(c,0,0,S*(.014+.028*finalSurge),'#ffffff',1);
 c.restore();
}
function envelope(x,tail,head,S){return smooth((x-tail)/(S*.14))*smooth((head-x)/(S*.05));}
function knot(c,x,y,rx,ry,col,alpha=1){if(rx<=0||ry<=0)return;c.save();c.translate(x,y);c.scale(rx,ry);glow(c,0,0,1,col,alpha);c.restore();}
function ellipse(c,x,y,rx,ry,color,w=1){if(rx<=0||ry<=0)return;c.beginPath();c.ellipse(x,y,rx,ry,0,0,TAU);c.strokeStyle=color;c.lineWidth=w;c.stroke();}
function shockVolume(c,x,y,rx,ry,S,p,pink,alpha=1,rotation=0){
 if(rx<=0||ry<=0||alpha<=0)return;c.save();c.translate(x,y);c.rotate(rotation);c.globalCompositeOperation='lighter';c.lineCap='round';
 const color=pink?'#ff1ead':'#00dcff',edge=pink?'#ff66cc':'#3cf4ff',base=c.globalAlpha*alpha;
 const layers=[[S*.024*(1-.35*p),.10],[S*.009*(1-.25*p),.28],[S*.0032,.65],[S*.0012,.88]];
 for(let layer=0;layer<layers.length;layer++){
  const [width,opacity]=layers[layer];
  for(const front of [false,true]){
   c.beginPath();c.ellipse(0,0,rx,ry,0,front?-Math.PI/2:Math.PI/2,front?Math.PI/2:Math.PI*1.5);
   c.globalAlpha=base*opacity*(front?1:.38);c.lineWidth=width;
   const g=c.createLinearGradient(0,-ry,0,ry);g.addColorStop(0,edge);g.addColorStop(.35,layer>1?edge:color);g.addColorStop(.7,color);g.addColorStop(1,edge);c.strokeStyle=g;c.stroke();
  }
 }
 c.globalAlpha=base;
 for(const sign of [-1,1]){const col=sign<0?'#ff5ec4':'#38f2ff';glow(c,0,sign*ry,S*(.018-.005*p),col,.55);knot(c,0,sign*ry,S*.015,S*.0035,col,.75);}
 c.restore();
}
function launchShock(c,s){
 const u=(s.timeMs-5000)/750;if(u<0||u>=1)return;const S=s.scale,r=S*.66*easeOutCubic(u);
 for(let i=0;i<3;i++){const f=1-i*.10;shockVolume(c,0,0,Math.max(1,r*.25*f),Math.max(1,r*f),S,u,i%2===0,(1-u)**1.5*(i?.56:1));}
}
const wingMasks=[
 [{h:[.33,.46],p:[[.08,.29],[.33,.36],[.33,.54],[.08,.45]]},{h:[.46,.39],p:[[.44,.36],[.52,.28],[.57,.36],[.50,.42]]}],
 [{h:[.67,.46],p:[[.67,.36],[.92,.29],[.92,.45],[.67,.54]]},{h:[.54,.39],p:[[.48,.28],[.56,.36],[.50,.42],[.43,.36]]}],
 [{h:[.32,.62],p:[[.11,.60],[.36,.58],[.40,.69],[.15,.74]]},{h:[.41,.46],p:[[.36,.36],[.46,.39],[.46,.48],[.36,.48]]}],
 [{h:[.68,.62],p:[[.64,.58],[.89,.60],[.85,.74],[.60,.69]]},{h:[.59,.46],p:[[.54,.39],[.64,.36],[.64,.48],[.54,.48]]}],
 [{h:[.30,.72],p:[[.08,.80],[.31,.69],[.43,.75],[.18,.93]]},{h:[.34,.51],p:[[.27,.46],[.39,.46],[.39,.55],[.29,.55]]}],
 [{h:[.70,.72],p:[[.69,.69],[.92,.80],[.82,.93],[.57,.75]]},{h:[.66,.51],p:[[.61,.46],[.73,.46],[.71,.55],[.61,.55]]}]
];
function podSprite(c,name,size,uv,k,deploy){if(deploy>=1){sprite(c,name,size,uv);return;}const masks=wingMasks[k],path=m=>{for(let j=0;j<m.p.length;j++){const p=m.p[j],x=(p[0]-uv[0])*size,y=(p[1]-uv[1])*size;if(j)c.lineTo(x,y);else c.moveTo(x,y);}c.closePath();};c.save();c.beginPath();c.rect(-uv[0]*size,-uv[1]*size,size,size);for(const m of masks)path(m);c.clip('evenodd');sprite(c,name,size,uv);c.restore();for(const m of masks){c.save();const hx=(m.h[0]-uv[0])*size,hy=(m.h[1]-uv[1])*size;c.translate(hx,hy);const f=.12+.88*deploy;c.scale(f,f);c.translate(-hx,-hy);c.beginPath();path(m);c.clip();sprite(c,name,size,uv);c.restore();}}
function collectors(c,s,t,filter=null){
 if(!assetsReady)return;const S=s.scale,over=overflowLevel(t);
 for(const p of collectorsState(S,t)){
  if(filter==='far'&&p.layer!=='far')continue;
  if(filter==='mid'&&p.layer!=='mid')continue;
  if(filter==='near'&&p.layer!=='near')continue;
  const assetIdx=p.assetIndex??p.k,name=`sub_pod_${assetIdx}.png`,m=meta(name),size=S*.24*p.scale,uv=m.origin_uv,feed=m.feed_uv,rear=m.rear_uv||[1-feed[0],1-feed[1]];
  const native=Math.atan2(feed[1]-uv[1],feed[0]-uv[0]),angle=p.heading-native,co=Math.cos(angle),si=Math.sin(angle);
  const fdx=(feed[0]-uv[0])*size,fdy=(feed[1]-uv[1])*size,fx=p.x+co*fdx-si*fdy,fy=p.y+si*fdx+co*fdy;
  const rdx=(rear[0]-uv[0])*size,rdy=(rear[1]-uv[1])*size,rx=p.x+co*rdx-si*rdy,ry=p.y+si*rdx+co*rdy;
  const jetAngle=Math.atan2(ry-fy,rx-fx);
  propulsionJet(c,p,S,t,s.seed,rx,ry,jetAngle);
  const deploy=smooth((t-(p.tLock-130))/260);
  c.save();c.translate(p.x,p.y);c.rotate(angle);podSprite(c,name,size,uv,assetIdx,deploy);c.restore();
  const brake=p.u>=.66&&t<p.tLock+130?Math.sin(Math.PI*clamp((p.u-.66)/.34))+.22*(t>=p.tLock?1:0):0;
  if(brake>0){
   gasJet(c,fx,fy,p.travel,S*.12*p.scale,S*.016*p.scale,Math.min(1,brake));
   const sideSign=p.k%2?1:-1;
   gasJet(c,p.x,p.y,p.heading+sideSign*Math.PI/2,S*.068*p.scale,S*.011*p.scale,Math.min(1,brake*.75));
  }
  const start=2400+p.k*140,connect=clamp((t-start)/120);
  if(connect>0){
   c.save();c.globalCompositeOperation='lighter';
   const boost=1+.45*over;
   for(const [color,w]of [['#ff1ead38',8*boost],['#ff1eadb0',3.2*boost],['#ffffff',1.1]])line(c,fx,fy,fx*(1-connect),fy*(1-connect),color,w);
   for(let j=0;j<4;j++){const flow=((t-start)/(150-35*over)+j/4)%1;glow(c,fx*(1-flow),fy*(1-flow),3.4*boost,'#ffe3ff',Math.sin(Math.PI*flow));}
   c.restore();
  }
 }
}
function physicalGate(c,s,x,y,ar=false){const t=s.visualTimeMs,u=s.gate.openU,slit=42*u,lock=s.console.locked;c.save();c.translate(x,y);if(ar)c.rotate(Math.PI/2);const col=u>0?'#ff77e9':lock?'#57efff':'#ef8b63';
 for(const sign of [-1,1]){const inner=sign*slit;c.fillStyle='#091324';c.strokeStyle='#2f697a';c.lineWidth=1;c.beginPath();c.rect(sign<0?inner-34:inner,-27,34,54);c.fill();c.stroke();line(c,inner,-26,inner,26,col,u>0?3:1.3);line(c,inner+sign*5,-22,inner+sign*5,22,'#dffaff',.65);for(let j=0;j<3;j++)line(c,inner+sign*(13+j*6),-17,inner+sign*(13+j*6),-6,'#5a7787',1);if(u>0)glow(c,inner,0,22,'#ff38c955',1);}
 if(!u&&lock){c.fillStyle='#aaffff';c.font='18px monospace';c.textAlign='center';if(!ar)c.fillText('【 ◆ 】',0,6);else{c.save();c.rotate(Math.PI/4);c.fillRect(-4,-4,8,8);c.restore();}}c.restore();}
function statusLines(c,s,lines,y,col='#9be4f0',alpha=1){if(alpha<=.002)return;c.save();c.globalAlpha*=alpha;c.textAlign='center';c.font=`${s.width<240?9.5:s.width<500?10:12}px monospace`;c.fillStyle=col;for(let i=0;i<lines.length;i++)c.fillText(lines[i],s.width/2,y+i*15);c.restore();}
function verticalCompass(c,s){
 const {console:q,visualTimeMs:t}=s;if(q.alpha<=.002)return;
 const {x,y}=q,len=q.length,top=y-len/2,bottom=y+len/2,slit=42*s.gate.openU;
 c.save();c.globalAlpha*=q.alpha;c.fillStyle='#050d1ae8';c.strokeStyle='#346375';c.lineWidth=1;
 for(const sign of [-1,1]){const a=sign<0?top:y+slit,b=sign<0?y-slit:bottom;c.fillRect(x-27,a,54,b-a);c.strokeRect(x-27,a,54,b-a);}
 c.font='10px monospace';c.textAlign='left';const halfSpan=len/(2*q.pxPerDeg);
 for(let deg=Math.ceil((q.currentAz-halfSpan)/5)*5;deg<=q.currentAz+halfSpan;deg+=5){const yy=compassDegToY(q,deg),d=yy-y,major=deg%15===0;if(Math.abs(d)<slit||Math.abs(d)>len/2-2)continue;line(c,x-3,yy,x+(major?15:10),yy,major?'#7db4c5':'#38586c');if(major&&Math.abs(d)>=slit+18&&Math.abs(d)<=len/2-18){c.fillStyle='#9cbfcb';c.fillText(`${deg}°`,x+33,yy+3);}}
 if(q.vernier){for(let deg=Math.ceil(q.currentAz-8);deg<=q.currentAz+8;deg++){const yy=compassDegToY(q,deg);line(c,x-12,yy,x+(deg%5?4:10),yy,'#bbf6ff',.8);}}
 if(!q.locked){const ty=compassDegToY(q,214.80),g=c.createLinearGradient(0,y,0,Math.max(y+.1,ty));g.addColorStop(0,'#f5b84525');g.addColorStop(1,'#ff354080');c.fillStyle=g;c.fillRect(x-9,y,18,ty-y);c.textAlign='center';c.font='11px monospace';c.fillStyle='#ffb058';for(let i=0;i<3;i++){const yy=y+((q.targetOffset-(t*.025+i*q.targetOffset/3))%Math.max(1,q.targetOffset)+q.targetOffset)%Math.max(1,q.targetOffset);if(yy>y+8&&yy<ty-8)c.fillText('▲',x,yy+4);}c.fillStyle='#ff5a65';c.font='16px monospace';c.fillText('◀',x+19,ty+5);
  c.textAlign='right';c.font='11px monospace';c.fillStyle='#ff8b94';const labelY=clamp(ty-8,24,s.height-38),labelX=x-40,labelWidth=Math.max(1,labelX-12);c.fillText('PROXIMA b [214.80°]',labelX,labelY,labelWidth);c.fillText(`[Δ+${q.deltaAz.toFixed(1)}°]`,labelX,labelY+15,labelWidth);
 }
 if(s.gate.openU===0){c.textAlign='center';c.fillStyle='#ffffff';c.font='16px monospace';c.fillText('▶',x-19,y+5);}
 if(q.locked)physicalGate(c,s,x,y,true);
 if(t>=2200&&t<2500){const f=1-clamp((t-2200)/300);line(c,x,top,x,bottom,`rgba(130,255,255,${f})`,2);glow(c,x,y,60,'#00f0ff66',f);}
 const lines=t>=4350?['⚡ APERTURE GATE OPEN','// FIRING CORRIDOR','UNLOCKED ⚡']:q.locked?['COAXIAL VECTOR LOCKED','AZ 214.80° / EL -43.20°']:q.vernier?['FINE VERNIER LOCK',`AZ ${q.currentAz.toFixed(2)}° → 214.80°`]:['AZIMUTH CONSOLE','// VECTOR SLEW',`AZ ${q.currentAz.toFixed(2)}° → 214.80°`];
 c.textAlign='right';c.font='11px monospace';c.fillStyle=t>=4350?'#ffc5f3':q.locked||q.vernier?'#bbf6ff':'#efb481';for(let i=0;i<lines.length;i++)c.fillText(lines[i],x-40,Math.max(22,top+15)+i*16,Math.max(1,x-52));c.restore();
}
function compass(c,s){if(s.view==='ar'){verticalCompass(c,s);return;}const {console:q,visualTimeMs:t}=s;if(q.alpha<=.002)return;const x=q.x,y=q.y,w=q.width,left=x-w/2,right=x+w/2;
 c.save();c.globalAlpha*=q.alpha;c.fillStyle='#050d1ae8';c.strokeStyle='#346375';c.lineWidth=1;
 if(s.view==='web'&&q.locked){const slit=42*s.gate.openU;for(const sign of [-1,1]){const a=sign<0?left:x+slit,b=sign<0?x-slit:right;c.fillRect(a,y-27,b-a,54);c.strokeRect(a,y-27,b-a,54);}}
 else {c.fillRect(left,y-27,w,54);c.strokeRect(left,y-27,w,54);}
 c.save();c.beginPath();c.rect(left+2,y-26,w-4,52);c.clip();c.font='9.5px monospace';c.textAlign='center';
 const degToX=deg=>compassDegToX(q,deg),halfSpan=w/(2*q.pxPerDeg);
 for(let deg=Math.ceil((q.currentAz-halfSpan)/5)*5;deg<=q.currentAz+halfSpan;deg+=5){const xx=degToX(deg),major=deg%15===0;if(Math.abs(xx-x)<42*s.gate.openU)continue;line(c,xx,y+3,xx,y+(major?15:10),major?'#7db4c5':'#38586c',1);if(major&&Math.abs(xx-x)>=42*s.gate.openU+18&&Math.abs(xx-x)<=w/2-18){c.fillStyle='#799da9';c.fillText(`${deg}°`,xx,y+25);}}
 if(q.vernier){for(let deg=Math.ceil(q.currentAz-8);deg<=q.currentAz+8;deg++){const xx=degToX(deg);line(c,xx,y-1,xx,y+(deg%5?4:8),'#a3edff',.7);}}
 if(!q.locked){const tx=q.tx,g=c.createLinearGradient(x,0,Math.max(x+.1,tx),0);g.addColorStop(0,'#f5b84516');g.addColorStop(1,'#ff354060');c.fillStyle=g;c.fillRect(x,y-2,tx-x,12);c.fillStyle='#ffb058';c.font='11px monospace';for(let i=0;i<3;i++){const xx=x+((t*.025+i*26)%Math.max(1,q.targetOffset));if(xx<tx-3)c.fillText('◄',xx,y+8);}c.fillStyle='#ff5a65';c.font='14px monospace';c.fillText('▼',tx,y-6);}
 if(s.gate.openU===0){c.fillStyle='#ffffff';c.font='14px monospace';c.fillText('▲',x,y+20);}c.restore();
 if(!q.locked){const label=`PROXIMA b [Δ+${q.deltaAz.toFixed(1)}°]`;c.font='10px monospace';const labelW=c.measureText(label).width,anchor=clamp(q.tx,left+72,right-6),labelX=clamp(anchor-labelW/2,left+6,Math.max(left+6,right-6-labelW));c.textAlign='left';c.fillStyle='#ff8b94';c.fillText(label,labelX,y-34);}
 else physicalGate(c,s,x,y);
 if(t>=2200&&t<2500){const f=1-clamp((t-2200)/300);line(c,left,y,right,y,`rgba(130,255,255,${f})`,2);glow(c,x,y,60,'#00f0ff66',f);}
 c.restore();
 if(t>=4350)statusLines(c,s,['⚡ APERTURE GATE OPEN','FIRING CORRIDOR UNLOCKED ⚡'],y+45,'#ffc5f3',q.alpha);
 else if(q.locked)statusLines(c,s,['COAXIAL VECTOR LOCKED','[AZ 214.80° / EL -43.20°]'],y+45,'#9be4f0',q.alpha);
 else statusLines(c,s,[q.vernier?'FINE VERNIER LOCK':'AZIMUTH CONSOLE // VECTOR SLEW',`AZ ${q.currentAz.toFixed(2)}° → 214.80°`],y+45,q.vernier?'#bbf6ff':'#efb481',q.alpha);
}
function sight(c,s){if(!s.sightLaserActive)return;const ar=s.view==='ar',u=smooth((s.visualTimeMs-4550)/220),E={x:s.emitterX,y:s.emitterY},end=ar?{x:E.x+(s.width-E.x)*u,y:E.y}:{x:E.x,y:E.y*(1-u)};c.save();c.globalCompositeOperation='lighter';c.globalAlpha*=.32;line(c,E.x,E.y,end.x,end.y,'#00f0ff',5);c.globalAlpha=.88;line(c,E.x,E.y,end.x,end.y,'#65faff',1.5);c.restore();}
function tailTaperAt(x,tail,F,t){
 if(t<=8200)return smooth((x-tail)/(F*.10));
 return Math.pow(smooth((x-tail)/(F*.95)),1.45);
}
function whiteSpine(c,s){
 const F=s.forwardScale,thin=s.beamThinFactor;if(thin<=.002)return;
 const head=(s.beamHead-s.cameraPosition)*F,tail=(s.beamTail-s.cameraPosition)*F;if(head<=tail)return;
 const lo=Math.max(tail,-F*1.8),hi=Math.min(head,F*1.8);if(hi<=lo)return;
 const T=s.visualTimeMs,wMax=Math.max(.35,Math.max(2.2,s.scale*.0085)*thin);
 c.save();c.globalCompositeOperation='source-over';c.shadowBlur=0;
 if(T<=8200){
  c.globalAlpha=1;c.fillStyle='#ffffff';
  c.fillRect(lo,-wMax,hi-lo,wMax*2);
 }else{
  const g=c.createLinearGradient(tail,0,Math.max(tail+1,tail+F*.55),0);
  g.addColorStop(0,'rgba(255,255,255,0)');g.addColorStop(.35,`rgba(255,255,255,${clamp(thin*.85,0,1)})`);g.addColorStop(1,`rgba(255,255,255,${clamp(thin*1.25,0,1)})`);
  c.fillStyle=g;c.beginPath();
  for(const sign of [1,-1])for(let j=0;j<=80;j++){
   const x=mix(lo,hi,sign===1?j/80:1-j/80),r=wMax*tailTaperAt(x,tail,F,T)*smooth((head-x)/(s.scale*.04));
   if(sign===1&&j===0)c.moveTo(x,r);else c.lineTo(x,sign*r);
  }
  c.closePath();c.fill();
 }
 c.restore();
}
function plasma(c,s){
 const S=s.scale,F=s.forwardScale,thin=s.beamThinFactor;if(thin<=.002)return;
 const head=(s.beamHead-s.cameraPosition)*F,tail=(s.beamTail-s.cameraPosition)*F;if(head<=tail)return;
 const lo=Math.max(tail,-F*1.8),hi=Math.min(head,F*1.8),T=s.visualTimeMs;
 c.save();
 c.globalCompositeOperation='lighter';
 const envAt=x=>tailTaperAt(x,tail,F,T)*smooth((head-x)/(S*.05))*thin;
 for(const [halfW,col0,colMid,alpha]of [
  [S*.145,'#2a064800','#7b1fa2',.38],
  [S*.082,'#5a106800','#d81b8a',.62],
  [S*.042,'#90126800','#ff176b',.86],
  [S*.021,'#ff1ead00','#ff70df',.94]
 ]){
  const w=halfW*thin;if(w<.2)continue;
  const g=c.createLinearGradient(0,-w,0,w);
  g.addColorStop(0,col0);g.addColorStop(.25,colMid+'55');g.addColorStop(.5,colMid);g.addColorStop(.75,colMid+'55');g.addColorStop(1,col0);
  c.globalAlpha=alpha*clamp(thin*1.2,0,1);c.fillStyle=g;
  c.beginPath();
  for(const sign of [1,-1])for(let j=0;j<=100;j++){
   const x=mix(lo,hi,sign===1?j/100:1-j/100),r=halfW*envAt(x);
   if(sign===1&&j===0)c.moveTo(x,r);else c.lineTo(x,sign*r);
  }
  c.closePath();c.fill();
 }
 c.save();c.beginPath();c.rect(lo,-S*.07*thin,hi-lo,S*.14*thin);c.clip();
 const span=Math.max(1,hi-lo);
 for(let i=0;i<56;i++){
  const speed=1.15+1.55*rnd(s.seed,6100+i),len=S*(.14+.38*rnd(s.seed,6200+i));
  const prog=((T*.0026*speed+rnd(s.seed,6300+i))%1),x0=lo+prog*(span+len)-len,x1=Math.min(hi,x0+len);
  if(x1<=lo)continue;
  const env=envAt((x0+x1)*.5),lat=(rnd(s.seed,6400+i)-.5)*2*S*.028*env;
  const isCyan=i%9===0,isWhite=i%3===0;
  const col=isWhite?'#ffffff':isCyan?'#00f0ff':'#ff45d8';
  const w=Math.max(.4,S*(isWhite?.0032:.0048)*(.55+.65*rnd(s.seed,6500+i))*env);
  const g=c.createLinearGradient(x0,lat,x1,lat);
  g.addColorStop(0,col+'00');g.addColorStop(.65,col);g.addColorStop(.92,'#ffffff');g.addColorStop(1,col+'00');
  c.globalAlpha=(isWhite?.78:isCyan?.58:.68)*clamp(thin*1.2,0,1);
  line(c,Math.max(lo,x0),lat,x1,lat,g,w);
 }
 for(let k=0;k<5;k++){
  const u=((T*.0023+k/5)%1),px=mix(lo,hi,u),env=envAt(px);
  knot(c,px,0,S*.16,S*.034*env,'#ff2aa3',.52*env);
  knot(c,px,0,S*.08,S*.015*env,'#ffffff',.65*env);
 }
 c.restore();
 const bucket=Math.floor(T/40);c.lineJoin='round';c.lineCap='round';
 if(thin>.08){
  for(let k=0;k<7;k++){
   const isCyanAccent=k===0||k===4;
   const col=isCyanAccent?'#00f0ff':k%2?'#ff66d9':'#ffd6ff';
   const freq=22+k*5,amp=S*(.012+.016*(k%3)/2);
   c.beginPath();
   for(let j=0;j<=90;j++){
    const x=mix(lo,hi,j/90),env=envAt(x);
    const jitter=(rnd(s.seed,bucket*131+k*29+j)-.5)*S*.005*env;
    const y=(Math.sin(x/S*freq-T*.042+k*1.1)*amp+jitter)*env;
    if(j)c.lineTo(x,y);else c.moveTo(x,y);
   }
   const baseA=(isCyanAccent?.55:.72)*thin,baseW=(isCyanAccent?1.0:1.4)*thin;
   c.globalAlpha=baseA*.28;c.strokeStyle=col;c.lineWidth=baseW*3.6;c.stroke();
   c.globalAlpha=baseA;c.lineWidth=baseW;c.stroke();
  }
  const sparkCount=Math.round(110*thin);
  for(let i=0;i<sparkCount;i++){
   const u=((T*.0021*(.7+.8*rnd(s.seed,7100+i))+rnd(s.seed,7200+i))%1);
   const x=hi-u*span,env=envAt(x);
   const side=i%2?1:-1,spread=S*(.014+.075*(rnd(s.seed,7300+i)**1.4))*(.35+.65*u)*env;
   const y=side*spread,r=Math.max(.45,S*(.0018+.0035*rnd(s.seed,7400+i))*(1-.5*u)*thin);
   const isCyan=i%8===0,col=isCyan?'#00f0ff':i%3===0?'#ffffff':'#ff45d8';
   c.globalAlpha=(1-u*.85)*.82*thin;
   const streakLen=S*(.018+.035*rnd(s.seed,7500+i));
   line(c,x,y,Math.max(lo,x-streakLen),y+side*S*.004*thin,col,r*.85);
   c.fillStyle='#ffffff';c.beginPath();c.arc(x,y,r*.55,0,TAU);c.fill();
  }
 }
 if(head>-F&&head<F*1.8){
  knot(c,head-S*.045,0,S*.13,S*.046*thin,'#ff176b',.78*thin);
  knot(c,head-S*.022,0,S*.075,S*.028*thin,'#ff45d8',.88*thin);
  knot(c,head-S*.008,0,S*.042,S*.018*thin,'#00f0ff',.85*thin);
  const rBow=S*.068*thin,lenBow=S*.11;
  const gBow=c.createLinearGradient(head+S*.01,0,head-lenBow,0);
  gBow.addColorStop(0,'#ffffff');gBow.addColorStop(.18,'#00f0ff');gBow.addColorStop(.52,'#ff1ead88');gBow.addColorStop(1,'#5a189a00');
  c.globalAlpha=.82*thin;c.fillStyle=gBow;
  c.beginPath();
  c.moveTo(head+S*.006,0);
  c.quadraticCurveTo(head-lenBow*.18,-rBow*.78,head-lenBow,-rBow);
  c.quadraticCurveTo(head-lenBow*.32,-rBow*.42,head-S*.018,0);
  c.quadraticCurveTo(head-lenBow*.32,rBow*.42,head-lenBow,rBow);
  c.quadraticCurveTo(head-lenBow*.18,rBow*.78,head+S*.006,0);
  c.closePath();c.fill();
  glow(c,head,0,S*.105*thin,'#ff1ead88',.92*thin);
  glow(c,head,0,S*.044*thin,'#00f0ffaa',.88*thin);
  glow(c,head,0,S*.024*thin,'#ffffff',thin);
 }
 c.globalCompositeOperation='source-over';c.globalAlpha=clamp(thin*1.25,0,1);
 const haloW=S*.026*thin;
 if(haloW>.3){
  const halo=c.createLinearGradient(0,-haloW,0,haloW);
  for(const [u,col]of [[0,'#ff176b00'],[.20,'#ff1ead66'],[.38,'#ffb8f6cc'],[.5,'#ffffff'],[.62,'#ffb8f6cc'],[.80,'#ff1ead66'],[1,'#ff176b00']])halo.addColorStop(u,col);
  c.fillStyle=halo;c.beginPath();
  for(const sign of [1,-1])for(let j=0;j<=80;j++){
   const x=mix(lo,hi,sign===1?j/80:1-j/80),r=haloW*tailTaperAt(x,tail,F,T)*smooth((head-x)/(S*.04));
   if(sign===1&&j===0)c.moveTo(x,r);else c.lineTo(x,sign*r);
  }
  c.closePath();c.fill();
 }
 whiteSpine(c,s);
 c.restore();
}
function beamTipFlare(c,s){const ar=s.view==='ar',x=ar?s.beamHeadScreen:s.beamAxisScreen,y=ar?s.beamAxisScreen:s.beamHeadScreen;if(x<0||x>s.width||y<0||y>s.height)return;const len=Math.min((ar?s.height:s.width)*.48,220)*s.beamThinFactor;if(len<2)return;c.save();c.globalCompositeOperation='lighter';
 for(const [half,length,col]of [[9,1.05,'#ff1ead44'],[4.2,.96,'#ff45d888'],[2.0,.88,'#00f0ffaa'],[.8,.68,'#ffffff']]){
  const L=len*length,g=ar?c.createLinearGradient(x,y-L,x,y+L):c.createLinearGradient(x-L,y,x+L,y);
  g.addColorStop(0,'#ff1ead00');g.addColorStop(.22,col.slice(0,7)+'22');g.addColorStop(.5,col);g.addColorStop(.78,col.slice(0,7)+'22');g.addColorStop(1,'#ff1ead00');
  c.fillStyle=g;c.beginPath();
  if(ar){
   c.moveTo(x,y-L);c.bezierCurveTo(x-half*.12,y-L*.22,x-half,y-L*.12,x-half,y);c.bezierCurveTo(x-half,y+L*.12,x-half*.12,y+L*.22,x,y+L);
   c.bezierCurveTo(x+half*.12,y+L*.22,x+half,y+L*.12,x+half,y);c.bezierCurveTo(x+half,y-L*.12,x+half*.12,y-L*.22,x,y-L);
  }else{
   c.moveTo(x-L,y);c.bezierCurveTo(x-L*.22,y-half*.12,x-L*.13,y-half,x,y-half);c.bezierCurveTo(x+L*.13,y-half,x+L*.22,y-half*.12,x+L,y);
   c.bezierCurveTo(x+L*.22,y+half*.12,x+L*.13,y+half,x,y+half);c.bezierCurveTo(x-L*.13,y+half,x-L*.22,y+half*.12,x-L,y);
  }
  c.fill();
 }
 c.restore();}
function phaseRings(c,s){if(!s.beamActive||s.reducedMotion||s.visualTimeMs>=8800)return;const ar=s.view==='ar',elapsed=s.visualTimeMs-5000,fade=1-smooth((s.visualTimeMs-7900)/900);for(let i=0;i<=Math.floor(elapsed/250);i++){const age=(elapsed-i*250)/1000;if(age>1.1)continue;const p=age/1.1,xx=ar?s.width*(1.05-p*1.3):s.beamAxisScreen,yy=ar?s.beamAxisScreen:s.height*(-.05+p*1.3),rx=(ar?6+36*p:12+s.width*.32*p)*s.beamThinFactor,ry=(ar?12+s.height*.32*p:6+36*p)*s.beamThinFactor;shockVolume(c,xx,yy,rx,ry,s.scale,p,i%3!==0,(1-p)*.65*fade);}}
// Deep lingering cosmic aftermath (余韻, 8800ms..15000ms): soft undulating ionized plasma veil + 68 drifting, twinkling ember particles along the wake!
function quietWake(c,s){
 const t=s.visualTimeMs;if(t<8800)return;
 const ar=s.view==='ar',W=s.width,H=s.height,S=s.scale,axis=s.beamAxisScreen,fade=s.afterglowFade;
 if(fade<=.002)return;
 c.save();c.globalCompositeOperation='lighter';
 // 1. Soft, broken-up ionized plasma mist clouds (no hard center laser stripe after beam exits!)
 const mistFade=fade*(1-.45*smooth((t-12200)/2800));
 for(let k=0;k<7;k++){
  const u=((k/7+(t-8800)*.000038)%1),fPos=ar?u*W:(1-u)*H;
  const sway=Math.sin(t*.0016+k*1.9)*S*.028;
  const kx=ar?fPos:axis+sway,ky=ar?axis+sway:fPos;
  knot(c,kx,ky,ar?S*.24:S*.065,ar?S*.065:S*.24,k%2?'#9d1b92':'#5a189a',.16*mistFade*(.65+.35*Math.sin(t*.0028+k)));
 }
 // 2. 68 Drifting, twinkling plasma ember particles lingering in the wake
 const tail=s.afterglowTailMs||0,particleTime=t+tail,dt=(particleTime-8800)/1000;
 for(let i=0;i<68;i++){
  const seedBase=9400+i*13;
  const f0=rnd(s.seed,seedBase),lat0=(rnd(s.seed,seedBase+1)-.5)*2;
  const driftSpeed=.018+.035*rnd(s.seed,seedBase+2),spreadSpeed=.009+.024*rnd(s.seed,seedBase+3);
  const fNorm=((f0+(ar?1:-1)*dt*driftSpeed)%1+1)%1;
  const latDist=(lat0*S*.035+Math.sign(lat0||1)*dt*S*spreadSpeed*(.4+.6*rnd(s.seed,seedBase+4)))+Math.sin(particleTime*.0025+i)*S*.010;
  const px=ar?fNorm*W:axis+latDist,py=ar?axis+latDist:fNorm*H;
  const twinkle=.35+.65*Math.pow(.5+.5*Math.sin(particleTime*(.0045+.003*rnd(s.seed,seedBase+5))+i*2.1),1.6);
  const r=Math.max(.55,S*(.0016+.0032*rnd(s.seed,seedBase+6)));
  const isCyan=i%7===0,isWhite=i%4===0;
  const col=isCyan?'#00f0ff':isWhite?'#ffdbfa':'#ff38b8';
  const lifeEnd=1200+1800*rnd(s.seed,seedBase+7),tailFade=1-smooth((tail-(lifeEnd-600))/600);
  const a=fade*twinkle*tailFade*(1-.3*Math.min(1,Math.abs(latDist)/(S*.14)));
  if(a<=.01)continue;
  glow(c,px,py,r*4.5,col,a*.68);
  c.globalAlpha=a;c.fillStyle='#ffffff';c.beginPath();c.arc(px,py,r*.65,0,TAU);c.fill();
 }
 c.restore();
}
function localTransform(c,s){c.translate(s.emitterX,s.emitterY);c.rotate(s.view==='ar'?0:-Math.PI/2);c.translate(-s.cameraPosition*s.forwardScale,0);}
function drawPanel(c,s,spr,debug){c.save();c.beginPath();c.rect(0,0,s.width,s.height);c.clip();starfield(c,s);const t=s.visualTimeMs;
 // Pre-launch "グググ" zoom-in & screen shake centered on emitter (Ex, Ey)
 c.save();
 if(s.preLaunchZoom!==1||s.sky.shakeAmp>0){
  c.translate(s.emitterX+s.sky.shakeX*.65,s.emitterY+s.sky.shakeY*.65);
  c.scale(s.preLaunchZoom,s.preLaunchZoom);
  c.translate(-s.emitterX,-s.emitterY);
 }
 c.save();c.translate(-s.swayX,-s.swayY);localTransform(c,s);earth(c,s,t,spr.earth);c.restore();
 if(s.cameraPosition<2.2){
  c.save();c.beginPath();c.rect(-s.width*3,-s.height*3,s.width*7,s.height*7);c.arc(s.earthCenter.x,s.earthCenter.y,s.earthRadius,0,TAU,true);c.clip('evenodd');
  localTransform(c,s);collectors(c,s,t,'far');c.restore();
  c.save();localTransform(c,s);collectors(c,s,t,'mid');central(c,s.scale,t,s.seed);compressionCore(c,s,t);
  if(s.rcsSide){const side=s.rcsSide==='left'?-1:1;gasJet(c,-s.scale*.16,side*s.scale*.075,side*Math.PI/2,s.scale*.16,s.scale*.025,.85+.12*Math.sin(t*.08));}
  collectors(c,s,t,'near');
  launchShock(c,s);c.restore();
 }
 sight(c,s);
 c.restore();
 phaseRings(c,s);
 const bx=s.view==='ar'?s.emitterX:s.beamAxisScreen,by=s.view==='ar'?s.beamAxisScreen:s.emitterY;
 if(s.beamActive){c.save();c.translate(bx,by);c.rotate(s.view==='ar'?0:-Math.PI/2);plasma(c,s);c.restore();beamTipFlare(c,s);}
 quietWake(c,s);
 c.save();if(s.sky.shakeAmp>0)c.translate(s.sky.shakeX*.45,s.sky.shakeY*.45);compass(c,s);c.restore();
 if(t>=2600&&t<4350){const ringAlpha=smooth((t-2600)/220)*(1-smooth((t-4100)/250));statusLines(c,s,[`RING ${s.ringStage}/3 // CASCADE CHARGING`],s.height*.92,'#ff9ee6',ringAlpha);}
 if(s.beamActive&&s.beamThinFactor>.15){c.save();c.translate(bx,by);c.rotate(s.view==='ar'?0:-Math.PI/2);whiteSpine(c,s);c.restore();}
 if(s.flashActive){c.fillStyle='#ffffff';c.fillRect(0,0,s.width,s.height);}
 if(debug){c.fillStyle='#8da0bc';c.font='10px monospace';c.fillText(`E37 v7 / ${Math.round(s.timeMs)}ms / ${s.phase}`,10,18);}c.restore();}
function skyDiagnostics(s){const points=[];for(let i=0;i<220;i++){const x=rnd(s.seed,i*7)*s.width,y=rnd(s.seed,i*7+1)*s.height;points.push({kind:'star',sourceX:x,sourceY:y,...skyPoint(s,x,y)});}for(let i=0;i<8;i++){const x=rnd(s.seed,8000+i*2)*s.width,y=rnd(s.seed,8001+i*2)*s.height;points.push({kind:'nebula',sourceX:x,sourceY:y,...skyPoint(s,x,y)});}return points;}
function ringScreenPoints(s){if(!assetsReady)return [];return [0,1,2].map(i=>{const p=ringLocal(s.scale,i),z=s.preLaunchZoom||1,shX=(s.sky?.shakeX||0)*.65,shY=(s.sky?.shakeY||0)*.65;return s.view==='ar'?{x:s.emitterX+shX+(p.x-s.cameraPosition*s.forwardScale)*z,y:s.emitterY+shY+p.y*z}:{x:s.emitterX+shX+p.y*z,y:s.emitterY+shY+(-p.x+s.cameraPosition*s.forwardScale)*z};});}
function render(host,{timeMs=0,fixture=fixtures[0],seed=37,reducedMotion=false,afterglowTailMs=0}={}){let a=instances.get(host);if(!a){const canvas=document.createElement('canvas');canvas.setAttribute('role','img');canvas.setAttribute('aria-label','E37 Blender satellite orbital finale — silent browser prototype');Object.assign(canvas.style,{display:'block',width:'100%',height:'100%'});const status=document.createElement('span');status.setAttribute('role','status');Object.assign(status.style,{position:'fixed',left:'-9999px',width:'1px',height:'1px'});host.append(canvas,status);a={canvas,status,c:canvas.getContext('2d',{alpha:false,willReadFrequently:true}),sprites:sprites(),w:0,h:0,dpr:0,textureSeed:null};instances.set(host,a);}if(a.textureSeed!==(seed|0)){a.sprites.earth=earthTextures(seed|0);a.textureSeed=seed|0;}const W=Math.max(1,host.clientWidth),H=Math.max(1,host.clientHeight),dpr=Math.min(window.devicePixelRatio||1,2);if(a.w!==W||a.h!==H||a.dpr!==dpr){a.canvas.width=Math.round(W*dpr);a.canvas.height=Math.round(H*dpr);a.w=W;a.h=H;a.dpr=dpr;}const c=a.c,s=sampleState({timeMs,fixture,seed,width:W,height:H,reducedMotion});s.afterglowTailMs=clamp(Number(afterglowTailMs)||0,0,3000);c.save();try{c.setTransform(dpr,0,0,dpr,0,0);c.globalAlpha=1;c.globalCompositeOperation='source-over';c.lineCap='butt';c.lineJoin='miter';c.miterLimit=10;c.lineWidth=1;c.strokeStyle='#000000';c.fillStyle='#01030a';c.beginPath();c.fillRect(0,0,W,H);const debug=new URLSearchParams(location.search).get('debug')==='1';if(s.view==='compare'){drawPanel(c,s.panels[0],a.sprites,debug);c.save();c.translate(s.panels[0].width,0);drawPanel(c,s.panels[1],a.sprites,debug);c.restore();line(c,s.panels[0].width,0,s.panels[0].width,H,'#26334a');}else drawPanel(c,s,a.sprites,debug);}finally{c.restore();}for(const key of ['view','phase','emitterX','emitterY','beamActive','beamHeadScreen','beamTailScreen','cameraLateral','cameraPosition','cameraSpeed','hwCue','representative','orbitalRadius','maxAltitudeDeviationPx'])host.dataset[key]=String(s[key]);host.dataset.beamAngleDeg=s.beamAngleDeg.toFixed(1);a.status.textContent=`${s.phase}; ${s.hwCue}; simulation only, silent.`;}
function dispose(host){const a=instances.get(host);if(!a)return;a.canvas.remove();a.status.remove();instances.delete(host);for(const key of ['view','phase','emitterX','emitterY','beamActive','beamHeadScreen','beamTailScreen','beamAngleDeg','cameraLateral','cameraPosition','cameraSpeed','hwCue','representative','orbitalRadius','maxAltitudeDeviationPx'])delete host.dataset[key];}
;return{render,dispose,preloadAssets,durationMs};})();