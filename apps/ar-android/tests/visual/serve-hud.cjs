const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../../Assets/StreamingAssets/StopWaveHUD');
const port=Number(process.argv[2]||6264);
http.createServer((req,res)=>{try{
 const url=new URL(req.url,'http://127.0.0.1'),file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404).end();return}
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.html')?'text/html':'image/png');
 let body=fs.readFileSync(file);
 if(file.endsWith('index.html'))body=Buffer.concat([body,Buffer.from(`<script>StopWave.preloadAssets().then(()=>window.updateStopWave({active:true,elapsed:${Math.max(0,Math.min(15,Number(url.searchParams.get('elapsed')||0)))},duration:15}))</script>`)]);
 res.end(body);
}catch{res.writeHead(500).end()}}).listen(port,'127.0.0.1',()=>console.log('Local adopted HUD preview: http://127.0.0.1:'+port+'/index.html?elapsed=6'));
