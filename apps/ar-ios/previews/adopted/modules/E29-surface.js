// dist/modules/E29-surface.js
// Dedicated 3D WebGL2 surface renderer for E29 (Three-layer Constellation Camouflage)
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
uniform float uLayerA;      // Layer A opacity: 1.0 -> 0.0 (bundled polylines)
uniform float uLayerB;      // Layer B opacity: 1.0 -> 0.0 (branching traces)
uniform float uStarGlow;    // Base constellation emission factor
uniform float uTimeMs;      // Time for subtle interference animation
uniform float uSeed;

out vec4 color;

${BLACK_BISMUTH_GLSL_SNIPPET}

// Helper: distance from point to segment
float distToSeg(vec2 pt, vec2 a, vec2 b) {
  vec2 d = b - a;
  float t = clamp(dot(pt - a, d) / max(dot(d, d), 1e-12), 0.0, 1.0);
  return length(pt - a - t * d);
}

// Fixed perspective coordinate mapping: identical to black-bismuth-resonance.js
vec2 toSurfaceCoord(vec3 pos) {
  vec3 relative = pos - vec3(0.0, 0.0, -0.25);
  float dQ = dot(relative, vec3(0.0, -0.707106781, 0.707106781));
  return vec2(relative.x, dot(relative, vec3(0.0, 0.707106781, 0.707106781))) * 1.1 / (1.1 - dQ);
}

// 17 Stars from centaurus.json (exact coordinates)
const vec2 STARS[17] = vec2[17](
  vec2( 0.113217113, -0.030861515), // 0:  56480 (* A Cen)
  vec2( 0.112086759, -0.090000000), // 1:  56561 (* lam Cen)
  vec2( 0.075998066, -0.006940213), // 2:  59196 (* del Cen)
  vec2( 0.054195062, -0.003618544), // 3:  60823 (* sig Cen)
  vec2( 0.039264581,  0.004964533), // 4:  61932 (* gam Cen)
  vec2(-0.004027620,  0.087687683), // 5:  65109 (* iot Cen)
  vec2(-0.015601214,  0.069484970), // 6:  65936 (* d Cen)
  vec2(-0.025397853, -0.025473635), // 7:  66657 (* eps Cen)
  vec2(-0.036051514,  0.054082552), // 8:  67464 (* nu. Cen)
  vec2(-0.036175443,  0.048773542), // 9:  67472 (* mu. Cen)
  vec2(-0.042737237,  0.016254244), // 10: 68002 (* zet Cen)
  vec2(-0.046215037,  0.033037133), // 11: 68282 (* ups01 Cen)
  vec2(-0.051913852, -0.072122848), // 12: 68702 (* bet Cen / HADAR)
  vec2(-0.055081084,  0.090000000), // 13: 68933 (* tet Cen / MENKENT)
  vec2(-0.087012900,  0.050907266), // 14: 71352 (* eta Cen)
  vec2(-0.091556157, -0.075236271), // 15: 71683 (* alf Cen A / RIGIL)
  vec2(-0.113217113,  0.051269489)  // 16: 73334 (* kap Cen)
);

// 16 Edges from centaurus.json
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

// Production preview fixture: Layer A (bundled polyline interference bands)
// Carefully woven across the 17 stars on the same surface coordinates.
const vec2 LAYER_A_SEGS[32] = vec2[32](
  // Band 1: Upper traverse
  vec2(-0.115,  0.082), vec2(-0.065,  0.074),
  vec2(-0.065,  0.074), vec2(-0.015,  0.078),
  vec2(-0.015,  0.078), vec2( 0.040,  0.085),
  vec2( 0.040,  0.085), vec2( 0.105,  0.072),

  // Band 2: Mid-upper diagonal
  vec2(-0.120,  0.015), vec2(-0.070,  0.030),
  vec2(-0.070,  0.030), vec2(-0.020,  0.042),
  vec2(-0.020,  0.042), vec2( 0.035,  0.045),
  vec2( 0.035,  0.045), vec2( 0.095,  0.022),

  // Band 3: Mid-lower traverse
  vec2(-0.105, -0.030), vec2(-0.055, -0.005),
  vec2(-0.055, -0.005), vec2( 0.005,  0.010),
  vec2( 0.005,  0.010), vec2( 0.055, -0.010),
  vec2( 0.055, -0.010), vec2( 0.110, -0.040),

  // Band 4: Lower boundary traverse
  vec2(-0.085, -0.082), vec2(-0.038, -0.058),
  vec2(-0.038, -0.058), vec2( 0.015, -0.048),
  vec2( 0.015, -0.048), vec2( 0.068, -0.062),
  vec2( 0.068, -0.062), vec2( 0.112, -0.078)
);

// Production preview fixture: Layer B (branching interference traces)
// Radial and dendritic branches connecting intermediate regions.
const vec2 LAYER_B_SEGS[28] = vec2[28](
  // Branch 1: Left dendritic
  vec2(-0.036,  0.050), vec2(-0.065,  0.030),
  vec2(-0.065,  0.030), vec2(-0.095,  0.010),
  vec2(-0.095,  0.010), vec2(-0.110, -0.020),

  // Branch 2: Sub-branch downward
  vec2(-0.065,  0.030), vec2(-0.070, -0.015),
  vec2(-0.070, -0.015), vec2(-0.055, -0.045),

  // Branch 3: Lower-central diagonal
  vec2(-0.025, -0.025), vec2( 0.000, -0.050),
  vec2( 0.000, -0.050), vec2( 0.035, -0.070),
  vec2( 0.035, -0.070), vec2( 0.070, -0.085),

  // Branch 4: Internal loop trace
  vec2( 0.000, -0.050), vec2( 0.022, -0.022),
  vec2( 0.022, -0.022), vec2( 0.050, -0.035),

  // Branch 5: Center-upward branch
  vec2( 0.039,  0.005), vec2( 0.020,  0.035),
  vec2( 0.020,  0.035), vec2( 0.005,  0.065),

  // Branch 6: Upper-right antenna branch
  vec2( 0.020,  0.035), vec2( 0.058,  0.055),
  vec2( 0.058,  0.055), vec2( 0.088,  0.045)
);

void main() {
  // Underlying Black Bismuth physical oxide film base
  vec3 surface = evalBlackBismuth(p, n, eye, vb, ve, va, vec3(0.0), 0.0, vec3(0.0));

  vec2 coord = toSurfaceCoord(p);
  float feather = max(length(fwidth(coord)) * 0.6, 0.00009);

  // 1. Constellation star points (17 stars)
  float pointMask = 0.0;
  for (int i = 0; i < 17; i++) {
    float r = (i == 12 || i == 15) ? 0.0016 : 0.00105;
    pointMask = max(pointMask, 1.0 - smoothstep(r * 0.7, r + feather, length(coord - STARS[i])));
  }

  // 2. Constellation lines (16 edges)
  float starLineDist = 1e6;
  for (int i = 0; i < 16; i++) {
    float d = distToSeg(coord, STARS[EDGES[i].x], STARS[EDGES[i].y]);
    starLineDist = min(starLineDist, d);
  }
  float starLineMask = 1.0 - smoothstep(0.00035, 0.00035 + feather, starLineDist);

  // 3. Layer A (bundled polyline interference lines)
  float distA = 1e6;
  for (int i = 0; i < 16; i++) {
    float d = distToSeg(coord, LAYER_A_SEGS[i * 2], LAYER_A_SEGS[i * 2 + 1]);
    distA = min(distA, d);
  }
  float maskA = (1.0 - smoothstep(0.00032, 0.00032 + feather, distA)) * uLayerA;

  // 4. Layer B (branching interference traces)
  float distB = 1e6;
  for (int i = 0; i < 14; i++) {
    float d = distToSeg(coord, LAYER_B_SEGS[i * 2], LAYER_B_SEGS[i * 2 + 1]);
    distB = min(distB, d);
  }
  float maskB = (1.0 - smoothstep(0.00032, 0.00032 + feather, distB)) * uLayerB;

  // Colors: strictly matching physical thin-film palette (cyan / violet / magenta)
  // Layer A: cool cyan-blue interference
  vec3 colA = vec3(0.0, 0.72, 0.88);
  // Layer B: violet-magenta interference
  vec3 colB = vec3(0.0, 0.72, 0.88);
  // Constellation: lucid celestial cyan with violet core
  vec3 colStar = vec3(0.0, 0.72, 0.88);

  // Star structure: always present, but camouflaged when Layer A and Layer B are active.
  float starIntensity = max(starLineMask * 0.85, pointMask * 1.25) * uStarGlow;
  vec3 emission = colStar * starIntensity;

  // Layer A and B additive surface interference
  emission += colA * (maskA * 0.82);
  emission += colB * (maskB * 0.82);

  // Surface composite
  vec3 finalColor = min(surface + emission, vec3(0.97));
  color = vec4(finalColor, 1.0);
}
`;

const instances = new WeakMap();

export function createE29Surface(host) {
  if (instances.has(host)) return instances.get(host);

  const canvas = document.createElement('canvas');
  canvas.className = 'e07-surface-canvas';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:block;';
  host.appendChild(canvas);

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'low-power'
  });

  if (!gl) {
    throw new Error('E29 real mesh surface requires WebGL2 support');
  }

  function compileShader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error('E29 shader compilation failed: ' + err);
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
    throw new Error('E29 program link failed: ' + err);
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

  const uniformNames = ['mvp', 'eye', 'uLayerA', 'uLayerB', 'uStarGlow', 'uTimeMs', 'uSeed'];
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
    draw({ layerA = 1.0, layerB = 1.0, starGlow = 0.9, timeMs = 0, seed = 1, framing = {} } = {}) {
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

      gl.uniformMatrix4fv(uniforms.mvp, false, new Float32Array((()=>{const aspect=w/h;const m=framedMatrix({scale:2.15*Math.min(1,(4/3)/aspect),...framing});for(let col=0;col<4;col++)m[col*4+1]*=aspect/(4/3);return m;})()));
      gl.uniform3fv(uniforms.eye, new Float32Array(sourceCamera.eye));
      gl.uniform1f(uniforms.uLayerA, layerA);
      gl.uniform1f(uniforms.uLayerB, layerB);
      gl.uniform1f(uniforms.uStarGlow, starGlow);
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

export function disposeE29Surface(host) {
  const inst = instances.get(host);
  if (inst) inst.dispose();
}

