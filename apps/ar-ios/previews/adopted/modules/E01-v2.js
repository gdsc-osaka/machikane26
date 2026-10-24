// Actual Draft04 mesh + UV exported by Sol via Blender MCP. Fixed-view Browser model.
export const durationMs=8000;
export const loopHoldMs=2000;
export const fixtures=['standard','depth-section'];
const base='/assets/E01/v2/';
const response=await fetch(base+'mesh.json');
if(!response.ok) throw Error('E01 mesh HTTP '+response.status);
const mesh=await response.json();
const textureImage=await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('E01 base texture unavailable'));i.src=base+'base-color.png';});
const instances=new WeakMap();
const vert=`#version 300 es
precision highp float;
in vec3 aPosition;in vec3 aNormal;in vec3 aBary;in vec2 aUv;
uniform mat4 uMvp;out vec3 vPosition;out vec3 vNormal;out vec3 vBary;out vec2 vUv;
void main(){vPosition=aPosition;vNormal=aNormal;vBary=aBary;vUv=aUv;gl_Position=uMvp*vec4(aPosition,1.);}`;
const frag=`#version 300 es
precision highp float;
in vec3 vPosition;in vec3 vNormal;in vec3 vBary;in vec2 vUv;
uniform sampler2D uTexture;uniform float uScanZ;uniform float uColorRadius;uniform float uColored;uniform vec3 uCamera;uniform vec3 uColorAnchor;
out vec4 outColor;
void main(){
 if(vPosition.z>0.||vPosition.z<uScanZ) discard;
 vec3 widths=fwidth(vBary);vec3 aa=smoothstep(vec3(0.),widths*1.05,vBary);
 float wire=1.-min(min(aa.x,aa.y),aa.z);
 vec3 n=normalize(vNormal),view=normalize(uCamera-vPosition);
 float lit=.28+.72*max(dot(n,normalize(vec3(.4,-.7,1.))),0.);
 float rim=pow(1.-max(dot(n,view),0.),3.);
 vec3 neutral=vec3(.013,.040,.053)*(lit+.25);
 vec3 cyan=vec3(.25,.78,.94);
 vec3 scan=mix(neutral,cyan,wire*.82)+cyan*rim*.10;
 // Evaluate radial front in model coordinates on every actual surface fragment.
 float distanceOnSurface=length(vPosition-uColorAnchor);
 float colorAmount=uColored*(1.-smoothstep(uColorRadius-.012,uColorRadius+.012,distanceOnSurface));
 vec3 pigment=texture(uTexture,vUv).rgb;
 float spec=pow(max(dot(reflect(-normalize(vec3(.4,-.7,1.)),n),view),0.),22.);
 vec3 metal=pigment*lit+vec3(.22)*spec;
 float front=(1.-smoothstep(.003,.016,abs(distanceOnSurface-uColorRadius)))*uColored;
 outColor=vec4(mix(scan,metal,colorAmount)+cyan*front*.16,1.);
}`;
function shader(gl,type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
function mount(host){
 host.innerHTML=`<div class="e01-scan" style="position:relative;width:100%;height:100%;background:#0a1220;overflow:hidden;">
 <img src="${base}background.png" alt="Blenderで制作した床面と地下地層" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;">
 <canvas width="640" height="480" style="position:absolute;inset:0;width:100%;height:100%;" aria-label="採用した59結晶・母岩の実メッシュを走査するBrowser模型"></canvas>
 <img class="e01-covered" src="/assets/E01/v1/covered.png" alt="走査前の床面" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;">
 <div style="position:absolute;left:3%;top:3%;right:3%;display:flex;justify-content:space-between;gap:8px;align-items:start;">
 <span style="background:#071421dd;border:1px solid #36758b;border-radius:4px;padding:6px 8px;color:#b3eeff;font:600 clamp(11px,1.1vw,14px)/1.3 sans-serif;">X-RAY<br><span style="font-size:10px;font-weight:400;">床下観測</span></span>
 <div style="width:43%;max-width:210px;background:#071421ed;border:1px solid #36758b;border-radius:4px;padding:6px 8px;color:#dbf7ff;">
 <strong class="e01-state" style="font:600 clamp(11px,1.1vw,14px)/1.4 sans-serif;"></strong>
 <div style="height:3px;background:#253c4a;margin-top:6px;"><div class="e01-meter" style="height:100%;background:#89dfff;"></div></div>
 <span class="e01-progress" style="font:11px/1.8 monospace;"></span>
 </div></div>
 <div class="e01-depth" style="display:none;position:absolute;left:3%;top:25%;width:120px;background:#071421ed;border:1px solid #36758b;border-radius:4px;color:#dbf7ff;padding:7px;font:11px/1.5 sans-serif;">床面 0cm<hr style="border:0;border-top:1px solid #8bdaef;"><div style="border-left:1px dashed #8bdaef;height:36px;margin-left:8px;padding-left:8px;">↓ 地下</div>物質中心 −25cm<br>物理的なヘリなし</div>
 <div style="position:absolute;left:3%;bottom:3%;right:3%;background:#071421ed;border:1px solid #36758b;border-radius:4px;padding:6px 8px;color:#e1f5fc;font:clamp(11px,1.1vw,13px)/1.5 sans-serif;display:flex;justify-content:space-between;flex-wrap:wrap;gap:2px 10px;">
 <span class="e01-caption"></span><span>物質48cm · 中心−25cm · 走査径80cm</span></div></div>`;
 const canvas=host.querySelector('canvas'),gl=canvas.getContext('webgl2',{alpha:true,antialias:true,preserveDrawingBuffer:true});
 if(!gl) throw Error('WebGL2 unavailable: E01 requires actual mesh rendering');
 const vs=shader(gl,gl.VERTEX_SHADER,vert),fs=shader(gl,gl.FRAGMENT_SHADER,frag),program=gl.createProgram();
 gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
 gl.useProgram(program);const buffers=[];
 for(const [name,size,data] of [['aPosition',3,mesh.positions],['aNormal',3,mesh.normals],['aBary',3,mesh.barycentric],['aUv',2,mesh.uvs]]){const b=gl.createBuffer();buffers.push(b);gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);const loc=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,0,0);}
 const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,textureImage);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
 gl.uniformMatrix4fv(gl.getUniformLocation(program,'uMvp'),false,new Float32Array(mesh.mvp));gl.uniform3fv(gl.getUniformLocation(program,'uCamera'),new Float32Array(mesh.camera));
 gl.uniform3fv(gl.getUniformLocation(program,'uColorAnchor'),new Float32Array(mesh.colorAnchor));
 gl.enable(gl.DEPTH_TEST);gl.enable(gl.CULL_FACE);gl.clearColor(0,0,0,0);
 const inst={gl,program,texture,buffers,vs,fs,root:host.querySelector('.e01-scan'),count:mesh.positions.length/3};instances.set(host,inst);host.dataset.gpuResources='1';return inst;
}
export function render(host,{timeMs=0,fixture='standard',reducedMotion=false}){
 const inst=instances.get(host)||mount(host),{gl,program,root}=inst;
 const t=Math.max(0,Math.min(durationMs,timeMs));
 const scan=Math.max(0,Math.min(1,(t-400)/2800));
 const color=Math.max(0,Math.min(1,(t-3600)/2400));
 gl.useProgram(program);gl.uniform1f(gl.getUniformLocation(program,'uScanZ'),-.4*scan);gl.uniform1f(gl.getUniformLocation(program,'uColorRadius'),-.018+(mesh.colorMaxRadius+.018)*color);gl.uniform1f(gl.getUniformLocation(program,'uColored'),t>=3600?1:0);
 gl.viewport(0,0,640,480);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.drawArrays(gl.TRIANGLES,0,inst.count);
 root.querySelector('.e01-covered').style.opacity=String(Math.max(0,1-t/550));
 const state=t<400?'床面を捕捉':t<3200?'地下をスキャン中':t<3600?'スキャン完了':t<6000?'表面情報を復元中':'未知物質を検出';
 root.querySelector('.e01-state').textContent=state;
 root.querySelector('.e01-meter').style.width=`${Math.round(scan*100)}%`;
 root.querySelector('.e01-progress').textContent=t<3200?`SCAN ${Math.round(scan*100)}%`:'SCAN 100% · COMPLETE';
 root.querySelector('.e01-caption').textContent=t<3200?'地表から地下へ輪郭を走査':t<6000?'中央から表面へ色を復元':'床下の未知物質を観測';
 root.querySelector('.e01-depth').style.display=fixture==='depth-section'?'block':'none';
 root.dataset.scanProgress=scan.toFixed(3);root.dataset.colorProgress=color.toFixed(3);root.dataset.reducedMotion=String(reducedMotion);
}
export function dispose(host){const inst=instances.get(host);if(!inst)return;const {gl}=inst;inst.buffers.forEach(b=>gl.deleteBuffer(b));gl.deleteTexture(inst.texture);gl.deleteShader(inst.vs);gl.deleteShader(inst.fs);gl.deleteProgram(inst.program);gl.getExtension('WEBGL_lose_context')?.loseContext();instances.delete(host);host.dataset.gpuResources='0';}
