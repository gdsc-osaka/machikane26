import {layoutLabels,drawStarTelemetry,drawAnalysis,drawGraticule,drawScanTelemetry} from './telemetry.js?v=20261015c';
// Centaurus Phase 1 Pure WebGL2 & Dual-Pane Preview Script
// No external dependencies. Strict pure JavaScript ES module.
import {starIgnitionTime,easeOutBack,decodeText,clamp} from './timing.js?v=20261015c';
import {scanBounds,scanBoundary,scanAtTime,clipObservationUI,drawScanLaser} from './scan-reveal.js?v=20261015c';
import {identificationAt,effectPresentation,REVIEW_SCENES} from './identification.js?v=20261015c';
import {lightPath,drawLightStar,ignition,lineReveal,drawTelemetry,constellationBrightness,drawSparks} from './cinematic.js?v=20261015c';

const STATE = {
  data: null,
  mesh: null,
  texture: null,
  camPreset: 'reference', // 'reference', 'yaw-minus15', 'yaw-plus15', 'dist-08', 'dist-15', 'free'
  yawDeg: 0,
  pitchDeg: 45,
  distance: 1.1,
  target: [0, 0, -0.25],
  filter: "SCIENCE",
  material: "black",
  showConstellation: true,
  showLabels: true,
  displayZoom: 2.4,
  showProxima: false,
  scanProgress: 1,
  scanFrame: null,
  scanRun: 0,
  scanFrames: 0,
  scanElapsedMs: Infinity,
  renderTimes:[],
  frameIntervals:[],
  starIgnitions: new Map(),
  identification: null,
  showWireframe: false,
  isDragging: false,
  lastMouseX: 0,
  lastMouseY: 0
};

// Fixed Reference System Constants (Draft06 specifications)
const REF_SYSTEM = {
  worldCenter: [0, 0, -0.25],
  worldRight: [1, 0, 0],
  worldUp: [0, Math.SQRT1_2, Math.SQRT1_2], // (0, sqrt(0.5), sqrt(0.5))
  refEye: [0, -0.777817459, 0.527817459],
  refDistance: 1.1,
  refElevationDeg: 45.0,
  lensMm: 32,
  sensorWidthMm: 36
};

// -------------------------------------------------------------
// 1. Math utilities: Vector3, Matrix4
// -------------------------------------------------------------
const Vec3 = {
  create: (x = 0, y = 0, z = 0) => [x, y, z],
  set: (out, x, y, z) => { out[0] = x; out[1] = y; out[2] = z; return out; },
  add: (out, a, b) => { out[0] = a[0] + b[0]; out[1] = a[1] + b[1]; out[2] = a[2] + b[2]; return out; },
  sub: (out, a, b) => { out[0] = a[0] - b[0]; out[1] = a[1] - b[1]; out[2] = a[2] - b[2]; return out; },
  scale: (out, a, s) => { out[0] = a[0] * s; out[1] = a[1] * s; out[2] = a[2] * s; return out; },
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (out, a, b) => {
    const ax = a[0], ay = a[1], az = a[2];
    const bx = b[0], by = b[1], bz = b[2];
    out[0] = ay * bz - az * by;
    out[1] = az * bx - ax * bz;
    out[2] = ax * by - ay * bx;
    return out;
  },
  len: a => Math.hypot(a[0], a[1], a[2]),
  norm: (out, a) => {
    const l = Math.hypot(a[0], a[1], a[2]);
    if (l > 1e-8) {
      out[0] = a[0] / l; out[1] = a[1] / l; out[2] = a[2] / l;
    } else {
      out[0] = 0; out[1] = 0; out[2] = 0;
    }
    return out;
  }
};

const Mat4 = {
  create: () => new Float32Array([
    1,0,0,0,
    0,1,0,0,
    0,0,1,0,
    0,0,0,1
  ]),
  identity: (out) => {
    out.fill(0);
    out[0] = out[5] = out[10] = out[15] = 1;
    return out;
  },
  multiply: (out, a, b) => {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
    for (let i = 0; i < 4; i++) {
      const b0 = b[i*4], b1 = b[i*4+1], b2 = b[i*4+2], b3 = b[i*4+3];
      out[i*4]   = a00*b0 + a10*b1 + a20*b2 + a30*b3;
      out[i*4+1] = a01*b0 + a11*b1 + a21*b2 + a31*b3;
      out[i*4+2] = a02*b0 + a12*b1 + a22*b2 + a32*b3;
      out[i*4+3] = a03*b0 + a13*b1 + a23*b2 + a33*b3;
    }
    return out;
  },
  perspective: (out, fovYRad, aspect, near, far) => {
    const f = 1.0 / Math.tan(fovYRad / 2);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = (far + near) / (near - far);
    out[11] = -1;
    out[14] = (2 * far * near) / (near - far);
    return out;
  },
  lookAt: (out, eye, center, up) => {
    const z = Vec3.create();
    Vec3.sub(z, eye, center);
    Vec3.norm(z, z);
    const x = Vec3.create();
    Vec3.cross(x, up, z);
    Vec3.norm(x, x);
    const y = Vec3.create();
    Vec3.cross(y, z, x);

    out[0] = x[0]; out[1] = y[0]; out[2] = z[0]; out[3] = 0;
    out[4] = x[1]; out[5] = y[1]; out[6] = z[1]; out[7] = 0;
    out[8] = x[2]; out[9] = y[2]; out[10] = z[2]; out[11] = 0;
    out[12] = -Vec3.dot(x, eye);
    out[13] = -Vec3.dot(y, eye);
    out[14] = -Vec3.dot(z, eye);
    out[15] = 1;
    return out;
  },
  transformVec4: (out, m, v) => {
    const x = v[0], y = v[1], z = v[2], w = v[3];
    out[0] = m[0]*x + m[4]*y + m[8]*z  + m[12]*w;
    out[1] = m[1]*x + m[5]*y + m[9]*z  + m[13]*w;
    out[2] = m[2]*x + m[6]*y + m[10]*z + m[14]*w;
    out[3] = m[3]*x + m[7]*y + m[11]*z + m[15]*w;
    return out;
  }
};

// -------------------------------------------------------------
// 2. Moller-Trumbore Ray-Triangle Intersection
// -------------------------------------------------------------
function intersectRayTriangle(orig, dir, v0, v1, v2) {
  const e1 = Vec3.create();
  const e2 = Vec3.create();
  Vec3.sub(e1, v1, v0);
  Vec3.sub(e2, v2, v0);
  const pvec = Vec3.create();
  Vec3.cross(pvec, dir, e2);
  const det = Vec3.dot(e1, pvec);
  if (Math.abs(det) < 1e-8) return null;
  const invDet = 1.0 / det;

  const tvec = Vec3.create();
  Vec3.sub(tvec, orig, v0);
  const u = Vec3.dot(tvec, pvec) * invDet;
  if (u < 0.0 || u > 1.0) return null;

  const qvec = Vec3.create();
  Vec3.cross(qvec, tvec, e1);
  const v = Vec3.dot(dir, qvec) * invDet;
  if (v < 0.0 || u + v > 1.0) return null;

  const t = Vec3.dot(e2, qvec) * invDet;
  if (t < 1e-5) return null;

  return { t, u, v };
}

// Raycast against entire mesh
function raycastMesh(orig, dir, mesh) {
  let closestT = Infinity;
  let closestHit = null;
  const count = mesh.positions.length / 9; // each triangle has 3 vertices * 3 floats

  for (let i = 0; i < count; i++) {
    const idx = i * 9;
    const v0 = [mesh.positions[idx], mesh.positions[idx+1], mesh.positions[idx+2]];
    const v1 = [mesh.positions[idx+3], mesh.positions[idx+4], mesh.positions[idx+5]];
    const v2 = [mesh.positions[idx+6], mesh.positions[idx+7], mesh.positions[idx+8]];

    const res = intersectRayTriangle(orig, dir, v0, v1, v2);
    if (res && res.t < closestT) {
      closestT = res.t;
      const hitPos = [
        orig[0] + dir[0] * res.t,
        orig[1] + dir[1] * res.t,
        orig[2] + dir[2] * res.t
      ];
      // Normal interpolation or face normal
      const n0 = [mesh.normals[idx], mesh.normals[idx+1], mesh.normals[idx+2]];
      const n1 = [mesh.normals[idx+3], mesh.normals[idx+4], mesh.normals[idx+5]];
      const n2 = [mesh.normals[idx+6], mesh.normals[idx+7], mesh.normals[idx+8]];
      const hitNormal = [
        (1 - res.u - res.v) * n0[0] + res.u * n1[0] + res.v * n2[0],
        (1 - res.u - res.v) * n0[1] + res.u * n1[1] + res.v * n2[1],
        (1 - res.u - res.v) * n0[2] + res.u * n1[2] + res.v * n2[2]
      ];
      Vec3.norm(hitNormal, hitNormal);
      closestHit = { t: res.t, pos: hitPos, normal: hitNormal };
    }
  }
  return closestHit;
}

// -------------------------------------------------------------
// 3. Precompute Surface Mapping of Stars and Lines
// -------------------------------------------------------------
let CACHED_MAPPINGS = null;
let VISIBILITY_CACHE={eye:'',points:new Map()};
let DUST_POINTS=[];

function computeSurfaceMappings(centaurusData, mesh) {
  const center = REF_SYSTEM.worldCenter;
  const right = REF_SYSTEM.worldRight;
  const up = REF_SYSTEM.worldUp;
  const eye0 = REF_SYSTEM.refEye;
  // 1. Map 17 stars + Proxima to mesh surface
  const mappedStars = {};
  for (const s of centaurusData.stars) {
    const planeX = s.xy[0];
    const planeY = s.xy[1];
    const pPlane = [
      center[0] + planeX * right[0] + planeY * up[0],
      center[1] + planeX * right[1] + planeY * up[1],
      center[2] + planeX * right[2] + planeY * up[2]
    ];
    const rayDir = Vec3.create();
    Vec3.sub(rayDir, pPlane, eye0);
    Vec3.norm(rayDir, rayDir);

    const hit = raycastMesh(eye0, rayDir, mesh);
    mappedStars[s.id] = {
      ...s,
      planePos: pPlane,
      surfacePos: hit ? hit.pos : pPlane,
      normal: hit ? hit.normal : [0, 0, 1],
      hitFound: !!hit
    };
  }

  // Map Proxima
  const pX = centaurusData.proxima.xy[0];
  const pY = centaurusData.proxima.xy[1];
  const pPlaneProxima = [
    center[0] + pX * right[0] + pY * up[0],
    center[1] + pX * right[1] + pY * up[1],
    center[2] + pX * right[2] + pY * up[2]
  ];
  const pRay = Vec3.create();
  Vec3.sub(pRay, pPlaneProxima, eye0);
  Vec3.norm(pRay, pRay);
  const pHit = raycastMesh(eye0, pRay, mesh);
  const mappedProxima = {
    ...centaurusData.proxima,
    planePos: pPlaneProxima,
    surfacePos: pHit ? pHit.pos : pPlaneProxima,
    normal: pHit ? pHit.normal : [0, 0, 1],
    hitFound: !!pHit
  };

  // 2. Sample and map edges densely along 3D rock surface
  const SAMPLES_PER_EDGE = 40;
  const mappedEdges = [];

  for (const poly of centaurusData.edges) {
    for (let k = 0; k < poly.length - 1; k++) {
      const hipA = poly[k];
      const hipB = poly[k + 1];
      const starA = centaurusData.stars.find(s => s.id === hipA);
      const starB = centaurusData.stars.find(s => s.id === hipB);
      if (!starA || !starB) continue;

      const edgePoints = [];
      for (let s = 0; s <= SAMPLES_PER_EDGE; s++) {
        const t = s / SAMPLES_PER_EDGE;
        const curX = (1 - t) * starA.xy[0] + t * starB.xy[0];
        const curY = (1 - t) * starA.xy[1] + t * starB.xy[1];

        const curPlane = [
          center[0] + curX * right[0] + curY * up[0],
          center[1] + curX * right[1] + curY * up[1],
          center[2] + curX * right[2] + curY * up[2]
        ];
        const rDir = Vec3.create();
        Vec3.sub(rDir, curPlane, eye0);
        Vec3.norm(rDir, rDir);

        const rHit = raycastMesh(eye0, rDir, mesh);
        edgePoints.push({
          planePos: curPlane,
          surfacePos: rHit ? rHit.pos : curPlane,
          normal: rHit ? rHit.normal : [0, 0, 1],
          hitFound: !!rHit
        });
      }
      mappedEdges.push({ hipA, hipB, points: edgePoints });
    }
  }

  // Coordinate graticule uses the same RA/DEC transform as the stars.
  const proj=centaurusData.projection;
  const [ra0,dec0]=proj.referenceCenterRaDec;
  const scale=proj.scaleMetersPerDegree;
  const grid=[];
  const raBounds=centaurusData.stars.map(s=>s.raDegrees);
  const decBounds=centaurusData.stars.map(s=>s.decDegrees);
  const raMin=Math.min(...raBounds),raMax=Math.max(...raBounds);
  const decMin=Math.min(...decBounds),decMax=Math.max(...decBounds);
  function gridLine(raA,decA,raB,decB) {
    const points=[];
    for(let i=0;i<=30;i++) {
      const t=i/30,ra=raA+(raB-raA)*t,dec=decA+(decB-decA)*t;
      const x=-(ra-ra0)*proj.cos49*scale,y=(dec-dec0)*scale;
      const p=center.map((v,k)=>v+x*right[k]+y*up[k]);
      const dir=p.map((v,k)=>v-eye0[k]),length=Math.hypot(...dir);
      const hit=raycastMesh(eye0,dir.map(v=>v/length),mesh);
      points.push(hit?hit.pos:null);
    }
    grid.push(points);
  }
  for(let ra=Math.ceil(raMin/15)*15;ra<raMax;ra+=15) gridLine(ra,decMin,ra,decMax);
  for(let dec=Math.ceil(decMin/10)*10;dec<decMax;dec+=10) gridLine(raMin,dec,raMax,dec);
  CACHED_MAPPINGS = {
    grid,
    stars: mappedStars,
    proxima: mappedProxima,
    edges: mappedEdges
  };
}

// -------------------------------------------------------------
// 4. WebGL2 Mesh Shader Setup
// -------------------------------------------------------------
let GL = null;
let crystalSourceCanvas=null,crystalCacheCanvas=null,crystalCacheKey=null,crystalDraws=0;
let dustCacheCanvas=null,dustCacheKey=null;
let SHADER_PROGRAM = null;
let MESH_BUFFERS = null;
let GL_TEXTURE = null;

const VS_SOURCE = `#version 300 es
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aBary;
layout(location = 4) in vec3 aEdges;

uniform mat4 uMvp;
uniform mat4 uModel;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out vec3 vBary;
flat out vec3 vEdges;

void main() {
  vWorldPos = (uModel * vec4(aPosition, 1.0)).xyz;
  vNormal = mat3(uModel) * aNormal;
  vUv = aUv;vBary=aBary;vEdges=aEdges;
  gl_Position = uMvp * vec4(aPosition, 1.0);
}
`;

const FS_SOURCE = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in vec3 vBary;
flat in vec3 vEdges;

uniform sampler2D uTexture;
uniform vec3 uEyePos;
uniform float uWireframeOnly;
uniform float uLegacyMaterial;

out vec4 fragColor;

void main() {
  if (uWireframeOnly > 0.5) {
    fragColor = vec4(0.2, 0.5, 0.7, 0.4);
    return;
  }

  vec3 N = normalize(vNormal);
  vec3 V = normalize(uEyePos - vWorldPos);

  // Directional lighting from top-front
  vec3 L = normalize(vec3(0.3, -0.6, 0.75));
  float NdotL = max(dot(N, L), 0.0);
  float diff = 0.28 + 0.72 * NdotL;

  vec4 texColor = texture(uTexture, vec2(vUv.x, 1.0 - vUv.y));
  float facing=abs(dot(N,V));
  float sweep=.5+.5*sin(vWorldPos.x*11.+vWorldPos.y*8.+vWorldPos.z*5.);
  float gradient=clamp(.15+.35*NdotL+.28*(vWorldPos.z+.49)/.48+.22*sweep,0.,1.);
  vec3 color=mix(vec3(5.,6.,10.)/255.,vec3(13.,16.,29.)/255.,gradient);
  // Actual non-coplanar mesh edges; screen derivatives maintain thin pixel cores.
  vec3 distancePx=vBary/max(fwidth(vBary),vec3(.00001));
  distancePx=mix(vec3(10000.),distancePx,vEdges);
  float edge=min(distancePx.x,min(distancePx.y,distancePx.z));
  float hue=fract(.5+dot(N,vec3(.23,.57,.37))+dot(V,vec3(.7,.35,.2)));
  vec3 oil=hue<.5?mix(vec3(0.,.94,1.),vec3(1.,0.,.63),hue*2.):mix(vec3(1.,0.,.63),vec3(.54,.17,.89),(hue-.5)*2.);
  float edgeLight=.18+.82*pow(1.-facing,1.5);
  color+=oil*(exp(-edge*edge/28.)*.08+exp(-edge*edge/1.2)*.65)*edgeLight;
  // Five subsurface sample planes: camera-ray offsets produce real view parallax.
  for(int i=1;i<=5;i++) {
    vec3 q=(vWorldPos-V*float(i)*.014)*180.;vec3 cell=floor(q);
    float seed=fract(sin(dot(cell,vec3(12.9898,78.233,37.719)))*43758.5453);
    float dust=exp(-dot(fract(q)-.5,fract(q)-.5)*150.)*step(.972,seed);
    color+=vec3(.19,.55,.65)*dust*.3/float(i);
  }
  if(uLegacyMaterial>0.5) color = texColor.rgb*diff;

  fragColor = vec4(color, 1.0);
}
`;

function initGL(canvas) {
  crystalSourceCanvas=document.createElement('canvas');
  crystalCacheCanvas=document.createElement('canvas');
  dustCacheCanvas=document.createElement('canvas');
  GL = crystalSourceCanvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer:true });
  if (!GL) throw new Error('WebGL 2.0 context is not available in this browser');

  // Compile shaders
  const vs = GL.createShader(GL.VERTEX_SHADER);
  GL.shaderSource(vs, VS_SOURCE);
  GL.compileShader(vs);
  if (!GL.getShaderParameter(vs, GL.COMPILE_STATUS)) {
    throw new Error('VS compile failed: ' + GL.getShaderInfoLog(vs));
  }

  const fs = GL.createShader(GL.FRAGMENT_SHADER);
  GL.shaderSource(fs, FS_SOURCE);
  GL.compileShader(fs);
  if (!GL.getShaderParameter(fs, GL.COMPILE_STATUS)) {
    throw new Error('FS compile failed: ' + GL.getShaderInfoLog(fs));
  }

  SHADER_PROGRAM = GL.createProgram();
  GL.attachShader(SHADER_PROGRAM, vs);
  GL.attachShader(SHADER_PROGRAM, fs);
  GL.linkProgram(SHADER_PROGRAM);
  if (!GL.getProgramParameter(SHADER_PROGRAM, GL.LINK_STATUS)) {
    throw new Error('Program link failed: ' + GL.getProgramInfoLog(SHADER_PROGRAM));
  }

  GL.enable(GL.DEPTH_TEST);
  GL.depthFunc(GL.LEQUAL);
}

function uploadMesh(mesh) {
  const vao = GL.createVertexArray();
  GL.bindVertexArray(vao);

  // Positions
  const posBuf = GL.createBuffer();
  GL.bindBuffer(GL.ARRAY_BUFFER, posBuf);
  GL.bufferData(GL.ARRAY_BUFFER, new Float32Array(mesh.positions), GL.STATIC_DRAW);
  GL.enableVertexAttribArray(0);
  GL.vertexAttribPointer(0, 3, GL.FLOAT, false, 0, 0);

  // Normals
  const normBuf = GL.createBuffer();
  GL.bindBuffer(GL.ARRAY_BUFFER, normBuf);
  GL.bufferData(GL.ARRAY_BUFFER, new Float32Array(mesh.normals), GL.STATIC_DRAW);
  GL.enableVertexAttribArray(1);
  GL.vertexAttribPointer(1, 3, GL.FLOAT, false, 0, 0);

  // UVs
  const uvBuf = GL.createBuffer();
  GL.bindBuffer(GL.ARRAY_BUFFER, uvBuf);
  GL.bufferData(GL.ARRAY_BUFFER, new Float32Array(mesh.uvs), GL.STATIC_DRAW);
  GL.enableVertexAttribArray(2);
  GL.vertexAttribPointer(2, 2, GL.FLOAT, false, 0, 0);

  // Weld edge endpoints only for adjacency classification; original mesh stays intact.
  const adjacency=new Map(),triangles=mesh.positions.length/9;
  const key=v=>v.map(x=>x.toFixed(6)).join(',');
  for(let t=0;t<triangles;t++) {
    const v=[0,1,2].map(i=>mesh.positions.slice(t*9+i*3,t*9+i*3+3));
    const u=v[1].map((x,i)=>x-v[0][i]),w=v[2].map((x,i)=>x-v[0][i]);
    const normal=Vec3.create();Vec3.cross(normal,u,w);Vec3.norm(normal,normal);
    for(let k=0;k<3;k++){
      const edge=[key(v[(k+1)%3]),key(v[(k+2)%3])].sort().join('|');
      if(!adjacency.has(edge))adjacency.set(edge,[]);adjacency.get(edge).push({t,k,normal});
    }
  }
  const flags=new Float32Array(triangles*9),bary=new Float32Array(triangles*9);
  for(const entries of adjacency.values()){
    const sharp=entries.length===1||entries.some(e=>Vec3.dot(e.normal,entries[0].normal)<.85);
    if(sharp)for(const {t,k} of entries)for(let v=0;v<3;v++)flags[t*9+v*3+k]=1;
  }
  for(let t=0;t<triangles;t++)for(let v=0;v<3;v++)bary[t*9+v*3+v]=1;
  for(const [location,values] of [[3,bary],[4,flags]]){
    GL.bindBuffer(GL.ARRAY_BUFFER,GL.createBuffer());GL.bufferData(GL.ARRAY_BUFFER,values,GL.STATIC_DRAW);
    GL.enableVertexAttribArray(location);GL.vertexAttribPointer(location,3,GL.FLOAT,false,0,0);
  }

  MESH_BUFFERS = {
    vao,
    vertexCount: mesh.positions.length / 3
  };
}

function uploadTexture(img) {
  GL_TEXTURE = GL.createTexture();
  GL.bindTexture(GL.TEXTURE_2D, GL_TEXTURE);
  GL.texImage2D(GL.TEXTURE_2D, 0, GL.RGBA, GL.RGBA, GL.UNSIGNED_BYTE, img);
  GL.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_MIN_FILTER, GL.LINEAR);
  GL.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_MAG_FILTER, GL.LINEAR);
  GL.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_WRAP_S, GL.CLAMP_TO_EDGE);
  GL.texParameteri(GL.TEXTURE_2D, GL.TEXTURE_WRAP_T, GL.CLAMP_TO_EDGE);
}

// -------------------------------------------------------------
// 5. Camera & View Calculation
// -------------------------------------------------------------
function getCurrentCameraState() {
  let target = STATE.target;
  let eye = Vec3.create();

  if (STATE.camPreset === 'reference') {
    eye = [...REF_SYSTEM.refEye];
  } else if (STATE.camPreset === 'yaw-minus15') {
    // Rotated around world Z by -15 deg relative to reference
    const angleRad = -15 * Math.PI / 180;
    const refDir = [REF_SYSTEM.refEye[0] - target[0], REF_SYSTEM.refEye[1] - target[1], REF_SYSTEM.refEye[2] - target[2]];
    const x = refDir[0] * Math.cos(angleRad) - refDir[1] * Math.sin(angleRad);
    const y = refDir[0] * Math.sin(angleRad) + refDir[1] * Math.cos(angleRad);
    eye = [target[0] + x, target[1] + y, REF_SYSTEM.refEye[2]];
  } else if (STATE.camPreset === 'yaw-plus15') {
    const angleRad = 15 * Math.PI / 180;
    const refDir = [REF_SYSTEM.refEye[0] - target[0], REF_SYSTEM.refEye[1] - target[1], REF_SYSTEM.refEye[2] - target[2]];
    const x = refDir[0] * Math.cos(angleRad) - refDir[1] * Math.sin(angleRad);
    const y = refDir[0] * Math.sin(angleRad) + refDir[1] * Math.cos(angleRad);
    eye = [target[0] + x, target[1] + y, REF_SYSTEM.refEye[2]];
  } else if (STATE.camPreset === 'dist-08') {
    const dir = Vec3.create();
    Vec3.sub(dir, REF_SYSTEM.refEye, target);
    Vec3.norm(dir, dir);
    Vec3.scale(eye, dir, 0.8);
    Vec3.add(eye, eye, target);
  } else if (STATE.camPreset === 'dist-15') {
    const dir = Vec3.create();
    Vec3.sub(dir, REF_SYSTEM.refEye, target);
    Vec3.norm(dir, dir);
    Vec3.scale(eye, dir, 1.5);
    Vec3.add(eye, eye, target);
  } else if (STATE.camPreset === 'placement-side') {
    eye = [0.8,-0.65,0.25];
    target = [0,-0.16,-0.09];
  } else { // Free orbit
    const yaw = STATE.yawDeg * Math.PI / 180;
    const pitch = STATE.pitchDeg * Math.PI / 180;
    const d = STATE.distance;
    const x = d * Math.cos(pitch) * Math.sin(yaw);
    const y = -d * Math.cos(pitch) * Math.cos(yaw);
    const z = d * Math.sin(pitch);
    eye = [target[0] + x, target[1] + y, target[2] + z];
  }

  return { eye, target };
}

// -------------------------------------------------------------
// 6. Main Rendering Function (Executed on Demand Only)
// -------------------------------------------------------------
function render() {
  if (!GL || !MESH_BUFFERS || !CACHED_MAPPINGS) return;

  const glCanvas = document.getElementById('webgl-canvas');
  const overlayCanvas = document.getElementById('overlay-canvas');
  const dpr = Math.min(window.devicePixelRatio || 1,2);

  // Sync buffer size with client size
  const displayWidth = Math.round(glCanvas.clientWidth * dpr);
  const displayHeight = Math.round(glCanvas.clientHeight * dpr);
  if (glCanvas.width !== displayWidth || glCanvas.height !== displayHeight) {
    glCanvas.width = displayWidth;
    glCanvas.height = displayHeight;
    overlayCanvas.width = displayWidth;
    overlayCanvas.height = displayHeight;
    crystalSourceCanvas.width=crystalCacheCanvas.width=dustCacheCanvas.width=displayWidth;
    crystalSourceCanvas.height=crystalCacheCanvas.height=dustCacheCanvas.height=displayHeight;
    GL.viewport(0, 0, displayWidth, displayHeight);
    crystalCacheKey=null;dustCacheKey=null;
  }

  // Camera setup
  const { eye, target } = getCurrentCameraState();
  const eyeKey=eye.join(',');
  if(VISIBILITY_CACHE.eye!==eyeKey) VISIBILITY_CACHE={eye:eyeKey,points:new Map()};
  const up = REF_SYSTEM.worldUp;

  const aspect = glCanvas.width / glCanvas.height;
  // Compute vertical FOV matching 32mm lens / 36mm sensor width
  const fovH = 2 * Math.atan(18 / 32); // 58.7156 deg
  const fovY = 2 * Math.atan(Math.tan(fovH / 2) / aspect);

  const matProj = Mat4.create();
  Mat4.perspective(matProj, fovY, aspect, 0.05, 5.0);
  // Display crop only: both layers share this magnification; eye and ray mapping stay fixed.
  matProj[0] *= STATE.displayZoom;
  matProj[5] *= STATE.displayZoom;

  const matView = Mat4.create();
  Mat4.lookAt(matView, eye, target, up);

  const matModel = Mat4.create(); // Identity (mesh in world Z-up)

  const matMvp = Mat4.create();
  Mat4.multiply(matMvp, matView, matModel);
  Mat4.multiply(matMvp, matProj, matMvp);

  const cacheKey=[...eye,...target,glCanvas.width,glCanvas.height,STATE.displayZoom,STATE.material,STATE.showWireframe].join(',');
  if(crystalCacheKey!==cacheKey){
  // 1. Draw 3D Mineral Mesh
  GL.clearColor(0.006, 0.009, 0.016, 1.0);
  GL.clear(GL.COLOR_BUFFER_BIT | GL.DEPTH_BUFFER_BIT);

  GL.useProgram(SHADER_PROGRAM);
  GL.uniformMatrix4fv(GL.getUniformLocation(SHADER_PROGRAM, 'uMvp'), false, matMvp);
  GL.uniformMatrix4fv(GL.getUniformLocation(SHADER_PROGRAM, 'uModel'), false, matModel);
  GL.uniform3fv(GL.getUniformLocation(SHADER_PROGRAM, 'uEyePos'), new Float32Array(eye));
  GL.uniform1f(GL.getUniformLocation(SHADER_PROGRAM, 'uWireframeOnly'), STATE.showWireframe ? 1.0 : 0.0);

  GL.uniform1f(GL.getUniformLocation(SHADER_PROGRAM,'uLegacyMaterial'),STATE.material==='before'?1:0);
  GL.activeTexture(GL.TEXTURE0);
  GL.bindTexture(GL.TEXTURE_2D, GL_TEXTURE);
  GL.uniform1i(GL.getUniformLocation(SHADER_PROGRAM, 'uTexture'), 0);

  GL.bindVertexArray(MESH_BUFFERS.vao);
  GL.drawArrays(GL.TRIANGLES, 0, MESH_BUFFERS.vertexCount);

    crystalCacheCanvas.getContext('2d').drawImage(crystalSourceCanvas,0,0);
    crystalCacheKey=cacheKey;crystalDraws++;
  }
  glCanvas.getContext('2d').drawImage(crystalCacheCanvas,0,0);
  overlayCanvas.dataset.crystalDraws=String(crystalDraws);

  // 2. Draw 2D Overlay: Constellation & Fixed World Plane Artwork
  let ctx = overlayCanvas.getContext('2d');
  ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

  // Helper to project 3D point to screen pixels
  function toScreen(p3D) {
    const v = [p3D[0], p3D[1], p3D[2], 1.0];
    const clip = [0, 0, 0, 0];
    Mat4.transformVec4(clip, matMvp, v);
    if (clip[3] <= 0.0001) return null; // Behind camera
    const ndcX = clip[0] / clip[3];
    const ndcY = clip[1] / clip[3];
    const ndcZ = clip[2] / clip[3];
    if (ndcZ < -1.0 || ndcZ > 1.0) return null;
    const sx = (ndcX * 0.5 + 0.5) * overlayCanvas.width;
    const sy = (1.0 - (ndcY * 0.5 + 0.5)) * overlayCanvas.height;
    return { x: sx, y: sy, depth: ndcZ };
  }

  const uiBounds=scanBounds(Object.values(CACHED_MAPPINGS.stars).map(s=>toScreen(s.surfacePos)).filter(Boolean),24*dpr);
  const overlayContext=ctx;
  if(dustCacheKey!==cacheKey){
    ctx=dustCacheCanvas.getContext('2d');ctx.clearRect(0,0,dustCacheCanvas.width,dustCacheCanvas.height);
  let dustVisible=0,dustParallax=0;
  if(STATE.material!=='before')for(const dust of DUST_POINTS){
    const sc=toScreen(dust.pos);if(!sc)continue;
    const direction=dust.pos.map((v,i)=>v-eye[i]),distance=Math.hypot(...direction);
    const cacheKey=dust.pos;
    if(!VISIBILITY_CACHE.points.has(cacheKey)){
      const hit=raycastMesh(eye,direction.map(v=>v/distance),STATE.mesh);
      VISIBILITY_CACHE.points.set(cacheKey,!!hit&&hit.t<distance&&distance-hit.t<.065);
    }
    if(!VISIBILITY_CACHE.points.get(cacheKey))continue;
    const surfaceScreen=toScreen(dust.front);
    if(surfaceScreen)dustParallax=Math.max(dustParallax,Math.hypot(sc.x-surfaceScreen.x,sc.y-surfaceScreen.y)/dpr);
    dustVisible++;ctx.save();ctx.globalCompositeOperation='lighter';ctx.globalAlpha=dust.alpha;
    const radius=dust.radius*dpr,halo=ctx.createRadialGradient(sc.x,sc.y,0,sc.x,sc.y,radius*4);
    halo.addColorStop(0,'#d2f9ff');halo.addColorStop(.2,'#00f0ff99');halo.addColorStop(1,'#00f0ff00');
    ctx.fillStyle=halo;ctx.fillRect(sc.x-radius*4,sc.y-radius*4,radius*8,radius*8);ctx.restore();
  }
  overlayCanvas.dataset.subsurfaceParticles=String(dustVisible);
  overlayCanvas.dataset.dustParallaxMaxCssPx=String(dustParallax);
    dustCacheKey=cacheKey;ctx=overlayContext;
  }
  ctx.drawImage(dustCacheCanvas,0,0);
  if(STATE.showLabels){
    const pr=STATE.data.projection;
    const map=(ra,dec)=>{const x=-(ra-pr.referenceCenterRaDec[0])*pr.cos49*pr.scaleMetersPerDegree,y=(dec-pr.referenceCenterRaDec[1])*pr.scaleMetersPerDegree;
      return toScreen(REF_SYSTEM.worldCenter.map((v,k)=>v+x*REF_SYSTEM.worldRight[k]+y*REF_SYSTEM.worldUp[k]));};
    drawGraticule(ctx,STATE.data,map,uiBounds,dpr,clipObservationUI,STATE.scanProgress);
  }
  drawConstellation(ctx,Object.values(CACHED_MAPPINGS.stars).map(star=>({star,pt:star.hitFound&&surfaceVisible(star.surfacePos)?toScreen(star.surfacePos):null})),
    CACHED_MAPPINGS.edges.map(e=>({a:e.hipA,b:e.hipB,points:e.points.map(p=>p.hitFound&&surfaceVisible(p.surfacePos)?toScreen(p.surfacePos):null)})),uiBounds,dpr);

  if(STATE.showLabels) drawScanLaser(ctx,uiBounds,STATE.scanProgress,dpr);
  overlayCanvas.dataset.scanProgress=String(STATE.scanProgress);
  document.getElementById('scan-progress').value=String(Math.round(STATE.scanProgress*100));
  const status=STATE.identification?.status||(STATE.scanProgress===1?'観測UI · 100%':`観測UI走査 · ${Math.round(STATE.scanProgress*100)}%`);
  const statusEl=document.getElementById('scan-status');
  if(statusEl.textContent!==status) statusEl.textContent=status;
  overlayCanvas.dataset.identificationScene=STATE.identification?.scene||'review';
  overlayCanvas.dataset.identificationElapsed=String(STATE.identification?.elapsed||0);
  overlayCanvas.dataset.constellationBrightness=String(constellationBrightness(STATE.identification));
  document.getElementById('toggle-proxima').disabled=STATE.identification!==null;
  document.getElementById('filter-mode').disabled=STATE.identification!==null;
  overlayCanvas.dataset.planetVisible=String(!!STATE.identification?.planet);
  overlayCanvas.dataset.planetAlpha=String(STATE.identification?.planetAlpha||0);
  const coordinates=document.getElementById('target-coordinates');
  coordinates.hidden=!STATE.identification?.planet||STATE.identification?.showTelemetry===false;
  if(!coordinates.hidden) coordinates.textContent=`天体 J2000: RA ${(STATE.data.proxima.raDegrees/15).toFixed(6)}h / DEC ${STATE.data.proxima.decDegrees.toFixed(6)}° · 送信用RA/DEC: AR本体の値（未接続）`;
  // Draw Proxima Centauri Marker (Separated Target)
  if ((STATE.identification?STATE.identification.proxima:STATE.showProxima) && CACHED_MAPPINGS.proxima) {
    ctx.save();
    const p = CACHED_MAPPINGS.proxima;
    const sc = p.hitFound && surfaceVisible(p.surfacePos) ? toScreen(p.surfacePos) : null;
    if (sc) {
      drawTelemetry(ctx,sc,STATE.identification||{proxima:true,elapsed:3800,lock:1},dpr,STATE.data.proxima);
    }
    ctx.restore();
  }

  // Update HUD text
  const errors = Object.values(CACHED_MAPPINGS.stars).map(s => {
    const surface = toScreen(s.surfacePos), plane = toScreen(s.planePos);
    return surface && plane ? Math.hypot(surface.x-plane.x, surface.y-plane.y)/dpr : 0;
  });
  const maxError = Math.max(...errors);
  const missed = Object.values(CACHED_MAPPINGS.stars).filter(s => !s.hitFound).length
    + CACHED_MAPPINGS.edges.reduce((n,e) => n + e.points.filter(p => !p.hitFound).length,0);
  overlayCanvas.dataset.alignmentMaxPx = maxError.toFixed(6);
  overlayCanvas.dataset.missedSurfaceSamples = String(missed);
  const total=Object.keys(CACHED_MAPPINGS.stars).length+CACHED_MAPPINGS.edges.reduce((n,e)=>n+e.points.length,0);
  overlayCanvas.dataset.totalSurfaceSamples=String(total);
  overlayCanvas.dataset.proximaSurfaceHit=String(CACHED_MAPPINGS.proxima.hitFound);
  updateHUD(eye, maxError, missed,total);

  // Render Right Pane 2D Planar Chart
  render2DPlanarChart();

  function surfaceVisible(point) {
    if(VISIBILITY_CACHE.points.has(point)) return VISIBILITY_CACHE.points.get(point);
    const dir = point.map((v,i) => v-eye[i]);
    const distance = Math.hypot(...dir);
    const hit = raycastMesh(eye, dir.map(v => v/distance), STATE.mesh);
    const visible=!!hit && hit.t >= distance-0.0005;
    VISIBILITY_CACHE.points.set(point,visible);
    return visible;
  }
}

function updateHUD(eye, maxError, missed,total) {
  const hud = document.getElementById('camera-hud');
  hud.hidden=STATE.showLabels;
  if (!hud) return;
  const dist = Math.hypot(eye[0] - STATE.target[0], eye[1] - STATE.target[1], eye[2] - STATE.target[2]);
  const isRef = STATE.camPreset === 'reference';
  hud.innerHTML = `
    <div>視点モード: <strong>${STATE.camPreset}</strong> ${isRef ? '★ [基準 45°/1.1m]' : ''}</div>
    <div>カメラ座標: [${eye.map(v => v.toFixed(3)).join(', ')}] m</div>
    <div>中心距離: <strong>${dist.toFixed(3)} m</strong> ${STATE.camPreset.startsWith('dist') ? '<span class="note-tag">(距離補正未実装)</span>' : ''}</div>
    <div>表示拡大: ×${STATE.displayZoom.toFixed(1)}（観測位置は固定）</div>
    <div>星図: 実メッシュ表面 / 観測UI: 星位置アンカー</div>
    <div>17星と基準星図との差: ${maxError.toFixed(4)} CSS px<br>星・線の表面ヒット: ${total-missed}/${total} · 未ヒット: ${missed}<br>Proxima表面: ${CACHED_MAPPINGS.proxima.hitFound?'ヒット':'未ヒット'}</div>
  `;
}

// -------------------------------------------------------------
// 7. Right-Pane 2D Planar Chart Rendering
// -------------------------------------------------------------
function render2DPlanarChart() {
  const canvas = document.getElementById('planar-canvas');
  if (!canvas || !STATE.data) return;
  const dpr = Math.min(window.devicePixelRatio || 1,2);
  const displayWidth = Math.round(canvas.clientWidth * dpr);
  const displayHeight = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== displayWidth || canvas.height !== displayHeight) {
    canvas.width = displayWidth;
    canvas.height = displayHeight;
  }

  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Coordinate mapping from metric bounds (-0.15..+0.15, -0.12..+0.12) to pixel space
  const bounds = { minX: -0.14, maxX: 0.14, minY: -0.11, maxY: 0.11 };
  const rangeX = bounds.maxX - bounds.minX;
  const rangeY = bounds.maxY - bounds.minY;
  const scaleP = Math.min(canvas.width / rangeX, canvas.height / rangeY) * 0.9;
  const midX = canvas.width / 2;
  const midY = canvas.height / 2;

  function toPlanarPixels(mX, mY) {
    // Note: +y in astronomical meters is Upward (North)
    const px = midX + mX * scaleP;
    const py = midY - mY * scaleP;
    return { x: px, y: py };
  }

  // Draw coordinate grid lines (subtle)
  const uiBounds=scanBounds(STATE.data.stars.map(s=>toPlanarPixels(...s.xy)),24*dpr);
  const pr=STATE.data.projection;
  if(STATE.showLabels)drawGraticule(ctx,STATE.data,(ra,dec)=>toPlanarPixels(-(ra-pr.referenceCenterRaDec[0])*pr.cos49*pr.scaleMetersPerDegree,(dec-pr.referenceCenterRaDec[1])*pr.scaleMetersPerDegree),uiBounds,dpr,clipObservationUI,STATE.scanProgress);

  const stars=STATE.data.stars.map(star=>({star,pt:toPlanarPixels(...star.xy)}));
  const byId=new Map(stars.map(s=>[s.star.id,s.pt]));
  const edges=[];for(const poly of STATE.data.edges)for(let i=1;i<poly.length;i++)edges.push({a:poly[i-1],b:poly[i],points:[byId.get(poly[i-1]),byId.get(poly[i])]});
  drawConstellation(ctx,stars,edges,uiBounds,dpr);

  if(STATE.showLabels) drawScanLaser(ctx,uiBounds,STATE.scanProgress,dpr);
  // Draw Proxima on 2D Chart
  if ((STATE.identification?STATE.identification.proxima:STATE.showProxima) && STATE.data.proxima) {
    ctx.save();
    const pt = toPlanarPixels(STATE.data.proxima.xy[0], STATE.data.proxima.xy[1]);
    drawTelemetry(ctx,pt,STATE.identification||{proxima:true,elapsed:3800,lock:1},dpr,STATE.data.proxima);
    ctx.restore();
  }
}

// -------------------------------------------------------------
// 8. Event Handlers & User Controls
// -------------------------------------------------------------
function setupEventListeners() {
  document.getElementById('identify-play').addEventListener('click',playIdentification);
  document.getElementById('identify-reset').addEventListener('click',()=>{
    stopScan();STATE.identification=effectPresentation(0,(new URLSearchParams(location.search).get('effect')||document.body.dataset.effect||'FULL'));STATE.scanProgress=STATE.identification.scan;STATE.scanElapsedMs=0;render();
  });
  document.querySelectorAll('[data-scene]').forEach(button=>button.addEventListener('click',()=>{
    const effect=(new URLSearchParams(location.search).get('effect')||document.body.dataset.effect||'FULL');
    stopScan();STATE.identification=effectPresentation(Math.max(0,REVIEW_SCENES[button.dataset.scene]-(effect==='E27'?3100:effect==='E28'?5450:0)),effect);
    STATE.scanProgress=STATE.identification.scan;render();focusPreview();
  }));
  document.getElementById('scan-play').addEventListener('click',playScan);
  document.getElementById('scan-progress').addEventListener('input',e=>setScanProgress(Number(e.target.value)/100));
  document.querySelectorAll('[data-scan]').forEach(button=>button.addEventListener('click',()=>setScanProgress(Number(button.dataset.scan))));
  document.addEventListener('visibilitychange',()=>{if(document.hidden) stopScan();});
  const glCanvas = document.getElementById('webgl-canvas');
  const overlayCanvas = document.getElementById('overlay-canvas');
  document.getElementById('display-zoom').addEventListener('input', e => {
    STATE.displayZoom = Number(e.target.value);
    render();
  });

  // Mouse drag for Free Camera Orbit
  overlayCanvas.addEventListener('pointerdown', (e) => {
    overlayCanvas.setPointerCapture(e.pointerId);
    STATE.isDragging = true;
    STATE.lastMouseX = e.clientX;
    STATE.lastMouseY = e.clientY;
  });

  overlayCanvas.addEventListener('pointerup', () => {
    STATE.isDragging = false;
  });

  overlayCanvas.addEventListener('pointercancel', () => {STATE.isDragging=false;});
  overlayCanvas.addEventListener('pointermove', (e) => {
    if (!STATE.isDragging) return;
    const dx = e.clientX - STATE.lastMouseX;
    const dy = e.clientY - STATE.lastMouseY;
    STATE.lastMouseX = e.clientX;
    STATE.lastMouseY = e.clientY;

    STATE.camPreset = 'free';
    updatePresetButtonUI('free');

    STATE.yawDeg += dx * 0.35;
    STATE.pitchDeg = Math.max(-85, Math.min(85, STATE.pitchDeg - dy * 0.35));
    render();
  });

  overlayCanvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    STATE.camPreset = 'free';
    updatePresetButtonUI('free');
    STATE.distance = Math.max(0.4, Math.min(3.0, STATE.distance + e.deltaY * 0.0015));
    render();
  }, { passive: false });

  // Camera Preset Buttons
  document.querySelectorAll('button[data-preset]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const preset = e.currentTarget.getAttribute('data-preset');
      STATE.camPreset = preset;
      STATE.displayZoom = preset==='placement-side' ? 1.4 : 2.4;
      document.getElementById('display-zoom').value=STATE.displayZoom;
      updatePresetButtonUI(preset);
      render();
    });
  });

  // Toggles
  for(const id of ['filter-mode','material-mode']) document.getElementById(id).addEventListener('change', e=>{
    STATE[id==='filter-mode'?'filter':'material']=e.target.value; render();
  });
  document.getElementById('toggle-constellation')?.addEventListener('change', (e) => {
    STATE.showConstellation = e.target.checked;
    render();
  });
  document.getElementById('toggle-labels')?.addEventListener('change', (e) => {
    STATE.showLabels = e.target.checked;
    render();
  });
  document.getElementById('toggle-proxima')?.addEventListener('change', (e) => {
    STATE.showProxima = e.target.checked;
    render();
  });
  document.getElementById('toggle-wireframe')?.addEventListener('change', (e) => {
    STATE.showWireframe = e.target.checked;
    render();
  });

  // Window Resize (Debounced)
  window.addEventListener('resize', () => {
    render();
  });
}

function updatePresetButtonUI(activePreset) {
  document.querySelectorAll('button[data-preset]').forEach(b => {
    if (b.getAttribute('data-preset') === activePreset) {
      b.classList.add('active');
    } else {
      b.classList.remove('active');
    }
  });
}

function displayError(message) {
  const errBox = document.getElementById('error-display');
  if (errBox) {
    errBox.style.display = 'block';
    errBox.textContent = `[SYSTEM ERROR] ${message}`;
  }
  console.error(message);
}

// -------------------------------------------------------------
// 9. Application Initialization
// -------------------------------------------------------------
export async function initApp() {
  try {
    const glCanvas = document.getElementById('webgl-canvas');
    if (!glCanvas) throw new Error('webgl-canvas element not found');

    initGL(glCanvas);

    // Fetch data in parallel
    const [dataRes, meshRes] = await Promise.all([
      fetch('data/centaurus.json'),
      fetch('data/mesh.json')
    ]);

    if (!dataRes.ok) throw new Error(`centaurus.json HTTP ${dataRes.status}`);
    if (!meshRes.ok) throw new Error(`mesh.json HTTP ${meshRes.status}`);

    const centaurusData = await dataRes.json();
    const meshData = await meshRes.json();

    STATE.data = centaurusData;
    STATE.mesh = meshData;

    // Load base texture
    const textureImg = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to load assets/base-color.png'));
      img.src = 'assets/base-color.png';
    });
    STATE.texture = textureImg;

    // Upload to GPU
    uploadMesh(meshData);
    uploadTexture(textureImg);

    // Compute Raycast surface mappings
    computeSurfaceMappings(centaurusData, meshData);
    // Fixed 3D inclusion positions beneath the actual front surface, never screen jitter.
    let seed=971;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    DUST_POINTS=[];
    for(let i=0;i<96;i++){
      const x=(random()-.5)*.34,y=(random()-.5)*.30;
      const plane=REF_SYSTEM.worldCenter.map((v,k)=>v+x*REF_SYSTEM.worldRight[k]+y*REF_SYSTEM.worldUp[k]);
      const dir=plane.map((v,k)=>v-REF_SYSTEM.refEye[k]),length=Math.hypot(...dir),unit=dir.map(v=>v/length);
      const hit=raycastMesh(REF_SYSTEM.refEye,unit,meshData);if(!hit)continue;
      const depth=.006+random()*.032;
      DUST_POINTS.push({front:hit.pos,pos:hit.pos.map((v,k)=>v+unit[k]*depth),radius:.7+random()*.5,alpha:.12+random()*.2});
    }

    // Setup UI & Events
    setupEventListeners();
    const effect=(new URLSearchParams(location.search).get('effect')||document.body.dataset.effect||'FULL');
    if(['E26','E27','E28'].includes(effect)){
      if(effect==='E26')document.getElementById('toggle-proxima').closest('label').hidden=true;
      document.querySelectorAll('[data-scene]').forEach(button=>{
        button.hidden=!({E26:['locked','scan','matched'],E27:['proxima','planet'],E28:['planet']}[effect].includes(button.dataset.scene));
      });
      document.querySelectorAll('.scan-controls').forEach((el,i)=>{if(i>0&&effect!=='E26')el.hidden=true;});
      STATE.identification=effectPresentation(0,effect);STATE.scanProgress=STATE.identification.scan;
    }
    if(new URLSearchParams(location.search).get('embed')==='1'){
      document.body.classList.add('embedded');
      window.addEventListener('message',event=>{
        if(event.origin!==location.origin||event.source!==parent||event.data?.type!=='CENTAURUS_PREVIEW_TIME')return;
        const ms=Number(event.data.timeMs);if(!Number.isFinite(ms))return;
        stopScan();STATE.identification=effectPresentation(ms,effect);
        STATE.scanProgress=STATE.identification.scan;render();
      });
      parent.postMessage({type:'CENTAURUS_PREVIEW_READY'},location.origin);
    }

    // Initial on-demand render
    render();

    console.log('Centaurus Phase 1 Review Interface successfully initialized.');
  } catch (err) {
    displayError(err.message);
  }
}

function drawConstellation(ctx,stars,edges,bounds,dpr){
 if(!STATE.showConstellation||!bounds)return;
 const scanMs=STATE.identification?Math.max(0,STATE.identification.elapsed-700):STATE.scanElapsedMs;
 const byId=new Map(stars.map(s=>[s.star.id,s.pt]));
 const localIgnitions=new Map(stars.filter(s=>s.pt).map(s=>[s.star.id,starIgnitionTime(s.pt.y,bounds)]));
 STATE.starIgnitions=localIgnitions;
 ctx.save();ctx.globalAlpha=constellationBrightness(STATE.identification);
 const cyanClip=scanMs===Infinity?1:STATE.scanProgress;
 const labelLayout=layoutLabels(ctx,stars,dpr);
 if(STATE.showLabels)drawAnalysis(ctx,stars,edges,STATE.data,bounds,dpr,clipObservationUI,cyanClip,scanMs,constellationBrightness(STATE.identification),labelLayout);
 const measurementColor=STATE.identification||STATE.scanProgress<1?'#00f0ff':signalColor();
 for(const edge of edges){
   const path=new Path2D();let started=false;
   for(const p of edge.points){if(!p){started=false;continue;}if(!started){path.moveTo(p.x,p.y);started=true;}else path.lineTo(p.x,p.y);}
   ctx.save();const boundary=scanBoundary(bounds,cyanClip);ctx.beginPath();ctx.rect(0,cyanClip>=1?ctx.canvas.height:boundary,ctx.canvas.width,ctx.canvas.height);ctx.clip();
   lightPath(ctx,path,'#c084fc',dpr,.8);ctx.restore();
   // Replace passed segments with measurement cyan; untouched segments stay purple.
   ctx.save();clipObservationUI(ctx,bounds,cyanClip);
   lightPath(ctx,path,measurementColor,dpr,1+(STATE.identification?.flash||0));ctx.restore();
 }
 for(const {star,pt} of stars){if(!pt)continue;
   const age=scanMs-localIgnitions.get(star.id),passed=age>=0;
   const fire={age,flash:age>=0&&age<220?1-age/220:0,ring:age>=0&&age<420?age/420:null};
   const color=passed?measurementColor:'#c084fc';
   drawLightStar(ctx,pt,star.id===71683||star.id===68702,color,dpr,fire,STATE.identification?.flash||0);
   drawSparks(ctx,pt,age,color,dpr,star.id);
   if(STATE.showLabels&&passed)drawStarTelemetry(ctx,pt,star,dpr,age,labelLayout.get(star.id));
 }
 if(STATE.showLabels)drawScanTelemetry(ctx,stars,bounds,dpr,cyanClip,scanBoundary(bounds,cyanClip));
 ctx.restore();
}

function signalColor() {
  return {SCIENCE:'#00f0ff',BLUE:'#53a9ff',RED:'#ff5266',PURPLE:'#d18cff'}[STATE.filter];
}
function focusPreview(){
  if(!document.body.classList.contains('embedded')&&matchMedia('(max-width:700px)').matches)
    document.getElementById('webgl-container').scrollIntoView({block:'start',behavior:'instant'});
}
function stopScan() {
  STATE.scanRun++;
  if(STATE.scanFrame!==null) cancelAnimationFrame(STATE.scanFrame);
  STATE.scanFrame=null;
}
function setScanProgress(progress) {
  stopScan();STATE.identification=null;STATE.scanProgress=Math.max(0,Math.min(1,progress));STATE.scanElapsedMs=progress>=1?Infinity:progress*1000;render();
}
function playScan() {
  stopScan();
  STATE.identification=null;
  STATE.scanProgress=0;STATE.scanElapsedMs=0;
  focusPreview();
  // Warm visibility for this camera before starting the one-second clock.
  render();
  const run=STATE.scanRun,start=performance.now();
  STATE.scanFrames=0;
  const canvas=document.getElementById('overlay-canvas');
  canvas.dataset.scanStartedMs=String(start);
  delete canvas.dataset.scanElapsedMs;
  function frame(now) {
    if(run!==STATE.scanRun) return;
    STATE.scanFrames++;
    STATE.scanElapsedMs=now-start;STATE.scanProgress=scanAtTime(start,now);render();
    canvas.dataset.scanFrames=String(STATE.scanFrames);
    if(STATE.scanProgress===1) canvas.dataset.scanElapsedMs=String(performance.now()-start);
    STATE.scanFrame=STATE.scanElapsedMs<1400?requestAnimationFrame(frame):null;
  }
  STATE.scanFrame=requestAnimationFrame(frame);
}
function playIdentification() {
  stopScan();STATE.showLabels=true;STATE.showProxima=false;STATE.camPreset='reference';updatePresetButtonUI('reference');
  document.getElementById('toggle-labels').checked=true;
  document.getElementById('toggle-proxima').checked=false;
  const effect=(new URLSearchParams(location.search).get('effect')||document.body.dataset.effect||'FULL');
  STATE.identification=effectPresentation(0,effect);STATE.scanProgress=STATE.identification.scan;render();
  focusPreview();
  const run=STATE.scanRun,start=performance.now();
  let lastDraw=null,nextDue=start;STATE.renderTimes=[];STATE.frameIntervals=[];
  function frame(now) {
    if(run!==STATE.scanRun) return;
    // One update per display refresh; reset/hidden/replay cancels the generation.
    if(now>=nextDue) {
      STATE.identification=effectPresentation(now-start,effect);
      STATE.scanProgress=STATE.identification.scan;
      const before=performance.now();render();STATE.renderTimes.push(performance.now()-before);if(STATE.renderTimes.length>600)STATE.renderTimes.shift();
      if(lastDraw!==null){STATE.frameIntervals.push(now-lastDraw);if(STATE.frameIntervals.length>600)STATE.frameIntervals.shift();}
      const canvas=document.getElementById('overlay-canvas');
      if(STATE.renderTimes.length%15===0){canvas.dataset.renderTimes=JSON.stringify(STATE.renderTimes);canvas.dataset.frameIntervals=JSON.stringify(STATE.frameIntervals);}
      lastDraw=now;nextDue=now-nextDue>250?now+1000/60:nextDue+1000/60;
    }
    if(effect==='E26'&&now-start>=3100){STATE.scanFrame=null;return;}
    STATE.scanFrame=requestAnimationFrame(frame);
  }
  STATE.scanFrame=requestAnimationFrame(frame);
}
// Auto-run on DOM ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
