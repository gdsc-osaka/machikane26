// dist/modules/E22-surface.js
// Dedicated 3D WebGL2 surface and peeling particle renderer for E22
// Reuses the official 3352-triangle Black Bismuth mesh and evalBlackBismuth GLSL.
// Reuses the exact 17-star, 16-edge Centaurus projection coordinates from centaurus.json.
// Projection coordinates are strictly aligned on the fixed perspective surface.
// Notice: Layer A (bundled polylines) and Layer B (branching traces) are production preview fixtures.

import {
  loadBlackBismuthModel,
  BLACK_BISMUTH_GLSL_SNIPPET,
  ensureEdgeMasks,
  ensureEdgeAltitudes
} from '/modules/black-bismuth.js';

// Top-level await for versioned mesh asset
const mesh = await loadBlackBismuthModel();

// Camera setup identical to Draft06 camera reference / E07-surface.js
export const sourceCamera = {
  eye: [0, -0.7778174593, 0.5278174593],
  target: [0, 0, -0.25],
  distanceM: 1.1,
  elevationDeg: 45,
  lensMm: 32,
  sensorWidthMm: 36,
  fixtureOnly: true
};

function multiply(a, b) {
  const r = new Array(16).fill(0);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      for (let k = 0; k < 4; k++) {
        r[col * 4 + row] += a[k * 4 + row] * b[col * 4 + k];
      }
    }
  }
  return r;
}

const q = Math.SQRT1_2;
const e = sourceCamera.eye;
const near = 0.01;
const far = 10;
const view = [
  1, 0, 0, 0,
  0, q, -q, 0,
  0, q, q, 0,
  0, -q * (e[1] + e[2]), q * (e[1] - e[2]), 1
];
const projection = [
  64 / 36, 0, 0, 0,
  0, (64 / 36) * (4 / 3), 0, 0,
  0, 0, -(far + near) / (far - near), -1,
  0, 0, (-2 * far * near) / (far - near), 0
];
const calibrated = multiply(projection, view);

export function framedMatrix({ scale = 2.15, center = [0.5, 0.51] } = {}) {
  const m = [...calibrated];
  for (let col = 0; col < 4; col++) {
    m[col * 4] = calibrated[col * 4] * scale + (center[0] * 2 - 1) * calibrated[col * 4 + 3];
    m[col * 4 + 1] = calibrated[col * 4 + 1] * scale + (1 - center[1] * 2) * calibrated[col * 4 + 3];
  }
  return m;
}

// 17 Stars from centaurus.json (exact coordinates)
export const STARS = [
  [ 0.113217113, -0.030861515], // 0:  56480 (* A Cen)
  [ 0.112086759, -0.090000000], // 1:  56561 (* lam Cen)
  [ 0.075998066, -0.006940213], // 2:  59196 (* del Cen)
  [ 0.054195062, -0.003618544], // 3:  60823 (* sig Cen)
  [ 0.039264581,  0.004964533], // 4:  61932 (* gam Cen)
  [-0.004027620,  0.087687683], // 5:  65109 (* iot Cen)
  [-0.015601214,  0.069484970], // 6:  65936 (* d Cen)
  [-0.025397853, -0.025473635], // 7:  66657 (* eps Cen)
  [-0.036051514,  0.054082552], // 8:  67464 (* nu. Cen)
  [-0.036175443,  0.048773542], // 9:  67472 (* mu. Cen)
  [-0.042737237,  0.016254244], // 10: 68002 (* zet Cen)
  [-0.046215037,  0.033037133], // 11: 68282 (* ups01 Cen)
  [-0.051913852, -0.072122848], // 12: 68702 (* bet Cen / HADAR)
  [-0.055081084,  0.090000000], // 13: 68933 (* tet Cen / MENKENT)
  [-0.087012900,  0.050907266], // 14: 71352 (* eta Cen)
  [-0.091556157, -0.075236271], // 15: 71683 (* alf Cen A / RIGIL)
  [-0.113217113,  0.051269489]  // 16: 73334 (* kap Cen)
];

// 16 Edges from centaurus.json
export const EDGES = [
  [15, 12], [12,  7], [ 7, 10], [10, 11],
  [11,  9], [ 9,  8], [ 8,  6], [ 6,  5],
  [ 8, 13], [ 9, 14], [14, 16], [10,  4],
  [ 4,  3], [ 3,  2], [ 2,  0], [ 0,  1]
];


const segment=(a,b)=>({a,b,length:Math.hypot(b[0]-a[0],b[1]-a[1])});
const arc=(radius,start,end)=>({center:[-.012,.006],radius,start,end,length:radius*(end-start)});
export const LAYER_A_CURVES=[arc(.073,-.55,2.50),arc(.119,2.95,Math.PI*2-1.1),segment([-.119,-.031],[.091,.052]),segment([-.068,-.088],[.034,.094]),segment([-.104,.078],[.108,-.048])];
export const LAYER_B_CURVES=[segment([-.124,.005],[-.054,-.062]),segment([-.054,-.062],[.018,.063]),segment([.018,.063],[.104,.018]),segment([-.112,-.065],[.008,.079]),segment([.008,.079],[.092,-.071]),segment([-.104,.029],[.109,-.017])];
export const DUMMY_A=[[-.083,-.059],[-.071,.052],[.045,.051],[.061,-.052],[-.025,.078],[.009,-.064]];
export const DUMMY_B=[[-.096,.029],[-.054,-.062],[.018,.063],[.086,.027],[.067,-.026],[-.006,.014]];
for(const curves of [LAYER_A_CURVES,LAYER_B_CURVES]){const length=curves.reduce((n,c)=>n+c.length,0);let at=0;for(const c of curves){c.startS=at/length;at+=c.length;c.endS=at/length;}}
const birth=s=>.04+.82*s;
const curvePhase=(curve,t)=>curve.phaseStart+.60*t;
for(const curves of [LAYER_A_CURVES,LAYER_B_CURVES])curves.forEach((c,i)=>c.phaseStart=.04+.18*i/(curves.length-1));
function curveCoord(curve,t){return curve.radius?curve.center.map((n,i)=>n+curve.radius*(i?Math.sin:Math.cos)(curve.start+(curve.end-curve.start)*t)):curve.a.map((n,i)=>n+(curve.b[i]-n)*t);}
const fmt=n=>Number(n).toFixed(10);
const v=p=>'vec2('+p.map(fmt).join(',')+')';
function layerShader(name,curves,dots){
 let code='float '+name+'(vec2 c,float peel){float mask=0.;float feather=max(length(fwidth(c))*.6,.00009);';
 for(const curve of curves){
  if(curve.radius){code+='{vec2 q=c-'+v(curve.center)+';float a=atan(q.y,q.x);if(a<'+fmt(curve.start)+')a+=6.28318530718;float t=clamp((a-('+fmt(curve.start)+'))/'+fmt(curve.end-curve.start)+',0.,1.);float theta=mix('+fmt(curve.start)+','+fmt(curve.end)+',t);float d=length(q-'+fmt(curve.radius)+'*vec2(cos(theta),sin(theta)));';}
  else{code+='{vec2 a='+v(curve.a)+',delta='+v(curve.b.map((n,i)=>n-curve.a[i]))+';float t=clamp(dot(c-a,delta)/dot(delta,delta),0.,1.);float d=length(c-a-t*delta);';}
  code+='float born='+fmt(curve.phaseStart)+'+.60*t;float alive=1.-smoothstep(born-.012,born,peel);mask=max(mask,lineProfile(d,feather)*alive);}';
 }
 dots.forEach((p,i)=>{const born=birth((i+.5)/dots.length);code+='mask=max(mask,pointProfile(length(c-'+v(p)+'),.00085,.00125)*(1.-smoothstep('+fmt(born-.02)+','+fmt(born)+',peel)));';});
 return code+'return peel>=1.?0.:mask;}\n';
}
// --- Surface Shaders (Mesh with Centaurus Constellation & Camouflage Lines) ---
const meshVert = `#version 300 es
precision highp float;
in vec3 position;
in vec3 normal;
in vec2 uv;
in vec3 bary;
in vec3 edgeMask;
in vec3 edgeAltitude;
uniform mat4 mvp;
out vec3 p;
out vec3 n;
out vec2 vUv;
out vec3 vb;
flat out vec3 ve;
flat out vec3 va;

void main() {
  p = position;
  n = normal;
  vUv = uv;
  vb = bary;
  ve = edgeMask;
  va = edgeAltitude;
  gl_Position = mvp * vec4(position, 1.0);
}
`;

const meshFrag = `#version 300 es
precision highp float;

in vec3 p;
in vec3 n;
in vec2 vUv;
in vec3 vb;
flat in vec3 ve;
flat in vec3 va;

uniform vec3 eye;
uniform vec3 uFilterColor;
uniform float uLayerA;      // Layer A opacity: 1.0 -> 0.0
uniform float uLayerB;      // Layer B opacity: 1.0 -> 0.0
uniform float uPeelA;       // Layer A peel progress: 0.0 -> 1.0 (subtle break-up of line)
uniform float uPeelB;       // Layer B peel progress: 0.0 -> 1.0
uniform float uStarGlow;    // Base constellation emission factor
uniform float uTimeMs;
uniform float uSeed;

out vec4 color;

${BLACK_BISMUTH_GLSL_SNIPPET}

float distToSeg(vec2 pt, vec2 a, vec2 b) {
  vec2 d = b - a;
  float t = clamp(dot(pt - a, d) / max(dot(d, d), 1e-12), 0.0, 1.0);
  return length(pt - a - t * d);
}

vec2 toSurfaceCoord(vec3 pos) {
  vec3 relative = pos - vec3(0.0, 0.0, -0.25);
  float dQ = dot(relative, vec3(0.0, -0.707106781, 0.707106781));
  return vec2(relative.x, dot(relative, vec3(0.0, 0.707106781, 0.707106781))) * 1.1 / (1.1 - dQ);
}

const vec2 STARS_GLSL[17] = vec2[17](
  vec2( 0.113217113, -0.030861515),
  vec2( 0.112086759, -0.090000000),
  vec2( 0.075998066, -0.006940213),
  vec2( 0.054195062, -0.003618544),
  vec2( 0.039264581,  0.004964533),
  vec2(-0.004027620,  0.087687683),
  vec2(-0.015601214,  0.069484970),
  vec2(-0.025397853, -0.025473635),
  vec2(-0.036051514,  0.054082552),
  vec2(-0.036175443,  0.048773542),
  vec2(-0.042737237,  0.016254244),
  vec2(-0.046215037,  0.033037133),
  vec2(-0.051913852, -0.072122848),
  vec2(-0.055081084,  0.090000000),
  vec2(-0.087012900,  0.050907266),
  vec2(-0.091556157, -0.075236271),
  vec2(-0.113217113,  0.051269489)
);

const ivec2 EDGES_GLSL[16] = ivec2[16](
  ivec2(15, 12), ivec2(12,  7), ivec2( 7, 10), ivec2(10, 11),
  ivec2(11,  9), ivec2( 9,  8), ivec2( 8,  6), ivec2( 6,  5),
  ivec2( 8, 13), ivec2( 9, 14), ivec2(14, 16), ivec2(10,  4),
  ivec2( 4,  3), ivec2( 3,  2), ivec2( 2,  0), ivec2( 0,  1)
);

float lineProfile(float d, float feather) {
  return (1.0 - smoothstep(0.00022, 0.00022 + feather, d)) + 0.18 * (1.0 - smoothstep(0.0004, 0.0012 + feather, d));
}

// Common pointProfile applied to authentic 17 stars and all dummy dots for consistent readable starcores
float pointProfile(float d, float core, float outer) {
  return (1.0 - smoothstep(core, outer, d)) + 0.18 * (1.0 - smoothstep(outer, outer + 0.0012, d));
}


${layerShader('patternA',LAYER_A_CURVES,DUMMY_A)}
${layerShader('patternB',LAYER_B_CURVES,DUMMY_B)}
void main(){
 vec3 surface=evalBlackBismuth(p,n,eye,vb,ve,va,vec3(0.),0.,vec3(0.));
 vec2 c=toSurfaceCoord(p);float feather=max(length(fwidth(c))*.6,.00009);
 float points=0.,nearest=1e6;
 for(int i=0;i<17;i++)points=max(points,pointProfile(length(c-STARS_GLSL[i]),.00085,.00125));
 for(int i=0;i<16;i++)nearest=min(nearest,distToSeg(c,STARS_GLSL[EDGES_GLSL[i].x],STARS_GLSL[EDGES_GLSL[i].y]));
 float stars=max(points,lineProfile(nearest,feather))*uStarGlow;
 float mask=max(stars,max(patternA(c,uPeelA)*uLayerA,patternB(c,uPeelB)*uLayerB));
 float facing=.35+.65*pow(abs(dot(normalize(n),normalize(eye-p))),.65);
 vec3 ed=vb*va+(vec3(1.)-ve)*10.;
 float edge=1.-smoothstep(.0004,.002,min(ed.x,min(ed.y,ed.z)));
 color=vec4(min(surface+uFilterColor*mask*facing*((1.+.12*edge)/1.12),vec3(.97)),1.);
}

`;

// --- Particle Shaders (Deterministic Peeling & Dissipation Points) ---
const particleVert = `#version 300 es
precision highp float;

in vec3 aBasePos;
in vec3 aDriftDir;
in vec2 aTiming;    // x: spawnProgress (0.0-0.6), y: lifeSpan (0.3-0.5)
in vec4 aColorSize; // rgb: color, a: pointSize
in float aLayerId;  // 0.0 = Layer A, 1.0 = Layer B

uniform mat4 mvp;
uniform float uPeelA;
uniform float uPeelB;
uniform float uDpr;
uniform vec3 uFilterColor;

out vec4 vColor;
out float vAlpha;

void main() {
  float peel = (aLayerId < 0.5) ? uPeelA : uPeelB;
  float spawn = aTiming.x;
  float life = aTiming.y;

  // Fully cull before detachment, after life expiry, or at terminal completion
  if (peel < spawn || peel >= spawn + life || peel >= 1.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vAlpha = 0.0;
    vColor = vec4(0.0);
    gl_PointSize = 0.0;
    return;
  }

  // Normalized particle age: 0.0 (just detached) -> 1.0 (fully extinguished)
  float age = clamp((peel - spawn) / max(life, 0.0001), 0.0, 1.0);

  // Smooth dissipation curve: decelerating outwards from physical surface
  float travel = 1.0 - pow(1.0 - age, 2.2);
  vec3 curPos = aBasePos + aDriftDir * (travel * 0.052);

  gl_Position = mvp * vec4(curPos, 1.0);

  // Smooth luminous lifecycle: gentle rise, soft linger, clean extinction
  float fadeIn = smoothstep(0.0, 0.05, age);
  float fadeOut = 1.0 - smoothstep(0.58, 1.0, age);
  float alpha = fadeIn * fadeOut;

  vAlpha = alpha;
  vColor = vec4(mix(uFilterColor, vec3(1.0), .22 * (1.0-age)), alpha);

  // Point size in physical device pixels: soft feather shrinkage
  gl_PointSize = aColorSize.a * uDpr * (1.0 - age * 0.40);
}
`;

const particleFrag = `#version 300 es
precision highp float;

in vec4 vColor;
in float vAlpha;
out vec4 fragColor;

void main() {
  if (vAlpha <= 0.001) discard;

  vec2 coord = gl_PointCoord - vec2(0.5);
  float dist = length(coord) * 2.0;
  if (dist > 1.0) discard;

  // Soft Gaussian-like core: restrained luminescence, avoids harsh blinding burn
  float core = ((1.0 - smoothstep(0.28, 0.60, dist)) + 0.12 * (1.0 - smoothstep(0.60, 1.0, dist)));
  float edge = 1.0 - smoothstep(0.65, 1.0, dist);
  float intensity = core * edge * vAlpha;

  vec3 col = vColor.rgb * (0.88 + 0.32 * core);
  fragColor = vec4(col * intensity, intensity);
}
`;

// Deterministic PRNG
function createPrng(seed) {
  let s = (Math.floor(seed) ^ 0x9e3779b9) >>> 0;
  return function next() {
    s = (s ^ (s << 13)) >>> 0;
    s = (s ^ (s >>> 17)) >>> 0;
    s = (s ^ (s << 5)) >>> 0;
    return (s >>> 0) / 4294967296;
  };
}

// Convert 2D surface perspective coordinates to 3D reference point on mesh front surface
function surfaceCoordTo3D(sx, sy) {
  // Cast the calibrated projection ray against every real mesh triangle.
  // The closest positive hit is the visible surface, never the reference plane.
  const eye=sourceCamera.eye, target=sourceCamera.target, q=Math.SQRT1_2;
  const dir=[target[0]+sx-eye[0],target[1]+sy*q-eye[1],target[2]+sy*q-eye[2]];
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const sub=(a,b)=>a.map((v,i)=>v-b[i]);
  let nearest=Infinity,hit=null;
  for(let i=0;i<mesh.positions.length;i+=9){
    const a=mesh.positions.slice(i,i+3),b=mesh.positions.slice(i+3,i+6),c=mesh.positions.slice(i+6,i+9);
    const e1=sub(b,a),e2=sub(c,a),p=cross(dir,e2),det=dot(e1,p);
    if(Math.abs(det)<1e-10)continue;
    const inv=1/det,tv=sub(eye,a),u=dot(tv,p)*inv;
    if(u<0||u>1)continue;
    const vq=cross(tv,e1),v=dot(dir,vq)*inv;
    if(v<0||u+v>1)continue;
    const t=dot(e2,vq)*inv;
    if(t>0&&t<nearest){nearest=t;hit=eye.map((v,j)=>v+dir[j]*t);let n=cross(e1,e2);if(dot(n,dir)>0)n=n.map(v=>-v);const len=Math.hypot(...n)||1;hit.normal=n.map(v=>v/len);}
  }
  return hit;
}

// Build deterministic peeling particles from assigned segments

function buildPeelingParticles(seed=1){
 const rng=createPrng(seed),positions=[],driftDirs=[],timings=[],colorSizes=[],layerIds=[];
 let misses=0,candidates=0,maxProjectionError=0;
 const add=(coord,spawn,layer,tangentCoord)=>{
  candidates++;const hit=surfaceCoordTo3D(...coord);if(!hit){misses++;return;}
  const r=[hit[0],hit[1],hit[2]+.25],depth=(r[2]-r[1])*Math.SQRT1_2;
  const projected=[r[0]*1.1/(1.1-depth),(r[1]+r[2])*Math.SQRT1_2*1.1/(1.1-depth)];
  maxProjectionError=Math.max(maxProjectionError,Math.hypot(...projected.map((n,i)=>n-coord[i])));
  // A second ray measures the actual 3D curve tangent on this mesh. Tangent-plane
  // cross direction adds screen-visible spread without changing the mesh origin.
  const neighbour=tangentCoord&&surfaceCoordTo3D(...tangentCoord);
  const tangent=neighbour?neighbour.map((n,i)=>n-hit[i]):[1,0,0];
  const dot=tangent.reduce((n,v,i)=>n+v*hit.normal[i],0);
  let along=tangent.map((n,i)=>n-dot*hit.normal[i]);
  const len=Math.hypot(...along)||1;along=along.map(n=>n/len);
  const n=hit.normal,side=[n[1]*along[2]-n[2]*along[1],n[2]*along[0]-n[0]*along[2],n[0]*along[1]-n[1]*along[0]];
  const sign=rng()>.5?1:-1;
  const drift=n.map((v,i)=>v*1.05+side[i]*sign*(.85+rng()*.25)+along[i]*(rng()-.5)*.35),norm=Math.hypot(...drift);
  positions.push(...hit);driftDirs.push(...drift.map(n=>n/norm));
  timings.push(spawn,Math.min(.16+rng()*.02,.99-spawn));colorSizes.push(1,1,1,5.0+rng()*1.0);layerIds.push(layer);
 };
 for(const [layer,curves,dots] of [[0,LAYER_A_CURVES,DUMMY_A],[1,LAYER_B_CURVES,DUMMY_B]]){
  for(let k=0;k<72;k++){
   const s=(k+.5)/72,curve=curves.find(c=>s<=c.endS)||curves.at(-1);
   const t=(s-curve.startS)/(curve.endS-curve.startS);
   const coord=curve.radius?curve.center.map((n,i)=>n+curve.radius*(i?Math.sin:Math.cos)(curve.start+(curve.end-curve.start)*t)):curve.a.map((n,i)=>n+(curve.b[i]-n)*t);
   add(coord,curvePhase(curve,t),layer,curveCoord(curve,Math.min(1,t+.008)));
  }dots.forEach((coord,i)=>add(coord,birth((i+.5)/dots.length),layer,[coord[0]+.001,coord[1]+.001]));
 }
 return {positions:new Float32Array(positions),driftDirs:new Float32Array(driftDirs),timings:new Float32Array(timings),colorSizes:new Float32Array(colorSizes),layerIds:new Float32Array(layerIds),count:layerIds.length,misses,candidates,maxProjectionError};
}

const instances = new WeakMap();

export function createE22Surface(host, { seed = 1 } = {}) {
  if (instances.has(host)) return instances.get(host);

  const canvas = document.createElement('canvas');
  canvas.className = 'e22-surface-canvas';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:block;';
  host.appendChild(canvas);

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'low-power'
  });

  if (!gl) {
    throw new Error('E22 real mesh surface requires WebGL2 support');
  }

  function compileShader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error('E22 shader compilation failed: ' + err);
    }
    return s;
  }

  function createProgram(vsSrc, fsSrc) {
    const vs = compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl.FRAGMENT_SHADER, fsSrc);
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const err = gl.getProgramInfoLog(p);
      gl.deleteProgram(p);
      throw new Error('E22 program link failed: ' + err);
    }
    return { program: p, vs, fs };
  }

  // 1. Mesh Program & VAO
  const meshProg = createProgram(meshVert, meshFrag);
  const meshVao = gl.createVertexArray();
  gl.bindVertexArray(meshVao);

  const meshBuffers = [];
  const meshAttribData = [
    ['position', 3, mesh.positions],
    ['normal', 3, mesh.normals],
    ['uv', 2, mesh.uvs],
    ['bary', 3, mesh.barycentric],
    ['edgeMask', 3, ensureEdgeMasks(mesh)],
    ['edgeAltitude', 3, ensureEdgeAltitudes(mesh)]
  ];

  for (const [name, size, data] of meshAttribData) {
    const buf = gl.createBuffer();
    meshBuffers.push(buf);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(meshProg.program, name);
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    }
  }

  const meshUniformNames = ['mvp', 'eye', 'uLayerA', 'uLayerB', 'uPeelA', 'uPeelB', 'uStarGlow', 'uTimeMs', 'uSeed', 'uFilterColor'];
  const meshUniforms = Object.fromEntries(
    meshUniformNames.map(name => [name, gl.getUniformLocation(meshProg.program, name)])
  );

  // 2. Particle Program & VAO
  const partProg = createProgram(particleVert, particleFrag);
  const partVao = gl.createVertexArray();
  gl.bindVertexArray(partVao);

  const particleData = buildPeelingParticles(seed);
  const partBuffers = [];
  const partAttribData = [
    ['aBasePos', 3, particleData.positions],
    ['aDriftDir', 3, particleData.driftDirs],
    ['aTiming', 2, particleData.timings],
    ['aColorSize', 4, particleData.colorSizes],
    ['aLayerId', 1, particleData.layerIds]
  ];

  for (const [name, size, data] of partAttribData) {
    const buf = gl.createBuffer();
    partBuffers.push(buf);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(partProg.program, name);
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    }
  }

  const partUniformNames = ['mvp', 'uPeelA', 'uPeelB', 'uDpr', 'uFilterColor'];
  const partUniforms = Object.fromEntries(
    partUniformNames.map(name => [name, gl.getUniformLocation(partProg.program, name)])
  );

  gl.bindVertexArray(null);

  let disposed = false;
  host.dataset.gpuResources = '1';

  const instance = {
    canvas,
    particleCount: particleData.count,
    draw({
      layerA = 1.0,
      layerB = 1.0,
      peelA = 0.0,
      peelB = 0.0,
      starGlow = 1,
      filterColor = [0,.88,1],
      timeMs = 0,
      seed: runSeed = seed,
      framing = {}
    } = {}) {
      if (disposed) return;
      const rect = host.getBoundingClientRect();
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round((rect.width || 400) * dpr));
      const h = Math.max(1, Math.round((rect.height || 300) * dpr));

      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      let visible=0;
      for(let i=0;i<particleData.count;i++){
        const peel=particleData.layerIds[i]<0.5?peelA:peelB;
        const born=particleData.timings[i*2],life=particleData.timings[i*2+1];
        if(peel>born&&peel<born+life&&peel<1)visible++;
      }
      host.dataset.activeParticles=String(visible);
      host.dataset.particleCapacity=String(particleData.count);
      host.dataset.particleOrigins='mesh-raycast';
      host.dataset.raycastMisses=String(particleData.misses);
      host.dataset.particleCandidates=String(particleData.candidates);
      host.dataset.projectionError=String(particleData.maxProjectionError);
      host.dataset.meshTriangles=String(mesh.positions.length/9);
      host.dataset.stars='17';host.dataset.edges='16';host.dataset.frontSync='shared-curve-local-phase';
      gl.viewport(0, 0, w, h);

      // Framing matrix
      const aspect = w / h;
      const m = framedMatrix({ scale: 2.32 * Math.min(1, (4 / 3) / aspect), ...framing });
      for (let col = 0; col < 4; col++) m[col * 4 + 1] *= aspect / (4 / 3);
      const matMvp = new Float32Array(m);

      // --- Pass 1: Render 3D Black Bismuth Mesh with Constellation & Lines ---
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      gl.useProgram(meshProg.program);
      gl.bindVertexArray(meshVao);

      gl.uniformMatrix4fv(meshUniforms.mvp, false, matMvp);
      gl.uniform3fv(meshUniforms.eye, new Float32Array(sourceCamera.eye));
      gl.uniform1f(meshUniforms.uLayerA, layerA);
      gl.uniform1f(meshUniforms.uLayerB, layerB);
      gl.uniform1f(meshUniforms.uPeelA, peelA);
      gl.uniform1f(meshUniforms.uPeelB, peelB);
      gl.uniform1f(meshUniforms.uStarGlow, starGlow);
      gl.uniform3fv(meshUniforms.uFilterColor,filterColor);
      gl.uniform1f(meshUniforms.uTimeMs, timeMs);
      gl.uniform1f(meshUniforms.uSeed, runSeed);

      gl.drawArrays(gl.TRIANGLES, 0, mesh.positions.length / 3);

      // --- Pass 2: Render Peeling & Dissipating Particles (if active) ---
      // Only draw when actively peeling; fully skipped if both peel stages are idle/complete
      const particlesActive = (peelA > 0.0 && peelA < 1.0) || (peelB > 0.0 && peelB < 1.0);

      if (particlesActive) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE); // Additive luminous composite
        gl.depthMask(false);                // Do not write depth for soft light particles
        gl.disable(gl.CULL_FACE);

        gl.useProgram(partProg.program);
        gl.bindVertexArray(partVao);

        gl.uniformMatrix4fv(partUniforms.mvp, false, matMvp);
        gl.uniform1f(partUniforms.uPeelA, peelA);
        gl.uniform1f(partUniforms.uPeelB, peelB);
        gl.uniform1f(partUniforms.uDpr, dpr);
        gl.uniform3fv(partUniforms.uFilterColor,filterColor);

        gl.drawArrays(gl.POINTS, 0, particleData.count);

        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;

      // Clean mesh resources
      meshBuffers.forEach(b => gl.deleteBuffer(b));
      gl.deleteVertexArray(meshVao);
      gl.deleteProgram(meshProg.program);
      gl.deleteShader(meshProg.vs);
      gl.deleteShader(meshProg.fs);

      // Clean particle resources
      partBuffers.forEach(b => gl.deleteBuffer(b));
      gl.deleteVertexArray(partVao);
      gl.deleteProgram(partProg.program);
      gl.deleteShader(partProg.vs);
      gl.deleteShader(partProg.fs);

      gl.getExtension('WEBGL_lose_context')?.loseContext();
      host.dataset.gpuResources = '0';
      for(const key of ['raycastMisses','particleCandidates','projectionError','meshTriangles','stars','edges','frontSync','particleCapacity','particleOrigins','activeParticles'])delete host.dataset[key];
      canvas.remove();
      instances.delete(host);
    }
  };

  instances.set(host, instance);
  return instance;
}

export function disposeE22Surface(host) {
  const inst = instances.get(host);
  if (inst) inst.dispose();
}






