import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const base=process.env.NOVA_TEST_URL || 'http://127.0.0.1:18976';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname),'Local test only');
const sessionId='achievement-local-fixture';
const evidenceDir=process.env.NOVA_EVIDENCE_DIR ? resolve(process.env.NOVA_EVIDENCE_DIR) : null;
const options={headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']};
if (process.env.NOVA_BROWSER_EXECUTABLE) options.executablePath=process.env.NOVA_BROWSER_EXECUTABLE;
const browser=await chromium.launch(options);
const context=await browser.newContext({viewport:{width:1280,height:720}});
const errors=[];
try {
  await context.route('**/*',route=>{const url=new URL(route.request().url()); if(url.hostname!=='127.0.0.1'&&url.hostname!=='localhost') return route.abort(); return route.continue();});
  await context.route('**/api/auth/staff/session',route=>route.fulfill({json:{expiresAt:new Date(Date.now()+7200000).toISOString()}}));
  await context.route('**/api/admin/session-management',route=>route.fulfill({json:{currentSession:{sessionId,status:'ACTIVE',phase:'FINISHED'},nextSession:null,deviceSwitch:null,assignmentConflict:null}}));
  await context.routeWebSocket(/\/ws(?:\?.*)?$/,socket=>socket.onMessage(()=>{}));
  const control=await context.newPage(); await control.goto(`${base}/nova/scenes_manifest.json`);
  await control.evaluate(({sessionId})=>{
    const channel=new BroadcastChannel('machikane:nova:v1');
    const teams=['A','B','C','D'].map((teamId,i)=>({teamId,observationStatus:['CORRECT','INCORRECT','UNSUBMITTED','UNKNOWN'][i],achievementFlagsKnown:true,interferenceCleared:i<2,finalPuzzleUnlocked:i<2,coordinatesRevealed:i<2,reverseTraceElapsedMs:i===0?275000:null,ready:false}));
    const f=window.fixture={snapshot:{sessionId,connectionEpoch:'local-fixture',receivedSeq:1,stateVersion:1,receivedAt:Date.now(),sessionStatus:'ACTIVE',phase:'FINISHED',teams,participatingTeamIds:['A','B','C','D'],stopWaveEffectStarted:false,stopWaveEffectStartedAt:null,stopWaveEffectEndsAt:null,gameClearedAt:null},summary:null,results:[],suspended:false};
    f.send=payload=>channel.postMessage({localProtocolVersion:1,senderId:'local-fixture',role:'CONTROLLER',sentAt:Date.now(),...payload});
    f.publish=()=>{if(!f.suspended)f.send({type:'SERVER_SNAPSHOT',snapshot:f.snapshot});};
    channel.onmessage=({data})=>{if(data.type==='PLAYER_STATE')f.summary=data.state;if(data.type==='COMMAND_RESULT')f.results.push(data.result);if(data.type==='HELLO')f.publish();};
    setInterval(()=>{f.send({type:'HEARTBEAT'});if(!f.suspended){f.snapshot.receivedSeq++;f.publish();}},500);
  },{sessionId});
  const output=await context.newPage();output.on('pageerror',e=>errors.push(e.message));
  await output.goto(`${base}/staff/nova/output`);await output.getByTestId('nova-output-root').waitFor({timeout:60000});
  await control.waitForFunction(id=>window.fixture.summary?.run?.sessionId===id&&window.fixture.summary?.assetsReady,sessionId,{timeout:60000});
  await output.getByTestId('open-output-setup-btn').click();
  await output.getByTestId('output-audio-unlock-btn').click();
  const rate=output.getByTestId('output-playback-rate-input');await rate.fill('1');await rate.press('Tab');
  await output.getByRole('button',{name:'閉じる (Shift+S)'}).click();

  // 1. Threshold check: before 16.684 sec, projection must NOT be visible
  await control.evaluate(()=>{const f=window.fixture;f.send({type:'INTENT',envelope:{commandId:crypto.randomUUID(),expectedRevision:f.summary.run.revision,intent:{kind:'PLAY',cueId:'Q06_ENDING'}}});});
  await control.waitForFunction(()=>window.fixture.summary?.activeCueId==='Q06_ENDING',{timeout:5000});
  assert.equal(await output.getByTestId('nova-achievement-results-projection').count(), 0);

  // Wait until threshold (16.684s) reached and projection appears
  await output.getByTestId('nova-achievement-results-projection').waitFor({timeout:50000}).catch(async e=>{console.log('DEBUG',JSON.stringify(await control.evaluate(()=>window.fixture)));throw e;});

  // 2. Pause check: pause playback, projection remains visible and values held
  await control.evaluate(()=>{const f=window.fixture;f.send({type:'INTENT',envelope:{commandId:crypto.randomUUID(),expectedRevision:f.summary.run.revision,intent:{kind:'PAUSE'}}});});
  await control.waitForFunction(()=>window.fixture.summary?.mediaState==='PAUSED',{timeout:5000});
  const pausedAt=await control.evaluate(()=>window.fixture.summary.currentTimeSec);
  await output.waitForTimeout(800);
  assert.equal(await control.evaluate(()=>window.fixture.summary.currentTimeSec),pausedAt);
  assert.ok(await output.getByTestId('nova-achievement-results-projection').isVisible());
  const teams=await output.locator('[data-testid^="achievement-team-"]').allInnerTexts();
  assert.equal(teams.length,4);
  assert.match(await output.getByTestId('achievement-clear-time-A').innerText(),/4:35/);
  assert.match(await output.getByTestId('achievement-clear-time-B').innerText(),/記録なし/);
  assert.equal(await output.getByTestId('achievement-clear-time-C').count(),0);

  // 3. Layout check
  if (evidenceDir) await mkdir(evidenceDir,{recursive:true});
  const layouts=[]; const layoutFailures=[];
  for (const count of [1,2,3,4]) {
    await control.evaluate(count=>{const f=window.fixture;f.snapshot.participatingTeamIds=['A','B','C','D'].slice(0,count);f.snapshot.receivedSeq++;f.publish();},count);
    await output.waitForFunction(count=>document.querySelectorAll('[data-testid^="achievement-team-"]').length===count,count,{timeout:5000});
    const layout=await output.evaluate(()=>{
      const panel=document.querySelector('[data-testid="nova-achievement-results-projection"]');
      const box=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};};
      const cards=[...document.querySelectorAll('[data-testid^="achievement-team-"]')];
      return {panel:box(panel),cards:cards.map(box),footer:box(panel.querySelector('footer')),overflow:[panel,...cards].map(e=>({clientWidth:e.clientWidth,scrollWidth:e.scrollWidth,clientHeight:e.clientHeight,scrollHeight:e.scrollHeight}))};
    });
    for(const card of layout.cards) {
      assert.ok(card.left>=layout.panel.left&&card.right<=layout.panel.right&&card.top>=layout.panel.top&&card.bottom<=layout.panel.bottom,`card outside panel: ${JSON.stringify(layout)}`);
    }
    if (!layout.overflow.every(o=>o.scrollWidth<=o.clientWidth&&o.scrollHeight<=o.clientHeight)) layoutFailures.push({count,reason:'overflow'});
    if (layout.footer.bottom>layout.panel.bottom || layout.cards.some(c=>c.bottom>layout.footer.top)) layoutFailures.push({count,reason:'footer clipped or overlaps card'});
    for(let i=1;i<layout.cards.length;i++) assert.ok(layout.cards[i-1].right<=layout.cards[i].left,`overlap: ${JSON.stringify(layout)}`);
    assert.ok(layout.panel.bottom<518.66,'panel overlaps subtitle title');
    if (evidenceDir) await output.screenshot({path:resolve(evidenceDir,`q06-${count}-teams.png`)});
    layouts.push({count,...layout});
  }

  // 4. Temporary disconnect check: retains last safely sanitized record visibly marked "更新停止"
  await control.evaluate(()=>{const f=window.fixture;f.suspended=true;f.send({type:'SERVER_HOLD_UPDATE',reason:'DISCONNECTED',active:true});});
  await output.getByTestId('achievement-stale-badge').waitFor({timeout:5000});
  assert.equal(await output.locator('[data-testid^="achievement-team-"]').count(), 4);
  if (evidenceDir) await output.screenshot({path:resolve(evidenceDir,'q06-disconnected.png')});

  // 5. Fresh snapshot update: reconnect and verify stale indicator clears back to fresh
  await control.evaluate(()=>{const f=window.fixture;f.suspended=false;f.snapshot.receivedSeq++;f.publish();f.send({type:'SERVER_HOLD_UPDATE',reason:'DISCONNECTED',active:false});});
  await output.getByTestId('achievement-fresh-badge').waitFor({timeout:5000});

  // 6. Resume to Q06 completion and idle: stays continuously visible (does NOT disappear at 25.505 sec)
  await control.evaluate(()=>{const f=window.fixture;f.send({type:'INTENT',envelope:{commandId:crypto.randomUUID(),expectedRevision:f.summary.run.revision,intent:{kind:'RESUME'}}});});
  await control.waitForFunction(()=>window.fixture.summary?.activeCueId===null||window.fixture.summary?.activeCueId===undefined,{timeout:35000});
  assert.ok(await output.getByTestId('nova-achievement-results-projection').isVisible());
  assert.equal(await output.locator('[data-testid^="achievement-team-"]').count(), 4);

  const info=await output.evaluate(()=>({vrmReady:window.vrmReady,canvas:!!document.querySelector('#out')}));
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({result:layoutFailures.length?'FAIL layout':'PASS',teams,layouts,layoutFailures,info,disconnect:'stale marked',endAndIdle:'held continuously',errors}));
  assert.deepEqual(layoutFailures,[]);
} finally {await browser.close();}
