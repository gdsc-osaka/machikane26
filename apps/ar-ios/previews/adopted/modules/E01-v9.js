// E01-v9: Restore the original reveal field while retaining the Draft07 edge finish.
// Retains: 8000ms duration, 2000ms loop hold, underground X-Ray opening mask,
// depth-pass occlusion, cavity mesh, centralized typed COMPLETED HUD, reducedMotion, dispose.
// Upgrades: Black Bismuth (#05070D, cold steel specular, cyan/magenta/purple ridges,
// no yellow/green/orange, unified mesh schema with colorAnchor and colorMaxRadius).

import {
  loadBlackBismuthModel,
  loadBlackBismuthTexture,
  ensureEdgeMasks,
  ensureEdgeAltitudes,
  BLACK_BISMUTH_GLSL_SNIPPET
} from '/modules/black-bismuth.js';

export const durationMs = 8000;
export const loopHoldMs = 2000;
export const fixtures = ['standard', 'depth-section'];

const mesh = await loadBlackBismuthModel();
const textureImage = await loadBlackBismuthTexture();
// E01 choreography belongs to the effect, not to shared material/geometry metadata.
// Keep the v7 upper/front seed and travel limit in the original metre coordinates.
const E01_REVEAL_ORIGIN = Object.freeze([0.0, -0.06909012794494629, -0.1587035059928894]);
const E01_REVEAL_MAX_RADIUS = 0.34038495533962143;

// Required cavity assets: preserve visible load failures rather than replace the scene.
async function requiredJSON(path){const r=await fetch(path);if(!r.ok)throw Error(path+' HTTP '+r.status);return r.json();}
const continuation=await requiredJSON('/assets/E01/v5/continuation-field.json');
const cavityMesh=await requiredJSON('/assets/E01/v5/cavity-mesh.json');
const cavityTextureImage=await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('Required cavity texture missing'));i.src='/assets/E01/v5/cavity-base-color.png';});
const boundary = continuation.boundary;
const boundaryN = boundary.length;
const boundaryStep = (Math.PI * 2) / boundaryN;
const cavityCount = cavityMesh.positions.length / 3;
const cavityArrivals = new Float32Array(cavityCount);
const cavityColors = new Float32Array(cavityCount * 3);

// Analytic inverse travel-time calculation with cold subdued palette
for (let i = 0; i < cavityCount; i++) {
  const x = cavityMesh.positions[i * 3], y = cavityMesh.positions[i * 3 + 1], z = cavityMesh.positions[i * 3 + 2];
  const r = Math.hypot(x, y);
  let angle = Math.atan2(y, x);
  if (angle < 0) angle += Math.PI * 2;
  const idxFloat = angle / boundaryStep;
  const i0 = Math.floor(idxFloat) % boundaryN;
  const i1 = (i0 + 1) % boundaryN;
  const tInterp = idxFloat - Math.floor(idxFloat);
  const b0 = boundary[i0], b1 = boundary[i1];

  const d3d = (1 - tInterp) * b0.dist3D + tInterp * b1.dist3D;
  const boundRadius = (1 - tInterp) * b0.radius + tInterp * b1.radius;

  const surfaceV0 = 0.10, surfaceA = 0.48;
  const termSurf = Math.max(0, surfaceV0 * surfaceV0 + 2 * surfaceA * (d3d + 0.018));
  const boundSpeed = Math.sqrt(termSurf);
  const boundArrival = 4250 + 1000 * (boundSpeed - surfaceV0) / surfaceA;

  const distance = Math.max(0, r - boundRadius) + 0.65 * Math.max(0, z + 0.36);
  const cavityA = 1.8;
  const termCavity = Math.max(0, boundSpeed * boundSpeed + 2 * cavityA * distance);
  const speedCavity = Math.sqrt(termCavity);
  const travelTimeMs = 1000 * (speedCavity - boundSpeed) / cavityA;

  cavityArrivals[i] = boundArrival + 60 + travelTimeMs;

  // Cavity color strictly calmed to cold steel tones (#05070D / cyan-slate), eliminating warm pigment
  cavityColors[i * 3] = 0.08;
  cavityColors[i * 3 + 1] = 0.18;
  cavityColors[i * 3 + 2] = 0.28;
}

const cavityArrivalMin = Math.min(...cavityArrivals);
const cavityArrivalMax = Math.max(...cavityArrivals);
const instances = new WeakMap();

const vert = `#version 300 es
precision highp float;
in vec3 aPosition;
in vec3 aNormal;
in vec3 aBary;
in vec3 aEdgeMask;
in vec3 aEdgeAltitude;
in vec2 aUv;

uniform mat4 uMvp;

out vec3 vPosition;
out vec3 vNormal;
out vec3 vBary;
out vec3 vEdgeMask;
flat out vec3 vEdgeAltitude;
out vec2 vUv;

void main() {
  vPosition = aPosition;
  vNormal = aNormal;
  vBary = aBary;
  vEdgeMask = aEdgeMask;
  vEdgeAltitude = aEdgeAltitude;
  vUv = aUv;
  gl_Position = uMvp * vec4(aPosition, 1.0);
}`;

const frag = `#version 300 es
precision highp float;

in vec3 vPosition;
in vec3 vNormal;
in vec3 vBary;
in vec3 vEdgeMask;
flat in vec3 vEdgeAltitude;
in vec2 vUv;

uniform float uTime;
uniform float uLineWidth;
uniform float uDepthOnly;
uniform sampler2D uTexture;
uniform float uScanZ;
uniform float uColorRadius;
uniform float uColored;
uniform vec3 uCamera;
uniform vec3 uColorAnchor;

out vec4 outColor;
${BLACK_BISMUTH_GLSL_SNIPPET}
void main() {
  if (vPosition.z > 0.0 || vPosition.z < uScanZ) discard;

  vec3 ray = vPosition - uCamera;
  if (abs(ray.z) < 0.0001) discard;
  float floorT = -uCamera.z / ray.z;
  vec2 floorXY = uCamera.xy + ray.xy * floorT;
  if (floorT <= 0.0 || floorT > 1.0 || length(floorXY) > 0.40) discard;

  if (uDepthOnly > 0.5) {
    outColor = vec4(0.0);
    return;
  }

  // Thin facet edge wires
  vec3 widths = fwidth(vBary);
  vec3 aa = smoothstep(vec3(0.0), widths * uLineWidth, vBary);
  vec3 edges = (1.0 - aa) * vEdgeMask;
  float wire = max(max(edges.x, edges.y), edges.z);

  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamera - vPosition);
  vec3 L = normalize(vec3(0.35, -0.65, 0.75));

  float facing = abs(dot(N, V));
  float NdotL = max(dot(N, L), 0.0);

  // Scan line highlight
  float laser = exp(-pow((vPosition.z - uScanZ) / 0.0028, 2.0));
  vec3 cyan = vec3(0.25, 0.78, 0.94);
  vec3 scanGlow = cyan * (1.65 + laser * 2.2);

  // Original E01 reveal field; the shared mesh only supplies geometry and finish.
  vec3 dPos = vPosition - uColorAnchor;
  float baseDist = length(dPos);
  float subtleMod = sin(dot(vPosition, vec3(12.0, 9.0, 15.0))) * 0.002;
  float distanceOnSurface = baseDist + subtleMod;
  float colorAmount = uColored * (1.0 - smoothstep(uColorRadius - 0.009, uColorRadius + 0.009, distanceOnSurface));

  vec3 blackBismuth=evalBlackBismuth(vPosition,vNormal,uCamera,vBary,vEdgeMask,vEdgeAltitude,vec3(0.),0.,vec3(0.));
  // Material reveal advancing front line
  float front = (1.0 - smoothstep(0.003, 0.018, abs(distanceOnSurface - uColorRadius))) * uColored;
  float alpha = mix(max(wire * 0.88, laser * 0.92), 1.0, colorAmount);

  if (alpha < 0.015) discard;

  vec3 finalColor = mix(scanGlow, blackBismuth, colorAmount) + cyan * front * 0.35;
  outColor = vec4(finalColor, alpha);
}`;

function shader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
  return s;
}

const edgeMasks = ensureEdgeMasks(mesh);

const groundVert = `#version 300 es
precision highp float;
in vec3 aPosition;
in vec3 aNormal;
in vec2 aUv;
in float aArrival;
in vec3 aPigment;

uniform mat4 uMvp;

out vec3 vPosition;
out vec3 vNormal;
out vec2 vUv;
out float vArrival;
out vec3 vPigment;

void main() {
  vPosition = aPosition;
  vNormal = aNormal;
  vUv = aUv;
  vArrival = aArrival;
  vPigment = aPigment;
  gl_Position = uMvp * vec4(aPosition, 1.0);
}`;

const groundFrag = `#version 300 es
precision highp float;

in vec3 vPosition;
in vec3 vNormal;
in vec2 vUv;
in float vArrival;
in vec3 vPigment;

uniform float uTime;
uniform sampler2D uCavityTexture;
uniform vec3 uCamera;

out vec4 outColor;

void main() {
  if (vPosition.z > 0.0) discard;
  vec3 ray = vPosition - uCamera;
  if (abs(ray.z) < 0.0001) discard;
  float floorT = -uCamera.z / ray.z;
  vec2 floorXY = uCamera.xy + ray.xy * floorT;
  if (floorT <= 0.0 || floorT > 1.0 || length(floorXY) > 0.40) discard;

  float age = uTime - vArrival;
  if (age <= 0.0 && uTime < 4250.0) discard;

  float fade = smoothstep(0.0, 120.0, age);
  vec3 rock = texture(uCavityTexture, vUv).rgb;
  vec3 n = normalize(vNormal);
  float lit = 0.50 + 0.50 * max(dot(n, normalize(vec3(0.4, -0.7, 1.0))), 0.0);

  // Calmed cold grayscale + cold blue tone, eliminating warm pigment
  float luminance = dot(rock, vec3(0.2126, 0.7152, 0.0722));
  rock = mix(vec3(luminance), vec3(0.05, 0.10, 0.18), 0.35);

  float depthLight = mix(1.0, 0.40, clamp(-vPosition.z / 0.42, 0.0, 1.0));
  float contact = 1.0 - 0.32 * (1.0 - smoothstep(0.17, 0.26, length(vPosition.xy))) * smoothstep(0.28, 0.36, -vPosition.z);
  vec3 rockLit = rock * lit * 1.35 * depthLight * contact;

  vec3 dyed = mix(rockLit, rockLit * (vPigment * 1.5 + vec3(0.05, 0.10, 0.15)), 0.25);
  float front = exp(-pow((age - 40.0) / 60.0, 2.0));
  vec3 color = dyed + vec3(0.10, 0.28, 0.36) * front * 0.18;
  float context = uTime >= 4250.0 ? smoothstep(4250.0, 4800.0, uTime) * 0.12 : 0.0;

  outColor = vec4(mix(vec3(luminance) * 0.18, color, fade), max(context, fade * 0.95));
}`;

function mountGround(gl) {
  const vs = shader(gl, gl.VERTEX_SHADER, groundVert);
  const fs = shader(gl, gl.FRAGMENT_SHADER, groundFrag);
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));

  gl.useProgram(program);
  const buffers = [];
  const attrs = [
    ['aPosition', 3, cavityMesh.positions],
    ['aNormal', 3, cavityMesh.normals],
    ['aUv', 2, cavityMesh.uvs],
    ['aArrival', 1, cavityArrivals],
    ['aPigment', 3, cavityColors]
  ];
  for (const [name, size, data] of attrs) {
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
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cavityTextureImage);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uMvp'), false, new Float32Array(mesh.mvp));
  gl.uniform3fv(gl.getUniformLocation(program, 'uCamera'), new Float32Array(mesh.camera));
  gl.uniform1i(gl.getUniformLocation(program, 'uCavityTexture'), 0);

  return { program, vs, fs, buffers, texture, count: cavityMesh.positions.length / 3 };
}

function bindAttributes(gl, program, items) {
  gl.useProgram(program);
  for (const [name, size, buffer] of items) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const loc = gl.getAttribLocation(program, name);
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    }
  }
}

function mount(host) {
  host.innerHTML = `<div class="e01-scan" style="position:relative;width:100%;height:100%;background:#05070D;overflow:hidden;">
  <img src="/assets/E01/v1/covered.png" alt="地表面。地下は解析線として透視" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;filter:brightness(.18) saturate(.2);">
  <svg class="e01-analysis-field" viewBox="0 0 640 480" style="position:absolute;inset:0;width:100%;height:100%;" aria-label="床面と走査レーザーの解析線"><path class="e01-ground-trace" fill="none" stroke="#00f0ff" stroke-width=".9" pathLength="1"/><path class="e01-ground-ticks" fill="none" stroke="#00f0ff" stroke-width=".6"/><circle class="e01-trace-head" r="1.8" fill="#d8fcff"/><path class="e01-laser-beam" fill="none" stroke="#bff7ff" stroke-width=".6"/><path class="e01-laser-plane" fill="#00f0ff" fill-opacity=".018" stroke="#aff7ff" stroke-width="1.1"/><path class="e01-depth-guides" fill="none" stroke="#79ccdd" stroke-width=".5"/></svg>
  <canvas width="640" height="480" style="position:absolute;inset:0;width:100%;height:100%;" aria-label="共通Black Bismuthモデルを走査するBrowser模型"></canvas>
  <div class="e01-hud" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);pointer-events:none;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;width:clamp(160px,28vw,260px);opacity:0;transition:none;">
  <span class="e01-hud-text" style="color:#d8fcff;font-family:monospace;font-size:clamp(14px,1.8vw,24px);font-weight:600;letter-spacing:0.20em;white-space:nowrap;text-shadow:0 0 8px rgba(0,240,255,0.45);"></span>
  <div class="e01-hud-gauge-track" style="width:clamp(120px,22vw,220px);height:2px;background:rgba(20,35,50,0.60);margin-top:8px;border-radius:1px;overflow:hidden;box-shadow:0 0 4px rgba(0,0,0,0.35);">
  <div class="e01-hud-gauge-fill" style="height:100%;background:#00f0ff;width:0%;box-shadow:0 0 6px rgba(0,240,255,0.60);"></div>
  </div>
  </div>
  <div class="e01-depth" style="display:none;position:absolute;left:3%;top:25%;width:120px;background:#05070Ded;border:1px solid #1f384d;border-radius:4px;color:#dbf7ff;padding:7px;font:11px/1.5 sans-serif;">床面 0cm<hr style="border:0;border-top:1px solid #36758b;"><div style="border-left:1px dashed #36758b;height:36px;margin-left:8px;padding-left:8px;">↓ 地下</div>物質中心 −25cm<br>物理的なヘリなし</div></div>`;

  const canvas = host.querySelector('canvas');
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: true });
  if (!gl) throw Error('WebGL2 unavailable: E01 requires actual mesh rendering');

  const vs = shader(gl, gl.VERTEX_SHADER, vert);
  const fs = shader(gl, gl.FRAGMENT_SHADER, frag);
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));

  gl.useProgram(program);
  const buffers = [];
  for (const [name, size, data] of [
    ['aPosition', 3, mesh.positions],
    ['aNormal', 3, mesh.normals],
    ['aBary', 3, mesh.barycentric],
    ['aEdgeMask', 3, edgeMasks],
    ['aUv', 2, mesh.uvs],
    ['aEdgeAltitude',3,ensureEdgeAltitudes(mesh)]
  ]) {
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

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, textureImage);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  gl.uniformMatrix4fv(gl.getUniformLocation(program, 'uMvp'), false, new Float32Array(mesh.mvp));
  gl.uniform3fv(gl.getUniformLocation(program, 'uCamera'), new Float32Array(mesh.camera));
  gl.uniform3fv(gl.getUniformLocation(program, 'uColorAnchor'), new Float32Array(E01_REVEAL_ORIGIN));

  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  const ground = mountGround(gl);
  const inst = { ground, gl, program, texture, buffers, vs, fs, root: host.querySelector('.e01-scan'), count: mesh.positions.length / 3 };
  instances.set(host, inst);
  host.dataset.gpuResources = '1';
  return inst;
}

export function render(host, { timeMs = 0, fixture = 'standard', reducedMotion = false }) {
  const inst = instances.get(host) || mount(host);
  const { gl, program, root } = inst;
  const canvas = root.querySelector('canvas');
  const cssWidth = Math.max(1, host.clientWidth);
  const width = Math.min(1920, Math.max(320, Math.round(cssWidth * Math.min(2, devicePixelRatio || 1))));
  const height = Math.round(width * 0.75);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const t = reducedMotion ? durationMs : Math.max(0, Math.min(durationMs, timeMs));

  // Timings:
  // 0-700ms: floor analysis
  // 700-3500ms: top-to-bottom laser scan
  // 3500-4100ms: type COMPLETED
  // 4100-4250ms: hold
  // 4250ms+: Black Bismuth material reveal with accelerating front
  const qScan = Math.max(0, Math.min(1, (t - 700) / 2800));
  const scan = reducedMotion ? 1 : qScan * qScan * (3 - 2 * qScan);

  let colorRadius = -0.018;
  const maxRadiusLimit = E01_REVEAL_MAX_RADIUS + 0.047;
  if (reducedMotion) {
    colorRadius = maxRadiusLimit;
  } else if (t >= 4250) {
    const s = (t - 4250) / 1000;
    const d = 0.10 * s + 0.5 * 0.48 * s * s;
    colorRadius = Math.min(maxRadiusLimit, -0.018 + d);
  }

  bindAttributes(gl, program, [
    ['aPosition', 3, inst.buffers[0]],
    ['aNormal', 3, inst.buffers[1]],
    ['aBary', 3, inst.buffers[2]],
    ['aEdgeMask', 3, inst.buffers[3]],
    ['aUv', 2, inst.buffers[4]],
    ['aEdgeAltitude',3,inst.buffers[5]]
  ]);
  gl.uniform1f(gl.getUniformLocation(program, 'uScanZ'), -0.4 * scan);
  gl.uniform1f(gl.getUniformLocation(program, 'uColorRadius'), colorRadius);
  gl.uniform1f(gl.getUniformLocation(program, 'uColored'), reducedMotion || t >= 4250 ? 1 : 0);
  gl.uniform1f(gl.getUniformLocation(program, 'uLineWidth'), 1.05 * width / cssWidth);
  gl.viewport(0, 0, width, height);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  // Underground cavity
  const g = inst.ground;
  bindAttributes(gl, g.program, [
    ['aPosition', 3, g.buffers[0]],
    ['aNormal', 3, g.buffers[1]],
    ['aUv', 2, g.buffers[2]],
    ['aArrival', 1, g.buffers[3]],
    ['aPigment', 3, g.buffers[4]]
  ]);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, g.texture);
  gl.uniform1f(gl.getUniformLocation(g.program, 'uTime'), t);
  gl.disable(gl.CULL_FACE);
  gl.drawArrays(gl.TRIANGLES, 0, g.count);
  gl.enable(gl.CULL_FACE);

  // Depth pass & mesh render
  bindAttributes(gl, program, [
    ['aPosition', 3, inst.buffers[0]],
    ['aNormal', 3, inst.buffers[1]],
    ['aBary', 3, inst.buffers[2]],
    ['aEdgeMask', 3, inst.buffers[3]],
    ['aUv', 2, inst.buffers[4]],
    ['aEdgeAltitude',3,inst.buffers[5]]
  ]);
  gl.bindTexture(gl.TEXTURE_2D, inst.texture);

  gl.colorMask(false, false, false, false);
  gl.depthMask(true);
  gl.depthFunc(gl.LESS);
  gl.uniform1f(gl.getUniformLocation(program, 'uDepthOnly'), 1);
  gl.drawArrays(gl.TRIANGLES, 0, inst.count);

  gl.colorMask(true, true, true, true);
  gl.depthMask(false);
  gl.depthFunc(gl.LEQUAL);
  gl.uniform1f(gl.getUniformLocation(program, 'uDepthOnly'), 0);
  gl.drawArrays(gl.TRIANGLES, 0, inst.count);
  gl.depthMask(true);

  // Projection HUD vector overlays
  const m = mesh.mvp;
  const project = (x, y, z) => {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w * 320 + 320, 240 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * 240];
  };
  const circle = z => Array.from({ length: 97 }, (_, i) => {
    const a = i / 96 * Math.PI * 2;
    const p = project(Math.cos(a) * 0.4, Math.sin(a) * 0.4, z);
    return (i ? 'L' : 'M') + p.map(n => n.toFixed(2)).join(' ');
  }).join('');

  const field = root.querySelector('.e01-analysis-field');
  const groundPath = field.querySelector('.e01-ground-trace');
  groundPath.setAttribute('d', circle(0));
  groundPath.style.strokeDasharray = '1';
  const groundProgress = reducedMotion ? 1 : Math.min(1, t / 700);
  groundPath.style.strokeDashoffset = String(1 - groundProgress);
  groundPath.style.opacity = String(0.15 + 0.55 * groundProgress);

  const plane = field.querySelector('.e01-laser-plane');
  plane.setAttribute('d', circle(-0.4 * scan));
  plane.style.opacity = String(!reducedMotion && t >= 700 && t <= 3500 ? 0.75 : 0);

  const ticks = field.querySelector('.e01-ground-ticks');
  ticks.setAttribute('d', Array.from({ length: Math.floor(12 * groundProgress) }, (_, i) => {
    const a = i * Math.PI / 6;
    const p = project(Math.cos(a) * 0.393, Math.sin(a) * 0.393, 0);
    const r = project(Math.cos(a) * 0.407, Math.sin(a) * 0.407, 0);
    return 'M' + p.join(' ') + 'L' + r.join(' ');
  }).join(''));
  ticks.style.opacity = '0.45';

  const head = field.querySelector('.e01-trace-head');
  const headPoint = project(Math.cos(groundProgress * Math.PI * 2) * 0.4, Math.sin(groundProgress * Math.PI * 2) * 0.4, 0);
  head.setAttribute('cx', headPoint[0]);
  head.setAttribute('cy', headPoint[1]);
  head.style.opacity = !reducedMotion && t > 0 && t < 700 ? '1' : '0';

  const beam = field.querySelector('.e01-laser-beam');
  const origin = project(0, 0, 0.15);
  beam.setAttribute('d', [Math.PI / 4, Math.PI * 3 / 4, Math.PI * 5 / 4, Math.PI * 7 / 4].map(a => {
    const p = project(Math.cos(a) * 0.4, Math.sin(a) * 0.4, -0.4 * scan);
    return 'M' + origin.join(' ') + 'L' + p.join(' ');
  }).join(''));
  beam.style.opacity = String(!reducedMotion && t >= 700 && t <= 3500 ? 0.13 * Math.sin(Math.PI * qScan) : 0);

  const guides = field.querySelector('.e01-depth-guides');
  guides.setAttribute('d', [0, Math.PI / 2, Math.PI, Math.PI * 1.5].map(a => {
    const p = project(Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0);
    const r = project(Math.cos(a) * 0.4, Math.sin(a) * 0.4, -0.4 * scan);
    return 'M' + p.join(' ') + 'L' + r.join(' ');
  }).join(''));
  guides.style.opacity = String(0.25 * scan);

  // HUD
  const hud = root.querySelector('.e01-hud');
  const hudText = root.querySelector('.e01-hud-text');
  const hudGaugeTrack = root.querySelector('.e01-hud-gauge-track');
  const hudGaugeFill = root.querySelector('.e01-hud-gauge-fill');

  if (reducedMotion) {
    hud.style.opacity = '0.70';
    hudText.textContent = 'COMPLETED';
    hudGaugeTrack.style.display = 'block';
    hudGaugeFill.style.width = '100%';
  } else if (t < 4250) {
    hud.style.opacity = '0.70';
    if (t < 3500) {
      hudText.textContent = 'SCANNING...';
      hudGaugeTrack.style.display = 'block';
      hudGaugeFill.style.width = `${Math.round(scan * 100)}%`;
    } else if (t < 4100) {
      const full = 'COMPLETED';
      const count = Math.min(9, Math.floor((t - 3500) / (600 / 9)) + 1);
      hudText.textContent = full.slice(0, count);
      hudGaugeTrack.style.display = 'block';
      hudGaugeFill.style.width = '100%';
    } else {
      hudText.textContent = 'COMPLETED';
      hudGaugeTrack.style.display = 'block';
      hudGaugeFill.style.width = '100%';
    }
  } else if (t < 4430) {
    const fadeOut = Math.max(0, 1 - (t - 4250) / 180);
    hud.style.opacity = (0.70 * fadeOut).toFixed(3);
    hudText.textContent = 'COMPLETED';
    hudGaugeTrack.style.display = 'block';
    hudGaugeFill.style.width = '100%';
  } else {
    hudText.textContent = 'COMPLETED';
    hud.style.opacity = '0';
    hudGaugeTrack.style.display = 'none';
  }

  root.querySelector('.e01-depth').style.display = fixture === 'depth-section' ? 'block' : 'none';
  root.dataset.continuationVersion = 'E01-v9-restored-reveal';
  root.dataset.colorAnchor = JSON.stringify(E01_REVEAL_ORIGIN);
  root.dataset.scanProgress = scan.toFixed(3);
  root.dataset.colorRadius = colorRadius.toFixed(4);
  root.dataset.phase = t < 3500 ? 'SCANNING' : t < 4250 ? 'COMPLETED' : t < cavityArrivalMax + 120 ? 'RESTORING' : 'REVEALED';
  root.dataset.cavityArrivalMinMs = cavityArrivalMin.toFixed(1);
  root.dataset.cavityArrivalMaxMs = cavityArrivalMax.toFixed(1);
  root.dataset.reducedMotion = String(reducedMotion);
}

export function dispose(host) {
  const inst = instances.get(host);
  if (!inst) return;
  const { gl } = inst;
  inst.ground.buffers.forEach(b => gl.deleteBuffer(b));
  gl.deleteShader(inst.ground.vs);
  gl.deleteShader(inst.ground.fs);
  gl.deleteProgram(inst.ground.program);
  gl.deleteTexture(inst.ground.texture);
  inst.buffers.forEach(b => gl.deleteBuffer(b));
  gl.deleteTexture(inst.texture);
  gl.deleteShader(inst.vs);
  gl.deleteShader(inst.fs);
  gl.deleteProgram(inst.program);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  instances.delete(host);
  host.dataset.gpuResources = '0';
  host.replaceChildren();
}
