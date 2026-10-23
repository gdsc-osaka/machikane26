import {parseArgs} from 'node:util';import path from 'node:path';import fs from 'node:fs/promises';import {spawn,spawnSync} from 'node:child_process';import {once} from 'node:events';
import ffmpegStatic from 'ffmpeg-static';import {createPreviewServer} from './server.mjs';import {launchBrowser,localPage,outputRoot,writeJSON} from './runtime.mjs';
const {values}=parseArgs({options:{output:{type:'string'},seconds:{type:'string'},bitrate:{type:'string',default:'2200k'}}});
if(!/^\d{3,5}k$/.test(values.bitrate))throw Error('Use --bitrate=1800k or 2200k');
const seconds=values.seconds===undefined?null:Number(values.seconds);if(seconds!==null&&(!Number.isFinite(seconds)||seconds<=0||seconds>180))throw Error('--seconds must be within 0..180');
const file=values.output?path.resolve(values.output):path.join(outputRoot,'adopted-'+new Date().toISOString().replace(/[:.]/g,'-')+'.webm');if(!file.endsWith('.webm'))throw Error('Output must be .webm');
try{await fs.access(file);throw Error('Output exists; choose a new filename: '+file)}catch(e){if(e.code!=='ENOENT')throw e}await fs.mkdir(path.dirname(file),{recursive:true});
const ffmpeg=process.env.FFMPEG_PATH||ffmpegStatic,version=spawnSync(ffmpeg,['-version'],{windowsHide:true,encoding:'utf8'});if(version.error||version.status!==0)throw Error('FFmpeg unavailable. Run npm ci or set FFMPEG_PATH.');
const server=await createPreviewServer();let browser,ff,cdp,timer,stderr='',serial=Promise.resolve(),captureError;
try{
 browser=await launchBrowser();const{page,errors}=await localPage(browser,server.url+'/?capture=1');await page.evaluate(()=>Adopted.startSequence({autoplay:false}));const segments=await page.evaluate(()=>Adopted.getSegments());
 ff=spawn(ffmpeg,['-hide_banner','-loglevel','warning','-f','image2pipe','-c:v','mjpeg','-probesize','32','-analyzeduration','0','-fpsprobesize','0','-r','30','-i','pipe:0','-an','-c:v','libvpx-vp9','-deadline','realtime','-cpu-used','8','-threads','4','-b:v',values.bitrate,'-crf','22','-pix_fmt','yuv420p','-n',file],{windowsHide:true,stdio:['pipe','ignore','pipe']});
 ff.stderr.on('data',b=>stderr+=b);ff.stdin.on('error',e=>captureError=e);const exited=once(ff,'exit');
 cdp=await page.context().newCDPSession(page);let frame,startTs,startWall,frames=0,screenFrames=0,latestMs=0,ready;
 const first=new Promise(r=>ready=r);
 async function write(b){if(captureError)throw captureError;if(ff.exitCode!==null)throw Error('Encoder exited: '+stderr.slice(-1500));if(!ff.stdin.write(b))await once(ff.stdin,'drain');frames++}
 cdp.on('Page.screencastFrame',e=>{cdp.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{});screenFrames++;const b=Buffer.from(e.data,'base64');serial=serial.then(async()=>{if(startTs===undefined){startTs=e.metadata.timestamp;startWall=Date.now();frame=b;ready();return}latestMs=Math.max(latestMs,(e.metadata.timestamp-startTs)*1000);const target=Math.round(latestMs*30/1000);while(frames<target)await write(frame);frame=b}).catch(e=>{captureError=e})});
 await cdp.send('Page.startScreencast',{format:'jpeg',quality:95,maxWidth:1280,maxHeight:720,everyNthFrame:1});
 let initialTimer;try{await Promise.race([first,new Promise((_,no)=>initialTimer=setTimeout(()=>no(Error('No screencast frames received')),15000))])}finally{clearTimeout(initialTimer)}
 await page.evaluate(()=>Adopted.play());console.log('Recording / 1280x720 / 30fps / no audio / '+values.bitrate);
 timer=setInterval(async()=>{try{const s=await page.evaluate(()=>Adopted.getState());console.log(JSON.stringify({elapsedMs:Math.round(s.elapsedMs),effect:s.effect,frames,screenFrames}))}catch{}},20000);
 if(seconds!==null)await page.waitForTimeout(seconds*1000);else await page.waitForFunction(()=>!Adopted.getState().playing&&Adopted.getState().elapsedMs>=Adopted.getState().durationMs,null,{timeout:180000});
 await page.evaluate(()=>Adopted.pause());const final=await page.evaluate(()=>Adopted.getState()),wallMs=Date.now()-startWall;clearInterval(timer);await cdp.send('Page.stopScreencast');await serial;if(captureError)throw captureError;
 while(frames<Math.ceil(Math.max(wallMs,latestMs)*30/1000))await write(frame);ff.stdin.end();const[code]=await exited;if(code!==0)throw Error('Encoder failed: '+stderr.slice(-1500));
 const{size}=await fs.stat(file),report={status:errors.length?'ERRORS':size>=20000000?'OVERSIZE':'PASS',file:path.basename(file),width:1280,height:720,fps:30,audioTracks:0,recordedDurationMs:frames/30*1000,sourceDurationMs:final.durationMs,bytes:size,under20MB:size<20000000,partial:seconds!==null,encodedFrames:frames,screenFrames,segments,final,errors,inferenceCalls:0};await writeJSON(file+'.json',report);
 if(errors.length)throw Error('Preview errors; inspect '+file+'.json');if(size>=20000000)throw Error('File exceeds 20 MB. Choose a new output and --bitrate=1800k.');console.log(JSON.stringify(report));
}finally{clearInterval(timer);await cdp?.send('Page.stopScreencast').catch(()=>{});await browser?.close();if(ff&&ff.exitCode===null)ff.kill();await server.close()}
