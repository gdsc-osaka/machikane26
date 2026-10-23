// dist/modules/E14-surface.js
// Dedicated 3D WebGL2 surface renderer for E14 (Interference Removal & Restored Observation)
// Reuses the official 3352-triangle Black Bismuth mesh and evalBlackBismuth GLSL snippet unmodified.
// Renders actual 3352-triangle mesh to a single offscreen FBO, then applies small horizontal row
// shift (2-5px) and chromatic aberration post-process directly sampled from the identical texture.
// FBO alpha is utilized strictly as internal metadata (uncleared = 1.0 - clearMask) so postprocess
// scan shift and chromatic aberration apply strictly to uncleared facets while cleared facets are identity.
// Incorporates exact Centaurus 17-star 16-edge projection and Layer A & B concealment patterns
// from readonly reference/E07-reviewed-surface.js (without E07 wipe deletion).
// Combines all layers via MAX into identical BLUE profile to prevent intersection whitening.
// Clear radius expands from substance center outwards (1000-3499ms) recovering calm BLUE emission.

import {
  loadBlackBismuthModel,
  BLACK_BISMUTH_GLSL_SNIPPET,
  ensureEdgeMasks,
  ensureEdgeAltitudes
} from '/modules/black-bismuth.js';

// Top-level await for versioned Black Bismuth mesh asset (3352 triangles)
const mesh = await loadBlackBismuthModel();

// Camera setup identical to Draft06 camera reference (48cm substance, -25cm center depth)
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

// Common framing: scale 1.96, center [0.5, 0.39] avoiding bottom controls, with aspect adaptation
export function framedMatrix({ scale = 1.96, center = [0.5, 0.39], aspect = 4 / 3 } = {}) {
  const aspectCorrection = aspect / (4 / 3);
  let scaleX = scale;
  let scaleY = scale;
  if (aspectCorrection >= 1.0) {
    scaleX = scale / aspectCorrection;
  } else {
    scaleY = scale * aspectCorrection;
  }
  const m = [...calibrated];
  for (let col = 0; col < 4; col++) {
    m[col * 4] = calibrated[col * 4] * scaleX + (center[0] * 2 - 1) * calibrated[col * 4 + 3];
    m[col * 4 + 1] = calibrated[col * 4 + 1] * scaleY + (1 - center[1] * 2) * calibrated[col * 4 + 3];
  }
  return m;
}

// ---------------------------------------------------------------------------
// Mesh Pass Shaders (Vertex & Fragment)
// ---------------------------------------------------------------------------
const meshVertexShaderSource = `#version 300 es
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
  // Vertex positions remain strictly unmodified
  gl_Position = mvp * vec4(position, 1.0);
}
`;

const meshFragmentShaderSource = `#version 300 es
precision highp float;

in vec3 p;
in vec3 n;
in vec2 vUv;
in vec3 vb;
flat in vec3 ve;
flat in vec3 va;

uniform vec3 eye;
uniform float uInterference; // 1.0 (active interference) -> 0.0 (restored)
uniform float uClearRadius;  // Expands 0.0 -> ~0.30m from substance center
uniform float uNoiseSeed;

out vec4 color;

${BLACK_BISMUTH_GLSL_SNIPPET}

// Project world 3D position to the 45-deg projection plane (metres)
vec2 getCoord(vec3 position) {
  vec3 relative = position - vec3(0.0, 0.0, -0.25);
  float qVal = dot(relative, vec3(0.0, -0.707106781, 0.707106781));
  return vec2(relative.x, dot(relative, vec3(0.0, 0.707106781, 0.707106781))) * 1.1 / max(1.1 - qVal, 0.001);
}

float lineProfile(float d, float feather) {
  return (1.0 - smoothstep(0.00022, 0.00022 + feather, d)) + 0.18 * (1.0 - smoothstep(0.0004, 0.0012 + feather, d));
}

// Common pointProfile applied to authentic 17 stars and all dummy dots for consistent readable starcores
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

// 17 Centaurus stars & 16 edges from reference/E07-reviewed-surface.js (exact coordinates)
float patternStars(vec2 coord) {
  float nearest = 1e6;
  float pointMask = 0.0;

  {vec2 A=vec2(-0.091556157,-0.075236271),B=vec2(-0.051913852,-0.072122848),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest)nearest=d;}
  {vec2 A=vec2(-0.051913852,-0.072122848),B=vec2(-0.025397853,-0.025473635),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest)nearest=d;}
  {vec2 A=vec2(-0.025397853,-0.025473635),B=vec2(-0.042737237,0.016254244),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest)nearest=d;}
  {vec2 A=vec2(-0.042737237,0.016254244),B=vec2(-0.046215037,0.033037133),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest)nearest=d;}
  {vec2 A=vec2(-0.046215037,0.033037133),B=vec2(-0.036175443,0.048773542),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest)nearest=d;}
  {vec2 A=vec2(-0.036175443,0.048773542),B=vec2(-0.036051514,0.054082552),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest)nearest=d;}
  {vec2 A=vec2(-0.036051514,0.054082552),B=vec2(-0.015601214,0.069484970),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest)nearest=d;}
  {vec2 A=vec2(-0.015601214,0.069484970),B=vec2(-0.004027620,0.087687683),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest)nearest=d;}
  {vec2 A=vec2(-0.036051514,0.054082552),B=vec2(-0.055081084,0.090000000),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest)nearest=d;}
  {vec2 A=vec2(-0.036175443,0.048773542),B=vec2(-0.087012900,0.050907266),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest)nearest=d;}
  {vec2 A=vec2(-0.087012900,0.050907266),B=vec2(-0.113217113,0.051269489),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest)nearest=d;}
  {vec2 A=vec2(-0.042737237,0.016254244),B=vec2(0.039264581,0.004964533),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest)nearest=d;}
  {vec2 A=vec2(0.039264581,0.004964533),B=vec2(0.054195062,-0.003618544),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest)nearest=d;}
  {vec2 A=vec2(0.054195062,-0.003618544),B=vec2(0.075998066,-0.006940213),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest)nearest=d;}
  {vec2 A=vec2(0.075998066,-0.006940213),B=vec2(0.113217113,-0.030861515),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest)nearest=d;}
  {vec2 A=vec2(0.113217113,-0.030861515),B=vec2(0.112086759,-0.090000000),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);float d=length(coord-A-t*D);if(d<nearest)nearest=d;}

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
  return max(lineMask, pointMask);
}

// Layer A concealment fixture from reference/E07-reviewed-surface.js
float patternLayerA(vec2 c) {
  float d = 1.0;
  vec2 qVal = c - vec2(-0.012, 0.006);
  float a = atan(qVal.y, qVal.x);
  if (a > -0.55 && a < 2.50) d = min(d, abs(length(qVal) - 0.073));
  if (a > 2.95 || a < -1.1) d = min(d, abs(length(qVal) - 0.119));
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

// Layer B concealment fixture from reference/E07-reviewed-surface.js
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
  // Underlying Black Bismuth physical oxide base (unmodified)
  vec3 surface = evalBlackBismuth(p, n, eye, vb, ve, va, vec3(0.0), 0.0, vec3(0.0));

  vec2 coord = getCoord(p);

  // Exact 17 stars / 16 edges and Layer A & B concealment layers
  float maskStars = patternStars(coord);
  float maskA = patternLayerA(coord);
  float maskB = patternLayerB(coord);

  // MAX composition across all 3 layers: strictly identical response, prevents whitening
  float totalPattern = max(maskStars, max(maskA, maskB));

  // Facet view angle attenuation & mesh edge attenuation: only applied to emission
  float facing = 0.35 + 0.65 * pow(abs(dot(normalize(n), normalize(eye - p))), 0.65);
  vec3 edgeDistance = vb * va + (vec3(1.0) - ve) * 10.0;
  float edge = 1.0 - smoothstep(0.0004, 0.002, min(edgeDistance.x, min(edgeDistance.y, edgeDistance.z)));
  float geomFactor = facing * ((1.0 + 0.12 * edge) / 1.12);

  // Center-to-outer clear expansion
  // Substance center is at (0, 0, -0.25)
  float distFromCenter = length(p - vec3(0.0, 0.0, -0.25));

  // Smooth clear boundary transition
  float clearMask = 1.0 - smoothstep(uClearRadius - 0.025, uClearRadius + 0.015, distFromCenter);
  float unclearedFactor = 1.0 - clearMask;

  // In fully restored state (or inside cleared zone), steady BLUE emission
  const vec3 BLUE_FILTER = vec3(0.20, 0.50, 0.98);
  vec3 blueEmission = BLUE_FILTER * totalPattern * geomFactor * clearMask;

  // In uncleared zone during active interference, controlled restrained anomaly emission
  vec3 anomalyEmission = vec3(0.0);
  if (uInterference > 0.001) {
    float facetNoise = sin(dot(p.xy, vec2(120.0, 240.0)) + uNoiseSeed * 6.28) * 0.5 + 0.5;
    vec3 anomalyColor = mix(vec3(0.92, 0.18, 0.14), vec3(0.15, 0.75, 0.90), facetNoise * 0.4);
    anomalyEmission = anomalyColor * totalPattern * geomFactor * unclearedFactor * uInterference * (0.45 + 0.55 * facetNoise);
  }

  vec3 totalLight = blueEmission + anomalyEmission;
  vec3 finalColor = min(surface + totalLight, vec3(0.97));

  // IMPORTANT: FBO alpha is internal metadata representing local interference factor (uncleared = 1.0 - clearMask),
  // NOT visual surface opacity. Postprocess pass reads this alpha to localize scan sliver shift and chromatic aberration
  // strictly to uncleared facets, ensuring cleared facets remain perfectly undistorted.
  color = vec4(finalColor, unclearedFactor);
}
`;

// ---------------------------------------------------------------------------
// Postprocess Pass Shaders (Vertex & Fragment)
// ---------------------------------------------------------------------------
const postVertexShaderSource = `#version 300 es
precision highp float;

out vec2 vUv;

void main() {
  // Full-screen triangle without vertex buffers
  float x = float((gl_VertexID & 1) << 2);
  float y = float((gl_VertexID & 2) << 1);
  vUv = vec2(x * 0.5, y * 0.5);
  gl_Position = vec4(x - 1.0, y - 1.0, 0.0, 1.0);
}
`;

const postFragmentShaderSource = `#version 300 es
precision highp float;

in vec2 vUv;
uniform sampler2D uTexture;
uniform float uInterference; // 0.0 (restored) ~ 1.0 (active interference)
uniform float uTimeSec;
uniform vec2 uResolution;

out vec4 fragColor;

float pseudoNoise(float n) {
  return fract(sin(n) * 43758.5453123);
}

void main() {
  // Read internal metadata from FBO alpha: 0.0 on background and cleared facets, unclearedFactor on uncleared facets
  float localInterference = texture(uTexture, vUv).a;
  float effectiveInterference = uInterference * localInterference;

  if (effectiveInterference <= 0.0001) {
    // Identity mapping on cleared facets and background: zero distortion
    fragColor = vec4(texture(uTexture, vUv).rgb, 1.0);
    return;
  }

  // Small horizontal row sliver displacement (controlled 2-5px) scaled by effective local interference
  float pixelY = vUv.y * uResolution.y;
  float bandIndex = floor(pixelY / 7.0);
  float bandRand = pseudoNoise(bandIndex * 1.31 + floor(uTimeSec * 16.0));
  
  float isGlitchBand = step(0.68, bandRand);
  float rowShiftMagnitude = (pseudoNoise(bandIndex * 3.77 + floor(uTimeSec * 12.0)) - 0.5) * 2.0;
  float shiftPx = isGlitchBand * rowShiftMagnitude * (2.0 + 3.0 * effectiveInterference) * effectiveInterference;
  float shiftU = shiftPx / max(uResolution.x, 1.0);

  // Edge chromatic aberration (red-cyan split 1.5 - 3px)
  float splitPx = (1.2 + 2.0 * effectiveInterference) * effectiveInterference;
  float splitU = splitPx / max(uResolution.x, 1.0);

  vec2 uvBase = vUv + vec2(shiftU, 0.0);
  vec2 uvR = clamp(uvBase + vec2(splitU, 0.0), vec2(0.0), vec2(1.0));
  vec2 uvCyan = clamp(uvBase - vec2(splitU, 0.0), vec2(0.0), vec2(1.0));
  vec2 uvG = uvCyan;
  vec2 uvB = uvCyan;

  float r = texture(uTexture, uvR).r;
  float g = texture(uTexture, uvG).g;
  float b = texture(uTexture, uvB).b;

  // Final canvas output is fully opaque
  fragColor = vec4(r, g, b, 1.0);
}
`;

export function createSubstance(host) {
  const canvas = document.createElement('canvas');
  canvas.className = 'e14-adopted-substance';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
  host.append(canvas);

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'low-power'
  });
  if (!gl) throw new Error('E14 Black Bismuth substance requires WebGL2');

  function compileShader(type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error(`Shader compile error: ${err}`);
    }
    return s;
  }

  // Compile Mesh Program
  const meshVs = compileShader(gl.VERTEX_SHADER, meshVertexShaderSource);
  const meshFs = compileShader(gl.FRAGMENT_SHADER, meshFragmentShaderSource);
  const meshProgram = gl.createProgram();
  gl.attachShader(meshProgram, meshVs);
  gl.attachShader(meshProgram, meshFs);
  gl.linkProgram(meshProgram);
  if (!gl.getProgramParameter(meshProgram, gl.LINK_STATUS)) {
    const err = gl.getProgramInfoLog(meshProgram);
    gl.deleteProgram(meshProgram);
    throw new Error(`Mesh program link error: ${err}`);
  }

  // Compile Postprocess Program
  const postVs = compileShader(gl.VERTEX_SHADER, postVertexShaderSource);
  const postFs = compileShader(gl.FRAGMENT_SHADER, postFragmentShaderSource);
  const postProgram = gl.createProgram();
  gl.attachShader(postProgram, postVs);
  gl.attachShader(postProgram, postFs);
  gl.linkProgram(postProgram);
  if (!gl.getProgramParameter(postProgram, gl.LINK_STATUS)) {
    const err = gl.getProgramInfoLog(postProgram);
    gl.deleteProgram(postProgram);
    throw new Error(`Post program link error: ${err}`);
  }

  // Setup Mesh VAO & Buffers
  const meshVao = gl.createVertexArray();
  gl.bindVertexArray(meshVao);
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
    const loc = gl.getAttribLocation(meshProgram, name);
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    }
  }

  // Postprocess Empty VAO
  const postVao = gl.createVertexArray();

  // Mesh Uniform Locations
  const meshUniforms = {
    mvp: gl.getUniformLocation(meshProgram, 'mvp'),
    eye: gl.getUniformLocation(meshProgram, 'eye'),
    uInterference: gl.getUniformLocation(meshProgram, 'uInterference'),
    uClearRadius: gl.getUniformLocation(meshProgram, 'uClearRadius'),
    uNoiseSeed: gl.getUniformLocation(meshProgram, 'uNoiseSeed')
  };

  // Post Uniform Locations
  const postUniforms = {
    uTexture: gl.getUniformLocation(postProgram, 'uTexture'),
    uInterference: gl.getUniformLocation(postProgram, 'uInterference'),
    uTimeSec: gl.getUniformLocation(postProgram, 'uTimeSec'),
    uResolution: gl.getUniformLocation(postProgram, 'uResolution')
  };

  // FBO Resources for Offscreen Render
  const fbo = gl.createFramebuffer();
  const fboTexture = gl.createTexture();
  const fboDepth = gl.createRenderbuffer();

  let fboWidth = 0;
  let fboHeight = 0;

  function ensureFboSize(w, h) {
    if (fboWidth === w && fboHeight === h) return;
    fboWidth = w;
    fboHeight = h;

    gl.bindTexture(gl.TEXTURE_2D, fboTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindRenderbuffer(gl.RENDERBUFFER, fboDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTexture, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, fboDepth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  let disposed = false;
  host.dataset.gpuResources = '1';

  return {
    canvas,
    draw({
      framing = {},
      interference = 0,
      clearRadius = 0,
      noiseSeed = 0,
      timeMs = 0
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
      ensureFboSize(w, h);

      // ---------------------------------------------------------------------
      // Pass 1: Render 3352-triangle Black Bismuth mesh to FBO
      // Background clear alpha is 0.0 (internal metadata: no interference)
      // ---------------------------------------------------------------------
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, w, h);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.clearColor(0.012, 0.027, 0.071, 0.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      gl.useProgram(meshProgram);
      gl.bindVertexArray(meshVao);

      const aspect = w / h;
      const m = framedMatrix({ ...framing, aspect });
      gl.uniformMatrix4fv(meshUniforms.mvp, false, new Float32Array(m));
      gl.uniform3fv(meshUniforms.eye, new Float32Array(sourceCamera.eye));
      gl.uniform1f(meshUniforms.uInterference, interference);
      gl.uniform1f(meshUniforms.uClearRadius, clearRadius);
      gl.uniform1f(meshUniforms.uNoiseSeed, noiseSeed);

      gl.drawArrays(gl.TRIANGLES, 0, mesh.positions.length / 3);

      // ---------------------------------------------------------------------
      // Pass 2: Postprocess Screen Quad from FBO texture to Canvas
      // Uses FBO alpha as localInterference: cleared facets remain identity.
      // ---------------------------------------------------------------------
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);

      gl.useProgram(postProgram);
      gl.bindVertexArray(postVao);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fboTexture);
      gl.uniform1i(postUniforms.uTexture, 0);
      gl.uniform1f(postUniforms.uInterference, interference);
      gl.uniform1f(postUniforms.uTimeSec, timeMs / 1000.0);
      gl.uniform2f(postUniforms.uResolution, w, h);

      gl.drawArrays(gl.TRIANGLES, 0, 3);

      host.dataset.meshTriangles = String(mesh.positions.length / 9);
      host.dataset.stars = '17';
    },
    dispose() {
      if (disposed) return;
      disposed = true;

      // Delete Mesh Resources
      buffers.forEach(b => gl.deleteBuffer(b));
      gl.deleteVertexArray(meshVao);
      gl.deleteProgram(meshProgram);
      gl.deleteShader(meshVs);
      gl.deleteShader(meshFs);

      // Delete Postprocess Resources
      gl.deleteVertexArray(postVao);
      gl.deleteProgram(postProgram);
      gl.deleteShader(postVs);
      gl.deleteShader(postFs);

      // Delete FBO Resources
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(fboTexture);
      gl.deleteRenderbuffer(fboDepth);

      gl.getExtension('WEBGL_lose_context')?.loseContext();
      host.dataset.gpuResources = '0';
      canvas.remove();
    }
  };
}
