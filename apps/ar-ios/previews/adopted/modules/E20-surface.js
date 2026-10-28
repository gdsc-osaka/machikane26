import {loadBlackBismuthModel,BLACK_BISMUTH_GLSL_SNIPPET,ensureEdgeMasks,ensureEdgeAltitudes} from '/modules/black-bismuth.js';
// Sol-owned shared renderer. Actual adopted mesh + original perspective UV mask.
// Fixed Draft06 camera, NOT a game answer. No timers or autonomous playback.
const base='/working/black-bismuth-sequence/data/';
async function json(name){const r=await fetch(base+name);if(!r.ok)throw Error(name+' HTTP '+r.status);return r.json();}
async function image(name){return new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('Required asset missing: '+name));i.src=base+name;});}
const [mesh,chartData]=await Promise.all([loadBlackBismuthModel(),json('centaurus.json')]);
const patternData={stars:Object.fromEntries(chartData.stars.map(star=>[star.id,star.xy])),lines:chartData.edges};
export const pattern=patternData;
export const sourceCamera={eye:[0,-.7778174593,.5278174593],target:[0,0,-.25],distanceM:1.1,elevationDeg:45,lensMm:32,sensorWidthMm:36,fixtureOnly:true};
export const stars=Object.fromEntries(Object.entries(pattern.stars).map(([id,[x,y]])=>[id,[x,y/Math.SQRT2,-.25+y/Math.SQRT2]]));
function multiply(a,b){const r=new Array(16).fill(0);for(let col=0;col<4;col++)for(let row=0;row<4;row++)for(let k=0;k<4;k++)r[col*4+row]+=a[k*4+row]*b[col*4+k];return r;}
const q=Math.SQRT1_2,e=sourceCamera.eye,near=.01,far=10;
const view=[1,0,0,0,0,q,-q,0,0,q,q,0,0,-q*(e[1]+e[2]),q*(e[1]-e[2]),1];
const projection=[64/36,0,0,0,0,64/36*4/3,0,0,0,0,-(far+near)/(far-near),-1,0,0,-2*far*near/(far-near),0];
const calibrated=multiply(projection,view);
export function framedMatrix({scale=2.15,center=[.5,.51]}={}){const m=[...calibrated];for(let col=0;col<4;col++){m[col*4]=calibrated[col*4]*scale+(center[0]*2-1)*calibrated[col*4+3];m[col*4+1]=calibrated[col*4+1]*scale+(1-center[1]*2)*calibrated[col*4+3];}return m;}
export function projectStars(framing={}){const m=framedMatrix(framing);return Object.fromEntries(Object.entries(stars).map(([id,[x,y,z]])=>{const w=m[3]*x+m[7]*y+m[11]*z+m[15];return[id,{x:.5+.5*(m[0]*x+m[4]*y+m[8]*z+m[12])/w,y:.5-.5*(m[1]*x+m[5]*y+m[9]*z+m[13])/w}];}));}
const vert=`#version 300 es
precision highp float;in vec3 position;in vec3 normal;in vec2 uv;in vec3 bary;in vec3 edgeMask;in vec3 edgeAltitude;uniform mat4 mvp;out vec3 p;out vec3 n;out vec2 vUv;out vec3 vb;flat out vec3 ve;flat out vec3 va;
void main(){p=position;n=normal;vUv=uv;vb=bary;ve=edgeMask;va=edgeAltitude;gl_Position=mvp*vec4(position,1.);}`;
const frag=`#version 300 es
precision highp float;in vec3 p;in vec3 n;in vec2 vUv;in vec3 vb;flat in vec3 ve;flat in vec3 va;uniform vec3 eye;uniform vec3 tint;uniform float emission;uniform float peel;uniform float baseA;uniform float baseB;uniform float sweep;uniform float pulseDistance;uniform float pulseStrength;out vec4 color;
${BLACK_BISMUTH_GLSL_SNIPPET}
float pointProfile(float d){return (1.-smoothstep(.00085,.00125,d))+.18*(1.-smoothstep(.00125,.00245,d));}
float lineProfile(float d,float feather){return (1.-smoothstep(.00022,.00022+feather,d))+.18*(1.-smoothstep(.0004,.0012+feather,d));}
vec2 patternAt(vec3 position){vec3 relative=position-vec3(0.,0.,-.25);float q=dot(relative,vec3(0.,-.707106781,.707106781));vec2 coord=vec2(relative.x,dot(relative,vec3(0.,.707106781,.707106781)))*1.1/(1.1-q);float nearest=1e6,arrival=0.,pointMask=0.;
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
pointMask=max(pointMask,pointProfile(length(coord-vec2(0.113217113,-0.030861515))));
pointMask=max(pointMask,pointProfile(length(coord-vec2(0.112086759,-0.090000000))));
pointMask=max(pointMask,pointProfile(length(coord-vec2(0.075998066,-0.006940213))));
pointMask=max(pointMask,pointProfile(length(coord-vec2(0.054195062,-0.003618544))));
pointMask=max(pointMask,pointProfile(length(coord-vec2(0.039264581,0.004964533))));
pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.004027620,0.087687683))));
pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.015601214,0.069484970))));
pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.025397853,-0.025473635))));
pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.036051514,0.054082552))));
pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.036175443,0.048773542))));
pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.042737237,0.016254244))));
pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.046215037,0.033037133))));
pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.051913852,-0.072122848))));
pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.055081084,0.090000000))));
pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.087012900,0.050907266))));
pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.091556157,-0.075236271))));
pointMask=max(pointMask,pointProfile(length(coord-vec2(-0.113217113,0.051269489))));
float feather=max(length(fwidth(coord))*.6,.00009);
float lineMask=lineProfile(nearest,feather);
return vec2(max(lineMask,pointMask),arrival);}


vec2 coordAt(vec3 pos){vec3 r=pos-vec3(0.,0.,-.25);float d=dot(r,vec3(0.,-.707106781,.707106781));return vec2(r.x,dot(r,vec3(0.,.707106781,.707106781)))*1.1/(1.1-d);}
float segmentDist(vec2 c,vec2 a,vec2 b){vec2 d=b-a;return length(c-a-clamp(dot(c-a,d)/dot(d,d),0.,1.)*d);}
float segmentParam(vec2 c,vec2 a,vec2 b){vec2 d=b-a;return clamp(dot(c-a,d)/dot(d,d),0.,1.);}
float arcDist(vec2 c,float radius,float lo,float hi){vec2 q=c-vec2(-.012,.006);float angle=atan(q.y,q.x);if(angle<lo)angle+=6.283185307;float at=clamp(angle,lo,hi);return length(q-radius*vec2(cos(at),sin(at)));}
float arcParam(vec2 c,float lo,float hi){vec2 q=c-vec2(-.012,.006);float angle=atan(q.y,q.x);if(angle<lo)angle+=6.283185307;return clamp((angle-lo)/(hi-lo),0.,1.);}
float strokeArc(vec2 c,float radius,float lo,float hi,float feather,float t0,float t1,float w,float normFacing,float ridgeAtten){
 float d=arcDist(c,radius,lo,hi);float stroke=lineProfile(d,feather);if(w<=0.)return stroke;if(w>=1.)return 0.;
 float u=arcParam(c,lo,hi);float fw=0.08;float front=smoothstep(mix(t0,t1-fw,u),mix(t0+fw,t1,u),w);
 float activeFront=4.*front*(1.-front);float atten=mix(1.,(0.75+0.25*normFacing)*(0.80+0.20*ridgeAtten),activeFront*sin(w*3.1415926535));
 return stroke*(1.-front)*atten;
}
float strokeLine(vec2 c,vec2 a,vec2 b,float feather,float t0,float t1,float w,float normFacing,float ridgeAtten){
 float d=segmentDist(c,a,b);float stroke=lineProfile(d,feather);if(w<=0.)return stroke;if(w>=1.)return 0.;
 float t=segmentParam(c,a,b);float fw=0.08;float front=smoothstep(mix(t0,t1-fw,t),mix(t0+fw,t1,t),w);
 float activeFront=4.*front*(1.-front);float atten=mix(1.,(0.75+0.25*normFacing)*(0.80+0.20*ridgeAtten),activeFront*sin(w*3.1415926535));
 return stroke*(1.-front)*atten;
}
float strokeDot(vec2 c,vec2 pt,float t0,float t1,float w,float normFacing,float ridgeAtten){
 float dotSig=pointProfile(length(c-pt));if(w<=0.)return dotSig;if(w>=1.)return 0.;
 float front=smoothstep(t0,t1,w);float activeFront=4.*front*(1.-front);float atten=mix(1.,(0.75+0.25*normFacing)*(0.80+0.20*ridgeAtten),activeFront*sin(w*3.1415926535));
 return dotSig*(1.-front)*atten;
}
// Ordered smooth signal extinction front on ORIGINAL fixed canonical line/arc, no moving geometry.
// Extinction progression: arcs first, then lines, then dummy 6 points.
float layerA(vec2 c,vec3 pos,vec3 norm,float dEdge,float wipe){
 float w=clamp(wipe,0.,1.);if(w>=1.)return 0.;float feather=max(length(fwidth(c))*.6,.00009);
 float normFacing=abs(dot(normalize(norm),normalize(eye-pos)));float ridgeAtten=clamp(dEdge/0.0015,0.,1.);
 float strokes=0.;
 strokes=max(strokes,strokeArc(c,.073,-.55,2.50,feather,0.00,0.22,w,normFacing,ridgeAtten));
 strokes=max(strokes,strokeArc(c,.119,2.95,5.183185307,feather,0.10,0.32,w,normFacing,ridgeAtten));
 strokes=max(strokes,strokeLine(c,vec2(-0.119,-0.031),vec2(0.091,0.052),feather,0.24,0.46,w,normFacing,ridgeAtten));
 strokes=max(strokes,strokeLine(c,vec2(-0.068,-0.088),vec2(0.034,0.094),feather,0.34,0.56,w,normFacing,ridgeAtten));
 strokes=max(strokes,strokeLine(c,vec2(-0.104,0.078),vec2(0.108,-0.048),feather,0.44,0.66,w,normFacing,ridgeAtten));
 float dots=0.;
 dots=max(dots,strokeDot(c,vec2(-0.083,-0.059),0.60,0.74,w,normFacing,ridgeAtten));
 dots=max(dots,strokeDot(c,vec2(-0.071,0.052),0.64,0.78,w,normFacing,ridgeAtten));
 dots=max(dots,strokeDot(c,vec2(0.045,0.051),0.68,0.82,w,normFacing,ridgeAtten));
 dots=max(dots,strokeDot(c,vec2(0.061,-0.052),0.72,0.86,w,normFacing,ridgeAtten));
 dots=max(dots,strokeDot(c,vec2(-0.025,0.078),0.76,0.90,w,normFacing,ridgeAtten));
 dots=max(dots,strokeDot(c,vec2(0.009,-0.064),0.80,0.94,w,normFacing,ridgeAtten));
 return max(dots,strokes);
}
// In E20, Layer B and stars remain invariant across peel.
float layerB(vec2 c){
 float feather=max(length(fwidth(c))*.6,.00009);float lines=0.;
 lines=max(lines,lineProfile(segmentDist(c,vec2(-0.124,0.005),vec2(-0.054,-0.062)),feather));
 lines=max(lines,lineProfile(segmentDist(c,vec2(-0.054,-0.062),vec2(0.018,0.063)),feather));
 lines=max(lines,lineProfile(segmentDist(c,vec2(0.018,0.063),vec2(0.104,0.018)),feather));
 lines=max(lines,lineProfile(segmentDist(c,vec2(-0.112,-0.065),vec2(0.008,0.079)),feather));
 lines=max(lines,lineProfile(segmentDist(c,vec2(0.008,0.079),vec2(0.092,-0.071)),feather));
 lines=max(lines,lineProfile(segmentDist(c,vec2(-0.104,0.029),vec2(0.109,-0.017)),feather));
 float dots=0.;
 dots=max(dots,pointProfile(length(c-vec2(-0.096,0.029))));
 dots=max(dots,pointProfile(length(c-vec2(-0.054,-0.062))));
 dots=max(dots,pointProfile(length(c-vec2(0.018,0.063))));
 dots=max(dots,pointProfile(length(c-vec2(0.086,0.027))));
 dots=max(dots,pointProfile(length(c-vec2(0.067,-0.026))));
 dots=max(dots,pointProfile(length(c-vec2(-0.006,0.014))));
 return max(dots,lines);
}
void main(){
 vec3 surface=evalBlackBismuth(p,n,eye,vb,ve,va,vec3(0.),0.,vec3(0.));vec2 c=coordAt(p);
 vec3 edgeDistance=vb*va+(vec3(1.)-ve)*10.;float dEdge=min(edgeDistance.x,min(edgeDistance.y,edgeDistance.z));
 float a=layerA(c,p,n,dEdge,peel)*baseA,b=layerB(c)*baseB,star=patternAt(p).x;
 float mask=max(star,max(a,b));float facing=.35+.65*pow(abs(dot(normalize(n),normalize(eye-p))),.65);
 float edge=1.-smoothstep(.0004,.002,dEdge);
 vec3 light=tint*mask*facing*((1.+.12*edge)/1.12);color=vec4(min(surface+light,vec3(.97)),1.);
}`;

export function createSubstance(host){
 const canvas=document.createElement('canvas');canvas.className='adopted-substance';canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none';host.append(canvas);
 const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,preserveDrawingBuffer:true,powerPreference:'low-power'});if(!gl)throw Error('Actual adopted mesh needs WebGL2');
 function shader(type,source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
 const vs=shader(gl.VERTEX_SHADER,vert),fs=shader(gl.FRAGMENT_SHADER,frag),program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);
 const vao=gl.createVertexArray();gl.bindVertexArray(vao);const buffers=[];for(const [name,size,data]of[['position',3,mesh.positions],['normal',3,mesh.normals],['uv',2,mesh.uvs],['bary',3,mesh.barycentric],['edgeMask',3,ensureEdgeMasks(mesh)],['edgeAltitude',3,ensureEdgeAltitudes(mesh)]]){const b=gl.createBuffer();buffers.push(b);gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);const at=gl.getAttribLocation(program,name);if(at>=0){gl.enableVertexAttribArray(at);gl.vertexAttribPointer(at,size,gl.FLOAT,false,0,0);}}
 const textures=[];
 const locations=Object.fromEntries(['mvp','eye','tint','emission','sweep','pulseDistance','pulseStrength','peel','baseA','baseB','base','mask'].map(n=>[n,gl.getUniformLocation(program,n)]));gl.uniform1i(locations.base,0);gl.uniform1i(locations.mask,1);gl.uniform3fv(locations.eye,new Float32Array(sourceCamera.eye));let disposed=false;host.dataset.gpuResources='1';
 return {canvas,draw({framing={},tint=[0,.88,1],emission=.8,sweep=.4,pulseDistance=-1,pulseStrength=0,peel=0,baseA=1,baseB=1}={}){if(disposed)return;const r=host.getBoundingClientRect(),dpr=Math.min(1.5,devicePixelRatio||1),w=Math.max(1,Math.round(r.width*dpr)),h=Math.max(1,Math.round(r.height*dpr));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}gl.viewport(0,0,w,h);gl.useProgram(program);gl.bindVertexArray(vao);textures.forEach((t,i)=>{gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,t);});gl.enable(gl.DEPTH_TEST);gl.enable(gl.CULL_FACE);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.uniformMatrix4fv(locations.mvp,false,new Float32Array((()=>{const aspect=w/h,m=framedMatrix({scale:1.96*Math.min(1,(4/3)/aspect),center:[.5,.40],...framing});for(let col=0;col<4;col++)m[col*4+1]*=aspect/(4/3);return m;})()));gl.uniform3fv(locations.tint,new Float32Array(tint));gl.uniform1f(locations.emission,emission);gl.uniform1f(locations.peel,peel);gl.uniform1f(locations.baseA,baseA);gl.uniform1f(locations.baseB,baseB);gl.uniform1f(locations.sweep,sweep);gl.uniform1f(locations.pulseDistance,pulseDistance);gl.uniform1f(locations.pulseStrength,pulseStrength);gl.drawArrays(gl.TRIANGLES,0,mesh.positions.length/3);host.dataset.meshTriangles=String(mesh.positions.length/9);host.dataset.stars='17';host.dataset.edges='16';},dispose(){if(disposed)return;disposed=true;buffers.forEach(b=>gl.deleteBuffer(b));textures.forEach(t=>gl.deleteTexture(t));gl.deleteVertexArray(vao);gl.deleteProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);gl.getExtension('WEBGL_lose_context')?.loseContext();host.dataset.gpuResources='0';canvas.remove();}};
}

export const pulseGraph={"source":"71683","starCount":17,"edgeCount":16,"distances":{"56480":0.3049051961866208,"56561":0.3640544826848949,"59196":0.26066170906193625,"60823":0.23860712976643247,"61932":0.22138538613498587,"65109":0.22689842825769446,"65936":0.20532791967895553,"66657":0.09342299503437801,"67464":0.17972617716655298,"67472":0.17441572101556657,"68002":0.13861005265124077,"68282":0.15574949350430245,"68702":0.039764377527130565,"68933":0.2203732877526609,"71352":0.2252979364993985,"71683":0,"73334":0.25150465278338263},"maxDistance":0.3640544826848949,"coordinateSystem":"adopted Draft06 projection plane, metres; camera fixture only"};

