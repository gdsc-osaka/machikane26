import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import crypto from 'node:crypto';
import {createPreviewServer} from './server.mjs';import {launchBrowser,localPage,previewRoot,outputRoot,writeJSON} from './runtime.mjs';
const server=await createPreviewServer();let browser;
try{
 browser=await launchBrowser();const{page,errors}=await localPage(browser,server.url+'/?capture=1');
 // A modified authored file is allowed; the approved original modules must remain intact.
 const originals=JSON.parse(await fs.readFile(path.join(previewRoot,'original-manifest.json'),'utf8'));
 for(const f of originals.files.filter(f=>f.preserved)){const b=await fs.readFile(path.join(previewRoot,f.module));assert.equal(crypto.createHash('sha256').update(b).digest('hex'),f.sha256,'Original modified: '+f.module)}
 await page.evaluate(()=>Adopted.startSequence({autoplay:false}));const segments=await page.evaluate(()=>Adopted.getSegments());assert.equal(segments.length,13);assert.equal(segments.at(-1).endMs,101950);
 for(const s of segments){await page.evaluate(t=>Adopted.seek(t),(s.startMs+s.endMs)/2);assert.equal((await page.evaluate(()=>Adopted.getState())).effect,s.id)}
 const samples=[];for(const[t,v]of [[52450,0],[53850,17.5],[56499,35],[56500,35],[63000,31],[63500,31],[65350,48],[67999,65],[68000,65],[74500,61],[75000,61],[76850,80.5],[78250,100]]){
  await page.evaluate(t=>Adopted.seek(t),t);const x=await page.locator('[role=progressbar]').getAttribute('aria-valuenow');assert.ok(Math.abs(+x-v)<.02,t+': '+x+' vs '+v);samples.push({timeMs:t,value:+x})
 }
 // Actual WebGL pixels must differ between two observation angles.
 await page.evaluate(()=>Adopted.select('E07'));const poses=await page.evaluate(()=>{const hash=()=>document.querySelector('#stage canvas').toDataURL();Adopted.setPose({yaw:0,elevation:45,distance:1.1,placementYaw:-60});const a=hash();Adopted.setPose({yaw:60,elevation:45,distance:1.1,placementYaw:-60});return a!==hash()});assert.ok(poses,'Renderer did not respond to observation angle');
 await page.evaluate(()=>Adopted.startSequence({autoplay:false}));await page.evaluate(()=>Adopted.seek(60000));await page.evaluate(()=>Adopted.play());await page.waitForFunction(()=>Adopted.getState().elapsedMs>60000,null,{timeout:15000,polling:100});await page.evaluate(()=>Adopted.pause());assert.ok((await page.evaluate(()=>Adopted.getState())).elapsedMs>60000);
 await page.setViewportSize({width:390,height:844});await page.evaluate(()=>Adopted.select('E07'));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.deepEqual(errors,[]);const report={status:'PASS',segments:segments.length,durationMs:101950,gaugeSamples:samples,originalsPreserved:true,poseChangesPixels:poses,errors};await writeJSON(path.join(outputRoot,'verification.json'),report);console.log(JSON.stringify(report));
}finally{await browser?.close();await server.close()}
