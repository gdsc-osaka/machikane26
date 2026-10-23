import http from 'node:http';import fs from 'node:fs/promises';import {createReadStream} from 'node:fs';import path from 'node:path';
import {previewRoot} from './runtime.mjs';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2','.webm':'video/webm'};
export async function createPreviewServer({root=previewRoot,port=0}={}){
 root=path.resolve(root);
 const server=http.createServer(async(req,res)=>{try{
  let rel=decodeURIComponent(new URL(req.url,'http://localhost').pathname);if(rel.endsWith('/'))rel+='index.html';
  const file=path.resolve(root,'.'+rel),within=path.relative(root,file);if(within.startsWith('..')||path.isAbsolute(within)){res.writeHead(403).end();return}
  const stat=await fs.stat(file);if(!stat.isFile())throw Error('Not a file');
  let start=0,end=stat.size-1,status=200;const range=req.headers.range;
  if(range){const m=/^bytes=(\d+)-(\d*)$/.exec(range);if(!m||+m[1]>=stat.size){res.writeHead(416,{'Content-Range':'bytes */'+stat.size}).end();return}start=+m[1];end=m[2]?Math.min(+m[2],end):end;if(end<start){res.writeHead(416).end();return}status=206}
  const headers={'Content-Type':types[path.extname(file)]||'application/octet-stream','Content-Length':end-start+1,'Cache-Control':'no-store','Accept-Ranges':'bytes'};if(status===206)headers['Content-Range']=`bytes ${start}-${end}/${stat.size}`;res.writeHead(status,headers);
  if(req.method==='HEAD'){res.end();return}createReadStream(file,{start,end}).on('error',()=>res.destroy()).pipe(res);
 }catch{if(!res.headersSent)res.writeHead(404);res.end('Not found')}});
 await new Promise((ok,no)=>{server.once('error',no);server.listen(port,'127.0.0.1',ok)});
 return{url:'http://127.0.0.1:'+server.address().port,close:()=>new Promise(r=>server.close(r))};
}
