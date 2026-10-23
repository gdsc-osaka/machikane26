// Actual Draft04 mesh + UV exported by Sol via Blender MCP. Fixed-view Browser model.
// E01-v6: Portal sidewalls with camera-ray X-Ray opening mask.
// Ground cavity and main mesh clipped by camera ray intersection with floor (z=0, radius 0.4m).
export const durationMs=13000;
export const loopHoldMs=2000;
export const fixtures=['standard','depth-section'];
const base='/assets/E01/v2/';
const response=await fetch(base+'mesh.json');
if(!response.ok) throw Error('E01 mesh HTTP '+response.status);
const mesh=await response.json();
const textureImage=await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('E01 base texture unavailable'));i.src=base+'base-color.png';});
const continuation=await (await fetch('/assets/E01/v5/continuation-field.json')).json();
const cavityRes=await fetch('/assets/E01/v5/cavity-mesh.json');
if(!cavityRes.ok) throw Error('E01 cavity mesh HTTP '+cavityRes.status);
const cavityMesh=await cavityRes.json();
const cavityTextureImage=await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('E01 cavity base texture unavailable'));i.src='/assets/E01/v5/cavity-base-color.png';});

const boundary=continuation.boundary;
const boundaryN=boundary.length;
const boundaryStep=(Math.PI*2)/boundaryN;
const cavityCount=cavityMesh.positions.length/3;
const cavityArrivals=new Float32Array(cavityCount);
const cavityColors=new Float32Array(cavityCount*3);
for(let i=0;i<cavityCount;i++){
 const x=cavityMesh.positions[i*3],y=cavityMesh.positions[i*3+1];
 const r=Math.hypot(x,y);
 let angle=Math.atan2(y,x);
 if(angle<0) angle+=Math.PI*2;
 const idxFloat=angle/boundaryStep;
 const i0=Math.floor(idxFloat)%boundaryN;
 const i1=(i0+1)%boundaryN;
 const tInterp=idxFloat-Math.floor(idxFloat);
 const b0=boundary[i0],b1=boundary[i1];
 const surfaceArrival=(1-tInterp)*b0.arrivalMs+tInterp*b1.arrivalMs;
 const boundRadius=(1-tInterp)*b0.radius+tInterp*b1.radius;
 cavityArrivals[i]=surfaceArrival+350+Math.max(0,r-boundRadius)/.09*1000;
 const c0=b0.boundaryPigmentRGB,c1=b1.boundaryPigmentRGB;
 cavityColors[i*3]=(1-tInterp)*c0[0]+tInterp*c1[0];
 cavityColors[i*3+1]=(1-tInterp)*c0[1]+tInterp*c1[1];
 cavityColors[i*3+2]=(1-tInterp)*c0[2]+tInterp*c1[2];
}
const instances=new WeakMap();

const vert=`#version 300 es
precision highp float;
in vec3 aPosition;in vec3 aNormal;in vec3 aBary;in vec3 aEdgeMask;in vec2 aUv;
uniform mat4 uMvp;out vec3 vPosition;out vec3 vNormal;out vec3 vBary;out vec3 vEdgeMask;out vec2 vUv;
void main(){vPosition=aPosition;vNormal=aNormal;vBary=aBary;vEdgeMask=aEdgeMask;vUv=aUv;gl_Position=uMvp*vec4(aPosition,1.);}`;

const frag=`#version 300 es
precision highp float;
in vec3 vPosition;in vec3 vNormal;in vec3 vBary;in vec3 vEdgeMask;in vec2 vUv;
uniform float uTime;uniform float uLineWidth;uniform float uDepthOnly;uniform sampler2D uTexture;uniform float uScanZ;uniform float uColorRadius;uniform float uColored;uniform vec3 uCamera;uniform vec3 uColorAnchor;
out vec4 outColor;
void main(){
 if(vPosition.z>0.||vPosition.z<uScanZ) discard;
 vec3 ray=vPosition-uCamera;
 if(abs(ray.z)<0.0001) discard;
 float floorT=-uCamera.z/ray.z;
 vec2 floorXY=uCamera.xy+ray.xy*floorT;
 if(floorT<=0.||floorT>1.||length(floorXY)>.4) discard;
 if(uDepthOnly>.5){outColor=vec4(0.);return;}
 vec3 widths=fwidth(vBary);vec3 aa=smoothstep(vec3(0.),widths*uLineWidth,vBary);
 vec3 edges=(1.-aa)*vEdgeMask;
 float wire=max(max(edges.x,edges.y),edges.z);
 vec3 n=normalize(vNormal),view=normalize(uCamera-vPosition);
 float lit=.28+.72*max(dot(n,normalize(vec3(.4,-.7,1.))),0.);
 // laser scan outline only during laser scanning
 float laser=exp(-pow((vPosition.z-uScanZ)/.0028,2.));
 vec3 cyan=vec3(.25,.78,.94);
 vec3 scan=cyan*(1.65+laser*2.2);
 // Evaluate coherent radial front in model coordinates on actual surface fragments.
 // Eliminates high-frequency sine waves and per-face normal discontinuous delays.
 // Uses gentle low-frequency spatial modulation <= 2mm, smoothstep width 18mm.
 vec3 dPos=vPosition-uColorAnchor;
 float baseDist=length(dPos);
 float subtleMod=sin(dot(vPosition,vec3(12.0,9.0,15.0)))*.002;
 float distanceOnSurface=baseDist+subtleMod;
 float colorAmount=uColored*(1.-smoothstep(uColorRadius-.009,uColorRadius+.009,distanceOnSurface));
 vec3 pigment=texture(uTexture,vUv).rgb;
 float spec=pow(max(dot(reflect(-normalize(vec3(.4,-.7,1.)),n),view),0.),22.);
 float fresnel=pow(1.-max(dot(n,view),0.),3.);
 vec3 metal=pigment*lit+vec3(.22)*spec+vec3(.10,.18,.20)*fresnel;
 float front=(1.-smoothstep(.003,.018,abs(distanceOnSurface-uColorRadius)))*uColored;
 float alpha=mix(max(wire*.88,laser*.92),1.,colorAmount);
 if(alpha<.015)discard;
 outColor=vec4(mix(scan,metal,colorAmount)+cyan*front*.35,alpha);
}`;

function shader(gl,type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}

// Keep physical facet edges; hide diagonals introduced by triangulation on a flat face.
const edgeMasks=new Float32Array(mesh.positions.length).fill(1);
const edgeOwners=new Map();
for(let offset=0;offset<mesh.positions.length;offset+=9){
 const p=[0,1,2].map(i=>mesh.positions.slice(offset+i*3,offset+i*3+3));
 const u=p[1].map((v,i)=>v-p[0][i]),v=p[2].map((x,i)=>x-p[0][i]);
 const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
 const length=Math.hypot(...n);if(length<1e-10)continue;const normal=n.map(x=>x/length);
 for(let edge=0;edge<3;edge++){
  const keys=[p[(edge+1)%3],p[(edge+2)%3]].map(point=>point.map(x=>x.toFixed(6)).join(',')).sort();
  const key=keys.join('|'),other=edgeOwners.get(key);
  if(other){
   const midpoint=p[(edge+1)%3].map((x,i)=>(x+p[(edge+2)%3][i])/2);
   const view=mesh.camera.map((x,i)=>x-midpoint[i]);
   const facing=normal.reduce((s,x,i)=>s+x*view[i],0),otherFacing=other.normal.reduce((s,x,i)=>s+x*view[i],0);
   const silhouette=facing*otherFacing<=0,crease=normal.reduce((s,x,i)=>s+x*other.normal[i],0);
   const weight=silhouette?1:crease>.96?0:Math.max(.55,Math.min(1,(1-crease)/.4));
   for(let vertex=0;vertex<3;vertex++){edgeMasks[offset+vertex*3+edge]=weight;edgeMasks[other.offset+vertex*3+other.edge]=weight;}
  }else edgeOwners.set(key,{offset,edge,normal});
 }
}

const groundVert=`#version 300 es
precision highp float;
in vec3 aPosition;in vec3 aNormal;in vec2 aUv;in float aArrival;in vec3 aPigment;
uniform mat4 uMvp;out vec3 vPosition;out vec3 vNormal;out vec2 vUv;out float vArrival;out vec3 vPigment;
void main(){vPosition=aPosition;vNormal=aNormal;vUv=aUv;vArrival=aArrival;vPigment=aPigment;gl_Position=uMvp*vec4(aPosition,1.);}`;

const groundFrag=`#version 300 es
precision highp float;
in vec3 vPosition;in vec3 vNormal;in vec2 vUv;in float vArrival;in vec3 vPigment;
uniform float uTime;uniform sampler2D uCavityTexture;uniform vec3 uCamera;out vec4 outColor;
void main(){
 if(vPosition.z>0.) discard;
 vec3 ray=vPosition-uCamera;
 if(abs(ray.z)<0.0001) discard;
 float floorT=-uCamera.z/ray.z;
 vec2 floorXY=uCamera.xy+ray.xy*floorT;
 if(floorT<=0.||floorT>1.||length(floorXY)>.4) discard;
 float age=uTime-vArrival;
 if(age<=0.&&uTime<5500.) discard;
 float fade=smoothstep(0.,420.,age);
 vec3 rock=texture(uCavityTexture,vUv).rgb;
 vec3 n=normalize(vNormal);
 float lit=.50+.50*max(dot(n,normalize(vec3(.4,-.7,1.))),0.);
 float luminance=dot(rock,vec3(.2126,.7152,.0722));
 rock=mix(rock,vec3(luminance),.25);
 float depthLight=mix(1.,.45,clamp(-vPosition.z/.42,0.,1.));
 float contact=1.-.32*(1.-smoothstep(.17,.26,length(vPosition.xy)))*smoothstep(.28,.36,-vPosition.z);
 vec3 rockLit=rock*lit*1.45*depthLight*contact;
 vec3 dyed=mix(rockLit,rockLit*(vPigment*1.8+vec3(.1)),.20);
 float front=exp(-pow((age-100.)/170.,2.));
 vec3 color=dyed+vec3(.16,.36,.42)*front*.18;
 float context=uTime>=5500.?smoothstep(5500.,6000.,uTime)*.12:0.;
 outColor=vec4(mix(vec3(luminance)*.22,color,fade),max(context,fade*.95));
}`;

function mountGround(gl){
 const vs=shader(gl,gl.VERTEX_SHADER,groundVert),fs=shader(gl,gl.FRAGMENT_SHADER,groundFrag),program=gl.createProgram();
 gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
 gl.useProgram(program);
 const buffers=[];
 const attrs=[
  ['aPosition',3,cavityMesh.positions],
  ['aNormal',3,cavityMesh.normals],
  ['aUv',2,cavityMesh.uvs],
  ['aArrival',1,cavityArrivals],
  ['aPigment',3,cavityColors]
 ];
 for(const [name,size,data] of attrs){
  const b=gl.createBuffer();buffers.push(b);gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);
  const loc=gl.getAttribLocation(program,name);
  if(loc>=0){gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,0,0);}
 }
 const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,cavityTextureImage);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
 gl.uniformMatrix4fv(gl.getUniformLocation(program,'uMvp'),false,new Float32Array(mesh.mvp));
 gl.uniform3fv(gl.getUniformLocation(program,'uCamera'),new Float32Array(mesh.camera));
 gl.uniform1i(gl.getUniformLocation(program,'uCavityTexture'),0);
 return {program,vs,fs,buffers,texture,count:cavityMesh.positions.length/3};
}

function bindAttributes(gl,program,items){
 gl.useProgram(program);
 for(const [name,size,buffer] of items){
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  const loc=gl.getAttribLocation(program,name);
  if(loc>=0){gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,0,0);}
 }
}

function mount(host){
 host.innerHTML=`<div class="e01-scan" style="position:relative;width:100%;height:100%;background:#0a1220;overflow:hidden;">
 <img src="/assets/E01/v1/covered.png" alt="地表面。地下は解析線として透視" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;filter:brightness(.22) saturate(.3);">
 <svg class="e01-analysis-field" viewBox="0 0 640 480" style="position:absolute;inset:0;width:100%;height:100%;" aria-label="床面と走査レーザーの解析線"><path class="e01-ground-trace" fill="none" stroke="#88eaff" stroke-width=".9" pathLength="1"/><path class="e01-ground-ticks" fill="none" stroke="#88eaff" stroke-width=".6"/><circle class="e01-trace-head" r="1.8" fill="#d8fcff"/><path class="e01-laser-beam" fill="none" stroke="#bff7ff" stroke-width=".6"/><path class="e01-laser-plane" fill="#79dfff" fill-opacity=".018" stroke="#aff7ff" stroke-width="1.1"/><path class="e01-depth-guides" fill="none" stroke="#79ccdd" stroke-width=".5"/></svg>
 <canvas width="640" height="480" style="position:absolute;inset:0;width:100%;height:100%;" aria-label="採用した59結晶・母岩の実メッシュを走査するBrowser模型"></canvas>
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
 gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
 gl.useProgram(program);
 const buffers=[];
 for(const [name,size,data] of [['aPosition',3,mesh.positions],['aNormal',3,mesh.normals],['aBary',3,mesh.barycentric],['aEdgeMask',3,edgeMasks],['aUv',2,mesh.uvs]]){
  const b=gl.createBuffer();buffers.push(b);gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);
  const loc=gl.getAttribLocation(program,name);
  if(loc>=0){gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,0,0);}
 }
 const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,textureImage);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
 gl.uniformMatrix4fv(gl.getUniformLocation(program,'uMvp'),false,new Float32Array(mesh.mvp));
 gl.uniform3fv(gl.getUniformLocation(program,'uCamera'),new Float32Array(mesh.camera));
 gl.uniform3fv(gl.getUniformLocation(program,'uColorAnchor'),new Float32Array(mesh.colorAnchor));
 gl.enable(gl.DEPTH_TEST);gl.enable(gl.CULL_FACE);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.clearColor(0,0,0,0);
 const ground=mountGround(gl);
 const inst={ground,gl,program,texture,buffers,vs,fs,root:host.querySelector('.e01-scan'),count:mesh.positions.length/3};
 instances.set(host,inst);host.dataset.gpuResources='1';return inst;
}

export function render(host,{timeMs=0,fixture='standard',reducedMotion=false}){
 const inst=instances.get(host)||mount(host),{gl,program,root}=inst;
 const canvas=root.querySelector('canvas'),cssWidth=Math.max(1,host.clientWidth);
 const width=Math.min(1920,Math.max(320,Math.round(cssWidth*Math.min(2,devicePixelRatio||1)))),height=Math.round(width*.75);
 if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
 const t=Math.max(0,Math.min(durationMs,timeMs));
 const q=Math.max(0,Math.min(1,(t-1200)/3600));const scan=q*q*(3-2*q);
 const qColor=Math.max(0,Math.min(1,(t-5500)/2800));const color=qColor*qColor*(3-2*qColor);
 bindAttributes(gl,program,[['aPosition',3,inst.buffers[0]],['aNormal',3,inst.buffers[1]],['aBary',3,inst.buffers[2]],['aEdgeMask',3,inst.buffers[3]],['aUv',2,inst.buffers[4]]]);
 gl.uniform1f(gl.getUniformLocation(program,'uScanZ'),-.4*scan);
 gl.uniform1f(gl.getUniformLocation(program,'uColorRadius'),-.018+(mesh.colorMaxRadius+.065)*color);
 gl.uniform1f(gl.getUniformLocation(program,'uColored'),t>=5500?1:0);
 gl.uniform1f(gl.getUniformLocation(program,'uLineWidth'),1.05*width/cssWidth);
 gl.viewport(0,0,width,height);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 // Adopted underground cavity inside the X-Ray range, no physical surface rim.
 const g=inst.ground;
 bindAttributes(gl,g.program,[['aPosition',3,g.buffers[0]],['aNormal',3,g.buffers[1]],['aUv',2,g.buffers[2]],['aArrival',1,g.buffers[3]],['aPigment',3,g.buffers[4]]]);
 gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,g.texture);
 gl.uniform1f(gl.getUniformLocation(g.program,'uTime'),t);gl.disable(gl.CULL_FACE);gl.drawArrays(gl.TRIANGLES,0,g.count);gl.enable(gl.CULL_FACE);
 bindAttributes(gl,program,[['aPosition',3,inst.buffers[0]],['aNormal',3,inst.buffers[1]],['aBary',3,inst.buffers[2]],['aEdgeMask',3,inst.buffers[3]],['aUv',2,inst.buffers[4]]]);
 gl.bindTexture(gl.TEXTURE_2D,inst.texture);
 // Hidden-line depth pass occludes back facets without painting any black solid.
 gl.colorMask(false,false,false,false);gl.depthMask(true);gl.depthFunc(gl.LESS);
 gl.uniform1f(gl.getUniformLocation(program,'uDepthOnly'),1);gl.drawArrays(gl.TRIANGLES,0,inst.count);
 gl.colorMask(true,true,true,true);gl.depthMask(false);gl.depthFunc(gl.LEQUAL);
 gl.uniform1f(gl.getUniformLocation(program,'uDepthOnly'),0);gl.drawArrays(gl.TRIANGLES,0,inst.count);gl.depthMask(true);
 const m=mesh.mvp;
 const project=(x,y,z)=>{const w=m[3]*x+m[7]*y+m[11]*z+m[15];return [(m[0]*x+m[4]*y+m[8]*z+m[12])/w*320+320,240-(m[1]*x+m[5]*y+m[9]*z+m[13])/w*240];};
 const circle=z=>Array.from({length:97},(_,i)=>{const a=i/96*Math.PI*2;const p=project(Math.cos(a)*.4,Math.sin(a)*.4,z);return (i?'L':'M')+p.map(n=>n.toFixed(2)).join(' ');}).join('');
 const field=root.querySelector('.e01-analysis-field'),ground=field.querySelector('.e01-ground-trace');
 ground.setAttribute('d',circle(0));ground.style.strokeDasharray='1';ground.style.strokeDashoffset=String(1-Math.min(1,t/1200));ground.style.opacity=String(.15+.55*Math.min(1,t/1200));
 const plane=field.querySelector('.e01-laser-plane');plane.setAttribute('d',circle(-.4*scan));plane.style.opacity=String(t>=1200&&t<=4800?.75:0);
 const groundProgress=Math.min(1,t/1200);
 const ticks=field.querySelector('.e01-ground-ticks');
 ticks.setAttribute('d',Array.from({length:Math.floor(12*groundProgress)},(_,i)=>{const a=i*Math.PI/6,p=project(Math.cos(a)*.393,Math.sin(a)*.393,0),r=project(Math.cos(a)*.407,Math.sin(a)*.407,0);return 'M'+p.join(' ')+'L'+r.join(' ');}).join(''));ticks.style.opacity='.45';
 const head=field.querySelector('.e01-trace-head'),headPoint=project(Math.cos(groundProgress*Math.PI*2)*.4,Math.sin(groundProgress*Math.PI*2)*.4,0);
 head.setAttribute('cx',headPoint[0]);head.setAttribute('cy',headPoint[1]);head.style.opacity=t>0&&t<1200?'1':'0';
 const beam=field.querySelector('.e01-laser-beam'),origin=project(0,0,.15);
 beam.setAttribute('d',[Math.PI/4,Math.PI*3/4,Math.PI*5/4,Math.PI*7/4].map(a=>{const p=project(Math.cos(a)*.4,Math.sin(a)*.4,-.4*scan);return 'M'+origin.join(' ')+'L'+p.join(' ');}).join(''));
 beam.style.opacity=String(t>=1200&&t<=4800?.13*Math.sin(Math.PI*q):0);
 const guides=field.querySelector('.e01-depth-guides');
 guides.setAttribute('d',[0,Math.PI/2,Math.PI,Math.PI*1.5].map(a=>{const p=project(Math.cos(a)*.4,Math.sin(a)*.4,0),r=project(Math.cos(a)*.4,Math.sin(a)*.4,-.4*scan);return 'M'+p.join(' ')+'L'+r.join(' ');}).join(''));
 guides.style.opacity=String(.25*scan);
 const state=t<1200?'観測範囲を解析':t<4800?'レーザー走査中':t<5500?'形状解析完了':t<8300?'表面情報を復元中':t<12000?'地下情報へ伝播中':'未知物質を検出';
 root.querySelector('.e01-state').textContent=state;
 root.querySelector('.e01-meter').style.width=`${Math.round(scan*100)}%`;
 root.querySelector('.e01-progress').textContent=t<1200?`RANGE ${Math.round(groundProgress*100)}%`:t<4800?`SCAN ${Math.round(scan*100)}% · −${Math.round(scan*40)}cm`:'SCAN 100% · COMPLETE';
 root.querySelector('.e01-caption').textContent=t<1200?'地表の観測範囲を解析':t<4800?'レーザー通過部の輪郭を解析':t<5500?'走査完了 · 表面情報を解析':t<8300?'中央から表面へ連続復元':t<12000?'表面の到達差を引き継ぎ地下へ復元':'床下の未知物質を観測';
 root.querySelector('.e01-depth').style.display=fixture==='depth-section'?'block':'none';
 root.dataset.continuationVersion='E01-v6-portal-sidewalls';root.dataset.cavitySource='original 1360 triangles virtual walls only';root.dataset.scanProgress=scan.toFixed(3);root.dataset.colorProgress=color.toFixed(3);root.dataset.reducedMotion=String(reducedMotion);
}

export function dispose(host){
 const inst=instances.get(host);if(!inst)return;const {gl}=inst;
 inst.ground.buffers.forEach(b=>gl.deleteBuffer(b));gl.deleteShader(inst.ground.vs);gl.deleteShader(inst.ground.fs);gl.deleteProgram(inst.ground.program);
 gl.deleteTexture(inst.ground.texture);
 inst.buffers.forEach(b=>gl.deleteBuffer(b));gl.deleteTexture(inst.texture);gl.deleteShader(inst.vs);gl.deleteShader(inst.fs);gl.deleteProgram(inst.program);
 gl.getExtension('WEBGL_lose_context')?.loseContext();instances.delete(host);host.dataset.gpuResources='0';
}
