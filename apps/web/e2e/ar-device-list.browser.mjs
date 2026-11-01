// Local browser fixture: actual Staff React page, no production Server or device changes.
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
const base = process.env.AR_LINT_TEST_URL ?? 'http://127.0.0.1:8798';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname));
const options = {headless:true};
if (process.env.AR_LINT_BROWSER_EXECUTABLE) options.executablePath=process.env.AR_LINT_BROWSER_EXECUTABLE;
const browser=await chromium.launch(options), context=await browser.newContext();
let oldResponse, calls=0, mode='success', devices=[];
const device=id=>({clientId:id,teamSlot:'A',assignment:null,assignmentVersion:1,switchId:null,revoked:false});
try {
  await context.route('**/api/auth/staff/session',route=>route.fulfill({json:{expiresAt:new Date(Date.now()+3600000).toISOString()}}));
  await context.route('**/api/admin/session-management',route=>route.fulfill({json:{currentSession:null,nextSession:null,deviceSwitch:null,assignmentConflict:false}}));
  await context.route('**/api/admin/devices',async route=>{
    if(route.request().method()==='POST') {devices=[device('tablet-a')];return route.fulfill({json:{clientId:'tablet-a',teamSlot:'A',credential:'fixture-only',revokedClientIds:[]}});}
    calls++;
    // StrictMode sends two initial requests. Keep the first pending until a newer registration succeeds.
    if(calls===1) {await new Promise(resolve=>{oldResponse=resolve});return route.fulfill({json:{devices:[device('obsolete')]}});}
    if(mode==='error') return route.fulfill({status:503,json:{error:'UNAVAILABLE'}});
    if(mode==='malformed') return route.fulfill({json:{}});
    if(mode==='unauthorized') return route.fulfill({status:401,json:{error:'UNAUTHENTICATED'}});
    return route.fulfill({json:{devices}});
  });
  await context.route('**/api/admin/devices/*/revoke',route=>{devices=[];return route.fulfill({json:{}})});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${base}/staff`);
  const panel=page.getByRole('region',{name:'AR端末管理'});
  await panel.getByLabel('端末ID',{exact:true}).first().waitFor();
  await page.waitForFunction(()=>!!document.querySelector('#ar-device-client-A:not(:disabled)'));
  assert.ok(calls>=2,'StrictMode should initiate a second request');
  await page.locator('#ar-device-client-A').fill('tablet-a');
  await panel.getByRole('button',{name:'端末を登録',exact:true}).first().click();
  await panel.getByRole('button',{name:'実行する',exact:true}).click();
  await panel.getByText('端末ID：').first().waitFor();
  assert.equal(await page.locator('#ar-device-client-A').inputValue(),'tablet-a');
  oldResponse();await page.waitForTimeout(200);
  assert.equal(await page.locator('#ar-device-client-A').inputValue(),'tablet-a','Old initial response must not replace the registered device');
  mode='error';await panel.getByRole('button',{name:'端末一覧を更新'}).click();
  await panel.getByRole('alert').getByText('Serverに接続できません。状態を確認してから再試行してください。').waitFor();
  mode='success';await panel.getByRole('button',{name:'端末一覧を更新'}).click();
  await panel.getByRole('button',{name:'端末を失効',exact:true}).waitFor();
  await panel.getByRole('button',{name:'端末を失効',exact:true}).click();
  await panel.getByRole('button',{name:'実行する',exact:true}).click();
  await panel.getByText('チームAの端末 tablet-a を失効しました。').waitFor();
  await panel.getByRole('button',{name:'端末を登録',exact:true}).first().waitFor();
  mode='malformed';await panel.getByRole('button',{name:'端末一覧を更新'}).click();
  await panel.getByRole('alert').getByText('端末操作に失敗しました。通信状態を確認してください。').waitFor();
  mode='unauthorized';await panel.getByRole('button',{name:'端末一覧を更新'}).click();
  await page.waitForURL(/\/staff\/login/);
  assert.deepEqual(errors,[]);
  console.log('PASS: StrictMode stale response, registration, refresh failure/retry, revocation and 401 redirect (local fixtures)');
} finally { if(oldResponse)oldResponse();await browser.close(); }
