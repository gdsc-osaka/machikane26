// Local browser fixture test: real Nova Output/BroadcastChannel/E37, stubbed auth and Server state.
// Does not connect to a real/public Server or advance a session.
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const base = process.env.NOVA_TEST_URL || 'http://127.0.0.1:8796';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname), 'Local test only');
const sessionId = 'nova-projection-browser-fixture';
const delay = ms => new Promise(r => setTimeout(r, ms));
const options = { headless: true };
if (process.env.NOVA_BROWSER_EXECUTABLE || process.env.E37_BROWSER_EXECUTABLE)
  options.executablePath = process.env.NOVA_BROWSER_EXECUTABLE || process.env.E37_BROWSER_EXECUTABLE;
const browser = await chromium.launch(options);
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const errors = [];
let page;
const management = { currentSession: { sessionId, status: 'ACTIVE', phase: 'FINAL_TRANSMISSION' },
  nextSession: null, deviceSwitch: null, assignmentConflict: null };
const snapshot = (start, end) => ({ sessionId, connectionEpoch: 'browser-fixture', receivedSeq: 1, stateVersion: 1,
  receivedAt: Date.now(), sessionStatus: 'ACTIVE', phase: 'FINAL_TRANSMISSION', teams: [], participatingTeamIds: [],
  stopWaveEffectStarted: true, stopWaveEffectStartedAt: new Date(start).toISOString(), stopWaveEffectEndsAt: new Date(end).toISOString(), gameClearedAt: null });
try {
  // Simulate a badly set OS clock. The transferred monotonic TIME_SYNC anchor must still work.
  await context.addInitScript(() => { const wall = Date.now.bind(Date); Date.now = () => wall() + 3600000; });
  await context.route('**/api/auth/staff/session', route => route.fulfill({ json: { expiresAt: new Date(Date.now()+7200000).toISOString() } }));
  await context.route('**/api/admin/session-management', route => route.fulfill({ json: management }));
  await context.route('**/nova/studio.js', route => route.fulfill({ contentType: 'text/javascript', body:
    `window.vrmReady=true;window.renderFrames=0;window.renderSceneFrame=()=>{
      window.renderFrames++;
      const ctx=document.querySelector('#out')?.getContext('2d');
      if(ctx){ctx.fillStyle='rgb(37,116,69)';ctx.fillRect(0,0,1920,1080);}
    };` }));
  await context.route(/https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com)\//, route => route.abort());
  await context.routeWebSocket(/\/ws(?:\?.*)?$/, socket => {
    socket.onMessage(raw => { const request=JSON.parse(String(raw)); if(request.type==='STATE_SYNC_REQUESTED')
      socket.send(JSON.stringify({ protocolVersion:'0.1', type:'STATE_SYNC', sessionId, teamId:null, stateVersion:1,
        timestamp:new Date().toISOString(), payload:{ ...snapshot(Date.now()+60000,Date.now()+75000), role:'STAFF_WEB' } }));
    });
  });
  const controller = await context.newPage();
  await controller.goto(`${base}/nova/scenes_manifest.json`);
  await controller.evaluate(() => {
    const channel=new BroadcastChannel('machikane:nova:v1');
    const fixture=window.novaFixture={snapshot:null,summary:null,results:[]};
    fixture.send=payload=>channel.postMessage({localProtocolVersion:1, senderId:'browser-controller',role:'CONTROLLER',sentAt:Date.now(),...payload});
    fixture.publish=()=>{if(!fixture.suspended&&fixture.snapshot)fixture.send({type:'SERVER_SNAPSHOT',snapshot:fixture.snapshot,isInitialOrReconnectedSync:false});};
    channel.onmessage=({data})=>{if(data.type==='PLAYER_STATE')fixture.summary=data.state;if(data.type==='COMMAND_RESULT')fixture.results.push(data.result);if(data.type==='HELLO')fixture.publish();};
    setInterval(()=>{fixture.send({type:'HEARTBEAT'});fixture.publish();},500);
  });
  const publish = async value => controller.evaluate(({value,now})=>{
    value.serverClock={serverTimeMs:now,browserTimeMs:performance.timeOrigin+performance.now()};
    window.novaFixture.snapshot=value;window.novaFixture.publish();
  },{value,now:Date.now()});
  const open = async () => {
    page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`${base}/staff/nova/output`);
    await page.getByTestId('nova-output-root').waitFor();
    await controller.waitForFunction(()=>!!window.novaFixture.summary);
  };
  await open();
  const start=Date.now()+2000,end=start+15000;
  await publish(snapshot(start,end));
  const projection=()=>page.getByTestId('nova-stop-wave-projection');
  const windowFrame=()=>page.getByTestId('nova-stop-wave-window');
  const scene=()=>page.getByTestId('nova-stop-wave-scene');
  const canvas=()=>scene().locator('canvas');
  await delay(700);
  assert.equal(await projection().isVisible(),false,'Do not fire on reservation or on the skewed OS clock');
  await canvas().waitFor({timeout:10000});
  assert.equal(await projection().isVisible(),true);
  assert.equal(await projection().locator('[data-view]').getAttribute('data-view'),'ar');
  await delay(100);
  const underlayRenders=await page.evaluate(()=>window.renderFrames);
  await delay(200);
  assert.ok(await page.evaluate(()=>window.renderFrames)>underlayRenders,'Continue rendering Nova behind the stop-wave window');
  // The actual page is composited with a distinctive solid Nova canvas fixture. Sample
  // the browser screenshot outside the window, so a full-screen opaque overlay fails.
  async function checkWindowLayout(label) {
    const stageBox=await page.locator('#stage').boundingBox();
    const frameBox=await windowFrame().boundingBox();
    const sceneBox=await scene().boundingBox();
    assert.ok(stageBox&&frameBox&&sceneBox,`${label}: stage, window and scene exist`);
    const tolerance=2;
    assert.ok(frameBox.x>=stageBox.x-tolerance&&frameBox.y>=stageBox.y-tolerance&&
      frameBox.x+frameBox.width<=stageBox.x+stageBox.width+tolerance&&
      frameBox.y+frameBox.height<=stageBox.y+stageBox.height+tolerance,`${label}: HUD stays inside the visible stage`);
    assert.ok(frameBox.width < stageBox.width*.9,`${label}: window leaves the Nova background visible on both sides`);
    assert.ok(Math.abs(frameBox.x+frameBox.width/2-(stageBox.x+stageBox.width/2))<=tolerance,`${label}: HUD is centered over the stage`);
    assert.ok(Math.abs(sceneBox.width/sceneBox.height-16/9)<.04,`${label}: stop-wave scene remains 16:9`);
    const clip={x:Math.round(stageBox.x+stageBox.width*.05),y:Math.round(stageBox.y+stageBox.height*.5)};
    const screenshot=(await page.screenshot()).toString('base64');
    const pixel=await page.evaluate(async ({screenshot,clip})=>{
      const img=new Image();img.src=`data:image/png;base64,${screenshot}`;await img.decode();
      const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
      return Array.from(ctx.getImageData(clip.x,clip.y,1,1).data);
    },{screenshot,clip});
    assert.ok(pixel[3]===255&&pixel.slice(0,3).every((v,i)=>Math.abs(v-[37,116,69][i])<=3),
      `${label}: exposed area must contain the live Nova canvas, not an opaque overlay (got ${pixel})`);
  }
  // Allow any short entry-light effect to finish before sampling the exposed canvas.
  await delay(900);
  await checkWindowLayout('landscape');
  await page.setViewportSize({width:390,height:844});
  await delay(300);
  await checkWindowLayout('narrow portrait viewport');
  await page.setViewportSize({width:1280,height:720});
  await delay(300);
  if(process.env.NOVA_SCREENSHOT_DIR){await mkdir(process.env.NOVA_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:resolve(process.env.NOVA_SCREENSHOT_DIR,'nova-stopwave-assembly.png')});}
  await delay(Math.max(0,start+6000-Date.now()));
  if(process.env.NOVA_SCREENSHOT_DIR){await mkdir(process.env.NOVA_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:resolve(process.env.NOVA_SCREENSHOT_DIR,'nova-stopwave-landscape.png')});}
  await page.reload();
  await canvas().waitFor({timeout:8000});
  const recovered=await projection().locator('[data-phase]').getAttribute('data-phase');
  assert.ok(!/slew|assembly|align/i.test(recovered),`Resume should not restart assembly: ${recovered}`);
  await delay(Math.max(0,end+300-Date.now()));
  assert.equal(await projection().isVisible(),false,'Return to Nova at endsAt without asserting GAME_CLEARED');
  const returnedRenders=await page.evaluate(()=>window.renderFrames);
  await delay(100);assert.ok(await page.evaluate(()=>window.renderFrames)>returnedRenders,'Resume the Nova underlay at the end');
  await publish({...snapshot(start,end),phase:'FINISHED',sessionStatus:'FINISHED',gameClearedAt:new Date(end).toISOString()});
  await page.reload();await page.getByTestId('nova-output-root').waitFor();await delay(900);
  assert.equal(await projection().isVisible(),false,'Finished snapshot must not replay');

  // A fresh fixture reservation tests explicit Stop and duplicate snapshot suppression.
  await publish(snapshot(Date.now()-2000,Date.now()+10000));
  await canvas().waitFor();await projection().waitFor({state:'visible'});
  const commandId=await controller.evaluate(()=>{const f=window.novaFixture,id=crypto.randomUUID();f.send({type:'INTENT',envelope:{commandId:id,expectedRevision:f.summary.run.revision,intent:{kind:'STOP_TO_IDLE'}}});return id;});
  await controller.waitForFunction(id=>window.novaFixture.results.some(r=>r.commandId===id&&r.accepted),commandId);
  await delay(800);assert.equal(await projection().isVisible(),false,'Remote Stop must not be undone by duplicate snapshots');

  // render() exceptions must not stop the authoritative clock. Freeze fixture snapshot
  // delivery so repeated messages cannot accidentally restart the component's RAF.
  await controller.evaluate(()=>{window.novaFixture.suspended=true;window.novaFixture.summary=null;});
  await page.route('**/stop-wave/modules/E37-v7.js',route=>route.fulfill({status:200,contentType:'text/javascript',body:
    'export async function preloadAssets(){};export function render(){throw new Error("render fixture failure")};export function dispose(){};'}));
  await page.reload();await page.getByTestId('nova-output-root').waitFor();
  // The one-shot snapshot must be sent only after the output window re-establishes
  // its BroadcastChannel and refreshes the selected session after reload.
  await controller.waitForFunction(id=>{const state=window.novaFixture.summary;
    return state?.run?.sessionId===id&&!state.autoHoldReasons?.includes('SESSION_SWITCH_PENDING');},sessionId,{timeout:10000});
  const renderFailureEnd=Date.now()+3500;
  await controller.evaluate(({value,now})=>{
    const fixture=window.novaFixture;
    value.serverClock={serverTimeMs:now,browserTimeMs:performance.timeOrigin+performance.now()};
    fixture.snapshot=value;
    fixture.send({type:'SERVER_SNAPSHOT',snapshot:value,isInitialOrReconnectedSync:false});
  },{value:snapshot(Date.now()-1000,renderFailureEnd),now:Date.now()});
  await projection().waitFor({state:'visible',timeout:4000});
  const renderRetry=page.getByRole('button',{name:'上映画面を再読み込み'});
  await renderRetry.waitFor({timeout:4000});
  assert.equal(await renderRetry.isEnabled(),true,'Render failure offers an enabled recovery action');
  await delay(Math.max(0,renderFailureEnd+400-Date.now()));
  assert.equal(await projection().isVisible(),false,'Render exception still closes the window at endsAt without further snapshots');

  // Verify the action actually reloads into the regular renderer, using a new reservation.
  await controller.evaluate(()=>{window.novaFixture.suspended=false;});
  await publish(snapshot(Date.now()-1000,Date.now()+10000));
  await page.reload();await renderRetry.waitFor({timeout:5000});
  await page.unroute('**/stop-wave/modules/E37-v7.js');
  await renderRetry.click();await canvas().waitFor({timeout:8000});

  // A fresh document is needed to exercise an actual dynamic-module load failure.
  await page.route('**/stop-wave/modules/E37-v7.js',route=>route.fulfill({status:503,body:'fixture failure'}));
  await page.reload();await projection().waitFor({state:'visible'});
  await page.getByRole('button',{name:'上映画面を再読み込み'}).waitFor();
  await page.unroute('**/stop-wave/modules/E37-v7.js');
  await page.getByRole('button',{name:'上映画面を再読み込み'}).click();
  await canvas().waitFor({timeout:8000});
  await page.keyboard.press('Escape');await delay(700);
  assert.equal(await projection().isVisible(),false,'Escape closes the film');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({result:'PASS', fixture:'HTTP/Server state stubbed; actual Nova Output + BroadcastChannel + E37 assets',
    viewport:{width:1280,height:720}, recovered, osClockSkewMs:3600000,
    checks:['scheduled start','live Nova visible outside the window','landscape and narrow viewport','mid-film reload','end without clear','finished no replay','remote Stop','render failure end/reload','asset failure/reload','Escape']}));
} finally { await browser.close(); }
