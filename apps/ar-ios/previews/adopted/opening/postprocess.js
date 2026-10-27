// E11's horizontal image slivers and E14's facet-local R/C separation.
// RGB is the SAME live 3D observation; alpha encodes .25 + .75*localDirt.
const vertex=`#version 300 es
precision highp float;out vec2 uv;
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));uv=p;gl_Position=vec4(p*2.-1.,0.,1.);}`;
const fragment=`#version 300 es
precision highp float;in vec2 uv;uniform sampler2D scene;uniform vec2 resolution;uniform float time;uniform float impact;out vec4 color;
float noise(float n){return fract(sin(n)*43758.5453123);}
void main(){
 vec4 center=texture(scene,uv);float dirt=clamp((center.a-64./255.)/(1.-64./255.),0.,1.);
 if(dirt<.0001){color=vec4(center.rgb,smoothstep(0.,.25,center.a));return;}
 float band=floor(uv.y*resolution.y/7.);
 float selected=step(.68,noise(band*1.31+floor(time*16.)));
 float delta=(noise(band*3.77+floor(time*12.))-.5)*2.;
 float scale=resolution.x/1280.;
 float shift=selected*delta*(2.+3.*dirt+9.*impact)*dirt*scale;
 vec2 p=vec2(clamp(uv.x+shift/resolution.x,.001,.999),uv.y);
 float split=(1.2+2.*dirt+3.*impact)*dirt*scale/resolution.x;
 vec4 base=texture(scene,p),red=texture(scene,p+vec2(split,0.)),cyan=texture(scene,p-vec2(split,0.));
 vec3 separated=vec3(red.r,cyan.g,cyan.b);
 vec3 c=mix(base.rgb,separated,.65*dirt);
 float trace=exp(-pow((uv.y-(.38+.10*sin(time*.7)))*resolution.y/1.1,2.));
 c+=vec3(.10,.28,.34)*trace*dirt*.09;
 color=vec4(c,smoothstep(0.,.25,max(base.a,max(red.a,cyan.a))));
}`;
export function createSignalPostprocess(gl){
 const compile=(kind,source)=>{const s=gl.createShader(kind);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s};
 const vs=compile(gl.VERTEX_SHADER,vertex),fs=compile(gl.FRAGMENT_SHADER,fragment),program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
 const vao=gl.createVertexArray(),fbo=gl.createFramebuffer(),texture=gl.createTexture(),depth=gl.createRenderbuffer();let width=0,height=0;
 const loc=Object.fromEntries(['scene','resolution','time','impact'].map(n=>[n,gl.getUniformLocation(program,n)]));
 return{begin(w,h){
  gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
  if(w!==width||h!==height){width=w;height=h;gl.bindTexture(gl.TEXTURE_2D,texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);gl.bindRenderbuffer(gl.RENDERBUFFER,depth);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,w,h);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Observation postprocess framebuffer incomplete')}
 },end(timeMs){
  const shock=(timeMs-20750)/200,impact=shock>0&&shock<1?Math.sin(shock*Math.PI):timeMs>=20950&&timeMs<22000?.35*Math.pow(1-(timeMs-20950)/1050,1.15):0;
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,width,height);gl.disable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.disable(gl.BLEND);gl.useProgram(program);gl.bindVertexArray(vao);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.uniform1i(loc.scene,0);gl.uniform2f(loc.resolution,width,height);gl.uniform1f(loc.time,timeMs/1000);gl.uniform1f(loc.impact,impact);gl.drawArrays(gl.TRIANGLES,0,3);
 },dispose(){gl.deleteFramebuffer(fbo);gl.deleteRenderbuffer(depth);gl.deleteTexture(texture);gl.deleteVertexArray(vao);gl.deleteProgram(program);gl.deleteShader(vs);gl.deleteShader(fs)}};
}
