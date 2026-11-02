import fs from 'node:fs';
import path from 'node:path';
import cp from 'node:child_process';
import crypto from 'node:crypto';
import {deflateRawSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

// Dependency-free, reproducible ZIP of committed SwiftPM bytes; never package the whole repository.
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
let gitCwd=project;
const git=(args,raw=false)=>cp.execFileSync('git',args,{cwd:gitCwd,maxBuffer:40*1024*1024,...(raw?{}:{encoding:'utf8'})});
const repo=git(['rev-parse','--show-toplevel']).trim();
gitCwd=repo;
const prefix=path.relative(repo,path.join(project,'MachikaneAR.swiftpm')).split(path.sep).join('/');
const commit=git(['rev-parse','HEAD']).trim();
const source=git(['ls-tree','-r','--name-only','HEAD','--',prefix]).trim().split('\n').filter(Boolean);
assert(source.length>0,'SwiftPM is not tracked');
assert.equal(git(['diff','--name-only','HEAD','--',prefix]).trim(),'','Commit SwiftPM changes before packaging');
const files=new Map(source.map(p=>['MachikaneAR.swiftpm/'+p.slice(prefix.length+1),git(['show','HEAD:'+p],true)]));
assert([...files.keys()].every(p=>p.startsWith('MachikaneAR.swiftpm/')&&!p.endsWith('.metal')),'Raw .metal is unsupported by iPad Swift Playgrounds');
const base='MachikaneAR.swiftpm/';
const meta=JSON.parse(files.get(base+'Sources/MetalLibrary/adopted-surface-library.json'));
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const library=files.get(base+'Sources/MetalLibrary/adopted-surface.metallib');
assert(library&&library.subarray(0,4).toString()==='MTLB','Missing compiled iOS Metal library');
assert.equal(hash(library),meta.librarySHA256);
assert.equal(hash(files.get(base+meta.source)),meta.sourceSHA256,'Source/library mismatch');
assert.equal(meta.platform,'iphoneos');
assert.equal(meta.minimumIOS,'16.0');
const args=process.argv.slice(2),outIndex=args.indexOf('--out');
// --versioned-root names the folder MachikaneAR-<commit>.swiftpm so repeated downloads on iPad do not collide.
const root=args.includes('--versioned-root')?'MachikaneAR-'+commit.slice(0,7)+'.swiftpm':'MachikaneAR.swiftpm';
const rename=name=>root+'/'+name.slice(base.length);
const out=path.resolve(outIndex>=0?args[outIndex+1]:path.join(project,'.build/ipad'));
const filename='MachikaneAR-iPad-'+commit.slice(0,7)+'.zip';
fs.mkdirSync(out,{recursive:true});
const target=path.join(out,filename);assert(!fs.existsSync(target),'Refusing to overwrite an existing release ZIP');
const table=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0});
function crc32(buf){let c=0xffffffff;for(const b of buf)c=table[(c^b)&255]^(c>>>8);return(c^0xffffffff)>>>0}
const epoch=Number(git(['show','-s','--format=%ct','HEAD']).trim());const date=new Date(epoch*1000);
const dosTime=(date.getUTCHours()<<11)|(date.getUTCMinutes()<<5)|(date.getUTCSeconds()>>1);
const dosDate=((date.getUTCFullYear()-1980)<<9)|((date.getUTCMonth()+1)<<5)|date.getUTCDate();
const dirs=new Set();for(const f of files.keys()){let p=f;while(p.includes('/')){p=p.slice(0,p.lastIndexOf('/'));dirs.add(p+'/')}}
const entries=[...dirs].sort().map(name=>({name:rename(name),bytes:Buffer.alloc(0),directory:true})).concat([...files].map(([name,bytes])=>({name:rename(name),bytes,directory:false}))).sort((a,b)=>a.name.localeCompare(b.name));
let offset=0;const local=[],central=[];
for(const entry of entries){
 const name=Buffer.from(entry.name),data=entry.directory?entry.bytes:deflateRawSync(entry.bytes,{level:9}),method=entry.directory?0:8,crc=crc32(entry.bytes);
 const h=Buffer.alloc(30);h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(0x800,6);h.writeUInt16LE(method,8);h.writeUInt16LE(dosTime,10);h.writeUInt16LE(dosDate,12);h.writeUInt32LE(crc,14);h.writeUInt32LE(data.length,18);h.writeUInt32LE(entry.bytes.length,22);h.writeUInt16LE(name.length,26);
 const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x800,8);c.writeUInt16LE(method,10);c.writeUInt16LE(dosTime,12);c.writeUInt16LE(dosDate,14);c.writeUInt32LE(crc,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(entry.bytes.length,24);c.writeUInt16LE(name.length,28);c.writeUInt32LE(entry.directory?16:0,38);c.writeUInt32LE(offset,42);
 local.push(h,name,data);central.push(c,name);offset+=h.length+name.length+data.length;
}
const index=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(index.length,12);end.writeUInt32LE(offset,16);
const zip=Buffer.concat([...local,index,end]);fs.writeFileSync(target,zip,{flag:'wx'});
const proof={file:filename,sha256:hash(zip),bytes:zip.length,commit,appTree:git(['rev-parse','HEAD:'+prefix]).trim(),root,fileCount:files.size,rawMetalFiles:0,shader:meta};
fs.writeFileSync(target+'.json',JSON.stringify(proof,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(proof,null,2));
