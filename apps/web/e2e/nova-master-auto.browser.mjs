// Local browser fixture test: real Nova Control + Output, stubbed auth, session-management and Server state.
// A single failed session-management poll must not disarm the AUTO master (it used to clear the target
// session, which added SESSION_SWITCH_PENDING and rebuilt the Staff WebSocket).
// Does not connect to a real/public Server or advance a session.
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const base = process.env.NOVA_TEST_URL || 'http://127.0.0.1:8796';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname), 'Local test only');
const sessionId = 'nova-master-auto-browser-fixture';
const delay = ms => new Promise(r => setTimeout(r, ms));
const options = { headless: true };
if (process.env.NOVA_BROWSER_EXECUTABLE) options.executablePath = process.env.NOVA_BROWSER_EXECUTABLE;
const browser = await chromium.launch(options);
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const errors = [];
const management = { currentSession: { sessionId, status: 'ACTIVE', phase: 'OBSERVATION' },
  nextSession: null, deviceSwitch: null, assignmentConflict: false };
let failManagementUntil = 0;
let failedManagementPolls = 0;
// Only NOVA's Staff WebSocket (server-adapter) sends TIME_SYNC_REQUEST. The general Staff API socket
// is separately dropped by StaffSessionProvider while the session cannot be confirmed.
let novaSocketsOpened = 0;
try {
  await context.route('**/api/auth/staff/session', route => route.fulfill({ json: { expiresAt: new Date(Date.now() + 7200000).toISOString() } }));
  await context.route('**/api/admin/session-management', route => {
    if (Date.now() < failManagementUntil) {
      failedManagementPolls++;
      return route.fulfill({ status: 503, json: { error: 'UNAVAILABLE' } });
    }
    return route.fulfill({ json: management });
  });
  await context.route('**/nova/studio.js', route => route.fulfill({ contentType: 'text/javascript',
    body: 'window.vrmReady=true;window.renderSceneFrame=()=>{};' }));
  await context.route(/https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com)\//, route => route.abort());
  await context.routeWebSocket(/\/ws(?:\?.*)?$/, socket => {
    let nova = false;
    socket.onMessage(raw => {
      const request = JSON.parse(String(raw));
      if (request.type === 'TIME_SYNC_REQUEST' && !nova) { nova = true; novaSocketsOpened++; }
      if (request.type !== 'STATE_SYNC_REQUESTED') return;
      socket.send(JSON.stringify({ protocolVersion: '0.1', type: 'STATE_SYNC', sessionId, teamId: null, stateVersion: 1,
        timestamp: new Date().toISOString(),
        payload: { role: 'STAFF_WEB', sessionStatus: 'ACTIVE', phase: 'OBSERVATION', teams: [], participatingTeamIds: [],
          stopWaveEffectStarted: false, stopWaveEffectStartedAt: null, stopWaveEffectEndsAt: null, gameClearedAt: null } }));
    });
  });

  const output = await context.newPage();
  output.on('pageerror', error => errors.push(`output: ${error.message}`));
  await output.goto(`${base}/staff/nova/output`);
  await output.getByTestId('nova-output-root').waitFor({ timeout: 60000 });

  const control = await context.newPage();
  control.on('pageerror', error => errors.push(`control: ${error.message}`));
  await control.goto(`${base}/staff/nova/control`);
  const toggle = control.getByTestId('master-auto-toggle-btn');
  await toggle.waitFor({ timeout: 60000 });

  // Wait for Output to adopt the selected session, then arm.
  await control.getByTestId('selected-staff-session').filter({ hasText: sessionId }).waitFor();
  const armed = async () => (await toggle.textContent())?.includes('ARMED') ?? false;
  for (let attempt = 0; attempt < 30 && !(await armed()); attempt++) {
    if (await toggle.isEnabled()) await toggle.click();
    await delay(500);
  }
  assert.equal(await armed(), true, 'AUTO master can be armed once the session is confirmed');
  const socketsBeforeBlip = novaSocketsOpened;
  assert.ok(socketsBeforeBlip >= 1, 'NOVA Staff WebSocket is detected');

  // Both tabs poll every 2 s. Fail every poll for ~3 s, then recover.
  failManagementUntil = Date.now() + 3000;
  await delay(3000);
  assert.ok(failedManagementPolls > 0, 'The blip reached at least one poll');
  await control.getByTestId('selected-staff-session-holding').waitFor({ timeout: 5000 }).catch(() => {});
  await delay(4000);

  assert.equal(await armed(), true, 'A brief session-management failure must not disarm the AUTO master');
  assert.equal(novaSocketsOpened, socketsBeforeBlip, 'NOVA Staff WebSocket is not rebuilt for a brief failure');
  console.log(`ok: AUTO master stayed ARMED through ${failedManagementPolls} failed session-management polls`);

  // If the session stays unconfirmed beyond the grace period (30 s), NOVA still releases the target and disarms.
  failManagementUntil = Date.now() + 40000;
  await control.getByTestId('selected-staff-session').filter({ hasText: '確認中・対象なし' }).waitFor({ timeout: 40000 });
  assert.equal(await armed(), false, 'A prolonged failure still disarms the AUTO master');
  console.log('ok: a prolonged failure released the target session and disarmed the AUTO master');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
