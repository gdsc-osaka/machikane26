// dist/modules/E24-surface-v7.js
// Round2: post-arrival 90ms ignition and 85ms edge transition; no early activation.
// E24 Dedicated WebGL Surface Renderer
// ケンタウルス座 17星・16接続辺 表面UVグラフパルス＆紫発光
// 実 3352tri mesh + evalBlackBismuth ベース材質完全保持
// 画面固定2Dcanvas overlayを排除し、実表面上coordによるWebGL2直接レンダリング

import {
  sourceCamera,
  framedMatrix,
  pulseGraph
} from '/modules/black-bismuth-resonance.js';

import {
  loadBlackBismuthModel,
  BLACK_BISMUTH_GLSL_SNIPPET,
  ensureEdgeMasks,
  ensureEdgeAltitudes
} from '/modules/black-bismuth.js';

// 実 3352tri mesh のロード（モジュール初期化時トップレベル await）
const mesh = await loadBlackBismuthModel();
const edgeMasks = ensureEdgeMasks(mesh);
const edgeAltitudes = ensureEdgeAltitudes(mesh);

// 演出持続時間契約
export const durationMs = 6000;
export const loopHoldMs = 2000;
export const fixtures = [
  'purple-breakthrough',
  'blue-reference',
  'none'
];

// 最大グラフ距離 (HIP 56561)
const MAX_GRAPH_DISTANCE = 0.3640544826848949;

/**
 * フレームごとの数値パラメータ評価（QA・テスト用エクスポート）
 * @param {number} timeMs 0..6000ms
 * @param {string} mode 'none' | 'blue' | 'purple'
 */
export function evaluateFrame(timeMs = 0, mode = 'purple') {
  const t = Math.max(0, Number(timeMs) || 0);
  const m = String(mode).toLowerCase();

  if (m === 'none') {
    return {
      mode: 'none',
      timeMs: t,
      emission: 0.0,
      lineColor: [0.0, 0.0, 0.0],
      waveDist: -1.0,
      surgeWeight: 0.0,
      coreBrightness: 0.0,
      haloBrightness: 0.0,
      isStatic: true
    };
  }

  if (m === 'blue') {
    return {
      mode: 'blue',
      timeMs: t,
      emission: 0.75,
      lineColor: [0.0, 0.88, 1.0], // BLUE[0, .88, 1] 静かな細骨格
      waveDist: 1.0, // 全域到達（伝播なし）
      surgeWeight: 0.0,
      coreBrightness: 0.0, // 紫coreなし
      haloBrightness: 0.0, // 紫haloなし
      isStatic: true
    };
  }

  // mode === 'purple'
  const BLUE_COLOR = [0.0, 0.88, 1.0];
  const PURPLE_COLOR = [0.55, 0.20, 0.95];

  let lineColor;
  let waveDist;
  let surgeWeight;
  let coreBrightness;
  let haloBrightness;
  let isStatic = false;

  if (t < 1200) {
    // 0 - 1200ms: mix（blue から紫の線色のみ、紫coreはまだ点火しない）
    const pMix = t / 1200;
    lineColor = [
      BLUE_COLOR[0] * (1.0 - pMix) + PURPLE_COLOR[0] * pMix,
      BLUE_COLOR[1] * (1.0 - pMix) + PURPLE_COLOR[1] * pMix,
      BLUE_COLOR[2] * (1.0 - pMix) + PURPLE_COLOR[2] * pMix
    ];
    waveDist = -0.01; // 波頭開始前
    surgeWeight = 0.0;
    coreBrightness = 0.0;
    haloBrightness = 0.0;
  } else if (t < 3400) {
    // 1200 - 3400ms: 起点 71683 から graph 距離で波頭・辺・星が同期到達
    lineColor = [...PURPLE_COLOR];
    const pProp = (t - 1200) / 2200; // 0.0 .. 1.0
    waveDist = pProp * MAX_GRAPH_DISTANCE;
    surgeWeight = 1.0;
    coreBrightness = 1.0;
    haloBrightness = 0.55;
  } else if (t < 4600) {
    // 3400 - 4600ms: 局所 surge が減衰して静定 (3400直前から連続、末端surgeを維持)
    lineColor = [...PURPLE_COLOR];
    waveDist = MAX_GRAPH_DISTANCE + 0.00000001; // 丸め最終arr到達epsilonのみ
    const pDecay = (t - 3400) / 1200;
    surgeWeight = Math.max(0.0, 1.0 - pDecay);
    coreBrightness = 1.0;
    haloBrightness = 0.55;
  } else {
    // 4600ms 以降: 完全静止 (終点 static)
    lineColor = [...PURPLE_COLOR];
    waveDist = MAX_GRAPH_DISTANCE + 0.00000001;
    surgeWeight = 0.0;
    coreBrightness = 1.0;
    haloBrightness = 0.55;
    isStatic = true;
  }

  return {
    mode: 'purple',
    timeMs: t,
    emission: 0.80,
    lineColor,
    waveDist,
    surgeWeight,
    coreBrightness,
    haloBrightness,
    isStatic
  };
}

// WebGL2 頂点シェーダー
const vertShaderSource = `#version 300 es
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

// WebGL2 フラグメントシェーダー
const fragShaderSource = `#version 300 es
precision highp float;

in vec3 p;
in vec3 n;
in vec2 vUv;
in vec3 vb;
flat in vec3 ve;
flat in vec3 va;

uniform vec3 eye;
uniform int mode;              // 0: none, 1: blue, 2: purple
uniform vec3 lineColor;        // Blue [0, .88, 1] or Purple
uniform float emission;        // 全体発光強度 (noneなら0.0)
uniform float waveDist;        // 伝播波頭のグラフ距離 (0.0 .. 0.3640545)
uniform float surgeWeight;     // 局所surge強度 (1.0 -> 0.0)
uniform float coreBrightness;  // 紫core輝度
uniform float haloBrightness;  // 低紫halo輝度
uniform float timelineMs;      // Parent clock, clamped by E24-v7; no autonomous motion.

out vec4 fragColor;

${BLACK_BISMUTH_GLSL_SNIPPET}

// Draft06 投影面実表面座標 (メッシュ幾何に密着)
vec2 getCoord(vec3 pos) {
  vec3 rel = pos - vec3(0.0, 0.0, -0.25);
  float q = dot(rel, vec3(0.0, -0.707106781, 0.707106781));
  return vec2(rel.x, dot(rel, vec3(0.0, 0.707106781, 0.707106781))) * (1.1 / max(1.1 - q, 0.001));
}

// 辺セグメント判定 (最近接距離と到達距離補間)
void testEdge(vec2 coord, vec2 A, vec2 B, float arrA, float arrB, inout float nearest, inout float arrival) {
  vec2 D = B - A;
  float lenSq = dot(D, D);
  float t = clamp(dot(coord - A, D) / max(lenSq, 1e-12), 0.0, 1.0);
  float d = length(coord - A - t * D);
  if (d < nearest) {
    nearest = d;
    arrival = mix(arrA, arrB, t);
  }
}

// 星判定 (未到達星はcore/haloゼロ、到達星のみ点火、主星強化、近接分離)
void testStar(vec2 coord, vec2 starPos, float arr, float weight, float pxSize, float curWaveDist, float curSurgeWeight, inout float coreSum, inout float haloSum) {
  float arrivalMs = 1200.0 + 2200.0 * arr / 0.3640544826848949;
  float appear = smoothstep(0.0, 90.0, timelineMs - arrivalMs);
  if (appear <= 0.0) return; // At/before graph arrival: strictly no core or halo.

  float d = length(coord - starPos);
  float coreR = max(pxSize * 0.78, 0.00038) * weight;
  float haloR = coreR * 2.8;

  // 波頭到達時の局所surgeブースト (一時的な穏やかな強化)
  float surgeDelta = abs(arr - curWaveDist);
  float surgeBoost = exp(-pow(surgeDelta / 0.022, 2.0)) * curSurgeWeight * 0.35;

  float c = (1.0 - smoothstep(coreR * 0.52, coreR, d)) * (1.0 + surgeBoost) * appear;
  float h = (1.0 - smoothstep(coreR, haloR, d)) * 0.32 * (1.0 + surgeBoost * 0.5) * appear;

  coreSum = max(coreSum, c);
  haloSum = max(haloSum, h);
}

void main() {
  vec3 surface = evalBlackBismuth(p, n, eye, vb, ve, va, vec3(0.0), 0.0, vec3(0.0));

  // NONE モード: emission 全ゼロ、結晶ベースのみ
  if (mode == 0 || emission <= 0.0001) {
    fragColor = vec4(surface, 1.0);
    return;
  }

  vec2 coord = getCoord(p);
  float pxSize = max(length(fwidth(coord)), 0.00005);
  float feather = max(pxSize * 0.70, 0.00008);

  // ケンタウルス座 実16接続辺 (pulseGraph 距離同期)
  float nearestEdge = 1e6;
  float edgeArrival = 0.0;

  testEdge(coord, vec2(-0.091556157, -0.075236271), vec2(-0.051913852, -0.072122848), 0.000000000, 0.039764378, nearestEdge, edgeArrival);
  testEdge(coord, vec2(-0.051913852, -0.072122848), vec2(-0.025397853, -0.025473635), 0.039764378, 0.093422995, nearestEdge, edgeArrival);
  testEdge(coord, vec2(-0.025397853, -0.025473635), vec2(-0.042737237,  0.016254244), 0.093422995, 0.138610053, nearestEdge, edgeArrival);
  testEdge(coord, vec2(-0.042737237,  0.016254244), vec2(-0.046215037,  0.033037133), 0.138610053, 0.155749494, nearestEdge, edgeArrival);
  testEdge(coord, vec2(-0.046215037,  0.033037133), vec2(-0.036175443,  0.048773542), 0.155749494, 0.174415721, nearestEdge, edgeArrival);
  testEdge(coord, vec2(-0.036175443,  0.048773542), vec2(-0.036051514,  0.054082552), 0.174415721, 0.179726177, nearestEdge, edgeArrival);
  testEdge(coord, vec2(-0.036051514,  0.054082552), vec2(-0.015601214,  0.069484970), 0.179726177, 0.205327920, nearestEdge, edgeArrival);
  testEdge(coord, vec2(-0.015601214,  0.069484970), vec2(-0.004027620,  0.087687683), 0.205327920, 0.226898428, nearestEdge, edgeArrival);
  testEdge(coord, vec2(-0.036051514,  0.054082552), vec2(-0.055081084,  0.090000000), 0.179726177, 0.220373288, nearestEdge, edgeArrival);
  testEdge(coord, vec2(-0.036175443,  0.048773542), vec2(-0.087012900,  0.050907266), 0.174415721, 0.225297936, nearestEdge, edgeArrival);
  testEdge(coord, vec2(-0.087012900,  0.050907266), vec2(-0.113217113,  0.051269489), 0.225297936, 0.251504653, nearestEdge, edgeArrival);
  testEdge(coord, vec2(-0.042737237,  0.016254244), vec2( 0.039264581,  0.004964533), 0.138610053, 0.221385386, nearestEdge, edgeArrival);
  testEdge(coord, vec2( 0.039264581,  0.004964533), vec2( 0.054195062, -0.003618544), 0.221385386, 0.238607130, nearestEdge, edgeArrival);
  testEdge(coord, vec2( 0.054195062, -0.003618544), vec2( 0.075998066, -0.006940213), 0.238607130, 0.260661709, nearestEdge, edgeArrival);
  testEdge(coord, vec2( 0.075998066, -0.006940213), vec2( 0.113217113, -0.030861515), 0.260661709, 0.304905196, nearestEdge, edgeArrival);
  testEdge(coord, vec2( 0.113217113, -0.030861515), vec2( 0.112086759, -0.090000000), 0.304905196, 0.364054483, nearestEdge, edgeArrival);

  // 16辺は細く従属 (fwidth考慮)
  float lineHalfWidth = 0.00028;
  float lineMask = 1.0 - smoothstep(lineHalfWidth, lineHalfWidth + feather, nearestEdge);

  // 辺の明るさ係数 (静的係数を0.20程度へ低減、BLUEも静かな薄い骨格)
  float edgeCoeff = 0.20;

  if (mode == 2) {
    // No pre-arrival activation: .18 baseline -> .50 reached filament over 85ms.
    float arrivalMs = 1200.0 + 2200.0 * edgeArrival / 0.3640544826848949;
    float reach = smoothstep(0.0, 85.0, timelineMs - arrivalMs);
    float delta = abs(edgeArrival - waveDist);
    float surge = exp(-pow(delta / 0.014, 2.0)) * surgeWeight * 0.25;
    edgeCoeff = mix(0.18, 0.50, reach) + surge * reach;
  }

  vec3 edgeLight = (lineColor * edgeCoeff) * lineMask;

  // ケンタウルス座 実17星 (purpleモード時のみ点火、主星穏やかに強化、近接独立保持)
  float starCore = 0.0;
  float starHalo = 0.0;

  if (mode == 2) {
    // 主星3つ (71683, 68702, 66657)
    testStar(coord, vec2(-0.091556157, -0.075236271), 0.000000000, 1.35, pxSize, waveDist, surgeWeight, starCore, starHalo); // 71683 (Rigil Kentaurus)
    testStar(coord, vec2(-0.051913852, -0.072122848), 0.039764378, 1.25, pxSize, waveDist, surgeWeight, starCore, starHalo); // 68702 (Hadar)
    testStar(coord, vec2(-0.025397853, -0.025473635), 0.093422995, 1.15, pxSize, waveDist, surgeWeight, starCore, starHalo); // 66657 (epsi Cen)

    // 他14星 (近接 67464/67472 は 1px 級で潰さず独立分離)
    testStar(coord, vec2(-0.042737237,  0.016254244), 0.138610053, 1.00, pxSize, waveDist, surgeWeight, starCore, starHalo); // 68002
    testStar(coord, vec2(-0.046215037,  0.033037133), 0.155749494, 1.00, pxSize, waveDist, surgeWeight, starCore, starHalo); // 68282
    testStar(coord, vec2(-0.036175443,  0.048773542), 0.174415721, 1.00, pxSize, waveDist, surgeWeight, starCore, starHalo); // 67472 (mu Cen)
    testStar(coord, vec2(-0.036051514,  0.054082552), 0.179726177, 1.00, pxSize, waveDist, surgeWeight, starCore, starHalo); // 67464 (nu Cen)
    testStar(coord, vec2(-0.015601214,  0.069484970), 0.205327920, 1.00, pxSize, waveDist, surgeWeight, starCore, starHalo); // 65936
    testStar(coord, vec2(-0.004027620,  0.087687683), 0.226898428, 1.00, pxSize, waveDist, surgeWeight, starCore, starHalo); // 65109
    testStar(coord, vec2(-0.055081084,  0.090000000), 0.220373288, 1.00, pxSize, waveDist, surgeWeight, starCore, starHalo); // 68933 (Menkent)
    testStar(coord, vec2(-0.087012900,  0.050907266), 0.225297936, 1.00, pxSize, waveDist, surgeWeight, starCore, starHalo); // 71352
    testStar(coord, vec2(-0.113217113,  0.051269489), 0.251504653, 1.00, pxSize, waveDist, surgeWeight, starCore, starHalo); // 73334
    testStar(coord, vec2( 0.039264581,  0.004964533), 0.221385386, 1.00, pxSize, waveDist, surgeWeight, starCore, starHalo); // 61932
    testStar(coord, vec2( 0.054195062, -0.003618544), 0.238607130, 1.00, pxSize, waveDist, surgeWeight, starCore, starHalo); // 60823
    testStar(coord, vec2( 0.075998066, -0.006940213), 0.260661709, 1.00, pxSize, waveDist, surgeWeight, starCore, starHalo); // 59196
    testStar(coord, vec2( 0.113217113, -0.030861515), 0.304905196, 1.00, pxSize, waveDist, surgeWeight, starCore, starHalo); // 56480
    testStar(coord, vec2( 0.112086759, -0.090000000), 0.364054483, 1.00, pxSize, waveDist, surgeWeight, starCore, starHalo); // 56561
  }

  // 星の発光色: 全17極小白紫core + 低紫halo
  vec3 whitePurpleCore = vec3(0.97, 0.95, 1.0) * coreBrightness;
  vec3 lowPurpleHalo   = vec3(0.62, 0.25, 0.98) * haloBrightness;
  vec3 starLight = whitePurpleCore * starCore + lowPurpleHalo * starHalo;

  vec3 totalEmission = (edgeLight + starLight) * emission;
  fragColor = vec4(min(surface + totalEmission, vec3(0.98)), 1.0);
}
`;

/**
 * E24 専用 WebGL Surface の生成
 * @param {HTMLElement} host
 * @returns {{canvas: HTMLCanvasElement, draw: function, dispose: function}}
 */
export function createSurface(host) {
  if (!host) {
    throw new Error('createSurface: host element is required');
  }

  const canvas = document.createElement('canvas');
  canvas.className = 'e24-surface-canvas';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
  host.appendChild(canvas);

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'low-power'
  });

  if (!gl) {
    canvas.remove();
    throw new Error('createSurface: WebGL2 context is unavailable');
  }

  function compileShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Shader compile failed: ${log}`);
    }
    return shader;
  }

  let vs = null;
  let fs = null;
  let program = null;

  try {
    vs = compileShader(gl.VERTEX_SHADER, vertShaderSource);
    fs = compileShader(gl.FRAGMENT_SHADER, fragShaderSource);
    program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      throw new Error(`Program link failed: ${log}`);
    }
  } catch (err) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (program) gl.deleteProgram(program);
    canvas.remove();
    throw err;
  }

  gl.useProgram(program);

  // VAO & Buffers
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffers = [];

  const attribData = [
    ['position', 3, mesh.positions],
    ['normal', 3, mesh.normals],
    ['uv', 2, mesh.uvs],
    ['bary', 3, mesh.barycentric],
    ['edgeMask', 3, edgeMasks],
    ['edgeAltitude', 3, edgeAltitudes]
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

  const uniformNames = [
    'mvp',
    'eye',
    'mode',
    'lineColor',
    'emission',
    'waveDist',
    'surgeWeight',
    'coreBrightness',
    'haloBrightness',
    'timelineMs'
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
      framing = { scale: 2.15, center: [0.5, 0.51] },
      timeMs = 0,
      mode = 'purple'
    } = {}) {
      if (disposed) return;

      const rect = host.getBoundingClientRect();
      const dpr = Math.min(1.5, window.devicePixelRatio || 1.0);
      const w = Math.max(1, Math.round((rect.width || 400) * dpr));
      const h = Math.max(1, Math.round((rect.height || 400) * dpr));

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

      // MVP行列
      const mvp = framedMatrix(framing);
      gl.uniformMatrix4fv(locations.mvp, false, new Float32Array(mvp));

      // タイムライン数値パラメータ評価
      const frameParams = evaluateFrame(timeMs, mode);
      const modeInt = frameParams.mode === 'none' ? 0 : frameParams.mode === 'blue' ? 1 : 2;

      gl.uniform1i(locations.mode, modeInt);
      gl.uniform3fv(locations.lineColor, new Float32Array(frameParams.lineColor));
      gl.uniform1f(locations.emission, frameParams.emission);
      gl.uniform1f(locations.waveDist, frameParams.waveDist);
      gl.uniform1f(locations.surgeWeight, frameParams.surgeWeight);
      gl.uniform1f(locations.coreBrightness, frameParams.coreBrightness);
      gl.uniform1f(locations.haloBrightness, frameParams.haloBrightness);
      gl.uniform1f(locations.timelineMs, frameParams.timeMs);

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
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);

      gl.getExtension('WEBGL_lose_context')?.loseContext();
      host.dataset.gpuResources = '0';
      canvas.remove();
    }
  };
}


