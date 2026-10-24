// dist/modules/E25-surface.js
// Dedicated 3D WebGL2 surface renderer for E25 (SIGNAL LOCKED / 100% Reverse Trace)
// Reuses the official 3352-triangle Black Bismuth mesh and evalBlackBismuth GLSL.
// Reuses the exact 17-star, 16-edge Centaurus projection coordinates from centaurus.json.
// Projection coordinates are strictly aligned on the fixed perspective surface.
// No autonomous RAF/timer. Controlled solely by external timeMs. Complete dispose cleanup.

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

// 17 Stars from centaurus.json (exact coordinates on Draft06 projection plane)
export const STARS_UV = [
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
  [15, 12],
  [12,  7],
  [7,  10],
  [10, 11],
  [11,  9],
  [9,   8],
  [8,   6],
  [6,   5],
  [8,  13],
  [9,  14],
  [14, 16],
  [10,  4],
  [4,   3],
  [3,   2],
  [2,   0],
  [0,   1]
];

export const stars3D = STARS_UV.map(([x, y]) => [x, y / Math.SQRT2, -0.25 + y / Math.SQRT2]);

export function projectStars(framing = {}) {
  const m = framedMatrix(framing);
  return Object.fromEntries(
    STARS_UV.map(([x, y], idx) => {
      const z = -0.25 + y / Math.SQRT2;
      const y3d = y / Math.SQRT2;
      const w = m[3] * x + m[7] * y3d + m[11] * z + m[15];
      return [
        idx,
        {
          x: 0.5 + 0.5 * (m[0] * x + m[4] * y3d + m[8] * z + m[12]) / w,
          y: 0.5 - 0.5 * (m[1] * x + m[5] * y3d + m[9] * z + m[13]) / w
        }
      ];
    })
  );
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
uniform vec3 uFilterColor;  // Filter tint (PURPLE, BLUE, RED, NONE)
uniform float uProgress;    // 0.65 -> 1.0 (reverse trace completion)
uniform float uIsLocked;    // 1.0 when SIGNAL LOCKED is confirmed
uniform float uPulse;       // Wave/scan pulse strength
uniform float uTimeMs;      // Monotonic time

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

const vec2 STARS[17] = vec2[17](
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

const ivec2 EDGES[16] = ivec2[16](
  ivec2(15, 12),
  ivec2(12,  7),
  ivec2( 7, 10),
  ivec2(10, 11),
  ivec2(11,  9),
  ivec2( 9,  8),
  ivec2( 8,  6),
  ivec2( 6,  5),
  ivec2( 8, 13),
  ivec2( 9, 14),
  ivec2(14, 16),
  ivec2(10,  4),
  ivec2( 4,  3),
  ivec2( 3,  2),
  ivec2( 2,  0),
  ivec2( 0,  1)
);

void main() {
  vec3 surface = evalBlackBismuth(p, n, eye, vb, ve, va, vec3(0.0), 0.0, vec3(0.0));
  vec2 coord = toSurfaceCoord(p);
  float feather = max(length(fwidth(coord)) * 0.6, 0.00009);

  // 17 star nodes
  float pointMask = 0.0;
  for (int i = 0; i < 17; i++) {
    // Primary stars (Rigil #15, Hadar #12) slightly larger
    float r = (i == 12 || i == 15) ? 0.0016 : 0.0011;
    pointMask = max(pointMask, 1.0 - smoothstep(r * 0.75, r + feather, length(coord - STARS[i])));
  }

  // 16 constellation edges
  float starLineDist = 1e6;
  for (int i = 0; i < 16; i++) {
    float d = distToSeg(coord, STARS[EDGES[i].x], STARS[EDGES[i].y]);
    starLineDist = min(starLineDist, d);
  }
  float starLineWidth = mix(0.00030, 0.00042, uIsLocked);
  float starLineMask = 1.0 - smoothstep(starLineWidth, starLineWidth + feather, starLineDist);

  // Intensity increases from 65% up to 100% lock
  float baseIntensity = mix(0.55, 1.0, clamp((uProgress - 0.65) / 0.35, 0.0, 1.0));
  float lockedBoost = uIsLocked * 0.35;
  float totalStarEmission = max(starLineMask * 0.85, pointMask * 1.35) * (baseIntensity + lockedBoost);

  // Dynamic sweep / pulse wavefront across the surface
  float sweepWave = exp(-pow((p.x + 0.45 * p.y - sin(uTimeMs * 0.0015) * 0.25) / 0.035, 2.0)) * uPulse;

  // Emission color blended with active filter tone
  vec3 emission = uFilterColor * totalStarEmission * (1.0 + 0.45 * sweepWave);

  // When locked, add a crisp resonant rim
  if (uIsLocked > 0.5) {
    emission += vec3(0.78, 0.52, 1.0) * (pointMask * 0.45 + starLineMask * 0.25);
  }

  vec3 finalColor = min(surface + emission, vec3(0.97));
  color = vec4(finalColor, 1.0);
}
`;

const instances = new WeakMap();

export function createE25Surface(host) {
  if (instances.has(host)) return instances.get(host);

  const canvas = document.createElement('canvas');
  canvas.className = 'e25-surface-canvas';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:block;';
  host.appendChild(canvas);

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'low-power'
  });

  if (!gl) {
    throw new Error('E25 real mesh surface requires WebGL2 support');
  }

  function compileShader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error('E25 shader compilation failed: ' + err);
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
    throw new Error('E25 program link failed: ' + err);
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

  const uniformNames = ['mvp', 'eye', 'uFilterColor', 'uProgress', 'uIsLocked', 'uPulse', 'uTimeMs'];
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
    draw({
      filterColor = [0.68, 0.32, 0.98],
      progress = 0.65,
      isLocked = false,
      pulse = 0.0,
      timeMs = 0,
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

      gl.viewport(0, 0, w, h);
      gl.useProgram(program);
      gl.bindVertexArray(vao);

      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      gl.uniformMatrix4fv(
        uniforms.mvp,
        false,
        new Float32Array((() => {
          const aspect = w / h;
          const m = framedMatrix({ scale: 2.15 * Math.min(1, (4 / 3) / aspect), ...framing });
          for (let col = 0; col < 4; col++) m[col * 4 + 1] *= aspect / (4 / 3);
          return m;
        })())
      );
      gl.uniform3fv(uniforms.eye, new Float32Array(sourceCamera.eye));
      gl.uniform3fv(uniforms.uFilterColor, new Float32Array(filterColor));
      gl.uniform1f(uniforms.uProgress, progress);
      gl.uniform1f(uniforms.uIsLocked, isLocked ? 1.0 : 0.0);
      gl.uniform1f(uniforms.uPulse, pulse);
      gl.uniform1f(uniforms.uTimeMs, timeMs);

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

export function disposeE25Surface(host) {
  const inst = instances.get(host);
  if (inst) inst.dispose();
}
