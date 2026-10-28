import {loadBlackBismuthModel,BLACK_BISMUTH_GLSL_SNIPPET,ensureEdgeMasks,ensureEdgeAltitudes} from '/modules/black-bismuth.js';

// E08 Dedicated Surface Renderer (Machikane AR Unknown Substance Phase 1)
// Reuses actual 3352-triangle mesh and Centaurus 17-star / 16-edge chart.
// Demonstrates real-time distance compensation for perspective projection.
// Fixed azimuth (0 deg, -Y) and elevation (45 deg) with distances: 0.8m, 1.1m, 1.5m.

const base = '/working/black-bismuth-sequence/data/';
async function json(name) {
  const r = await fetch(base + name);
  if (!r.ok) throw Error(name + ' HTTP ' + r.status);
  return r.json();
}

const [mesh, chartData] = await Promise.all([
  loadBlackBismuthModel(),
  json('centaurus.json')
]);

export const pattern = {
  stars: Object.fromEntries(chartData.stars.map(star => [star.id, star.xy])),
  lines: chartData.edges
};

// Target center: [0, 0, -0.25]
// Fixed observation axis: [0, -1/sqrt(2), 1/sqrt(2)]
const SQRT1_2 = Math.SQRT1_2;
const TARGET_CENTER = [0, 0, -0.25];

export function computeEye(distanceM) {
  return [
    0,
    -distanceM * SQRT1_2,
    TARGET_CENTER[2] + distanceM * SQRT1_2
  ];
}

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

export function computeViewMatrix(distanceM) {
  const q = SQRT1_2;
  const ty = 0.25 * q;
  const tz = -distanceM + 0.25 * q;
  return [
    1, 0, 0, 0,
    0, q, -q, 0,
    0, q, q, 0,
    0, ty, tz, 1
  ];
}

export function computeProjectionMatrix(aspect = 1.0, fovScale = 1.0) {
  const near = 0.01;
  const far = 10.0;
  // 32mm focal length on 36mm sensor width => 64/36 base focal multiplier
  const baseFocal = (64 / 36) * fovScale;
  let fx = baseFocal;
  let fy = baseFocal;
  if (aspect >= 1.0) {
    fx = baseFocal / aspect;
  } else {
    fy = baseFocal * aspect;
  }
  return [
    fx, 0, 0, 0,
    0, fy, 0, 0,
    0, 0, -(far + near) / (far - near), -1,
    0, 0, -2 * far * near / (far - near), 0
  ];
}

export function computeMvpMatrix(distanceM, aspect = 1.0, framing = {}) {
  const scale = framing.scale != null ? framing.scale : 1.35;
  const center = framing.center || [0.5, 0.5];
  const view = computeViewMatrix(distanceM);
  const proj = computeProjectionMatrix(aspect, scale);
  const mvp = multiply(proj, view);

  // Apply 2D framing shifts
  const m = [...mvp];
  for (let col = 0; col < 4; col++) {
    m[col * 4] = mvp[col * 4] + (center[0] * 2 - 1) * mvp[col * 4 + 3];
    m[col * 4 + 1] = mvp[col * 4 + 1] + (1 - center[1] * 2) * mvp[col * 4 + 3];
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
uniform vec3 tint;
uniform float emission;
uniform float uCameraDistance;
uniform float uCorrection;

out vec4 color;

${BLACK_BISMUTH_GLSL_SNIPPET}

// Project pattern onto unknown substance surface
// uCorrection = 1.0: Compensated (projector distance matches camera distance)
// uCorrection = 0.0: Uncompensated (projector distance locked at reference 1.1m)
// Returns pattern intensity (0.0 to 1.0)
float patternAt(vec3 position) {
  vec3 relative = position - vec3(0.0, 0.0, -0.25);
  // Depth along observation ray from target center (positive toward camera)
  float q = dot(relative, vec3(0.0, -0.707106781, 0.707106781));

  // Surface projection coordinate:
  // When uncompensated (uCorrection=0), projection was baked from 1.1m.
  // When compensated (uCorrection=1), projection is aligned to camera distance.
  vec2 coord11 = vec2(relative.x, dot(relative, vec3(0.0, 0.707106781, 0.707106781))) * 1.10 / (1.10 - q);
  vec2 coordCam = vec2(relative.x, dot(relative, vec3(0.0, 0.707106781, 0.707106781))) * uCameraDistance / (uCameraDistance - q);
  vec2 coord = mix(coord11, coordCam, uCorrection);

  // Evaluate Centaurus 17 stars & 16 edges (exact coordinates preserved)
  float nearest = 1e6;

  // 16 actual Centaurus edges
  {vec2 A=vec2(-0.091556157,-0.075236271),B=vec2(-0.051913852,-0.072122848),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);nearest=min(nearest,length(coord-A-t*D));}
  {vec2 A=vec2(-0.051913852,-0.072122848),B=vec2(-0.025397853,-0.025473635),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);nearest=min(nearest,length(coord-A-t*D));}
  {vec2 A=vec2(-0.025397853,-0.025473635),B=vec2(-0.042737237,0.016254244),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);nearest=min(nearest,length(coord-A-t*D));}
  {vec2 A=vec2(-0.042737237,0.016254244),B=vec2(-0.046215037,0.033037133),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);nearest=min(nearest,length(coord-A-t*D));}
  {vec2 A=vec2(-0.046215037,0.033037133),B=vec2(-0.036175443,0.048773542),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);nearest=min(nearest,length(coord-A-t*D));}
  {vec2 A=vec2(-0.036175443,0.048773542),B=vec2(-0.036051514,0.054082552),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);nearest=min(nearest,length(coord-A-t*D));}
  {vec2 A=vec2(-0.036051514,0.054082552),B=vec2(-0.015601214,0.069484970),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);nearest=min(nearest,length(coord-A-t*D));}
  {vec2 A=vec2(-0.015601214,0.069484970),B=vec2(-0.004027620,0.087687683),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);nearest=min(nearest,length(coord-A-t*D));}
  {vec2 A=vec2(-0.036051514,0.054082552),B=vec2(-0.055081084,0.090000000),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);nearest=min(nearest,length(coord-A-t*D));}
  {vec2 A=vec2(-0.036175443,0.048773542),B=vec2(-0.087012900,0.050907266),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);nearest=min(nearest,length(coord-A-t*D));}
  {vec2 A=vec2(-0.087012900,0.050907266),B=vec2(-0.113217113,0.051269489),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);nearest=min(nearest,length(coord-A-t*D));}
  {vec2 A=vec2(-0.042737237,0.016254244),B=vec2(0.039264581,0.004964533),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);nearest=min(nearest,length(coord-A-t*D));}
  {vec2 A=vec2(0.039264581,0.004964533),B=vec2(0.054195062,-0.003618544),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);nearest=min(nearest,length(coord-A-t*D));}
  {vec2 A=vec2(0.054195062,-0.003618544),B=vec2(0.075998066,-0.006940213),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);nearest=min(nearest,length(coord-A-t*D));}
  {vec2 A=vec2(0.075998066,-0.006940213),B=vec2(0.113217113,-0.030861515),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);nearest=min(nearest,length(coord-A-t*D));}
  {vec2 A=vec2(0.113217113,-0.030861515),B=vec2(0.112086759,-0.090000000),D=B-A;float t=clamp(dot(coord-A,D)/dot(D,D),0.,1.);nearest=min(nearest,length(coord-A-t*D));}

  // 17 actual Centaurus stars (exact coordinates preserved)
  float starDist = 1e6;
  starDist = min(starDist, length(coord - vec2(0.113217113,-0.030861515)));
  starDist = min(starDist, length(coord - vec2(0.112086759,-0.090000000)));
  starDist = min(starDist, length(coord - vec2(0.075998066,-0.006940213)));
  starDist = min(starDist, length(coord - vec2(0.054195062,-0.003618544)));
  starDist = min(starDist, length(coord - vec2(0.039264581,0.004964533)));
  starDist = min(starDist, length(coord - vec2(-0.004027620,0.087687683)));
  starDist = min(starDist, length(coord - vec2(-0.015601214,0.069484970)));
  starDist = min(starDist, length(coord - vec2(-0.025397853,-0.025473635)));
  starDist = min(starDist, length(coord - vec2(-0.036051514,0.054082552)));
  starDist = min(starDist, length(coord - vec2(-0.036175443,0.048773542)));
  starDist = min(starDist, length(coord - vec2(-0.042737237,0.016254244)));
  starDist = min(starDist, length(coord - vec2(-0.046215037,0.033037133)));
  starDist = min(starDist, length(coord - vec2(-0.055081084,0.090000000)));
  starDist = min(starDist, length(coord - vec2(-0.087012900,0.050907266)));
  starDist = min(starDist, length(coord - vec2(-0.113217113,0.051269489)));

  // Two primary stars: Alpha & Beta Centauri
  float majorStarDist = min(
    length(coord - vec2(-0.051913852,-0.072122848)),
    length(coord - vec2(-0.091556157,-0.075236271))
  );

  // Anti-aliasing with lower clamp on screen derivative to ensure 390px readability
  float fw = max(length(fwidth(coord)), 0.00035);

  // Thin line core + subtle same-color halo
  float lineCore = 1.0 - smoothstep(0.0, fw * 1.2, nearest);
  float lineHalo = 1.0 - smoothstep(fw * 0.4, fw * 3.5, nearest);
  float linePattern = lineCore * 0.75 + lineHalo * 0.25;

  // Star core + subtle same-color halo
  float starCore = max(
    1.0 - smoothstep(0.0008, 0.0008 + fw * 1.2, starDist),
    1.0 - smoothstep(0.0013, 0.0013 + fw * 1.2, majorStarDist)
  );
  float starHalo = max(
    1.0 - smoothstep(0.0008, 0.0025 + fw * 2.5, starDist),
    1.0 - smoothstep(0.0013, 0.0038 + fw * 2.5, majorStarDist)
  );
  float starPattern = starCore * 0.70 + starHalo * 0.30;

  return max(linePattern, starPattern);
}

void main() {
  // Black Bismuth base material evaluation (PBR, cavity, thin-film edge facets)
  vec3 surface = evalBlackBismuth(p, n, eye, vb, ve, va, vec3(0.0), 0.0, vec3(0.0));

  // Projected constellation pattern intensity
  float patternIntensity = patternAt(p);

  // Modest response to surface normal / viewing angle (intensity only, same color)
  vec3 v = normalize(eye - p);
  vec3 norm = normalize(n);
  float ndotv = clamp(dot(norm, v), 0.0, 1.0);
  float normalResponse = 0.85 + 0.25 * ndotv;

  // Emission: single uniform color for stars and lines, no whitening or bloom excess
  float totalEmission = patternIntensity * emission * normalResponse;
  vec3 light = tint * totalEmission;

  color = vec4(min(surface + light, vec3(0.97)), 1.0);
}
`;

export function createSubstance(host) {
  const canvas = document.createElement('canvas');
  canvas.className = 'e08-substance';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
  host.append(canvas);

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'low-power'
  });
  if (!gl) throw Error('E08 actual adopted mesh requires WebGL2');

  function compile(type, source) {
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

  const vs = compile(gl.VERTEX_SHADER, vert);
  const fs = compile(gl.FRAGMENT_SHADER, frag);
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const err = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw Error('Program link failed: ' + err);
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
    const loc = gl.getAttribLocation(program, name);
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    }
  }

  const uniformNames = [
    'mvp', 'eye', 'tint', 'emission',
    'uCameraDistance', 'uCorrection'
  ];
  const locations = Object.fromEntries(
    uniformNames.map(n => [n, gl.getUniformLocation(program, n)])
  );

  let disposed = false;
  host.dataset.gpuResources = '1';
  host.dataset.meshTriangles = String(mesh.positions.length / 9);
  host.dataset.stars = '17';

  return {
    canvas,
    draw({
      cameraDistance = 1.1,
      projectorDistance = 1.1,
      correction = 1.0,
      framing = {},
      tint = [0.25, 0.85, 1.0], // Crisp cyan-blue
      emission = 0.95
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

      const aspect = w / h;
      const mvp = computeMvpMatrix(cameraDistance, aspect, framing);
      const eye = computeEye(cameraDistance);

      gl.uniformMatrix4fv(locations.mvp, false, new Float32Array(mvp));
      gl.uniform3fv(locations.eye, new Float32Array(eye));
      gl.uniform3fv(locations.tint, new Float32Array(tint));
      gl.uniform1f(locations.emission, emission);
      gl.uniform1f(locations.uCameraDistance, cameraDistance);
      gl.uniform1f(locations.uCorrection, correction);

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
    }
  };
}
