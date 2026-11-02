// Local browser fixture test: real Nova Control + Output, stubbed auth, session-management and Server state.
// Once armed, the AUTO master must stay ARMED through
// - a brief session-management failure (the target session is kept and the Staff WebSocket is not rebuilt),
// - a Staff WebSocket reconnect (no INITIAL_OR_RECONNECTED hold is added),
// - a prolonged session-management failure (AUTO is only paused while the target session is unknown).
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
let novaSocket = null;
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
      if (request.type === 'TIME_SYNC_REQUEST' && !nova) { nova = true; novaSocketsOpened++; novaSocket = socket; }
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

  const holdBadge = control.getByTestId('auto-hold-badge');
  const noHolds = async () => (await holdBadge.count()) === 0;

  // The Server drops the Staff WebSocket (network blip, deploy, 1011). The adapter reconnects after ~1 s.
  novaSocket.close({ code: 1011, reason: 'fixture drop' });
  const socketsBeforeDrop = novaSocketsOpened;
  for (let i = 0; i < 40 && novaSocketsOpened === socketsBeforeDrop; i++) await delay(250);
  assert.ok(novaSocketsOpened > socketsBeforeDrop, 'NOVA Staff WebSocket reconnects');
  // The toggle is enabled only while the Staff WebSocket is open.
  for (let i = 0; i < 40 && !(await toggle.isEnabled()); i++) await delay(250);
  await delay(2000);
  assert.equal(await armed(), true, 'A Staff WebSocket reconnect must not disarm the AUTO master');
  assert.equal(await noHolds(), true, `No hold remains after reconnect: ${await holdBadge.textContent().catch(() => '')}`);
  console.log('ok: AUTO master stayed ARMED through a Staff WebSocket reconnect');

  // If the session stays unconfirmed beyond the grace period (30 s), NOVA releases the target and pauses AUTO,
  // but keeps the master ARMED. Once the session is confirmed again, AUTO resumes without re-arming.
  failManagementUntil = Date.now() + 40000;
  await control.getByTestId('selected-staff-session').filter({ hasText: '確認中・対象なし' }).waitFor({ timeout: 40000 });
  assert.equal(await armed(), true, 'A prolonged failure only pauses AUTO');
  await holdBadge.filter({ hasText: 'AUTO一時停止中' }).waitFor({ timeout: 5000 });
  console.log(`ok: a prolonged failure paused AUTO (${await holdBadge.textContent()})`);
  await control.getByTestId('selected-staff-session').filter({ hasText: sessionId }).waitFor({ timeout: 20000 });
  for (let i = 0; i < 40 && !(await noHolds()); i++) await delay(250);
  assert.equal(await armed(), true, 'AUTO master is still ARMED after the session is confirmed again');
  assert.equal(await noHolds(), true, `No hold remains after recovery: ${await holdBadge.textContent().catch(() => '')}`);
  console.log('ok: AUTO resumed after the session was confirmed again');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
