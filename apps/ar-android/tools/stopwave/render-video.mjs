// Render the bundled iOS stop-wave scene into the Unity Editor fallback.
// Usage: node tools/stopwave/render-video.mjs
// Set CHROME_PATH and FFMPEG_PATH if the executables are not in the defaults below.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const assets = join(project, 'Assets/StreamingAssets/StopWaveHUD');
const output = join(project, 'tools/stopwave/adopted-scene.mp4');
const browser = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const ffmpeg = process.env.FFMPEG_PATH || 'C:/Program Files/Kdenlive/bin/ffmpeg.exe';
const fps = 30, frameCount = 18 * fps + 1;
if (existsSync(output)) throw new Error(`Output already exists: ${output}`);
if (!existsSync(browser) || !existsSync(ffmpeg)) throw new Error('Set CHROME_PATH and FFMPEG_PATH to installed executables.');

const profile = mkdtempSync(join(tmpdir(), 'machikane-stopwave-'));
const encoder = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-vcodec', 'png', '-framerate', String(fps),
  '-i', 'pipe:0', '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p',
  '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
  '-movflags', '+faststart', output], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
encoder.stderr.on('data', chunk => process.stderr.write(chunk));
encoder.on('error', error => { console.error(error.message); process.exitCode = 1; server.close(); });

const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0}#scene{width:960px;height:540px}</style>
<div id="scene"></div><script src="/scene.js"></script><script>
(async()=>{try{
 await StopWave.preloadAssets(); const host=document.getElementById('scene');
 for(let i=0;i<${frameCount};i++){
   const elapsed=i/${fps};
   StopWave.render(host,{timeMs:Math.min(15000,elapsed*1000),fixture:'ar-aim-launch',seed:37,reducedMotion:false,afterglowTailMs:Math.max(0,(elapsed-15)*1000)});
   const blob=await new Promise(resolve=>host.querySelector('canvas').toBlob(resolve,'image/png'));
   const response=await fetch('/frame',{method:'POST',body:blob}); if(!response.ok)throw new Error('Frame upload failed');
 }
 await fetch('/done',{method:'POST'});
}catch(e){await fetch('/error',{method:'POST',body:String(e)});}})();</script>`;

let received = 0, chrome;
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (req.method === 'GET' && path === '/render.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); return;
  }
  if (req.method === 'GET' && (path === '/scene.js' || /^\/assets\/[a-z0-9_.-]+$/i.test(path))) {
    const file = resolve(assets, '.' + path);
    if (!file.startsWith(assets + sep) || !existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : 'image/png' }); res.end(readFileSync(file)); return;
  }
  if (req.method === 'POST' && path === '/frame') {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => encoder.stdin.write(Buffer.concat(chunks), error => {
      if (error) { res.writeHead(500).end(); return; }
      if (++received % 90 === 0) console.log(`Rendered ${received}/${frameCount} frames`);
      res.writeHead(204).end();
    }));
    return;
  }
  if (req.method === 'POST' && path === '/done') {
    res.writeHead(204).end(); encoder.stdin.end(); return;
  }
  if (req.method === 'POST' && path === '/error') {
    let message = ''; req.on('data', chunk => { message += chunk; });
    req.on('end', () => { console.error('Browser render failed:', message); process.exitCode = 1; res.writeHead(204).end(); encoder.stdin.end(); });
    return;
  }
  res.writeHead(404).end();
});

server.listen(0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}/render.html`;
  chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking',
    `--user-data-dir=${profile}`, '--window-size=960,540', url], { stdio: 'ignore', windowsHide: true });
  chrome.on('error', error => { console.error(error.message); process.exitCode = 1; encoder.stdin.end(); });
});

encoder.on('close', code => {
  if (code !== 0 || received !== frameCount) { console.error(`Render failed: encoder=${code}, frames=${received}/${frameCount}`); process.exitCode = 1; }
  else console.log(`Rendered ${frameCount} frames to ${output}`);
  chrome?.kill(); server.close();
  const tempRoot = realpathSync(tmpdir());
  const target = realpathSync(profile);
  if (target.startsWith(tempRoot + sep) && target.includes('machikane-stopwave-')) {
    // Chrome may briefly retain profile file handles after its parent exits on Windows.
    setTimeout(() => {
      try { rmSync(target, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); }
      catch { console.warn(`Could not remove temporary browser profile: ${target}`); }
    }, 1000);
  }
});
