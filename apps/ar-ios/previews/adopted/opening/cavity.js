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
export const cavityCompleteMs=Math.ceil(cavityArrivalMax+160);

const vertex='#version 300 es\nprecision highp float;\nin vec3 aPosition;\nin vec3 aNormal;\nin vec2 aUv;\nin float aArrival;\nin vec3 aPigment;\n\nuniform mat4 uMvp;\n\nout vec3 vPosition;\nout vec3 vNormal;\nout vec2 vUv;\nout float vArrival;\nout vec3 vPigment;\n\nvoid main() {\n  vPosition = aPosition;\n  vNormal = aNormal;\n  vUv = aUv;\n  vArrival = aArrival;\n  vPigment = aPigment;\n  gl_Position = uMvp * vec4(aPosition, 1.0);\n}';
const fragment='#version 300 es\nprecision highp float;\n\nin vec3 vPosition;\nin vec3 vNormal;\nin vec2 vUv;\nin float vArrival;\nin vec3 vPigment;\n\nuniform float uTime;uniform float uFade;uniform float uMetadata;\nuniform sampler2D uCavityTexture;\nuniform vec3 uCamera;\n\nout vec4 outColor;\n\nvoid main() {\n  if (vPosition.z > 0.0) discard;\n  vec3 ray = vPosition - uCamera;\n  if (abs(ray.z) < 0.0001) discard;\n  float floorT = -uCamera.z / ray.z;\n  vec2 floorXY = uCamera.xy + ray.xy * floorT;\n  if (floorT <= 0.0 || floorT > 1.0 || length(floorXY) > 0.40) discard;\n\n  float age = uTime - vArrival;\n  if (age <= 0.0 && uTime < 4250.0) discard;\n\n  float fade = smoothstep(0.0, 120.0, age);\n  vec3 rock = texture(uCavityTexture, vUv).rgb;\n  vec3 n = normalize(vNormal);\n  float lit = 0.50 + 0.50 * max(dot(n, normalize(vec3(0.4, -0.7, 1.0))), 0.0);\n\n  // Calmed cold grayscale + cold blue tone, eliminating warm pigment\n  float luminance = dot(rock, vec3(0.2126, 0.7152, 0.0722));\n  rock = mix(vec3(luminance), vec3(0.05, 0.10, 0.18), 0.35);\n\n  float depthLight = mix(1.0, 0.40, clamp(-vPosition.z / 0.42, 0.0, 1.0));\n  float contact = 1.0 - 0.32 * (1.0 - smoothstep(0.17, 0.26, length(vPosition.xy))) * smoothstep(0.28, 0.36, -vPosition.z);\n  vec3 rockLit = rock * lit * 1.35 * depthLight * contact;\n\n  vec3 dyed = mix(rockLit, rockLit * (vPigment * 1.5 + vec3(0.05, 0.10, 0.15)), 0.25);\n  float front = exp(-pow((age - 40.0) / 60.0, 2.0));\n  vec3 color = dyed + vec3(0.10, 0.28, 0.36) * front * 0.18;\n  float context = uTime >= 4250.0 ? smoothstep(4250.0, 4800.0, uTime) * 0.12 : 0.0;\n\n  vec3 painted=mix(vec3(luminance)*0.18,color,fade);\n  outColor=vec4(uMetadata>0.5?painted*0.95:painted,uMetadata>0.5?0.25:max(context,fade*0.95)*uFade);\n}';
export function createCavity(gl){
const make=(type,src)=>{const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s},vs=make(gl.VERTEX_SHADER,vertex),fs=make(gl.FRAGMENT_SHADER,fragment),program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);const vao=gl.createVertexArray();gl.bindVertexArray(vao);const buffers=[];
for(const [name,size,data]of [['aPosition',3,cavityMesh.positions],['aNormal',3,cavityMesh.normals],['aUv',2,cavityMesh.uvs],['aArrival',1,cavityArrivals],['aPigment',3,cavityColors]]){const b=gl.createBuffer();buffers.push(b);gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);const loc=gl.getAttribLocation(program,name);if(loc>=0){gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,0,0)}}
const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,cavityTextureImage);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);const loc=Object.fromEntries(['uMvp','uCamera','uTime','uFade','uMetadata','uCavityTexture'].map(n=>[n,gl.getUniformLocation(program,n)]));
return{draw({mvp,eye,timeMs,fade=1,metadata=false}){if(fade<=0)return;gl.useProgram(program);gl.bindVertexArray(vao);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.uniform1i(loc.uCavityTexture,0);gl.uniformMatrix4fv(loc.uMvp,false,new Float32Array(mvp));gl.uniform3fv(loc.uCamera,new Float32Array(eye));gl.uniform1f(loc.uTime,timeMs);gl.uniform1f(loc.uFade,fade);gl.uniform1f(loc.uMetadata,metadata?1:0);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);if(metadata)gl.disable(gl.BLEND);const cull=gl.isEnabled(gl.CULL_FACE);gl.disable(gl.CULL_FACE);gl.depthMask(false);gl.drawArrays(gl.TRIANGLES,0,cavityCount);gl.depthMask(true);if(cull)gl.enable(gl.CULL_FACE)},dispose(){buffers.forEach(b=>gl.deleteBuffer(b));gl.deleteVertexArray(vao);gl.deleteProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);gl.deleteTexture(texture)}}}
