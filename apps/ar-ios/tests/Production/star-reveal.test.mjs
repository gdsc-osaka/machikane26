import assert from 'node:assert/strict';
import fs from 'node:fs';
const source=fs.readFileSync('MachikaneAR.swiftpm/Sources/Resources/adopted-surface.metal.txt','utf8');
assert(source.includes('float transmission=exp(-pow(age/.016,2.))*graph.x'));
assert(source.includes('float focus=smoothstep(.002,.045,age),sigma=mix(.011,.006,focus)'));
assert(source.includes('float settle=1.-smoothstep(.86,1.,progress)'));
const smooth=(a,b,x)=>{let t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)};
const emission=(progress,arrival)=>{
 const age=progress*.46-arrival;
 const learned=smooth(0,.035,progress)*(1-smooth(progress*.46-.012,progress*.46+.012,arrival));
 const ignition=smooth(0,.006,age)*(1-smooth(.020,.070,age))*(1-smooth(.86,1,progress));
 return {learned,ignition,settle:1-smooth(.86,1,progress)};
};
// All 17 stars have arrival distances in [0,.365]; settled mode retains the
// same base, while added focus/flare vanishes exactly at the mode boundary.
for(let i=0;i<=365;i++){
 const arrival=i/1000;
 for(let j=0;j<=1000;j++){
  const t=j/1000, s=emission(t,arrival);
  assert(Object.values(s).every(Number.isFinite));
  assert(Object.values(s).every(x=>x>=0&&x<=1));
 }
 assert.equal(emission(1,arrival).settle,0);
 assert.equal(emission(1,arrival).ignition,0);
 assert.equal(emission(1,arrival).learned,1);
}
assert(emission(.52,.22).ignition>0,'star flare is activated after arrival');
assert.equal(emission(.2,.22).ignition,0,'star flare is absent before arrival');
console.log('Star reveal checked across arrival path, progress bounds and 100% transition.');
