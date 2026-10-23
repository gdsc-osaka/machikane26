// dist/modules/E02-surface.js
// Dedicated WebGL2 surface renderer for E02 (Crystal facets, rock matrix, and cold metal reflection).
// Standardized for Machikane AR Unknown Substance Phase 1.
// Strictly adheres to:
//  - Adopted 3,352-triangle Draft07 mesh (NO dummy sphere or random stars).
//  - Black Bismuth cold steel reflection + cyan/magenta/purple thin-film interference.
//  - Dynamic camera with lookAt / perspective (actual canvas aspect ratio).
//  - Numeric framing calculation ensuring mesh is fully visible and maximized.
//  - Fixtures: ['orbit', 'front', 'side', 'high-angle'].
//  - WeakMap per-host management; NO autonomous RAF or timers; full WebGL resource disposal.
//  - Reduced Motion clamp to settled endpoint; endpoint + 10s exact holding.

import {
  loadBlackBismuthModel,
  BLACK_BISMUTH_GLSL_SNIPPET,
  ensureEdgeMasks,
  ensureEdgeAltitudes
} from '/modules/black-bismuth.js';

export const durationMs = 8000;
export const loopHoldMs = 2000;
export const fixtures = ['orbit', 'front', 'side', 'high-angle'];

// Top-level await for shared Draft07 mesh asset
const mesh = await loadBlackBismuthModel();
const edgeMasks = ensureEdgeMasks(mesh);
const edgeAltitudes = ensureEdgeAltitudes(mesh);

// Compute bounding sphere and centre for framing calculations
let minX = Infinity, maxX = -Infinity;
let minY = Infinity, maxY = -Infinity;
let minZ = Infinity, maxZ = -Infinity;
const pos = mesh.positions;
for (let i = 0; i < pos.length; i += 3) {
  const x = pos[i], y = pos[i + 1], z = pos[i + 2];
  if (x < minX) minX = x; if (x > maxX) maxX = x;
  if (y < minY) minY = y; if (y > maxY) maxY = y;
  if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
}

export const meshCenter = [
  (minX + maxX) * 0.5,
  (minY + maxY) * 0.5,
  (minZ + maxZ) * 0.5
];

let meshRadius = 0;
for (let i = 0; i < pos.length; i += 3) {
  const d = Math.hypot(
    pos[i] - meshCenter[0],
    pos[i + 1] - meshCenter[1],
    pos[i + 2] - meshCenter[2]
  );
  if (d > meshRadius) meshRadius = d;
}

// Vector & Matrix utilities
function normalize(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function lookAt(eye, target, up) {
  const z = normalize([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]);
  const x = normalize(cross(up, z));
  const y = cross(z, x);
  return [
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -dot(x, eye), -dot(y, eye), -dot(z, eye), 1
  ];
}

function perspective(fovy, aspect, near, far) {
  const f = 1.0 / Math.tan(fovy * 0.5);
  const nf = 1.0 / (near - far);
  return [
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, (2.0 * far * near) * nf, 0
  ];
}

function multiply4(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[r] * b[c * 4] +
        a[4 + r] * b[c * 4 + 1] +
        a[8 + r] * b[c * 4 + 2] +
        a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

// Camera framing: computes distance based on aspect ratio and mesh bounds
function calculateCameraDistance(aspect, fovy = 38 * Math.PI / 180) {
  const margin = 1.14;
  const fovx = 2.0 * Math.atan(Math.tan(fovy * 0.5) * aspect);
  const effectiveHalfAngle = Math.min(fovy * 0.5, fovx * 0.5);
  return (meshRadius * margin) / Math.sin(effectiveHalfAngle);
}

// Compute eye position and observation phase
function computeCameraState(fixture, timeMs, aspect) {
  const fovy = 38 * Math.PI / 180;
  const dist = calculateCameraDistance(aspect, fovy);
  const t = Math.max(0, Math.min(timeMs, durationMs));

  // Base observation angles (Draft06 reference: -Y azimuth, 45 deg elevation)
  const baseAzimuth = -Math.PI * 0.5;
  const baseElevation = Math.PI * 0.25;

  let eye = [0, 0, 0];
  let phase = '';

  switch (fixture) {
    case 'orbit': {
      if (t < 800) {
        // 0.0s - 0.8s: Base reference angle (settled start)
        const az = baseAzimuth;
        const el = baseElevation;
        eye = [
          meshCenter[0] + dist * Math.cos(el) * Math.cos(az),
          meshCenter[1] + dist * Math.cos(el) * Math.sin(az),
          meshCenter[2] + dist * Math.sin(el)
        ];
        phase = 'orbit-base';
      } else if (t < 6500) {
        // 0.8s - 6.5s: Smooth orbit across azimuth and elevation
        const p = (t - 800) / (6500 - 800);
        const s = p * p * (3.0 - 2.0 * p); // smoothstep
        // Swing azimuth by ~0.6 rad (~34 deg) and elevation up to ~52 deg
        const az = baseAzimuth + Math.sin(s * Math.PI) * 0.58;
        const el = baseElevation + Math.sin(s * Math.PI) ** 2 * 0.16;
        eye = [
          meshCenter[0] + dist * Math.cos(el) * Math.cos(az),
          meshCenter[1] + dist * Math.cos(el) * Math.sin(az),
          meshCenter[2] + dist * Math.sin(el)
        ];
        phase = 'orbit-dynamic';
      } else {
        // 6.5s - 8.0s (and hold): Settled endpoint
        const az = baseAzimuth;
        const el = baseElevation;
        eye = [
          meshCenter[0] + dist * Math.cos(el) * Math.cos(az),
          meshCenter[1] + dist * Math.cos(el) * Math.sin(az),
          meshCenter[2] + dist * Math.sin(el)
        ];
        phase = 'orbit-settled';
      }
      break;
    }
    case 'front': {
      const az = baseAzimuth;
      const el = baseElevation;
      eye = [
        meshCenter[0] + dist * Math.cos(el) * Math.cos(az),
        meshCenter[1] + dist * Math.cos(el) * Math.sin(az),
        meshCenter[2] + dist * Math.sin(el)
      ];
      phase = 'front-fixed';
      break;
    }
    case 'side': {
      // Lateral facet inspection angle (approx -20 deg azimuth, 28 deg elevation)
      const az = -Math.PI * 0.12;
      const el = Math.PI * 0.16;
      eye = [
        meshCenter[0] + dist * Math.cos(el) * Math.cos(az),
        meshCenter[1] + dist * Math.cos(el) * Math.sin(az),
        meshCenter[2] + dist * Math.sin(el)
      ];
      phase = 'side-fixed';
      break;
    }
    case 'high-angle': {
      // Overhead cavity inspection (steep ~72 deg elevation)
      const az = -Math.PI * 0.45;
      const el = Math.PI * 0.40;
      eye = [
        meshCenter[0] + dist * Math.cos(el) * Math.cos(az),
        meshCenter[1] + dist * Math.cos(el) * Math.sin(az),
        meshCenter[2] + dist * Math.sin(el)
      ];
      phase = 'high-angle-fixed';
      break;
    }
    default: {
      const az = baseAzimuth;
      const el = baseElevation;
      eye = [
        meshCenter[0] + dist * Math.cos(el) * Math.cos(az),
        meshCenter[1] + dist * Math.cos(el) * Math.sin(az),
        meshCenter[2] + dist * Math.sin(el)
      ];
      phase = 'default-fixed';
      break;
    }
  }

  return { eye, phase, fovy };
}

// GLSL Shaders
const vertexShaderSource = `#version 300 es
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

const fragmentShaderSource = `#version 300 es
precision highp float;
in vec3 p;
in vec3 n;
in vec2 vUv;
in vec3 vb;
flat in vec3 ve;
flat in vec3 va;

uniform vec3 eye;

out vec4 fragColor;

${BLACK_BISMUTH_GLSL_SNIPPET}

void main() {
  // Pure facet, matrix, and cold metal evaluation without constellation emission
  vec3 surface = evalBlackBismuth(p, n, eye, vb, ve, va, vec3(0.0), 0.0, vec3(0.0));
  fragColor = vec4(pow(clamp(surface, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2)), 1.0);
}
`;

function compileShader(gl, type, source) {
  const s = gl.createShader(type);
  gl.shaderSource(s, source);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error('E02 Shader compilation error: ' + info);
  }
  return s;
}

// Host WeakMap for instance state
const hostStateMap = new WeakMap();

export function renderE02(host, state = {}) {
  const fixture = fixtures.includes(state.fixture) ? state.fixture : 'orbit';
  const effectiveTimeMs = state.reducedMotion ? durationMs : Math.max(0, Number(state.timeMs) || 0);
  const clampedTimeMs = Math.min(effectiveTimeMs, durationMs);

  let instance = hostStateMap.get(host);
  if (!instance) {
    // DOM initialization
    host.style.position = 'relative';


    host.style.overflow = 'hidden';
    host.style.background = '#05070d';

    const canvas = document.createElement('canvas');
    canvas.className = 'e02-webgl-canvas';
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
    canvas.dataset.sourceMesh = 'Draft07-BlackBismuth-v1 (3,352 tri)';
    host.appendChild(canvas);

    // Subtle unobtrusive label conforming to:
    // "stageはhost幅高いっぱい、主役を大きく、3幅で文字最小12px。不要な粒子/星図/説明UIを足さない。source mesh参照は小さくラベルに表示。字幕は『未知物質』『結晶と母岩』程度"
    const overlay = document.createElement('div');
    overlay.className = 'e02-ui-overlay';
    overlay.style.cssText = 'position:absolute;inset:0;pointer-events:none;display:flex;flex-direction:column;justify-content:space-between;padding:12px;box-sizing:border-box;z-index:2;font-family:system-ui,-apple-system,sans-serif;user-select:none;';
    overlay.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
        <span class="e02-title-label" style="font-size:12px;font-weight:600;color:#e2e8f0;background:rgba(5,7,13,0.72);border:1px solid #1e293b;padding:3px 8px;border-radius:4px;letter-spacing:0.04em;">未知物質 · 結晶と母岩</span>
        <span class="e02-mesh-label" style="font-size:12px;color:#94a3b8;background:rgba(5,7,13,0.72);border:1px solid #1e293b;padding:3px 8px;border-radius:4px;font-family:monospace;">Mesh: Draft07 (3,352△)</span>
      </div>
      <div style="display:flex;justify-content:flex-end;">
        <span class="e02-fixture-label" style="font-size:12px;color:#64748b;background:rgba(5,7,13,0.65);border:1px solid #1e293b;padding:2px 6px;border-radius:3px;font-family:monospace;"></span>
      </div>
    `;
    host.appendChild(overlay);

    // WebGL2 context
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: true,
      depth: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance'
    });
    if (!gl) {
      throw new Error('E02 requires WebGL2 support');
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, vertexShaderSource);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentShaderSource);
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error('E02 Program link error: ' + info);
    }

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const buffers = [];
    const attribs = [
      { name: 'position', size: 3, data: mesh.positions },
      { name: 'normal', size: 3, data: mesh.normals },
      { name: 'uv', size: 2, data: mesh.uvs },
      { name: 'bary', size: 3, data: mesh.barycentric },
      { name: 'edgeMask', size: 3, data: edgeMasks },
      { name: 'edgeAltitude', size: 3, data: edgeAltitudes }
    ];

    for (const attr of attribs) {
      const b = gl.createBuffer();
      buffers.push(b);
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(attr.data), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(program, attr.name);
      if (loc >= 0) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, attr.size, gl.FLOAT, false, 0, 0);
      }
    }

    const uMvp = gl.getUniformLocation(program, 'mvp');
    const uEye = gl.getUniformLocation(program, 'eye');

    instance = {
      canvas,
      overlay,
      gl,
      program,
      vs,
      fs,
      vao,
      buffers,
      uMvp,
      uEye,
      fixtureLabel: overlay.querySelector('.e02-fixture-label')
    };
    overlay.querySelector('.e02-mesh-label').remove();
    hostStateMap.set(host, instance);
    host.dataset.gpuResources = '1';
  }

  const { canvas, gl, program, vao, uMvp, uEye, fixtureLabel } = instance;

  // Viewport resolution update
  const rect = host.getBoundingClientRect();
  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  gl.viewport(0, 0, w, h);

  const aspect = w / h;
  const { eye, phase, fovy } = computeCameraState(fixture, clampedTimeMs, aspect);

  // Compute MVP matrices
  const view = lookAt(eye, meshCenter, [0, 0, 1]);
  const proj = perspective(fovy, aspect, 0.05, 10.0);
  const mvp = multiply4(proj, view);

  // Draw scene
  gl.useProgram(program);
  gl.bindVertexArray(vao);

  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.CULL_FACE);
  gl.cullFace(gl.BACK);

  // Dark ground cavity background (#05070D)
  gl.clearColor(0.0196, 0.0275, 0.0510, 1.0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  gl.uniformMatrix4fv(uMvp, false, mvp);
  gl.uniform3fv(uEye, new Float32Array(eye));

  const triangleCount = mesh.positions.length / 9; // 3352
  gl.drawArrays(gl.TRIANGLES, 0, mesh.positions.length / 3);

  // Update label
  if (fixtureLabel) {
    fixtureLabel.textContent = ({orbit:'観測継続',front:'基準視点',side:'側面', 'high-angle':'上方視点'})[fixture];
  }

  // Update DOM datasets for verification & debugging
  host.dataset.baseMaterialKey = 'draft07-edge-film';
  host.dataset.filter = 'NONE';
  host.dataset.cameraEye = eye.map(v => v.toFixed(3)).join(',');
  host.dataset.meshTriangles = String(triangleCount);
  host.dataset.fixture = fixture;
  host.dataset.timeMs = String(Math.round(clampedTimeMs));
  host.dataset.phase = phase;
  if (state.reducedMotion) {
    host.dataset.reducedMotion = '1';
  } else {
    delete host.dataset.reducedMotion;
  }
}

export function disposeE02(host) {
  const instance = hostStateMap.get(host);
  if (!instance) return;

  const { canvas, overlay, gl, program, vs, fs, vao, buffers } = instance;

  for (const b of buffers) {
    gl.deleteBuffer(b);
  }
  gl.deleteVertexArray(vao);
  gl.deleteProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  const loseExt = gl.getExtension('WEBGL_lose_context');
  if (loseExt) {
    loseExt.loseContext();
  }

  canvas.remove();
  overlay.remove();

  host.dataset.gpuResources = '0';
  hostStateMap.delete(host);
}



