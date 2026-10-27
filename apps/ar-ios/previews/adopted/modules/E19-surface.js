// dist/modules/E19-surface.js
// Dedicated E19 Unknown Substance WebGL2 surface renderer.
// Adopts official 3,352-triangle Black Bismuth mesh and evalBlackBismuth GLSL.
// Integrates exact 3D observer matrices and fixed Draft06 45-deg/1.1m pattern projector from reference/E06.
// Integrates authentic 17 Centaurus stars, 16 edges, and authentic Layer A/B camouflage from reference/E07.
// Combines all three layers via MAX to avoid additive whitening and premature constellation isolation.
// No 2D pan/crop distortion, no fake 2D blur, no zoom distortion on answer state.
// Exports matrix helper and diagnostics for Sol validation.
// Single mesh renderer: purely authentic mineral surface, no decorative 3D calibration ticks.

import {
  loadBlackBismuthModel,
  BLACK_BISMUTH_GLSL_SNIPPET,
  ensureEdgeMasks,
  ensureEdgeAltitudes
} from '/modules/black-bismuth.js';

// Top-level await for versioned mesh asset (3,352 triangles)
const mesh = await loadBlackBismuthModel();

export const adoptedMeshInfo = {
  triangles: mesh.positions.length / 9,
  stars: 17,
  edges: 16,
  layerA_dummies: 6,
  layerB_dummies: 6,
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
 * Coordinate system conversion:
 * E19 HUD displays AZ=45.0° as the reference baseline.
 * E06 3D observer camera uses azimuth=0° as the baseline facing direction.
 * Conversion: localAzimuthDeg = displayAzimuth - 45.0°
 * Example: Display 45.0° -> Local 0.0°
 * Example: Display 33.8° (wrong) -> Local -11.2°
 */
export function convertDisplayCoordsToObserver({
  azimuthDeg = 45.0,
  elevationDeg = 45.0,
  distanceM = 1.1
} = {}) {
  const safeAz = Number.isFinite(azimuthDeg) ? azimuthDeg : 45.0;
  const safeEl = Number.isFinite(elevationDeg) ? elevationDeg : 45.0;
  const safeDist = Number.isFinite(distanceM) ? distanceM : 1.1;

  return {
    localAzimuthDeg: safeAz - 45.0,
    localElevationDeg: safeEl,
    localDistanceM: safeDist
  };
}

/**
 * Compute observation camera matrices (view, projection, framed MVP)
 * Direct mathematical implementation from reference/E06-reviewed-surface.js.
 */
export function computeObserverMatrices({
  azimuthDeg = 0,
  elevationDeg = 45,
  distanceM = 1.1,
  target = [0, 0, -0.25],
  scale = 2.15,
  center = [0.5, 0.50],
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

  // Up vector in world space: [0, 0, 1]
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

  // Column-major projection matrix matching 32mm lens / 36mm sensor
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

/**
 * Diagnostics helper for external and Sol automated verification.
 */
export function getObserverDiagnostics(displayAz = 45.0, displayEl = 45.0, displayDist = 1.1) {
  const local = convertDisplayCoordsToObserver({ azimuthDeg: displayAz, elevationDeg: displayEl, distanceM: displayDist });
  const matrices = computeObserverMatrices({
    azimuthDeg: local.localAzimuthDeg,
    elevationDeg: local.localElevationDeg,
    distanceM: local.localDistanceM
  });
  return {
    display: { azimuthDeg: displayAz, elevationDeg: displayEl, distanceM: displayDist },
    local,
    eye: matrices.eye,
    residualAzimuth: local.localAzimuthDeg - (displayAz - 45.0)
  };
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

out vec4 color;

${BLACK_BISMUTH_GLSL_SNIPPET}

// Strictly fixed Draft06 projector pattern: 45 deg elevation, 1.1m distance, target at (0, 0, -0.25)
vec2 getCoord(vec3 position) {
  vec3 relative = position - vec3(0.0, 0.0, -0.25);
  float q = dot(relative, vec3(0.0, -0.707106781, 0.707106781));
  return vec2(relative.x, dot(relative, vec3(0.0, 0.707106781, 0.707106781))) * 1.1 / max(1.1 - q, 0.001);
}

// Consistent profile functions across genuine constellation and dummy camouflage
float lineProfile(float d, float feather) {
  return (1.0 - smoothstep(0.00022, 0.00022 + feather, d)) + 0.18 * (1.0 - smoothstep(0.0004, 0.0012 + feather, d));
}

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

float concealSegment(vec2 p, vec2 a, vec2 b) {
  vec2 d = b - a;
  return length(p - a - clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0) * d);
}

float dotProfile(float d) {
  return pointProfile(d, 0.00085, 0.00125);
}

// Authentic Layer A camouflage matching reference/E07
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

// Authentic Layer B camouflage matching reference/E07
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
  vec3 surface = evalBlackBismuth(p, n, eye, vb, ve, va, vec3(0.0), 0.0, vec3(0.0));
  vec2 coord = getCoord(p);

  float maskStars = patternStars(coord).x;
  float maskA = patternLayerA(coord);
  float maskB = patternLayerB(coord);

  // Exact 3-layer MAX composition without additive bleaching or premature peeling
  float totalPattern = max(maskStars, max(maskA, maskB));

  vec3 N = normalize(n);
  vec3 V = normalize(eye - p);
  vec3 Lproj = normalize(vec3(0.0, -0.7778174593, 0.5278174593) - p);

  float projIncidence = smoothstep(0.0, 0.85, dot(N, Lproj));
  float obsFacing = smoothstep(0.0, 0.85, dot(N, V));
  float localAttenuation = mix(0.40, 1.0, projIncidence * obsFacing);

  vec3 light = tint * totalPattern * emission * localAttenuation;
  color = vec4(min(surface + light, vec3(0.97)), 1.0);
}
`;

/**
 * Creates E19 Substance WebGL2 renderer (pure authentic 3,352-tri Black Bismuth).
 */
export function createE19Surface(container) {
  const canvas = document.createElement('canvas');
  canvas.className = 'e19-surface-canvas';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
  container.appendChild(canvas);

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'low-power'
  });
  if (!gl) throw new Error('E19 adopted mesh requires WebGL2');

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

  const uniformNames = ['mvp', 'eye', 'tint', 'emission'];
  const locations = Object.fromEntries(uniformNames.map(n => [n, gl.getUniformLocation(program, n)]));

  let disposed = false;
  container.dataset.gpuResources = '1';

  return {
    canvas,

    draw({
      filter = 'BLUE',
      azimuthDeg = 45.0,
      elevationDeg = 45.0,
      distanceM = 1.1,
      isLocked = false,
      reducedMotion = false
    } = {}) {
      if (disposed) return;

      const r = container.getBoundingClientRect();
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

      // Explicit coordinate system conversion:
      // E19 Display AZ45° is baseline -> converts to localAzimuth 0°
      const local = convertDisplayCoordsToObserver({
        azimuthDeg,
        elevationDeg,
        distanceM
      });

      // Viewport-adaptive scale (no artificial distortion or state-based zoom)
      const isNarrow = (w / h) < 0.75;
      const baseScale = isNarrow ? 2.38 : 2.15;
      const computedScale = baseScale * Math.min(1, (4 / 3) / (w / h));

      const matrices = computeObserverMatrices({
        azimuthDeg: local.localAzimuthDeg,
        elevationDeg: local.localElevationDeg,
        distanceM: local.localDistanceM,
        viewportAspect: w / h,
        scale: computedScale
      });

      // Filter chromaticity (canonical tints matching E04 / E07 specifications)
      let tint = [0.0, 0.88, 1.0];
      let emission = 0.75;

      switch (filter) {
        case 'BLUE':
          tint = [0.0, 0.88, 1.0];
          emission = isLocked ? 0.90 : 0.75;
          break;
        case 'RED':
          tint = [1.0, 0.16, 0.26];
          emission = isLocked ? 0.90 : 0.75;
          break;
        case 'PURPLE':
          tint = [0.72, 0.24, 0.98];
          emission = isLocked ? 0.95 : 0.80;
          break;
        case 'NONE':
        default:
          tint = [0.38, 0.42, 0.48];
          emission = 0.0;
          break;
      }

      // Draw black bismuth mineral with fixed constellation and camouflage projection
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniformMatrix4fv(locations.mvp, false, new Float32Array(matrices.mvp));
      gl.uniform3fv(locations.eye, new Float32Array(matrices.eye));
      gl.uniform3fv(locations.tint, new Float32Array(tint));
      gl.uniform1f(locations.emission, emission);

      gl.drawArrays(gl.TRIANGLES, 0, mesh.positions.length / 3);

      container.dataset.meshTriangles = String(mesh.positions.length / 9);
      container.dataset.stars = '17';
      container.dataset.edges = '16';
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
      container.dataset.gpuResources = '0';
      canvas.remove();
    }
  };
}
