// dist/modules/E15-surface.js
// E15 専用 3352三角形 実Black Bismuthメッシュ＆局所共鳴シェーダー (Round 2)
// 17星16辺の幾何構造（Draft06投影基準）および正規A/B偽装fixture（reference/E07-reviewed-surface.js）を統合
// 全フェーズ(0-10s、共鳴・安定含む)で正規3層(A/B/星+dummy)を同条件(wipeA=0, wipeB=0, standby=1)で0.15低発光維持し背景消失を防止
// 局所実グラフ（71683 - 68702 - 66657 - 68002）に初動120msランプイン、通過辺トレイル保持(uTrailDistance/uTrailStrength)、往復共鳴および0.68安定発光を実装
// 残留収差: E15専用にメッシュ面応答＋quietRadius境界スムースバンドで視覚的に強化(muted cyan 最大0.62)、中心から外へ0-3sで静まり3sで完全消失
// max(base camouflage, local trail+pulse) 合成により、加算重複による正解プロファイル肥大を防止

import {
  loadBlackBismuthModel,
  BLACK_BISMUTH_GLSL_SNIPPET,
  ensureEdgeMasks,
  ensureEdgeAltitudes
} from '/modules/black-bismuth.js';

const base = '/working/black-bismuth-sequence/data/';

async function json(name) {
  const r = await fetch(base + name);
  if (!r.ok) throw Error(name + ' HTTP ' + r.status);
  return r.json();
}

// 採用実メッシュおよびケンタウルス座幾何データの読み込み
const [mesh, chartData] = await Promise.all([
  loadBlackBismuthModel(),
  json('centaurus.json')
]);

const patternData = {
  stars: Object.fromEntries(chartData.stars.map(star => [star.id, star.xy])),
  lines: chartData.edges
};

export const pattern = patternData;
export const sourceCamera = {
  eye: [0, -0.7778174593, 0.5278174593],
  target: [0, 0, -0.25],
  distanceM: 1.1,
  elevationDeg: 45,
  lensMm: 32,
  sensorWidthMm: 36,
  fixtureOnly: true
};

export const stars = Object.fromEntries(
  Object.entries(pattern.stars).map(([id, [x, y]]) => [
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

export function framedMatrix({ scale = 2.25, center = [0.5, 0.49] } = {}) {
  const m = [...calibrated];
  for (let col = 0; col < 4; col++) {
    m[col * 4] = calibrated[col * 4] * scale + (center[0] * 2 - 1) * calibrated[col * 4 + 3];
    m[col * 4 + 1] = calibrated[col * 4 + 1] * scale + (1 - center[1] * 2) * calibrated[col * 4 + 3];
  }
  return m;
}

export function projectStars(framing = {}) {
  const m = framedMatrix(framing);
  return Object.fromEntries(
    Object.entries(stars).map(([id, [x, y, z]]) => {
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      return [
        id,
        {
          x: 0.5 + 0.5 * (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
          y: 0.5 - 0.5 * (m[1] * x + m[5] * y + m[9] * z + m[13]) / w
        }
      ];
    })
  );
}

// 頂点シェーダー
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
}`;

// フラグメントシェーダー: E15 局所共鳴シェーダー
// reference/E07正規待機3層fixture(A/B/星+dummy)完全一致、pointProfile正規値復元。
// 全フェーズ: A/B/星+dummyを同条件(wipeA=0, wipeB=0, standby=1)でmax合成/.15低発光維持し背景消失を防止。
// 0–3000ms: 残留収差はメッシュ面応答＋quietRadius境界スムースバンド(cyan muted 最大0.62)で中心から外へ静まる。
// 4000–7000ms: 局所実グラフ(71683 - 68702 - 66657 - 68002)往路・通過辺トレイル保持・約150ms間・復路echo・収束。
// 7000ms以降: stable/RM 静かな局所発光(trail strength 0.68)保持、自律パルスなし。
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
uniform float uWipeA;
uniform float uWipeB;
uniform float uStarStandby;
uniform float uAberration;
uniform float uPulseDistance;
uniform float uPulseStrength;
uniform float uPulseWidth;
uniform float uTrailDistance;
uniform float uTrailStrength;
uniform float uLocalEmission;
uniform float uStage; // 0=removing, 1=awaiting, 2=resonance, 3=stable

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

// reference/E07-reviewed-surface.js と完全一致する正規 pointProfile (全実星/dummy/局所共有)
float pointProfile(float d, float core, float outer) {
  return (1.0 - smoothstep(core, outer, d)) + 0.18 * (1.0 - smoothstep(outer, outer + 0.0012, d));
}

float dotProfile(float d) {
  return pointProfile(d, 0.00085, 0.00125);
}

float concealSegment(vec2 p, vec2 a, vec2 b) {
  vec2 d = b - a;
  return length(p - a - clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0) * d);
}

// 採用 17星・16接続辺の幾何構造 (Draft06透視投影面基準, reference/E07一致)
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

// EXACT same A/B concealment fixture from readonly reference/E07-reviewed-surface.js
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

// 収束型エッジ消去 (reference/E07-reviewed-surface.js 一致)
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

  float dot0 = dotProfile(length(c - vec2(-0.083, -0.059)));
  float dot1 = dotProfile(length(c - vec2(-0.071, 0.052)));
  float dot2 = dotProfile(length(c - vec2(0.045, 0.051)));
  float dot3 = dotProfile(length(c - vec2(0.061, -0.052)));
  float dot4 = dotProfile(length(c - vec2(-0.025, 0.078)));
  float dot5 = dotProfile(length(c - vec2(0.009, -0.064)));
  float dots = max(dot0, max(dot1, max(dot2, max(dot3, max(dot4, dot5)))));

  float nd = length(c - vec2(-0.083, -0.059));
  nd = min(nd, length(c - vec2(-0.071, 0.052)));
  nd = min(nd, length(c - vec2(0.045, 0.051)));
  nd = min(nd, length(c - vec2(0.061, -0.052)));
  nd = min(nd, length(c - vec2(-0.025, 0.078)));
  nd = min(nd, length(c - vec2(0.009, -0.064)));

  float lineProgress = clamp(wipe / 0.75, 0.0, 1.0);
  float reach = 0.14 * (1.0 - lineProgress);
  float lineFade = 1.0 - smoothstep(reach * 0.75, reach + 0.002, nd);
  lineMask *= lineFade * (1.0 - lineProgress * 0.35);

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

  float dot0 = dotProfile(length(c - vec2(-0.096, 0.029)));
  float dot1 = dotProfile(length(c - vec2(-0.054, -0.062)));
  float dot2 = dotProfile(length(c - vec2(0.018, 0.063)));
  float dot3 = dotProfile(length(c - vec2(0.086, 0.027)));
  float dot4 = dotProfile(length(c - vec2(0.067, -0.026)));
  float dot5 = dotProfile(length(c - vec2(-0.006, 0.014)));
  float dots = max(dot0, max(dot1, max(dot2, max(dot3, max(dot4, dot5)))));

  float nd = length(c - vec2(-0.096, 0.029));
  nd = min(nd, length(c - vec2(-0.054, -0.062)));
  nd = min(nd, length(c - vec2(0.018, 0.063)));
  nd = min(nd, length(c - vec2(0.086, 0.027)));
  nd = min(nd, length(c - vec2(0.067, -0.026)));
  nd = min(nd, length(c - vec2(-0.006, 0.014)));

  float lineProgress = clamp(wipe / 0.75, 0.0, 1.0);
  float reach = 0.14 * (1.0 - lineProgress);
  float lineFade = 1.0 - smoothstep(reach * 0.75, reach + 0.002, nd);
  lineMask *= lineFade * (1.0 - lineProgress * 0.35);

  float dotProgress = clamp((wipe - 0.60) / 0.40, 0.0, 1.0);
  dots *= (1.0 - dotProgress);

  return max(dots, lineMask) * (1.0 - wipe);
}

// 局所実グラフ（4節点3辺）の幾何評価
// 節点: 71683 (起点, 0.0m), 68702 (0.03976m), 66657 (0.09342m), 68002 (0.13861m)
// 戻り値: vec3(localMask, graphDistance, stepGradient)
vec3 evalLocalGraph(vec2 coord) {
  vec2 p0 = vec2(-0.091556157, -0.075236271); // 71683 (Alpha Cen A)
  vec2 p1 = vec2(-0.051913852, -0.072122848); // 68702 (Beta Cen)
  vec2 p2 = vec2(-0.025397853, -0.025473635); // 66657 (Epsilon Cen)
  vec2 p3 = vec2(-0.042737237, 0.016254244);  // 68002 (Zeta Cen)

  float nearestDist = 1e6;
  float graphDist = 0.0;

  // 辺1: p0 -> p1 (0.000000 -> 0.039764)
  {
    vec2 d1 = p1 - p0;
    float t1 = clamp(dot(coord - p0, d1) / dot(d1, d1), 0.0, 1.0);
    float d = length(coord - p0 - t1 * d1);
    if (d < nearestDist) {
      nearestDist = d;
      graphDist = mix(0.000000000, 0.039764378, t1);
    }
  }

  // 辺2: p1 -> p2 (0.039764 -> 0.093423)
  {
    vec2 d2 = p2 - p1;
    float t2 = clamp(dot(coord - p1, d2) / dot(d2, d2), 0.0, 1.0);
    float d = length(coord - p1 - t2 * d2);
    if (d < nearestDist) {
      nearestDist = d;
      graphDist = mix(0.039764378, 0.093422995, t2);
    }
  }

  // 辺3: p2 -> p3 (0.093423 -> 0.138610)
  {
    vec2 d3 = p3 - p2;
    float t3 = clamp(dot(coord - p2, d3) / dot(d3, d3), 0.0, 1.0);
    float d = length(coord - p2 - t3 * d3);
    if (d < nearestDist) {
      nearestDist = d;
      graphDist = mix(0.093422995, 0.138610053, t3);
    }
  }

  float feather = max(length(fwidth(coord)) * 0.6, 0.00009);
  // 細線プロファイル (控えめな太さ)
  float lineMask = 1.0 - smoothstep(0.00022, 0.00022 + feather, nearestDist);
  lineMask += 0.14 * (1.0 - smoothstep(0.00035, 0.00095 + feather, nearestDist));

  // 4実節点コア＋ローハロー (正規 pointProfile と同一定義を共有)
  float pt0 = pointProfile(length(coord - p0), 0.00085, 0.00125);
  float pt1 = pointProfile(length(coord - p1), 0.00085, 0.00125);
  float pt2 = pointProfile(length(coord - p2), 0.00085, 0.00125);
  float pt3 = pointProfile(length(coord - p3), 0.00085, 0.00125);

  float nodes = max(max(pt0, pt1), max(pt2, pt3));
  float localMask = max(lineMask, nodes);

  // 起点側に段階勾配 (起点71683側が最も強く、最遠端68002側に向かって緩やかに減衰)
  // 0.0mで1.0 -> 0.13861mで0.58
  float maxD = 0.138610053;
  float stepGradient = clamp(1.0 - 0.42 * (graphDist / maxD), 0.58, 1.0);

  return vec3(localMask, graphDist, stepGradient);
}

void main() {
  // 1. 基底物理酸化膜 Black Bismuth 表面 (evalBlackBismuth完全不変)
  vec3 surface = evalBlackBismuth(p, n, eye, vb, ve, va, vec3(0.0), 0.0, vec3(0.0));

  vec2 coord = getCoord(p);

  // 法線・視線角による控えめな向き減衰 (E07準拠)
  float facing = 0.35 + 0.65 * pow(abs(dot(normalize(n), normalize(eye - p))), 0.65);

  // メッシュ幾何稜線応答 (控えめなエッジレスポンス)
  vec3 edgeDistance = vb * va + (vec3(1.0) - ve) * 10.0;
  float minEdgeDist = min(edgeDistance.x, min(edgeDistance.y, edgeDistance.z));
  float edge = 1.0 - smoothstep(0.0004, 0.0020, minEdgeDist);

  // 0〜3000ms: 幾何稜線の残留収差とquietRadius境界バンド (E15光学洗練: 面全体の青塗りを廃止)
  // uAberration: 1.0(0s) -> 0.0(3s)。quietRadiusが中心(0m)から外へ拡大し、3秒で全消失。
  // 面全体の寄与(faceResponse)を全廃し、黒色ビスマス母材の階層を最優先で維持。
  // 未静定領域の幾何稜線応答 ＋ quietRadius境界の薄いスムースバンドのみに抑制。
  vec3 aberrationColor = vec3(0.0);
  if (uAberration > 0.001) {
    float r = length(coord);
    float clearProgress = clamp(1.0 - uAberration, 0.0, 1.0);
    // 静まる半径: 0sで0.0 (中心から静まり始める) -> 3sで0.28m (モデル外へ抜けて全静定)
    float quietRadius = clearProgress * 0.28;

    // 静定半径の外側ゲート (0=静定内側, 1=残存外側)
    float outsideGate = smoothstep(quietRadius, quietRadius + 0.016, r);

    // quietRadius 境界の薄いスムースバンド (幅10mm)
    float bandDist = abs(r - quietRadius);
    float boundary = exp(-pow(bandDist / 0.010, 2.0)) * (1.0 - smoothstep(0.24, 0.28, quietRadius));

    // メッシュ幾何稜線の残留応答 (面全体青塗りを廃止し、実稜線のみに抑制)
    float edgeResidual = edge * 0.24 * outsideGate;

    // 境界スムースバンドの寄与 (視線方向連動の薄い帯)
    float thinBoundaryContribution = boundary * 0.22 * facing;

    // 合成: 稜線残差 ＋ 薄い境界バンド (上限0.32で抑制し、黒色ビスマス母材の階層を維持)
    float totalAberration = min((edgeResidual + thinBoundaryContribution) * uAberration, 0.32);

    vec3 cyanMuted = vec3(0.18, 0.52, 0.62);
    aberrationColor = cyanMuted * totalAberration;
  }

  // 2. 待機3層擬装評価 (全フェーズで wipeA=0, wipeB=0, standby=1 の同条件背景を維持)
  // 解禁前・共鳴・安定の全域で背景3層(A/B/星+dummy)が消失せず0.15低発光を維持し正解単離を防止
  float maskStars = patternStars(coord).x * uStarStandby;
  float maskA = evalLayerA(coord, uWipeA);
  float maskB = evalLayerB(coord, uWipeB);
  float totalPattern = max(maskStars, max(maskA, maskB));

  // 3. 局所実グラフ評価 (4000〜7000ms共鳴, 7000ms以降stable/RM)
  vec3 localInfo = evalLocalGraph(coord);
  float localMask = localInfo.x;
  float graphDist = localInfo.y;
  float stepGrad = localInfo.z;

  // 通過辺保持トレイル (uTrailDistance までの辺・節点を保持。折り返し後は局所全域)
  float trailEmphasis = 0.0;
  if (uTrailStrength > 0.0001 && uTrailDistance >= 0.0) {
    float trailGate = (uTrailDistance >= 0.1386) ? 1.0 : (1.0 - smoothstep(uTrailDistance, uTrailDistance + 0.0025, graphDist));
    trailEmphasis = localMask * uTrailStrength * trailGate * stepGrad;
  }

  // 波面パルス伝播 (ガウス波面 × 起点段階勾配)
  float pulseEmphasis = 0.0;
  if (uPulseStrength > 0.0001 && uPulseDistance >= 0.0) {
    float distDiff = abs(graphDist - uPulseDistance);
    float pulseWave = exp(-pow(distDiff / uPulseWidth, 2.0));
    pulseEmphasis = localMask * pulseWave * uPulseStrength * stepGrad;
  }

  // 局所強調の合計 (trail + pulse)
  float localTrailPlusPulse = trailEmphasis + pulseEmphasis;

  // 4. 独立Filter発光層の合成 (実3352tri上のみ、2D overlay全廃)
  // 待機3層背景 (wipeA=0, wipeB=0, standby=1) は全フェーズで0.15低発光を維持
  // max(基底カムフラージュ, 局所trail+pulse) により、加算による正解プロファイル肥大を防ぎつつ共鳴を重畳
  float baseCamouflage = totalPattern * 0.15;
  float combinedPattern = max(baseCamouflage, localTrailPlusPulse);

  vec3 filterEmission = tint * combinedPattern;

  // 法線および稜線応答の適用
  filterEmission *= facing * ((1.0 + 0.12 * edge) / 1.12);

  // 最終合成 (基底Black Bismuth + 残留収差 + Filter発光層)
  vec3 finalColor = min(surface + aberrationColor + filterEmission, vec3(0.97));
  color = vec4(finalColor, 1.0);
}`;

export function createSubstance(host) {
  const canvas = document.createElement('canvas');
  canvas.className = 'adopted-substance-e15';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:block;';
  host.append(canvas);

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'low-power'
  });
  if (!gl) throw Error('E15 requires WebGL2 for adopted mesh');

  function compileShader(type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw Error('Shader compile failed: ' + err);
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
    throw Error('Program link failed: ' + err);
  }
  gl.useProgram(program);

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffers = [];
  const attributes = [
    ['position', 3, mesh.positions],
    ['normal', 3, mesh.normals],
    ['uv', 2, mesh.uvs],
    ['bary', 3, mesh.barycentric],
    ['edgeMask', 3, ensureEdgeMasks(mesh)],
    ['edgeAltitude', 3, ensureEdgeAltitudes(mesh)]
  ];

  for (const [name, size, data] of attributes) {
    const b = gl.createBuffer();
    buffers.push(b);
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(program, name);
    if (at >= 0) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
    }
  }

  const uniformNames = [
    'mvp',
    'eye',
    'tint',
    'uWipeA',
    'uWipeB',
    'uStarStandby',
    'uAberration',
    'uPulseDistance',
    'uPulseStrength',
    'uPulseWidth',
    'uTrailDistance',
    'uTrailStrength',
    'uLocalEmission',
    'uStage'
  ];
  const locations = Object.fromEntries(
    uniformNames.map(name => [name, gl.getUniformLocation(program, name)])
  );

  gl.uniform3fv(locations.eye, new Float32Array(sourceCamera.eye));
  let disposed = false;
  host.dataset.gpuResources = '1';

  return {
    canvas,
    draw({
      framing = {},
      tint = [0.38, 0.72, 0.98],
      uWipeA = 0.0,
      uWipeB = 0.0,
      uStarStandby = 1.0,
      uAberration = 0.0,
      uPulseDistance = -1.0,
      uPulseStrength = 0.0,
      uPulseWidth = 0.016,
      uTrailDistance = -1.0,
      uTrailStrength = 0.0,
      uLocalEmission = 0.0,
      uStage = 3.0
    } = {}) {
      if (disposed) return;
      const r = host.getBoundingClientRect();
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(r.width * dpr));
      const h = Math.max(1, Math.round(r.height * dpr));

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
      gl.uniform1f(locations.uWipeA, uWipeA);
      gl.uniform1f(locations.uWipeB, uWipeB);
      gl.uniform1f(locations.uStarStandby, uStarStandby);
      gl.uniform1f(locations.uAberration, uAberration);
      gl.uniform1f(locations.uPulseDistance, uPulseDistance);
      gl.uniform1f(locations.uPulseStrength, uPulseStrength);
      gl.uniform1f(locations.uPulseWidth, uPulseWidth);
      gl.uniform1f(locations.uTrailDistance, uTrailDistance);
      gl.uniform1f(locations.uTrailStrength, uTrailStrength);
      gl.uniform1f(locations.uLocalEmission, uLocalEmission);
      gl.uniform1f(locations.uStage, uStage);

      gl.drawArrays(gl.TRIANGLES, 0, mesh.positions.length / 3);
      host.dataset.meshTriangles = String(mesh.positions.length / 9);
      host.dataset.stars = '17';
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

// 局所実グラフ検証メタデータ (4節点3実辺)
export const pulseGraph = {
  source: '71683',
  targetFocal: '68002',
  nodes: [
    { id: '71683', name: 'alf Cen A (Rigil Kentaurus)', xy: [-0.09155615709870078, -0.07523627081071882], distance: 0.000000000 },
    { id: '68702', name: 'bet Cen (Hadar)', xy: [-0.05191385247036599, -0.07212284763445895], distance: 0.039764378 },
    { id: '66657', name: 'eps Cen', xy: [-0.025397853140656235, -0.02547363529024123], distance: 0.093422995 },
    { id: '68002', name: 'zet Cen', xy: [-0.04273723723161622, 0.01625424430381241], distance: 0.138610053 }
  ],
  edges: [
    { from: '71683', to: '68702', length: 0.039764378 },
    { from: '68702', to: '66657', length: 0.053658617 },
    { from: '66657', to: '68002', length: 0.045187058 }
  ],
  maxDistance: 0.138610053,
  coordinateSystem: 'adopted Draft06 projection plane, metres; camera fixture only',
  verification: 'centaurus.json edges line 1 verified: [71683, 68702, 66657, 68002, ...]'
};
