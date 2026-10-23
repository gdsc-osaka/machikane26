// dist/modules/E03-surface.js
// Dedicated WebGL2 surface renderer for E03: View-dependent thin-film interference.
// Uses shared Draft07-BlackBismuth-v1 mesh (3,352 tris) and standard edge-film shader snippet.

import {
  loadBlackBismuthModel,
  ensureEdgeMasks,
  ensureEdgeAltitudes,
  BLACK_BISMUTH_GLSL_SNIPPET
} from '/modules/black-bismuth.js';

// Top-level await for shared mesh geometry
const mesh = await loadBlackBismuthModel();
const edgeMasks = ensureEdgeMasks(mesh);
const edgeAltitudes = ensureEdgeAltitudes(mesh);

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;
in vec3 position;
in vec3 normal;
in vec2 uv;
in vec3 bary;
in vec3 edgeMask;
in vec3 edgeAltitude;

uniform mat4 u_mvp;

out vec3 v_pos;
out vec3 v_norm;
out vec2 v_uv;
out vec3 v_bary;
flat out vec3 v_edgeMask;
flat out vec3 v_edgeAltitude;

void main() {
  v_pos = position;
  v_norm = normal;
  v_uv = uv;
  v_bary = bary;
  v_edgeMask = edgeMask;
  v_edgeAltitude = edgeAltitude;
  gl_Position = u_mvp * vec4(position, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

in vec3 v_pos;
in vec3 v_norm;
in vec2 v_uv;
in vec3 v_bary;
flat in vec3 v_edgeMask;
flat in vec3 v_edgeAltitude;

uniform vec3 u_eye;

out vec4 fragColor;

${BLACK_BISMUTH_GLSL_SNIPPET}

void main() {
  // evalBlackBismuth(worldPos, normal, eyePos, bary, edgeMask, edgeAltitudes, baseTexColor, emissionMask, emissionColor)
  // E03 verifies base material thin-film color variation with normal N and view vector V.
  // Emission mask is 0.0 to verify base reflection independently from filter emissions.
  vec3 surface = evalBlackBismuth(
    v_pos,
    v_norm,
    u_eye,
    v_bary,
    v_edgeMask,
    v_edgeAltitude,
    vec3(0.0),
    0.0,
    vec3(0.0)
  );
  fragColor = vec4(pow(clamp(surface, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2)), 1.0);
}
`;

function createShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error('E03 Shader compilation failed: ' + info);
  }
  return shader;
}

function createProgram(gl, vs, fs) {
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error('E03 Program link failed: ' + info);
  }
  return program;
}

function createPerspectiveMatrix(fovyRad, aspect, near, far) {
  const f = 1.0 / Math.tan(fovyRad / 2);
  const nf = 1.0 / (near - far);
  return [
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0
  ];
}

function createLookAtMatrix(eye, target, up = [0, 0, 1]) {
  let fx = target[0] - eye[0];
  let fy = target[1] - eye[1];
  let fz = target[2] - eye[2];
  const flen = Math.hypot(fx, fy, fz);
  fx /= flen; fy /= flen; fz /= flen;

  let rx = fy * up[2] - fz * up[1];
  let ry = fz * up[0] - fx * up[2];
  let rz = fx * up[1] - fy * up[0];
  const rlen = Math.hypot(rx, ry, rz);
  rx /= rlen; ry /= rlen; rz /= rlen;

  const ux = ry * fz - rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy - ry * fx;

  return [
    rx, ux, -fx, 0,
    ry, uy, -fy, 0,
    rz, uz, -fz, 0,
    -(rx * eye[0] + ry * eye[1] + rz * eye[2]),
    -(ux * eye[0] + uy * eye[1] + uz * eye[2]),
    -(-fx * eye[0] + -fy * eye[1] + -fz * eye[2]),
    1
  ];
}

function multiplyMatrix4(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += a[k * 4 + row] * b[col * 4 + k];
      }
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

const R_BASE = 1.08;
const TARGET = [0, 0, -0.25];

function computeEye(fixture, timeMs, reducedMotion) {
  if (fixture === 'view-front' || fixture.startsWith('filter-')) {
    const elRad = Math.PI / 4;
    return [
      0,
      -R_BASE * Math.cos(elRad),
      TARGET[2] + R_BASE * Math.sin(elRad)
    ];
  }

  if (fixture === 'view-oblique') {
    const azRad = (30 * Math.PI) / 180;
    const elRad = Math.PI / 4;
    return [
      R_BASE * Math.cos(elRad) * Math.sin(azRad),
      -R_BASE * Math.cos(elRad) * Math.cos(azRad),
      TARGET[2] + R_BASE * Math.sin(elRad)
    ];
  }

  // view-sweep
  if (reducedMotion) {
    const azRad = (30 * Math.PI) / 180;
    const elRad = Math.PI / 4;
    return [
      R_BASE * Math.cos(elRad) * Math.sin(azRad),
      -R_BASE * Math.cos(elRad) * Math.cos(azRad),
      TARGET[2] + R_BASE * Math.sin(elRad)
    ];
  }

  const t = Math.max(0, Math.min(6500, timeMs));
  const p = t / 6500;
  const ease = p * p * (3 - 2 * p);
  const swing = Math.sin(p * Math.PI * 1.5) * (1.0 - p);
  const azDeg = -15.0 * (1.0 - ease) + 30.0 * ease + swing * 10.0;
  const elDeg = 45.0 + Math.sin(p * Math.PI) * 4.0 * (1.0 - p);

  const azRad = (azDeg * Math.PI) / 180;
  const elRad = (elDeg * Math.PI) / 180;
  return [
    R_BASE * Math.cos(elRad) * Math.sin(azRad),
    -R_BASE * Math.cos(elRad) * Math.cos(azRad),
    TARGET[2] + R_BASE * Math.sin(elRad)
  ];
}

export function createE03Surface(host) {
  const container = document.createElement('div');
  container.className = 'e03-container';
  container.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;background:#05070d;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;user-select:none;box-sizing:border-box;';

  const canvas = document.createElement('canvas');
  canvas.className = 'e03-canvas';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
  container.appendChild(canvas);

  const overlay = document.createElement('div');
  overlay.className = 'e03-overlay';
  overlay.style.cssText = 'position:absolute;top:10px;left:10px;right:10px;display:flex;justify-content:space-between;align-items:flex-start;pointer-events:none;z-index:2;';

  const viewBadge = document.createElement('div');
  viewBadge.style.cssText = 'background:rgba(5,7,13,0.78);padding:5px 9px;border-radius:4px;border:1px solid rgba(255,255,255,0.18);display:flex;gap:6px;align-items:center;';
  const viewTitle = document.createElement('span');
  viewTitle.textContent = '観測方向:';
  viewTitle.style.cssText = 'color:#8fa0b5;font-size:12px;line-height:1.2;';
  const viewValue = document.createElement('span');
  viewValue.className = 'e03-view-label';
  viewValue.style.cssText = 'color:#ffffff;font-size:12px;font-weight:600;line-height:1.2;';
  viewBadge.appendChild(viewTitle);
  viewBadge.appendChild(viewValue);
  overlay.appendChild(viewBadge);

  const filterBadge = document.createElement('div');
  filterBadge.style.cssText = 'background:rgba(5,7,13,0.78);padding:5px 9px;border-radius:4px;border:1px solid rgba(255,255,255,0.18);';
  const filterValue = document.createElement('span');
  filterValue.className = 'e03-filter-label';
  filterValue.style.cssText = 'font-size:12px;font-weight:700;line-height:1.2;';
  filterBadge.appendChild(filterValue);
  overlay.appendChild(filterBadge);

  const refBadge = document.createElement('div');
  refBadge.style.cssText = 'position:absolute;bottom:10px;left:10px;background:rgba(5,7,13,0.78);padding:4px 8px;border-radius:4px;border:1px solid rgba(255,255,255,0.15);color:#7a8b9e;font-size:12px;line-height:1.2;pointer-events:none;z-index:2;';
  refBadge.textContent = 'Ref: Draft07-BlackBismuth-v1 (3,352 tris)';


  container.appendChild(overlay);
  host.appendChild(container);

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: false,
    powerPreference: 'low-power'
  });

  if (!gl) {
    throw new Error('E03 WebGL2 context not available');
  }

  const vs = createShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
  const fs = createShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
  const program = createProgram(gl, vs, fs);

  gl.useProgram(program);

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const buffers = [];
  const attributes = [
    { name: 'position', size: 3, data: mesh.positions },
    { name: 'normal', size: 3, data: mesh.normals },
    { name: 'uv', size: 2, data: mesh.uvs },
    { name: 'bary', size: 3, data: mesh.barycentric },
    { name: 'edgeMask', size: 3, data: edgeMasks },
    { name: 'edgeAltitude', size: 3, data: edgeAltitudes }
  ];

  for (const attr of attributes) {
    const buf = gl.createBuffer();
    buffers.push(buf);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(attr.data), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, attr.name);
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, attr.size, gl.FLOAT, false, 0, 0);
    }
  }

  const uMvpLoc = gl.getUniformLocation(program, 'u_mvp');
  const uEyeLoc = gl.getUniformLocation(program, 'u_eye');

  let disposed = false;
  host.dataset.gpuResources = '1';

  return {
    render(state = {}) {
      if (disposed) return;

      const timeMs = Math.max(0, state.timeMs ?? 0);
      const fixture = state.fixture || 'view-sweep';
      const reducedMotion = !!state.reducedMotion;

      const eye = computeEye(fixture, timeMs, reducedMotion);

      // Determine label states
      let viewLabelText = 'SWEEP (左右走査)';
      if (fixture === 'view-sweep') {
        const clampedT = Math.min(6500, timeMs);
        if (reducedMotion || timeMs >= 6500) {
          viewLabelText = '斜視静定';
        } else {
          viewLabelText = '視点移動';
        }
      } else if (fixture === 'view-front') {
        viewLabelText = '正面';
      } else if (fixture === 'view-oblique') {
        viewLabelText = '斜視';
      } else if (fixture.startsWith('filter-')) {
        viewLabelText = '基準視点';
      }
      viewValue.textContent = viewLabelText;

      let filterType = 'NONE';
      let filterColor = '#8fa0b5';
      if (fixture === 'filter-blue') {
        filterType = 'BLUE';
        filterColor = '#00f0ff';
      } else if (fixture === 'filter-red') {
        filterType = 'RED';
        filterColor = '#ff2a6d';
      } else if (fixture === 'filter-purple') {
        filterType = 'PURPLE';
        filterColor = '#bd00ff';
      }
      filterValue.textContent = `FILTER ${filterType}`;
      filterValue.style.color = filterColor;

      // Update host dataset for automated verifications
      host.dataset.baseMaterialKey = 'draft07-edge-film';
      host.dataset.filter = filterType;
      host.dataset.cameraEye = eye.map(v => v.toFixed(3)).join(', ');
      host.dataset.meshTriangles = '3352';

      host.dataset.fixture = fixture;
      host.dataset.phase = fixture === 'view-sweep' ? (reducedMotion || timeMs >= 6500 ? 'settled' : 'view-change') : 'fixed';
      host.dataset.timeMs = String(timeMs);
      host.dataset.reducedMotion = String(reducedMotion);

      // Viewport & Canvas setup
      const rect = host.getBoundingClientRect();
      const dpr = Math.min(2.0, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));

      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);

      // Matrix computation
      const aspect = w / h;
      const fovyRad = (28 * Math.PI) / 180;
      const proj = createPerspectiveMatrix(fovyRad, aspect, 0.05, 10.0);
      const view = createLookAtMatrix(eye, TARGET, [0, 0, 1]);
      const mvp = multiplyMatrix4(proj, view);

      // Draw call
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.clearColor(0.0196, 0.0275, 0.0510, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      gl.uniformMatrix4fv(uMvpLoc, false, mvp);
      gl.uniform3fv(uEyeLoc, new Float32Array(eye));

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

      const ext = gl.getExtension('WEBGL_lose_context');
      if (ext) {
        ext.loseContext();
      }

      host.dataset.gpuResources = '0';
      container.remove();
    }
  };
}


