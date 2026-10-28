// dist/modules/E30-surface.js
// Dedicated WebGL2 GPU surface renderer for E30 (Staff Rescue Command Synchronization)
// Preserves official 3352-triangle Black Bismuth mesh and evalBlackBismuth GLSL.
// Preserves exact 17-star and 16-edge Centaurus projection coordinates.
// MAX composition: same hue, profile, and intensity across all layers (no additive blown highlights, no star priority).
// Perimeter labels rendered via sibling DOM overlay (independent of GPU canvas pixels).

import {
  loadBlackBismuthModel,
  BLACK_BISMUTH_GLSL_SNIPPET,
  ensureEdgeMasks,
  ensureEdgeAltitudes
} from './black-bismuth.js';

// Top-level await for versioned 3352-triangle mesh asset
const mesh = await loadBlackBismuthModel();

// 17 Stars from centaurus.json (exact astronomical coordinates retained)
export const CENTAURUS_STARS = [
  { id: 56480, name: "A Cen", ra: 173.69023, dec: -54.26409, xy: [0.113217, -0.030862], mag: 4.607 },
  { id: 56561, name: "lam Cen", ra: 173.94533, dec: -63.01983, xy: [0.112087, -0.090000], mag: 3.140 },
  { id: 59196, name: "del Cen", ra: 182.08957, dec: -50.72243, xy: [0.075998, -0.006940], mag: 2.520 },
  { id: 60823, name: "sig Cen", ra: 187.00993, dec: -50.23064, xy: [0.054195, -0.003619], mag: 3.910 },
  { id: 61932, name: "gam Cen", ra: 190.37933, dec: -48.95987, xy: [0.039265, 0.004965], mag: 2.170 },
  { id: 65109, name: "iot Cen", ra: 200.14922, dec: -36.71230, xy: [-0.004028, 0.087688], mag: 2.730 },
  { id: 65936, name: "d Cen", ra: 202.76107, dec: -39.40731, xy: [-0.015601, 0.069485], mag: 3.880 },
  { id: 66657, name: "eps Cen", ra: 204.97191, dec: -53.46639, xy: [-0.025398, -0.025474], mag: 2.300 },
  { id: 67464, name: "nu. Cen", ra: 207.37615, dec: -41.68771, xy: [-0.036052, 0.054083], mag: 3.386 },
  { id: 67472, name: "mu. Cen", ra: 207.40412, dec: -42.47373, xy: [-0.036175, 0.048774], mag: 3.430 },
  { id: 68002, name: "zet Cen", ra: 208.88494, dec: -47.28837, xy: [-0.042737, 0.016254], mag: 2.550 },
  { id: 68282, name: "ups01 Cen", ra: 209.66979, dec: -44.80359, xy: [-0.046215, 0.033037], mag: 3.870 },
  { id: 68702, name: "bet Cen", ra: 210.95586, dec: -60.37304, xy: [-0.051914, -0.072123], mag: 0.580 },
  { id: 68933, name: "tet Cen", ra: 211.67061, dec: -36.36995, xy: [-0.055081, 0.090000], mag: 2.050 },
  { id: 71352, name: "eta Cen", ra: 218.87677, dec: -42.15783, xy: [-0.087013, 0.050907], mag: 2.310 },
  { id: 71683, name: "alf Cen A", ra: 219.90206, dec: -60.83399, xy: [-0.091556, -0.075236], mag: 0.010 },
  { id: 73334, name: "kap Cen", ra: 224.79035, dec: -42.10420, xy: [-0.113217, 0.051269], mag: 3.110 }
];

// 16 Edges from centaurus.json (exact topological paths)
export const CENTAURUS_EDGES = [
  [71683, 68702, 66657, 68002, 68282, 67472, 67464, 65936, 65109], // 8 segments
  [67464, 68933], // 1 segment
  [67472, 71352, 73334], // 2 segments
  [68002, 61932, 60823, 59196, 56480, 56561] // 5 segments
];

// Camera setup strictly identical to E07-surface.js (Draft06/07 reference)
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
uniform float uLayerA;      // Layer A wipe progress: 0.0 (intact) -> 1.0 (removed)
uniform float uLayerB;      // Layer B wipe progress: 0.0 (intact) -> 1.0 (removed)
uniform float uStarGlow;   // Constant 1.0 for all stages including Reduced Motion

out vec4 color;

${BLACK_BISMUTH_GLSL_SNIPPET}

// Project world 3D position to the 45-deg projection plane (metres)
vec2 getCoord(vec3 position) {
  vec3 relative = position - vec3(0.0, 0.0, -0.25);
  float q = dot(relative, vec3(0.0, -0.707106781, 0.707106781));
  return vec2(relative.x, dot(relative, vec3(0.0, 0.707106781, 0.707106781))) * 1.1 / max(1.1 - q, 0.001);
}

float lineProfile(float d, float feather) {
  return (1.0 - smoothstep(0.00022, 0.00022 + feather, d)) + 0.18 * (1.0 - smoothstep(0.0004, 0.0012 + feather, d));
}

// Common pointProfile applied to authentic 17 stars and all dummy dots for consistent readable starcores
float pointProfile(float d, float core, float outer) {
  return (1.0 - smoothstep(core, outer, d)) + 0.18 * (1.0 - smoothstep(outer, outer + 0.0012, d));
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

void main() {
  // Underlying Black Bismuth physical oxide film base
  vec3 surface = evalBlackBismuth(p, n, eye, vb, ve, va, vec3(0.0), 0.0, vec3(0.0));

  vec2 coord = getCoord(p);

  // Real 17 stars and 16 edges
  float maskStars = patternStars(coord).x * uStarGlow;

  // Layer A and B evaluated with deterministic edge-to-node wipe convergence
  float maskA = patternLayerA(coord) * uLayerA;
  float maskB = patternLayerB(coord) * uLayerB;

  // Combine all layer masks via MAX to avoid additive intersection whitening
  float totalPattern = max(maskStars, max(maskA, maskB));

  // Facet view angle attenuation
  float facing = 0.35 + 0.65 * pow(abs(dot(normalize(n), normalize(eye - p))), 0.65);

  // Mesh edge attenuation
  vec3 edgeDistance = vb * va + (vec3(1.0) - ve) * 10.0;
  float edge = 1.0 - smoothstep(0.0004, 0.002, min(edgeDistance.x, min(edgeDistance.y, edgeDistance.z)));

  // Purple Filter emission color: identical purple filter color for all authentic and dummy dots/lines
  const vec3 PURPLE_FILTER = vec3(0.68, 0.35, 0.96);

  vec3 light = PURPLE_FILTER * totalPattern * facing * ((1.0 + 0.12 * edge) / 1.12);

  vec3 finalColor = min(surface + light, vec3(0.97));
  color = vec4(finalColor, 1.0);
}
`;

// WeakMap holding WebGL2 state and DOM overlay associated with each GPU canvas
const gpuSurfaces = new WeakMap();

/**
 * Format statusText / error into compact, faithful Japanese mapping
 */
function mapStatusJapanese(statusText, error, lastAction) {
  if (error) {
    if (error === 'INVALID_STATE') return '未接続のため要求拒否（再接続後に再操作）';
    if (error === 'INVALID_INPUT') return '入力引数不正';
    return `エラー: ${error}`;
  }
  if (!statusText) return ({ DISCONNECT: '通信切断', RECONNECT: '再接続完了（再送なし）', NEXT_SESSION: '次セッション開始（初期化）' })[lastAction] || '待機中';
  if (statusText.includes('DUPLICATE OVERRIDE')) return '重複要求を無視（進捗保持）';
  if (statusText.includes('LOWER STEP')) return '下位段階要求を無視（進捗保持）';
  if (statusText.includes('STEP 1 (35%) APPLIED')) return '救済: Step 1 適用 (35%)';
  if (statusText.includes('STEP 2 (65%) APPLIED')) return '救済: Step 2 適用 (65%)';
  if (statusText.includes('STEP 3 (100%) COMPLETED')) return '救済: Step 3 完了 (100%)';
  if (statusText.includes('RESULT ACCEPTED')) return '完了結果受理・星座確定';
  if (statusText.includes('LOCAL SCAN ACCEPTED')) return 'SCAN判定受理';
  if (statusText.includes('SEVERED')) return '通信切断';
  if (statusText.includes('NO REPLAY')) return '再接続完了（再送なし）';
  if (statusText.includes('REGISTERS RESET')) return '次セッション開始（初期化）';
  if (statusText === 'STANDBY') return '待機中';
  return statusText.length > 24 ? statusText.slice(0, 24) + '…' : statusText;
}

/**
 * Ensures sibling DOM overlay within canvas.parentElement for perimeter HUD
 */
function ensureOverlay(canvas) {
  const parent = canvas.parentElement;
  if (!parent) return null;

  let overlay = parent.querySelector('.e30-perimeter-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'e30-perimeter-overlay';
    overlay.style.cssText = `
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 12px;
      box-sizing: border-box;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace;
      font-size: 12px;
      line-height: 1.25;
      color: #e0f2fe;
      text-shadow: none;
      z-index: 5;
    `;

    // Tiny 2px perimeter progress line at the very top edge
    const progressTrack = document.createElement('div');
    progressTrack.className = 'e30-perimeter-track';
    progressTrack.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 2px;
      background: rgba(255, 255, 255, 0.12);
    `;
    const progressFill = document.createElement('div');
    progressFill.className = 'e30-perimeter-fill';
    progressFill.style.cssText = `
      height: 100%;
      width: 0%;
      background: #00f0ff;
      box-shadow: none;
    `;
    progressTrack.appendChild(progressFill);
    overlay.appendChild(progressTrack);

    // Top minimal row: connected status and progress
    const topRow = document.createElement('div');
    topRow.className = 'e30-overlay-top';
    topRow.style.cssText = 'display: flex; justify-content: space-between; align-items: center; width: 100%; font-size: 12px; font-weight: 600; margin-top: 2px;';
    const connLabel = document.createElement('span');
    connLabel.className = 'e30-conn-label';
    const progLabel = document.createElement('span');
    progLabel.className = 'e30-prog-label';
    topRow.appendChild(connLabel);
    topRow.appendChild(progLabel);
    overlay.appendChild(topRow);

    // Bottom minimal row: faithful short Japanese status and retained local mock coordinates
    const bottomRow = document.createElement('div');
    bottomRow.className = 'e30-overlay-bottom';
    bottomRow.style.cssText = 'display: flex; flex-direction: column; gap: 3px; width: 100%; font-size: 12px;';
    const statusLabel = document.createElement('div');
    statusLabel.className = 'e30-status-label';
    const coordLabel = document.createElement('div');
    coordLabel.className = 'e30-coord-label';
    coordLabel.style.cssText = 'color: #38bdf8; font-weight: 600; display: none;';
    bottomRow.appendChild(statusLabel);
    bottomRow.appendChild(coordLabel);
    overlay.appendChild(bottomRow);

    parent.appendChild(overlay);
  }
  return overlay;
}

/**
 * Initializes WebGL2 resources for a GPU canvas
 */
function initGPU(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'low-power'
  });

  if (!gl) {
    canvas.dataset.glError = 'WebGL2 not supported';
    throw new Error('E30 surface requires WebGL2 support');
  }

  function compileShader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      canvas.dataset.glError = 'Shader compile failed: ' + err;
      throw new Error('E30 shader compilation failed: ' + err);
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
    canvas.dataset.glError = 'Program link failed: ' + err;
    throw new Error('E30 program link failed: ' + err);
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

  const uniformNames = ['mvp', 'eye', 'uLayerA', 'uLayerB', 'uStarGlow', 'uTimeMs'];
  const uniforms = Object.fromEntries(
    uniformNames.map(name => [name, gl.getUniformLocation(program, name)])
  );

  return { gl, program, vs, fs, vao, buffers, uniforms };
}

/**
 * Main drawSurface contract
 * @param {HTMLCanvasElement} canvas - Passed GPU canvas
 * @param {object} state - Resolved state from E30-v1 { step, progress, connected, coordinates, statusText, error, timeMs, reducedMotion, transitionStartMs, fixture }
 */
export function drawSurface(canvas, resolvedState = {}, metadata = {}) {
  const state = { ...resolvedState, ...metadata };
  if (!canvas) return;

  // Track host dataset for GPU resources and validation evidence
  const host = canvas.closest('[data-preview-version]') || canvas.parentElement?.parentElement?.parentElement || canvas.parentElement;
  if (host) {
    host.dataset.gpuResources = '1';
    host.dataset.meshTriangles = String(mesh.positions.length / 9);
    host.dataset.stars = '17';
    host.dataset.edges = '16';
  }
  canvas.dataset.gpuResources = '1';

  let surface = gpuSurfaces.get(canvas);
  if (!surface) {
    const gpu = initGPU(canvas);
    surface = {
      ...gpu,
      lastProgress: state.progress ?? 0,
      settleStartMs: state.timeMs ?? 0,
      disposed: false
    };
    gpuSurfaces.set(canvas, surface);
  }

  if (surface.disposed) return;
  const { gl, program, vao, uniforms } = surface;

  // 1. Calculate layer opacities strictly according to Layer progress requirements:
  // progress 0: A1B1
  // progress 35: A0B1
  // progress 65 / 100: A0B0
  // always stars
  const rawProgress = state.progress ?? 0;
  let layerA = 0.0;
  let layerB = 0.0;

  if (rawProgress <= 0) {
    layerA = 1.0;
    layerB = 1.0;
  } else if (rawProgress < 35) {
    layerA = 1.0 - (rawProgress / 35.0);
    layerB = 1.0;
  } else if (rawProgress === 35) {
    layerA = 0.0;
    layerB = 1.0;
  } else if (rawProgress < 65) {
    layerA = 0.0;
    layerB = 1.0 - ((rawProgress - 35.0) / 30.0);
  } else {
    layerA = 0.0;
    layerB = 0.0;
  }

  if (host) { host.dataset.layerA = String(layerA); host.dataset.layerB = String(layerB); host.dataset.starIntensity = '1'; }
  // Sol: deterministic short perimeter settle, with no GPU or state replay.
  const displayProgress = rawProgress;
  const eligible = state.transitionStartMs !== null && state.transitionStartMs !== undefined && rawProgress > 0 && !state.reducedMotion;
  const elapsed = Math.max(0, (Number(state.timeMs) || 0) - (Number(state.transitionStartMs) || 0));
  const settle = eligible && elapsed < 400 ? Math.pow(1 - elapsed / 400, 3) : 0;

  // 3. Render GPU Canvas (Mesh, Stars, Camouflage Layers)
  const w = canvas.width;
  const h = canvas.height;
  gl.viewport(0, 0, w, h);
  gl.useProgram(program);
  gl.bindVertexArray(vao);

  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.clearColor(0.008, 0.012, 0.024, 1.0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  // Projection matrix matching E07 framing
  const aspect = w / Math.max(1, h);
  // Manual review controls shorten the canvas; keep the mesh clear of the two status lines.
  const compact = (canvas.clientHeight || h) < 180;
  const m = framedMatrix({ scale: (compact ? 1.55 : 1.75) * Math.min(1.0, (4 / 3) / aspect), center: [0.5, compact ? 0.40 : 0.44] });
  for (let col = 0; col < 4; col++) {
    m[col * 4 + 1] *= aspect / (4 / 3);
  }

  gl.uniformMatrix4fv(uniforms.mvp, false, new Float32Array(m));
  gl.uniform3fv(uniforms.eye, new Float32Array(sourceCamera.eye));
  gl.uniform1f(uniforms.uLayerA, layerA);
  gl.uniform1f(uniforms.uLayerB, layerB);
  gl.uniform1f(uniforms.uStarGlow, 1.0);
  // GPU time uniform fixed 0: no animation on mesh/stars geometry across states
  gl.uniform1f(uniforms.uTimeMs, 0.0);

  gl.drawArrays(gl.TRIANGLES, 0, mesh.positions.length / 3);

  // 4. Update Sibling DOM Overlay (HUD without opaque boxes or fictional English)
  const overlay = ensureOverlay(canvas);
  if (overlay) {
    const progressFill = overlay.querySelector('.e30-perimeter-fill');
    if (progressFill) {
      progressFill.style.opacity = String(0.65 + 0.35 * settle);
      progressFill.style.width = `${Math.max(0, Math.min(100, displayProgress))}%`;
    }

    const connLabel = overlay.querySelector('.e30-conn-label');
    if (connLabel) {
      connLabel.textContent = state.connected ? '通信: 接続中' : '通信: 切断';
      connLabel.style.color = state.connected ? '#34d399' : '#f87171';
    }

    const progLabel = overlay.querySelector('.e30-prog-label');
    if (progLabel) {
      progLabel.textContent = `同期進捗: ${Math.round(displayProgress)}%`;
      progLabel.style.color = '#7dd3fc';
    }

    const statusLabel = overlay.querySelector('.e30-status-label');
    if (statusLabel) {
      statusLabel.textContent = mapStatusJapanese(state.statusText, state.error, state.lastAction);
      statusLabel.style.color = state.error ? '#fca5a5' : '#bae6fd';
    }

    const coordLabel = overlay.querySelector('.e30-coord-label');
    if (coordLabel) {
      // coordinates ONLY shown when state.coordinates is truthy and step >= 3
      // Explicitly retains local mock note, not measured
      if (state.coordinates && (state.step >= 3 || rawProgress >= 100)) {
        coordLabel.textContent = 'Mock保持値: RA 12h / DEC +35°（未同定）';
        coordLabel.style.display = 'block';
      } else {
        coordLabel.style.display = 'none';
      }
    }
  }
}

/**
 * Disposes GPU resources and removes sibling DOM overlay
 * @param {HTMLCanvasElement} canvas - Passed GPU canvas
 */
export function disposeSurface(canvas) {
  if (!canvas) return;

  const surface = gpuSurfaces.get(canvas);
  if (surface && !surface.disposed) {
    surface.disposed = true;
    const { gl, program, vs, fs, vao, buffers } = surface;

    buffers.forEach(b => gl.deleteBuffer(b));
    gl.deleteVertexArray(vao);
    gl.deleteProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  // Remove sibling DOM overlay
  const parent = canvas.parentElement;
  if (parent) {
    const overlay = parent.querySelector('.e30-perimeter-overlay');
    if (overlay) overlay.remove();
  }

  // Clear dataset
  const host = canvas.closest('[data-preview-version]') || canvas.parentElement?.parentElement?.parentElement || canvas.parentElement;
  if (host) {
    host.dataset.gpuResources = '0';
  }
  canvas.dataset.gpuResources = '0';

  gpuSurfaces.delete(canvas);
}
