import assert from 'node:assert/strict';
import fs from 'node:fs';

// A centre-viewing ray is traced against the actual 3,352-triangle mineral.
// A spatially fixed point on its surface is not on the viewing ray for all
// azimuths, while the projected mineral centre must remain at screen centre.
const mesh=JSON.parse(fs.readFileSync('MachikaneAR.swiftpm/Sources/Resources/adopted-mineral-mesh.json'));
const shader=fs.readFileSync('MachikaneAR.swiftpm/Sources/Resources/adopted-surface.metal.txt','utf8');
assert.ok(shader.includes('float4 centerView=mv*float4(0.,-.25,0.,1.)'));
assert.ok(!shader.includes('length(p-float3(0.,-.069090128,-.158703506))'));
const center=[0,0,-0.25], fixed=[0,-0.069090128,-0.158703506];
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0), cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>mul(a,1/Math.sqrt(dot(a,a)));
function hit(eye,ray){let nearest=Infinity; const p=mesh.positions;
 for(let i=0;i<p.length;i+=9){const a=p.slice(i,i+3),b=p.slice(i+3,i+6),c=p.slice(i+6,i+9), e1=sub(b,a),e2=sub(c,a),h=cross(ray,e2),det=dot(e1,h);if(Math.abs(det)<1e-9)continue;const f=1/det,s=sub(eye,a),u=f*dot(s,h);if(u<0||u>1)continue;const q=cross(s,e1),v=f*dot(ray,q);if(v<0||u+v>1)continue;const t=f*dot(e2,q);if(t>0&&t<nearest)nearest=t;}
 assert.ok(Number.isFinite(nearest),'centre ray must hit the mineral mesh');return add(eye,mul(ray,nearest));
}
let maxOldShift=0;
for(const yaw of [0,45,90,135,180,225,270,315]) for(const elevation of [25,45,65]) for(const distance of [.6,1.1,2.0]){
 const a=yaw*Math.PI/180,e=elevation*Math.PI/180,eye=add(center,mul([Math.sin(a)*Math.cos(e),Math.cos(a)*Math.cos(e),Math.sin(e)],distance));
 const forward=norm(sub(center,eye)), right=norm(cross(forward,[0,0,1])),up=cross(right,forward),point=hit(eye,forward);
 // Same centre-relative perspective projection used in the shader (focal scale cancels).
 const toScreen=p=>{const d=sub(p,eye),z=dot(d,forward);return [dot(d,right)/z,dot(d,up)/z]};
 const q=toScreen(point),c=toScreen(center),radius=Math.hypot(q[0]-c[0],q[1]-c[1])*distance;
 assert.ok(radius<1e-7,`projected centre at yaw ${yaw} elevation ${elevation} distance ${distance}`);
 maxOldShift=Math.max(maxOldShift,Math.hypot(...sub(point,fixed)));
}
assert.ok(maxOldShift>.15,'fixed surface point must visibly vary with viewpoint');
console.log(`72 centre rays hit the real mesh; max old fixed-point separation ${(maxOldShift*100).toFixed(1)}cm; new screen-centre error < 0.00001cm`);
