// dist/modules/E06-surface.js
// Dedicated E06 surface renderer copying and extending Draft07 black-bismuth and centaurus projection.
// Real adopted 3352-triangle mesh, fixed Draft06 45deg/1.1m pattern projector,
// and configurable 3D observation camera for parallax distortion / realignment preview.
// Production fixture only; NOT a game puzzle answer.

import {
  loadBlackBismuthModel,
  BLACK_BISMUTH_GLSL_SNIPPET,
  ensureEdgeMasks,
  ensureEdgeAltitudes
} from '/modules/black-bismuth.js';

const CENTAURUS_DATA_PATH = '/working/black-bismuth-sequence/data/centaurus.json';

async function fetchJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} HTTP ${res.status}`);
  return res.json();
}

// Top-level await for versioned assets
const [mesh, chartData] = await Promise.all([
  loadBlackBismuthModel(),
  fetchJson(CENTAURUS_DATA_PATH)
]);

export const adoptedMeshInfo = {
  triangles: mesh.positions.length / 9,
  starCount: chartData.stars.length,
  edgeCount: chartData.edges.length,
  fixtureOnly: true
};

// Fixed production projector reference: Draft06 45-degree elevation, 1.1m distance
export const projectorReference = {
  eye: [0, -0.7778174593, 0.5278174593],
  target: [0, 0, -0.25],
  distanceM: 1.1,
  elevationDeg: 45,
  lensMm: 32,
  sensorWidthMm: 36,
  fixtureOnly: true
};

/**
 * Compute observation camera matrices (view, projection, framed MVP)
 * Allows orbiting the actual 3D observation eye around target while the
 * projector pattern on the substance surface remains strictly fixed.
 */
export function computeObserverMatrices({
  azimuthDeg = 0,
  elevationDeg = 45,
  distanceM = 1.1,
  target = [0, 0, -0.25],
  scale = 2.15,
  center = [0.5, 0.51],
  lensMm = 32,
  sensorWidthMm = 36,
  viewportAspect = 4 / 3
} = {}) {
  const azRad = (azimuthDeg * Math.PI) / 180;
  const elRad = (elevationDeg * Math.PI) / 180;
  const cosEl = Math.cos(elRad);
  const sinEl = Math.sin(elRad);
  const sinAz = Math.sin(azRad);
  const cosAz = Math.cos(azRad);

  // Eye position in world space
  const eye = [
    target[0] + distanceM * cosEl * sinAz,
    target[1] - distanceM * cosEl * cosAz,
    target[2] + distanceM * sinEl
  ];

  // Forward vector: normalize(eye - target)
  let fx = eye[0] - target[0];
  let fy = eye[1] - target[1];
  let fz = eye[2] - target[2];
  const flen = Math.hypot(fx, fy, fz) || 1;
  fx /= flen; fy /= flen; fz /= flen;

  // Up vector in world space: [0, 0, 1] (or [0, 1, 0] if nearly vertical)
  let upX = 0, upY = 0, upZ = 1;
  if (Math.abs(fz) > 0.999) {
    upX = 0; upY = 1; upZ = 0;
  }

  // Right vector: normalize(cross(up, forward))
  let rx = upY * fz - upZ * fy;
  let ry = upZ * fx - upX * fz;
  let rz = upX * fy - upY * fx;
  const rlen = Math.hypot(rx, ry, rz) || 1;
  rx /= rlen; ry /= rlen; rz /= rlen;

  // Camera up: cross(forward, right)
  const ux = fy * rz - fz * ry;
  const uy = fz * rx - fx * rz;
  const uz = fx * ry - fy * rx;

  // Column-major view matrix
  const view = [
    rx, ux, fx, 0,
    ry, uy, fy, 0,
    rz, uz, fz, 0,
    -(rx * eye[0] + ry * eye[1] + rz * eye[2]),
    -(ux * eye[0] + uy * eye[1] + uz * eye[2]),
    -(fx * eye[0] + fy * eye[1] + fz * eye[2]),
    1
  ];

  // Column-major projection matrix matching 32mm / 36mm sensor (fovFactor = 64/36)
  const near = 0.01, far = 10;
  const fovFactor = (lensMm * 2) / sensorWidthMm;
  const aspect = viewportAspect;
  const projection = [
    fovFactor, 0, 0, 0,
    0, fovFactor * aspect, 0, 0,
    0, 0, -(far + near) / (far - near), -1,
    0, 0, -(2 * far * near) / (far - near), 0
  ];

  // Multiply projection * view
  const calibrated = new Array(16).fill(0);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      for (let k = 0; k < 4; k++) {
        calibrated[col * 4 + row] += projection[k * 4 + row] * view[col * 4 + k];
      }
    }
  }

  // Apply viewport framing scale and center offset
  const mvp = [...calibrated];
  for (let col = 0; col < 4; col++) {
    mvp[col * 4] = calibrated[col * 4] * scale + (center[0] * 2 - 1) * calibrated[col * 4 + 3];
    mvp[col * 4 + 1] = calibrated[col * 4 + 1] * scale + (1 - center[1] * 2) * calibrated[col * 4 + 3];
  }

  return { eye, view, projection, mvp };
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
uniform float sweep;
uniform float pulseDistance;
uniform float pulseStrength;

out vec4 color;

${BLACK_BISMUTH_GLSL_SNIPPET}

// Strictly fixed Draft06 projector pattern: 45 deg elevation, 1.1m distance, target at (0, 0, -0.25)
// Real 3D parallax on non-planar bismuth facets distorts the constellation off-angle.
// 17 stars across 3 brightness tiers with restrained low-scatter halo in SAME Filter purple chromaticity.
// No white mix, no constellation name, no full star Bloom.
vec3 patternAt(vec3 position) {
  vec3 relative = position - vec3(0.0, 0.0, -0.25);
  float q = dot(relative, vec3(0.0, -0.707106781, 0.707106781));
  vec2 coord = vec2(relative.x, dot(relative, vec3(0.0, 0.707106781, 0.707106781))) * 1.1 / (1.1 - q);
  float nearest = 1e6, arrival = 0.0;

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

  // Star distance queries partitioned into 3 astronomical magnitude tiers
  // Tier 1: 1st magnitude (Alpha Cen A, Beta Cen)
  float dTier1 = 1e6;
  dTier1 = min(dTier1, length(coord - vec2(-0.091556157, -0.075236271)));
  dTier1 = min(dTier1, length(coord - vec2(-0.051913852, -0.072122848)));

  // Tier 2: 2nd magnitude (tet, gam, eps, eta, del, zet, iot)
  float dTier2 = 1e6;
  dTier2 = min(dTier2, length(coord - vec2(-0.055081084,  0.090000000)));
  dTier2 = min(dTier2, length(coord - vec2( 0.039264581,  0.004964533)));
  dTier2 = min(dTier2, length(coord - vec2(-0.025397853, -0.025473635)));
  dTier2 = min(dTier2, length(coord - vec2(-0.087012900,  0.050907266)));
  dTier2 = min(dTier2, length(coord - vec2( 0.075998066, -0.006940213)));
  dTier2 = min(dTier2, length(coord - vec2(-0.042737237,  0.016254244)));
  dTier2 = min(dTier2, length(coord - vec2(-0.004027620,  0.087687683)));

  // Tier 3: 3rd-4th magnitude (lam, kap, nu, mu, ups01, d, sig, A)
  float dTier3 = 1e6;
  dTier3 = min(dTier3, length(coord - vec2( 0.112086759, -0.090000000)));
  dTier3 = min(dTier3, length(coord - vec2(-0.113217113,  0.051269489)));
  dTier3 = min(dTier3, length(coord - vec2(-0.036051514,  0.054082552)));
  dTier3 = min(dTier3, length(coord - vec2(-0.036175443,  0.048773542)));
  dTier3 = min(dTier3, length(coord - vec2(-0.046215037,  0.033037133)));
  dTier3 = min(dTier3, length(coord - vec2(-0.015601214,  0.069484970)));
  dTier3 = min(dTier3, length(coord - vec2( 0.054195062, -0.003618544)));
  dTier3 = min(dTier3, length(coord - vec2( 0.113217113, -0.030861515)));

  float px = max(length(fwidth(coord)), 0.00010);

  // Core antialiasing and sizing across tiers for 390 width readability
  float edge = max(px * 0.38, 0.00012);
  float r1 = max(0.00125, px * 1.10);
  float r2 = max(0.00095, px * 0.85);
  float r3 = max(0.00070, px * 0.65);

  float core1 = 1.0 - smoothstep(r1 - edge, r1 + edge, dTier1);
  float core2 = 1.0 - smoothstep(r2 - edge, r2 + edge, dTier2);
  float core3 = 1.0 - smoothstep(r3 - edge, r3 + edge, dTier3);

  // Restrained low scatter halos (tight falloff, SAME Filter purple chromaticity, no white mix, no full star Bloom)
  float halo1 = exp(-pow(dTier1 / max(0.0021, px * 1.8), 2.0));
  float halo2 = exp(-pow(dTier2 / max(0.0016, px * 1.4), 2.0));
  float halo3 = exp(-pow(dTier3 / max(0.0012, px * 1.1), 2.0));

  float starEmission = max(core1 * 1.45 + halo1 * 0.19,
                       max(core2 * 1.15 + halo2 * 0.13,
                           core3 * 0.90 + halo3 * 0.09));

  // Fine constellation lines with antialiased core and restrained low scatter halo
  float lineFeather = max(px * 0.6, 0.00009);
  float lineCore = 1.0 - smoothstep(0.00034, 0.00034 + lineFeather, nearest);
  float lineHalo = 0.20 * (1.0 - smoothstep(0.00034, 0.00110 + lineFeather * 1.5, nearest));
  float lineEmission = (lineCore + lineHalo) * 0.85;

  return vec3(lineEmission, starEmission, arrival);
}

void main() {
  vec3 surface = evalBlackBismuth(p, n, eye, vb, ve, va, vec3(0.0), 0.0, vec3(0.0));
  vec3 info = patternAt(p);
  float front = exp(-pow((p.x + 0.45 * p.y - sweep) / 0.022, 2.0));
  float surge = pulseStrength > 0.0 ? exp(-pow((info.z - pulseDistance) / 0.014, 2.0)) * pulseStrength : 0.0;

  // Facet normal, view vector, and fixed projector incidence direction
  vec3 N = normalize(n);
  vec3 V = normalize(eye - p);
  vec3 Lproj = normalize(vec3(0.0, -0.7778174593, 0.5278174593) - p);

  // Directional return from the fixed-projector surface coating. At the projector
  // eye every facet returns the same graph; away from it the angular mismatch
  // has a different normal/tangent decomposition on each real mesh facet.
  // No coordinates, time, random mask, or graph edge identity enters this lobe.
  vec3 mismatch = V - Lproj;
  float normalMismatch = abs(dot(N, mismatch));
  float tangentMismatch = length(mismatch - N * dot(N, mismatch));
  float opticalMismatch = length(vec2(normalMismatch * 1.6, tangentMismatch * 0.8));
  float incidence = smoothstep(0.0, 0.85, dot(N, Lproj));
  float width = mix(0.075, 0.17, incidence);
  float returnLobe = exp(-pow(opticalMismatch / width, 4.0));
  float lineReturn = mix(0.018, 1.0, returnLobe);
  float starReturn = mix(0.20, 1.0, sqrt(returnLobe));
  float localEmission = max(info.x * lineReturn, info.y * starReturn);
  vec3 light = tint * localEmission * emission * (1.0 + 0.28 * front + surge);
  color = vec4(min(surface + light, vec3(0.97)), 1.0);
}
`;

export function createE06Substance(host) {
  const canvas = document.createElement('canvas');
  canvas.className = 'e06-substance-canvas';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
  host.append(canvas);

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'low-power'
  });
  if (!gl) throw new Error('E06 adopted mesh requires WebGL2');

  function compileShader(type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s));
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
    throw new Error(gl.getProgramInfoLog(program));
  }
  gl.useProgram(program);

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffers = [];

  const attribSpecs = [
    ['position', 3, mesh.positions],
    ['normal', 3, mesh.normals],
    ['uv', 2, mesh.uvs],
    ['bary', 3, mesh.barycentric],
    ['edgeMask', 3, ensureEdgeMasks(mesh)],
    ['edgeAltitude', 3, ensureEdgeAltitudes(mesh)]
  ];

  for (const [name, size, data] of attribSpecs) {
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

  const uniformNames = ['mvp', 'eye', 'tint', 'emission', 'sweep', 'pulseDistance', 'pulseStrength'];
  const locations = Object.fromEntries(uniformNames.map(n => [n, gl.getUniformLocation(program, n)]));

  const frame = document.createElement('div');
  frame.className = 'e06-observer-frame';
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:absolute;inset:10px;pointer-events:none;opacity:.38;';
  for (const corner of ['top:left','top:right','bottom:left','bottom:right']) {
    const [vertical, horizontal] = corner.split(':');
    const mark = document.createElement('i');
    mark.style.cssText = 'position:absolute;width:9px;height:9px;border-color:#63418b;border-style:solid;border-width:0;'+vertical+':0;'+horizontal+':0;border-'+vertical+'-width:1px;border-'+horizontal+'-width:1px';
    frame.append(mark);
  }
  host.append(frame);

  let disposed = false;
  host.dataset.gpuResources = '1';

  return {
    canvas,
    draw({
      azimuthDeg = 0,
      elevationDeg = 45,
      distanceM = 1.1,
      framing = {},
      tint = [0.48, 0.17, 0.85],
      emission = 0.85,
      sweep = 0.4,
      pulseDistance = -1,
      pulseStrength = 0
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

      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      // Enlarge 390 mineral framing modestly without crop
      const isNarrow = (w / h) < 0.75;
      const baseScale = isNarrow ? 2.38 : 2.15;
      const computedScale = baseScale * Math.min(1, (4 / 3) / (w / h));

      const matrices = computeObserverMatrices({
        azimuthDeg,
        elevationDeg,
        distanceM,
        viewportAspect: w / h,
        scale: computedScale,
        ...framing
      });

      // 1. Draw black bismuth mineral with fixed constellation projection
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniformMatrix4fv(locations.mvp, false, new Float32Array(matrices.mvp));
      gl.uniform3fv(locations.eye, new Float32Array(matrices.eye));
      gl.uniform3fv(locations.tint, new Float32Array(tint));
      gl.uniform1f(locations.emission, emission);
      gl.uniform1f(locations.sweep, sweep);
      gl.uniform1f(locations.pulseDistance, pulseDistance);
      gl.uniform1f(locations.pulseStrength, pulseStrength);

      gl.drawArrays(gl.TRIANGLES, 0, mesh.positions.length / 3);

      host.dataset.meshTriangles = String(mesh.positions.length / 9);
      host.dataset.stars = '17';
      host.dataset.edges = '16';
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
      frame.remove();
    }
  };
}
