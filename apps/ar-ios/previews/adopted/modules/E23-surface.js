// dist/modules/E23-surface.js
// Dedicated 3D WebGL2 surface renderer for E23 (Progress Slip & Interference Warning)
// Reuses the official 3352-triangle Black Bismuth mesh and evalBlackBismuth GLSL.
// Reuses the exact 17-star, 16-edge Centaurus projection coordinates from centaurus.json.
// Strictly maintains removed layers:
//   Step 1: Layer A removed (0.0), Layer B (1.0) + Constellation active.
//   Step 2: Layer A removed (0.0), Layer B removed (0.0) + Constellation active.
// Never rewinds removed layers during interference.

import {
  loadBlackBismuthModel,
  BLACK_BISMUTH_GLSL_SNIPPET,
  ensureEdgeMasks,
  ensureEdgeAltitudes
} from '/modules/black-bismuth.js';

// Top-level await for versioned mesh asset
const mesh = await loadBlackBismuthModel();

// Camera setup identical to black-bismuth-resonance.js (Draft06 camera reference)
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
uniform vec3 uFilterColor;
uniform float uInterference;
uniform float uTimeMs;
uniform float uSeed;
uniform float uWipeA;      // Layer A wipe progress: 0.0 (intact) -> 1.0 (removed)
uniform float uWipeB;      // Layer B wipe progress: 0.0 (intact) -> 1.0 (removed)
uniform float uStarGlow;   // Constant 1.0 for all stages including Reduced Motion

out vec4 color;

${BLACK_BISMUTH_GLSL_SNIPPET}

// Project world 3D position to the 45-deg projection plane (metres)
vec2 getCoord(vec3 position) {
  vec3 relative = position - vec3(0.0, 0.0, -0.25);
  float q = dot(relative, vec3(0.0, -0.707106781, 0.707106781));
  return vec2(relative.x, dot(relative, vec3(0.0, 0.707106781, 0.707106781))) * 1.1 / max(1.1 - q, 0.001);
}

float haloStrength = 0.18;
float lineProfile(float d, float feather) {
  return (1.0 - smoothstep(0.00022, 0.00022 + feather, d)) + haloStrength * (1.0 - smoothstep(0.0004, 0.0012 + feather, d));
}

// Common pointProfile applied to authentic 17 stars and all dummy dots for consistent readable starcores
float pointProfile(float d, float core, float outer) {
  return (1.0 - smoothstep(core, outer, d)) + haloStrength * (1.0 - smoothstep(outer, outer + 0.0012, d));
}

// 17 Centaurus stars & 16 edges from centaurus.json (exact coordinates)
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
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.051913852,-0.072122848)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.055081084,0.090000000)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.087012900,0.050907266)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.091556157,-0.075236271)),0.000850,0.001250));
  pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.113217113,0.051269489)),0.000850,0.001250));

  float feather = max(length(fwidth(coord)) * 0.6, 0.00009);
  float lineMask = lineProfile(nearest, feather);
  return vec2(max(lineMask, pointMask), arrival);
}

// EXACT same A/B concealment fixture from readonly reference/E04-reviewed-surface.js
float concealSegment(vec2 p, vec2 a, vec2 b) {
  vec2 d = b - a;
  return length(p - a - clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0) * d);
}

float dotProfile(float d) {
  return pointProfile(d, 0.00085, 0.00125);
}

float patternLayerA(vec2 c) {
  float d = 1.0;
  vec2 q = c - vec2(-0.012, 0.006);
  float a = atan(q.y, q.x);
  if (a > -0.55 && a < 2.50) d = min(d, abs(length(q) - 0.073));
  if (a > 2.95 || a < -1.1) d = min(d, abs(length(q) - 0.119));
  d = min(d, concealSegment(c, vec2(-0.119, -0.031), vec2(0.091, 0.052)));
  d = min(d, concealSegment(c, vec2(-0.068, -0.088), vec2(0.034, 0.094)));
  d = min(d, concealSegment(c, vec2(-0.104, 0.078), vec2(0.108, -0.048)));
  float dots = 0.0;
  dots = max(dots, dotProfile(length(c - vec2(-0.083, -0.059))));
  dots = max(dots, dotProfile(length(c - vec2(-0.071, 0.052))));
  dots = max(dots, dotProfile(length(c - vec2(0.045, 0.051))));
  dots = max(dots, dotProfile(length(c - vec2(0.061, -0.052))));
  dots = max(dots, dotProfile(length(c - vec2(-0.025, 0.078))));
  dots = max(dots, dotProfile(length(c - vec2(0.009, -0.064))));
  return max(dots, lineProfile(d, max(length(fwidth(c)) * 0.6, 0.00009)));
}

float patternLayerB(vec2 c) {
  float d = 1.0;
  d = min(d, concealSegment(c, vec2(-0.124, 0.005), vec2(-0.054, -0.062)));
  d = min(d, concealSegment(c, vec2(-0.054, -0.062), vec2(0.018, 0.063)));
  d = min(d, concealSegment(c, vec2(0.018, 0.063), vec2(0.104, 0.018)));
  d = min(d, concealSegment(c, vec2(-0.112, -0.065), vec2(0.008, 0.079)));
  d = min(d, concealSegment(c, vec2(0.008, 0.079), vec2(0.092, -0.071)));
  d = min(d, concealSegment(c, vec2(-0.104, 0.029), vec2(0.109, -0.017)));
  float dots = 0.0;
  dots = max(dots, dotProfile(length(c - vec2(-0.096, 0.029))));
  dots = max(dots, dotProfile(length(c - vec2(-0.054, -0.062))));
  dots = max(dots, dotProfile(length(c - vec2(0.018, 0.063))));
  dots = max(dots, dotProfile(length(c - vec2(0.086, 0.027))));
  dots = max(dots, dotProfile(length(c - vec2(0.067, -0.026))));
  dots = max(dots, dotProfile(length(c - vec2(-0.006, 0.014))));
  return max(dots, lineProfile(d, max(length(fwidth(c)) * 0.6, 0.00009)));
}

// Restrained deterministic wipe convergence: wipes from edge toward nodes
float evalLayerA(vec2 c, float wipe) {
  if (wipe >= 0.9999) return 0.0;
  if (wipe <= 0.0001) return patternLayerA(c);

  float d = 1.0;
  vec2 q = c - vec2(-0.012, 0.006);
  float a = atan(q.y, q.x);
  if (a > -0.55 && a < 2.50) d = min(d, abs(length(q) - 0.073));
  if (a > 2.95 || a < -1.1) d = min(d, abs(length(q) - 0.119));
  d = min(d, concealSegment(c, vec2(-0.119, -0.031), vec2(0.091, 0.052)));
  d = min(d, concealSegment(c, vec2(-0.068, -0.088), vec2(0.034, 0.094)));
  d = min(d, concealSegment(c, vec2(-0.104, 0.078), vec2(0.108, -0.048)));

  float feather = max(length(fwidth(c)) * 0.6, 0.00009);
  float lineMask = lineProfile(d, feather);

  // 6 dummy dots
  float dot0 = dotProfile(length(c - vec2(-0.083, -0.059)));
  float dot1 = dotProfile(length(c - vec2(-0.071, 0.052)));
  float dot2 = dotProfile(length(c - vec2(0.045, 0.051)));
  float dot3 = dotProfile(length(c - vec2(0.061, -0.052)));
  float dot4 = dotProfile(length(c - vec2(-0.025, 0.078)));
  float dot5 = dotProfile(length(c - vec2(0.009, -0.064)));
  float dots = max(dot0, max(dot1, max(dot2, max(dot3, max(dot4, dot5)))));

  // Distance to nearest dummy node
  float nd = length(c - vec2(-0.083, -0.059));
  nd = min(nd, length(c - vec2(-0.071, 0.052)));
  nd = min(nd, length(c - vec2(0.045, 0.051)));
  nd = min(nd, length(c - vec2(0.061, -0.052)));
  nd = min(nd, length(c - vec2(-0.025, 0.078)));
  nd = min(nd, length(c - vec2(0.009, -0.064)));

  // Wiping edges toward nodes: lines retract along segments into nodes
  float lineProgress = clamp(wipe / 0.75, 0.0, 1.0);
  float reach = 0.14 * (1.0 - lineProgress);
  float lineFade = 1.0 - smoothstep(reach * 0.75, reach + 0.002, nd);
  lineMask *= lineFade * (1.0 - lineProgress * 0.35);

  // Nodes deterministically extinguish at the convergence point
  float dotProgress = clamp((wipe - 0.60) / 0.40, 0.0, 1.0);
  dots *= (1.0 - dotProgress);

  return max(dots, lineMask) * (1.0 - wipe);
}

float evalLayerB(vec2 c, float wipe) {
  if (wipe >= 0.9999) return 0.0;
  if (wipe <= 0.0001) return patternLayerB(c);

  float d = 1.0;
  d = min(d, concealSegment(c, vec2(-0.124, 0.005), vec2(-0.054, -0.062)));
  d = min(d, concealSegment(c, vec2(-0.054, -0.062), vec2(0.018, 0.063)));
  d = min(d, concealSegment(c, vec2(0.018, 0.063), vec2(0.104, 0.018)));
  d = min(d, concealSegment(c, vec2(-0.112, -0.065), vec2(0.008, 0.079)));
  d = min(d, concealSegment(c, vec2(0.008, 0.079), vec2(0.092, -0.071)));
  d = min(d, concealSegment(c, vec2(-0.104, 0.029), vec2(0.109, -0.017)));

  float feather = max(length(fwidth(c)) * 0.6, 0.00009);
  float lineMask = lineProfile(d, feather);

  // 6 dummy dots
  float dot0 = dotProfile(length(c - vec2(-0.096, 0.029)));
  float dot1 = dotProfile(length(c - vec2(-0.054, -0.062)));
  float dot2 = dotProfile(length(c - vec2(0.018, 0.063)));
  float dot3 = dotProfile(length(c - vec2(0.086, 0.027)));
  float dot4 = dotProfile(length(c - vec2(0.067, -0.026)));
  float dot5 = dotProfile(length(c - vec2(-0.006, 0.014)));
  float dots = max(dot0, max(dot1, max(dot2, max(dot3, max(dot4, dot5)))));

  // Distance to nearest dummy node
  float nd = length(c - vec2(-0.096, 0.029));
  nd = min(nd, length(c - vec2(-0.054, -0.062)));
  nd = min(nd, length(c - vec2(0.018, 0.063)));
  nd = min(nd, length(c - vec2(0.086, 0.027)));
  nd = min(nd, length(c - vec2(0.067, -0.026)));
  nd = min(nd, length(c - vec2(-0.006, 0.014)));

  // Wiping edges toward nodes: lines retract along segments into nodes
  float lineProgress = clamp(wipe / 0.75, 0.0, 1.0);
  float reach = 0.14 * (1.0 - lineProgress);
  float lineFade = 1.0 - smoothstep(reach * 0.75, reach + 0.002, nd);
  lineMask *= lineFade * (1.0 - lineProgress * 0.35);

  // Nodes deterministically extinguish at the convergence point
  float dotProgress = clamp((wipe - 0.60) / 0.40, 0.0, 1.0);
  dots *= (1.0 - dotProgress);

  return max(dots, lineMask) * (1.0 - wipe);
}

void main() {
  // Underlying Black Bismuth physical oxide film base
  vec3 surface = evalBlackBismuth(p, n, eye, vb, ve, va, vec3(0.0), 0.0, vec3(0.0));

  vec2 coord = getCoord(p);
  float wave = 0.5 + 0.5 * sin(coord.y * 80.0 + coord.x * 50.0 + uSeed * 0.17 + uTimeMs * 0.0005);
  float band = smoothstep(0.65, 0.95, wave);
  haloStrength = 0.18 + 0.10 * uInterference * band;

  // Real 17 stars and 16 edges
  float maskStars = patternStars(coord).x * uStarGlow;

  // Layer A and B evaluated with deterministic edge-to-node wipe convergence
  float maskA = evalLayerA(coord, uWipeA);
  float maskB = evalLayerB(coord, uWipeB);

  // Combine all layer masks via MAX to avoid additive intersection whitening
  float totalPattern = max(maskStars, max(maskA, maskB));

  // Shared diagonal interference fringe across all layers without distinguishing stars (valleys ~0.55 at max interference)
  float fringe = 1.0 - uInterference * 0.45 * (1.0 - wave);
  totalPattern *= fringe;

  // Facet view angle attenuation
  float facing = 0.35 + 0.65 * pow(abs(dot(normalize(n), normalize(eye - p))), 0.65);

  // Mesh edge attenuation
  vec3 edgeDistance = vb * va + (vec3(1.0) - ve) * 10.0;
  float edge = 1.0 - smoothstep(0.0004, 0.002, min(edgeDistance.x, min(edgeDistance.y, edgeDistance.z)));

  // Current Filter hue is shared by authentic and dummy dots/lines; halo cue never moves coordinates.


  vec3 light = uFilterColor * totalPattern * facing * ((1.0 + 0.12 * edge) / 1.12);

  vec3 finalColor = min(surface + light, vec3(0.97));
  color = vec4(finalColor, 1.0);
}
`;

const instances = new WeakMap();

export function createE23Surface(host) {
  if (instances.has(host)) return instances.get(host);

  const canvas = document.createElement('canvas');
  canvas.className = 'e23-surface-canvas';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:block;';
  host.appendChild(canvas);

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'low-power'
  });

  if (!gl) {
    throw new Error('E23 real mesh surface requires WebGL2 support');
  }

  function compileShader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error('E23 shader compilation failed: ' + err);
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
    throw new Error('E23 program link failed: ' + err);
  }

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const buffers = [];
  const attribData = [
    ['position', 3, mesh.positions],
    ['normal', 3, mesh.normals],
    ['uv', 2, mesh.uvs],
    ['bary', 3, mesh.barycentric],
    ['edgeMask', 3, ensureEdgeMasks(mesh)],
    ['edgeAltitude', 3, ensureEdgeAltitudes(mesh)]
  ];

  for (const [name, size, data] of attribData) {
    const buf = gl.createBuffer();
    buffers.push(buf);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, name);
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    }
  }

  const uniformNames = ['mvp', 'eye', 'uWipeA', 'uWipeB', 'uStarGlow', 'uInterference', 'uTimeMs', 'uSeed', 'uFilterColor'];
  const uniforms = Object.fromEntries(
    uniformNames.map(name => [name, gl.getUniformLocation(program, name)])
  );

  let disposed = false;
  host.dataset.gpuResources = '1';
  host.dataset.meshTriangles = String(mesh.positions.length / 9);
  host.dataset.stars = '17';
  host.dataset.edges = '16';

  const instance = {
    canvas,
    draw({ layerA = 0.0, layerB = 1.0, starGlow = 1, peelB = 0, filterColor = [0,.88,1], interference = 0.0, timeMs = 0, seed = 1, framing = {} } = {}) {
      if (disposed) return;
      const rect = host.getBoundingClientRect();
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round((rect.width || 400) * dpr));
      const h = Math.max(1, Math.round((rect.height || 300) * dpr));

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

      gl.uniformMatrix4fv(uniforms.mvp, false, new Float32Array((()=>{const aspect=w/h;const m=framedMatrix({scale:1.85*Math.min(1,(4/3)/aspect),center:[.5,.43],...framing});for(let col=0;col<4;col++)m[col*4+1]*=aspect/(4/3);return m;})()));
      gl.uniform3fv(uniforms.eye, new Float32Array(sourceCamera.eye));
      gl.uniform1f(uniforms.uWipeA, 1-layerA);
      gl.uniform1f(uniforms.uWipeB, layerB===0?1:peelB);
      gl.uniform3fv(uniforms.uFilterColor,filterColor);
      gl.uniform1f(uniforms.uStarGlow, starGlow);
      gl.uniform1f(uniforms.uInterference, interference);
      gl.uniform1f(uniforms.uTimeMs, timeMs);
      gl.uniform1f(uniforms.uSeed, seed);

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
      instances.delete(host);
    }
  };

  instances.set(host, instance);
  return instance;
}

export function disposeE23Surface(host) {
  const inst = instances.get(host);
  if (inst) inst.dispose();
}

