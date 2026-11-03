// Local-only integration fixture for the 3D Nova result lifecycle. No public server is contacted.
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const base = process.env.NOVA_TEST_URL || 'http://127.0.0.1:18976';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname), 'Local test only');
const firstSession = 'continuity-session-a';
const nextSession = 'continuity-session-b';
let selectedSession = firstSession;
const options = { headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] };
if (process.env.NOVA_BROWSER_EXECUTABLE) options.executablePath = process.env.NOVA_BROWSER_EXECUTABLE;
const browser = await chromium.launch(options);
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const errors = [];

try {
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return ['localhost', '127.0.0.1'].includes(url.hostname) ? route.continue() : route.abort();
  });
  await context.route('**/api/auth/staff/session', route => route.fulfill({ json: { expiresAt: new Date(Date.now() + 7200000).toISOString() } }));
  await context.route('**/api/admin/session-management', route => route.fulfill({ json: {
    currentSession: selectedSession ? { sessionId: selectedSession, status: 'ACTIVE', phase: 'FINISHED' } : null,
    nextSession: null, deviceSwitch: null, assignmentConflict: null,
  } }));
  await context.routeWebSocket(/\/ws(?:\?.*)?$/, socket => socket.onMessage(() => {}));

  const controller = await context.newPage();
  await controller.goto(`${base}/nova/scenes_manifest.json`);
  await controller.evaluate(({ firstSession }) => {
    const channel = new BroadcastChannel('machikane:nova:v1');
    const teams = ['A', 'B', 'C', 'D'].map((teamId, i) => ({
      teamId, observationStatus: 'CORRECT', achievementFlagsKnown: true,
      interferenceCleared: true, finalPuzzleUnlocked: true, coordinatesRevealed: i < 2,
      reverseTraceElapsedMs: i === 0 ? 275000 : null, ready: false,
    }));
    const f = window.continuity = { snapshot: {
      sessionId: firstSession, connectionEpoch: 'epoch-a', receivedSeq: 1, stateVersion: 1,
      receivedAt: Date.now(), sessionStatus: 'ACTIVE', phase: 'FINISHED', teams,
      participatingTeamIds: ['A', 'B', 'C', 'D'], stopWaveEffectStarted: false,
      stopWaveEffectStartedAt: null, stopWaveEffectEndsAt: null, gameClearedAt: null,
    }, summary: null, results: [], suspended: true };
    f.send = payload => channel.postMessage({ localProtocolVersion: 1, senderId: 'continuity-fixture',
      role: 'CONTROLLER', sentAt: Date.now(), ...payload });
    f.publish = () => { if (!f.suspended) f.send({ type: 'SERVER_SNAPSHOT', snapshot: f.snapshot }); };
    f.command = intent => {
      const commandId = crypto.randomUUID();
      f.send({ type: 'INTENT', envelope: { commandId, expectedRevision: f.summary.run.revision, intent } });
      return commandId;
    };
    channel.onmessage = ({ data }) => {
      if (data.type === 'PLAYER_STATE') f.summary = data.state;
      if (data.type === 'COMMAND_RESULT') f.results.push(data.result);
      if (data.type === 'HELLO') f.publish();
    };
    setInterval(() => { f.send({ type: 'HEARTBEAT' }); f.publish(); }, 500);
  }, { firstSession });

  const output = await context.newPage();
  output.on('pageerror', error => errors.push(error.message));
  await output.goto(`${base}/staff/nova/output`);
  await output.getByTestId('nova-output-root').waitFor({ timeout: 60000 });
  await controller.waitForFunction(() => window.continuity.summary?.assetsReady, null, { timeout: 60000 });
  await output.getByTestId('open-output-setup-btn').click();
  await output.getByTestId('output-audio-unlock-btn').click();
  await output.getByRole('button', { name: '閉じる (Shift+S)' }).click();
  const projection = () => output.getByTestId('nova-achievement-results-projection');
  const command = async intent => {
    const id = await controller.evaluate(intent => window.continuity.command(intent), intent);
    await controller.waitForFunction(id => window.continuity.results.some(result => result.commandId === id), id, { timeout: 10000 });
    const result = await controller.evaluate(id => window.continuity.results.find(result => result.commandId === id), id);
    assert.equal(result.accepted, true, JSON.stringify(result));
    return result;
  };
  const switchRun = async sessionId => {
    for (let attempt = 0; attempt < 20; attempt++) {
      const id = await controller.evaluate(sessionId => window.continuity.command({ kind: 'SWITCH_SESSION', sessionId, mode: 'NEW_RUN' }), sessionId);
      await controller.waitForFunction(id => window.continuity.results.some(result => result.commandId === id), id, { timeout: 10000 });
      if (await controller.evaluate(id => window.continuity.results.find(result => result.commandId === id).accepted, id)) return;
      await output.waitForTimeout(500);
    }
    throw new Error(`Output did not accept NEW_RUN for ${sessionId}`);
  };
  const assertFirstResult = async () => {
    await projection().waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await output.locator('[data-testid^="achievement-team-"]').count(), 4);
    assert.match(await output.getByTestId('achievement-clear-time-A').innerText(), /4:35/);
  };

  // Begin a run before any server snapshot. The record can start, but unknown data must not be invented.
  await switchRun(firstSession);
  await controller.waitForFunction(id => window.continuity.summary?.run?.sessionId === id, firstSession, { timeout: 10000 });
  await command({ kind: 'PLAY', cueId: 'Q06_ENDING' });
  await controller.waitForFunction(() => window.continuity.summary?.activeCueId === 'Q06_ENDING' &&
    window.continuity.summary?.currentTimeSec < 16.684, null, { timeout: 15000 });
  assert.equal(await projection().isVisible(), false, 'Do not show the record before the registration line');
  await projection().waitFor({ state: 'visible', timeout: 50000 });
  await output.getByTestId('achievement-unavailable-notice').waitFor({ timeout: 5000 });
  assert.equal(await output.locator('[data-testid^="achievement-team-"]').count(), 0);
  const beforeReloadEpoch = await controller.evaluate(() => window.continuity.summary.playerEpoch);
  await controller.evaluate(() => { window.continuity.summary = null; });
  await output.reload();
  await output.getByTestId('nova-output-root').waitFor({ timeout: 60000 });
  await controller.waitForFunction(({ id, oldEpoch }) => window.continuity.summary?.run?.sessionId === id &&
    window.continuity.summary?.playerEpoch !== oldEpoch && window.continuity.summary?.assetsReady,
    { id: firstSession, oldEpoch: beforeReloadEpoch }, { timeout: 60000 });
  assert.notEqual(await controller.evaluate(() => window.continuity.summary.mediaState), 'PLAYING',
    'Reload during speech must not automatically replay audio');
  await projection().waitFor({ state: 'visible', timeout: 10000 });
  await output.getByTestId('achievement-unavailable-notice').waitFor({ timeout: 5000 });
  await controller.evaluate(() => { const f = window.continuity; f.snapshot.receivedSeq++; f.suspended = false; f.publish(); });
  await assertFirstResult();
  await command({ kind: 'RECOVER_DECISION', cueId: 'Q06_ENDING', decision: 'RESUME_POSITION' });
  await controller.waitForFunction(() => window.continuity.summary?.activeCueId === 'Q06_ENDING' &&
    window.continuity.summary.currentTimeSec >= 26, null, { timeout: 50000 });
  await assertFirstResult();
  await controller.waitForFunction(() => window.continuity.summary?.mediaState === 'IDLE' &&
    window.continuity.summary?.activeCueId === null, null, { timeout: 50000 });
  await assertFirstResult();

  // No fake progress while disconnected: same snapshot/epoch must not be mistaken for a new sync.
  await controller.evaluate(() => { const f = window.continuity; f.suspended = true;
    f.send({ type: 'SERVER_HOLD_UPDATE', reason: 'DISCONNECTED', active: true }); });
  await assertFirstResult();
  await output.getByText('更新停止', { exact: false }).waitFor({ timeout: 10000 });
  await controller.evaluate(() => { const f = window.continuity; f.send({ type: 'SERVER_SNAPSHOT', snapshot: f.snapshot }); });
  await output.getByText('更新停止', { exact: false }).waitFor({ timeout: 10000 });
  await controller.evaluate(() => { const f = window.continuity; f.snapshot.receivedSeq++; f.suspended = false; f.publish(); });
  await output.getByText('更新停止', { exact: false }).waitFor({ state: 'hidden', timeout: 10000 });

  // A freshly delivered but incomplete snapshot must not erase the last verified record.
  await controller.evaluate(() => { const f = window.continuity; f.snapshot.participatingTeamIds = null;
    f.snapshot.receivedSeq++; f.publish(); });
  await output.getByText('更新停止', { exact: false }).waitFor({ timeout: 10000 });
  await assertFirstResult();
  await controller.evaluate(() => { const f = window.continuity; f.snapshot.participatingTeamIds = ['A', 'B', 'C', 'D'];
    f.snapshot.receivedSeq++; f.publish(); });
  await output.getByText('更新停止', { exact: false }).waitFor({ state: 'hidden', timeout: 10000 });
  await assertFirstResult();

  // A completed cue must not replay after a same-session reload, but its results should return.
  const beforeCompletedReloadEpoch = await controller.evaluate(() => window.continuity.summary.playerEpoch);
  await controller.evaluate(() => { window.continuity.summary = null; });
  await output.reload();
  await output.getByTestId('nova-output-root').waitFor({ timeout: 60000 });
  await controller.waitForFunction(({ id, oldEpoch }) => window.continuity.summary?.run?.sessionId === id &&
    window.continuity.summary?.playerEpoch !== oldEpoch && window.continuity.summary?.assetsReady,
    { id: firstSession, oldEpoch: beforeCompletedReloadEpoch }, { timeout: 60000 });
  await assertFirstResult();
  const afterReload = await controller.evaluate(() => window.continuity.summary);
  assert.notEqual(afterReload.activeCueId, 'Q06_ENDING', 'Reload must not replay speech');
  assert.equal(afterReload.run.entries.filter(entry => entry.cueId === 'Q06_ENDING' && entry.status === 'COMPLETED').length, 1);

  // Temporary absence of a selected session retains the last known result with a stale indicator.
  selectedSession = null;
  await output.getByText('更新停止', { exact: false }).waitFor({ timeout: 15000 });
  await assertFirstResult();
  selectedSession = firstSession;
  await controller.evaluate(() => { const f = window.continuity; f.snapshot.receivedSeq++; f.publish(); });
  await assertFirstResult();

  // A new run in the same session preserves the record until a genuinely different session is selected.
  await switchRun(firstSession);
  await assertFirstResult();

  // Simulate management choosing a different session before the control window requests the run switch.
  selectedSession = nextSession;
  await controller.evaluate(() => { window.continuity.suspended = true; });
  await switchRun(nextSession);
  await controller.waitForFunction(id => window.continuity.summary?.run?.sessionId === id, nextSession, { timeout: 10000 });
  assert.equal(await output.getByTestId('achievement-team-A').count(), 0, 'Old result must disappear after switch');
  await controller.evaluate(() => { const f = window.continuity; f.send({ type: 'SERVER_SNAPSHOT', snapshot: f.snapshot }); });
  await output.waitForTimeout(800);
  assert.equal(await output.getByTestId('achievement-team-A').count(), 0, 'A delayed old-session snapshot must not restore old result');
  await controller.evaluate(sessionId => { const f = window.continuity;
    f.snapshot = { ...f.snapshot, sessionId, connectionEpoch: 'epoch-b', receivedSeq: 1, teams: [], participatingTeamIds: [] };
    f.suspended = false; f.publish();
  }, nextSession);
  await output.waitForTimeout(800);
  assert.equal(await output.getByTestId('achievement-team-A').count(), 0, 'New session never inherits the previous result');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ result: 'PASS', checks: ['start without snapshot', 'start boundary', 'after line', 'idle hold', 'stale status', 'missing participants and recovery', 'same-session reload', 'temporary missing session', 'same-session NEW_RUN', 'new-session switch', 'late old snapshot'], errors }));
} finally {
  await browser.close();
}
