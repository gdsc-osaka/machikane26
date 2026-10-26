// dist/modules/E04-surface.js
// Dedicated WebGL2 Black Bismuth surface renderer for E04 Filter single-color emission.
// Reuses authentic Draft07 3352-triangle mesh and 17-star 16-line Centaurus constellation.
// Adds dense procedural surface projection Layers A & B to conceal constellation identity.
// NO autonomous timers, RAF, or game state mutation.

import {
  loadBlackBismuthModel,
  BLACK_BISMUTH_GLSL_SNIPPET,
  ensureEdgeMasks,
  ensureEdgeAltitudes
} from './black-bismuth.js';

// Draft06 fixed camera fixture (48cm Unknown Substance, -25cm center depth, NOT a final puzzle answer)
export const sourceCamera = {
  eye: [0, -0.7778174593, 0.5278174593],
  target: [0, 0, -0.25],
  distanceM: 1.1,
  elevationDeg: 45,
  lensMm: 32,
  sensorWidthMm: 36,
  fixtureOnly: true
};

// 17 Centaurus reference star 2D planar projection coordinates (metres)
export const CENTAURUS_STARS_2D = {
  "71683": [-0.091556157, -0.075236271],
  "68702": [-0.051913852, -0.072122848],
  "66657": [-0.025397853, -0.025473635],
  "68002": [-0.042737237, 0.016254244],
  "68282": [-0.046215037, 0.033037133],
  "67472": [-0.036175443, 0.048773542],
  "67464": [-0.036051514, 0.054082552],
  "65936": [-0.015601214, 0.069484970],
  "65109": [-0.004027620, 0.087687683],
  "68933": [-0.055081084, 0.090000000],
  "71352": [-0.087012900, 0.050907266],
  "73334": [-0.113217113, 0.051269489],
  "61932": [0.039264581, 0.004964533],
  "60823": [0.054195062, -0.003618544],
  "59196": [0.075998066, -0.006940213],
  "56480": [0.113217113, -0.030861515],
  "56561": [0.112086759, -0.090000000]
};

// 16 constellation connecting edges
export const CENTAURUS_EDGES = [
  ["71683", "68702"],
  ["68702", "66657"],
  ["66657", "68002"],
  ["68002", "68282"],
  ["68282", "67472"],
  ["67472", "67464"],
  ["67464", "65936"],
  ["65936", "65109"],
  ["67464", "68933"],
  ["67472", "71352"],
  ["71352", "73334"],
  ["68002", "61932"],
  ["61932", "60823"],
  ["60823", "59196"],
  ["59196", "56480"],
  ["56480", "56561"]
];

// 3D coordinates on 45° tilted projection plane
export const stars3D = Object.fromEntries(
  Object.entries(CENTAURUS_STARS_2D).map(([id, [x, y]]) => [
    id,
    [x, y / Math.SQRT2, -0.25 + y / Math.SQRT2]
  ])
);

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

export function framedMatrix({ scale = 1.65, center = [0.5, 0.48] } = {}) {
  const m = [...calibrated];
  for (let col = 0; col < 4; col++) {
    m[col * 4] = calibrated[col * 4] * scale + (center[0] * 2 - 1) * calibrated[col * 4 + 3];
    m[col * 4 + 1] = calibrated[col * 4 + 1] * scale + (1 - center[1] * 2) * calibrated[col * 4 + 3];
  }
  return m;
}

const vert = `#version 300 es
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

const frag = `#version 300 es
precision highp float;
in vec3 p;
in vec3 n;
in vec2 vUv;
in vec3 vb;
flat in vec3 ve;
flat in vec3 va;

uniform vec3 eye;
uniform vec3 tint;
uniform float emission;
uniform float layerA;
uniform float layerB;
uniform float layerStars;
uniform float sweep;
uniform float excitation;

out vec4 color;

${BLACK_BISMUTH_GLSL_SNIPPET}

// Project world 3D position to the 45-deg projection plane (metres)
vec2 getCoord(vec3 position) {
  vec3 relative = position - vec3(0.0, 0.0, -0.25);
  float q = dot(relative, vec3(0.0, -0.707106781, 0.707106781));
  return vec2(relative.x, dot(relative, vec3(0.0, 0.707106781, 0.707106781))) * 1.1 / max(1.1 - q, 0.001);
}

float lineProfile(float d,float feather){return (1.-smoothstep(.00022,.00022+feather,d)) + .18*(1.-smoothstep(.0004,.0012+feather,d));}

float pointProfile(float d,float core,float outer){return 1.-smoothstep(core,outer,d)+.18*(1.-smoothstep(outer,outer+.0012,d));}

// 17 Centaurus stars & 16 edges
vec2 patternStars(vec2 coord) {
  float nearest = 1e6;
  float arrival = 0.0;
  float pointMask = 0.0;

  {vec2 A=vec2(-0.091556157,-0.075236271),B=vec2(-0.051913852,-0.072122848),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.000000000,0.039764378,t);}}
  {vec2 A=vec2(-0.051913852,-0.072122848),B=vec2(-0.025397853,-0.025473635),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.039764378,0.093422995,t);}}
  {vec2 A=vec2(-0.025397853,-0.025473635),B=vec2(-0.042737237,0.016254244),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.093422995,0.138610053,t);}}
  {vec2 A=vec2(-0.042737237,0.016254244),B=vec2(-0.046215037,0.033037133),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.138610053,0.155749494,t);}}
  {vec2 A=vec2(-0.046215037,0.033037133),B=vec2(-0.036175443,0.048773542),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.155749494,0.174415721,t);}}
  {vec2 A=vec2(-0.036175443,0.048773542),B=vec2(-0.036051514,0.054082552),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.174415721,0.179726177,t);}}
  {vec2 A=vec2(-0.036051514,0.054082552),B=vec2(-0.015601214,0.069484970),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.179726177,0.205327920,t);}}
  {vec2 A=vec2(-0.015601214,0.069484970),B=vec2(-0.004027620,0.087687683),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.205327920,0.226898428,t);}}
  {vec2 A=vec2(-0.036051514,0.054082552),B=vec2(-0.055081084,0.090000000),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.179726177,0.220373288,t);}}
  {vec2 A=vec2(-0.036175443,0.048773542),B=vec2(-0.087012900,0.050907266),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.174415721,0.225297936,t);}}
  {vec2 A=vec2(-0.087012900,0.050907266),B=vec2(-0.113217113,0.051269489),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.225297936,0.251504653,t);}}
  {vec2 A=vec2(-0.042737237,0.016254244),B=vec2(0.039264581,0.004964533),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.138610053,0.221385386,t);}}
  {vec2 A=vec2(0.039264581,0.004964533),B=vec2(0.054195062,-0.003618544),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.221385386,0.238607130,t);}}
  {vec2 A=vec2(0.054195062,-0.003618544),B=vec2(0.075998066,-0.006940213),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.238607130,0.260661709,t);}}
  {vec2 A=vec2(0.075998066,-0.006940213),B=vec2(0.113217113,-0.030861515),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.260661709,0.304905196,t);}}
  {vec2 A=vec2(0.113217113,-0.030861515),B=vec2(0.112086759,-0.090000000),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest){nearest=d;arrival=mix(0.304905196,0.364054483,t);}}

  pointMask=max(pointMask,pointProfile(length(coord-vec2(0.113217113,-0.030861515)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(0.112086759,-0.090000000)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(0.075998066,-0.006940213)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(0.054195062,-0.003618544)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(0.039264581,0.004964533)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.004027620,0.087687683)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.015601214,0.069484970)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.025397853,-0.025473635)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.036051514,0.054082552)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.036175443,0.048773542)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.042737237,0.016254244)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.046215037,0.033037133)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.051913852,-0.072122848)),0.001400,0.001800));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.055081084,0.090000000)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.087012900,0.050907266)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.091556157,-0.075236271)),0.001400,0.001800));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.113217113,0.051269489)),0.000850,0.001250));

  float feather = max(length(fwidth(coord)) * 0.6, 0.00009);
  float lineMask = lineProfile(nearest, feather);
  return vec2(max(lineMask, pointMask), arrival);
}

// E04-only provisional concealment geometry; final puzzle artwork remains undecided.
float concealSegment(vec2 p,vec2 a,vec2 b){vec2 d=b-a;return length(p-a-clamp(dot(p-a,d)/dot(d,d),0.,1.)*d);}
float dotProfile(float d){return pointProfile(d,.00085,.00125);}
float patternLayerA(vec2 c){
 float d=1.;vec2 q=c-vec2(-.012,.006);float a=atan(q.y,q.x);
 if(a>-.55&&a<2.50)d=min(d,abs(length(q)-.073));
 if(a>2.95||a<-1.1)d=min(d,abs(length(q)-.119));
 d=min(d,concealSegment(c,vec2(-.119,-.031),vec2(.091,.052)));
 d=min(d,concealSegment(c,vec2(-.068,-.088),vec2(.034,.094)));
 d=min(d,concealSegment(c,vec2(-.104,.078),vec2(.108,-.048)));
 float dots=0.;dots=max(dots,dotProfile(length(c-vec2(-.083,-.059))));dots=max(dots,dotProfile(length(c-vec2(-.071,.052))));dots=max(dots,dotProfile(length(c-vec2(.045,.051))));dots=max(dots,dotProfile(length(c-vec2(.061,-.052))));dots=max(dots,dotProfile(length(c-vec2(-.025,.078))));dots=max(dots,dotProfile(length(c-vec2(.009,-.064))));
 return max(dots,lineProfile(d,max(length(fwidth(c))*.6,.00009)));
}
float patternLayerB(vec2 c){
 float d=1.;
 d=min(d,concealSegment(c,vec2(-.124,.005),vec2(-.054,-.062)));
 d=min(d,concealSegment(c,vec2(-.054,-.062),vec2(.018,.063)));
 d=min(d,concealSegment(c,vec2(.018,.063),vec2(.104,.018)));
 d=min(d,concealSegment(c,vec2(-.112,-.065),vec2(.008,.079)));
 d=min(d,concealSegment(c,vec2(.008,.079),vec2(.092,-.071)));
 d=min(d,concealSegment(c,vec2(-.104,.029),vec2(.109,-.017)));
 float dots=0.;dots=max(dots,dotProfile(length(c-vec2(-.096,.029))));dots=max(dots,dotProfile(length(c-vec2(-.054,-.062))));dots=max(dots,dotProfile(length(c-vec2(.018,.063))));dots=max(dots,dotProfile(length(c-vec2(.086,.027))));dots=max(dots,dotProfile(length(c-vec2(.067,-.026))));dots=max(dots,dotProfile(length(c-vec2(-.006,.014))));
 return max(dots,lineProfile(d,max(length(fwidth(c))*.6,.00009)));
}

void main() {
  vec3 surface = evalBlackBismuth(p, n, eye, vb, ve, va, vec3(0.0), 0.0, vec3(0.0));

  // NONE state: Complete suppression of all patterns. Native oxide thin-film & cold steel remain pure.
  if (emission <= 0.0001) {
    color = vec4(surface, 1.0);
    return;
  }

  // Mild wavelength-dependent transmission for the non-emitting substrate under optical filter
  vec3 filterAtten = vec3(1.0);
  if (tint.z > tint.x) {
    filterAtten = vec3(0.86, 0.93, 1.0);
  } else if (tint.x > tint.z) {
    filterAtten = vec3(1.0, 0.88, 0.84);
  }
  vec3 filteredSurface = surface * mix(vec3(1.0), filterAtten, emission * 0.70);

  vec2 coord = getCoord(p);
  vec2 starInfo = patternStars(coord);
  float maskStars = starInfo.x * layerStars;
  float maskA = patternLayerA(coord) * layerA;
  float maskB = patternLayerB(coord) * layerB;

  // Single unified emission across all remaining active layers (Layer A, Layer B, and 17 stars / 16 lines)
  float totalPattern = max(maskStars, max(maskA, maskB));

  // 3D physical depth & surface facing excitation (replaces 2D diagonal wipe)
  float depthNorm = clamp((p.z + 0.45) / 0.40, 0.0, 1.0);
  float NdotV = clamp(abs(dot(normalize(n), normalize(eye - p))), 0.0, 1.0);
  float facing = 0.35 + 0.65 * pow(NdotV, 0.75);

  // 3D propagation priority: front/facing surface initiates first, propagating deeper
  float order = clamp(0.70 * depthNorm + 0.30 * NdotV, 0.0, 1.0);
  float waveFront = 1.05 - 1.15 * excitation;
  float diff = order - waveFront;

  float reveal = excitation >= 0.999 ? 1.0 : (excitation <= 0.001 ? 0.0 : smoothstep(-0.06, 0.06, diff));
  float front = (excitation >= 0.999 || excitation <= 0.001) ? 0.0 : exp(-pow(diff / 0.045, 2.0));

  // Real mesh edge detection for authentic facet response
  vec3 edgeDist = vb * va + (vec3(1.0) - ve) * 10.0;
  float minEdgeDist = min(edgeDist.x, min(edgeDist.y, edgeDist.z));
  float edgeAcc = 1.0 - smoothstep(0.0003, 0.0022, minEdgeDist);

  // Dual-lobe luminance response: core radiance with gentle low halo on crystal facets, preserving hue
  float core = pow(totalPattern, 1.1);
  float halo = totalPattern * 0.28;
  float radiance = (core + halo) * facing * (1.0 + 0.15 * edgeAcc);

  // Settle causality: front momentarily elevates radiance during active wave passage, settling cleanly to 1.0
  vec3 light = tint * radiance * emission * reveal * (1.0 + 0.22 * front);

  color = vec4(min(filteredSurface + light, vec3(0.98)), 1.0);
}
`;

// Shared cached promise for model loading
let modelPromise = null;
function getModel() {
  if (!modelPromise) {
    modelPromise = loadBlackBismuthModel();
  }
  return modelPromise;
}

/**
 * Creates an isolated WebGL2 surface renderer attached to the host element.
 * Follows strict deterministic lifecycle with full resource disposal.
 */
const mesh = await getModel();
export function createE04Surface(host) {

  const canvas = document.createElement('canvas');
  canvas.className = 'e04-substance-canvas';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:block;';
  host.appendChild(canvas);

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'low-power'
  });
  if (!gl) throw new Error('WebGL2 required for Black Bismuth surface rendering');

  function compileShader(type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error('Shader compile failed: ' + err);
    }
    return s;
  }

  const vs = compileShader(gl.VERTEX_SHADER, vert);
  const fs = compileShader(gl.FRAGMENT_SHADER, frag);
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const err = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('Program link failed: ' + err);
  }
  gl.useProgram(program);

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const buffers = [];
  const attribs = [
    ['position', 3, mesh.positions],
    ['normal', 3, mesh.normals],
    ['uv', 2, mesh.uvs],
    ['bary', 3, mesh.barycentric],
    ['edgeMask', 3, ensureEdgeMasks(mesh)],
    ['edgeAltitude', 3, ensureEdgeAltitudes(mesh)]
  ];

  for (const [name, size, data] of attribs) {
    const b = gl.createBuffer();
    buffers.push(b);
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, name);
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    }
  }

  const uniformNames = ['mvp', 'eye', 'tint', 'emission', 'layerA', 'layerB', 'layerStars', 'sweep', 'excitation'];
  const locations = Object.fromEntries(
    uniformNames.map(n => [n, gl.getUniformLocation(program, n)])
  );
  gl.uniform3fv(locations.eye, new Float32Array(sourceCamera.eye));

  let disposed = false;
  host.dataset.gpuResources = '1';
  host.dataset.meshTriangles = String(mesh.positions.length / 9);

  return {
    canvas,
    gl,
    draw({
      framing = {},
      tint = [0.0, 0.85, 1.0],
      emission = 0.0,
      layerA = 1.0,
      layerB = 1.0,
      layerStars = 1.0,
      sweep = 0.4,
      excitation = 1.0
    } = {}) {
      if (disposed) return;
      const rect = host.getBoundingClientRect();
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      gl.viewport(0, 0, w, h);
      gl.useProgram(program);
      gl.bindVertexArray(vao);

      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      gl.uniformMatrix4fv(locations.mvp, false, new Float32Array(framedMatrix(framing)));
      gl.uniform3fv(locations.tint, new Float32Array(tint));
      gl.uniform1f(locations.emission, emission);
      gl.uniform1f(locations.layerA, layerA);
      gl.uniform1f(locations.layerB, layerB);
      gl.uniform1f(locations.layerStars, layerStars);
      gl.uniform1f(locations.sweep, sweep);
      gl.uniform1f(locations.excitation, excitation);

      gl.drawArrays(gl.TRIANGLES, 0, mesh.positions.length / 3);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      buffers.forEach(b => gl.deleteBuffer(b));
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      host.dataset.gpuResources = '0';
      canvas.remove();
    }
  };
}



