// Local browser test: real Nova Control + Output against a local fixture Staff WebSocket server behind a TCP proxy.
// The proxy simulates network blips, and AUTO must resume shortly after the network comes back:
// - a blip where connection attempts hang (packets dropped: the attempt stays CONNECTING),
// - an outage where connection attempts fail fast for a while (the retry delay must stay short),
// - a connection that still looks open but no longer answers (checked when the browser reports it is online).
// Start Next dev with NEXT_PUBLIC_GAME_SERVER_WS_URL=ws://127.0.0.1:8798/ws (the proxy below) before running.
// Does not connect to a real/public Server.
import assert from 'node:assert/strict';
import net from 'node:net';
import { chromium } from '@playwright/test';
import { WebSocketServer } from 'ws';

const base = process.env.NOVA_TEST_URL || 'http://127.0.0.1:8797';
const proxyPort = Number(process.env.NOVA_BLIP_PROXY_PORT || 8798);
assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname), 'Local test only');
const sessionId = 'nova-network-blip-browser-fixture';
const delay = ms => new Promise(r => setTimeout(r, ms));

// Fixture Staff WebSocket server: pushes STATE_SYNC on connect and answers STATE_SYNC_REQUESTED, like the Server.
const stateSync = () => JSON.stringify({ protocolVersion: '0.1', type: 'STATE_SYNC', sessionId, teamId: null, stateVersion: 1,
  timestamp: new Date().toISOString(),
  payload: { role: 'STAFF_WEB', sessionStatus: 'ACTIVE', phase: 'OBSERVATION', teams: [], participatingTeamIds: [],
    stopWaveEffectStarted: false, stopWaveEffectStartedAt: null, stopWaveEffectEndsAt: null, gameClearedAt: null } });
const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
await new Promise(r => wss.once('listening', r));
// Only NOVA's Staff WebSocket (server-adapter) sends TIME_SYNC_REQUEST.
let novaConnections = 0;
wss.on('connection', socket => {
  let nova = false;
  socket.send(stateSync());
  socket.on('message', raw => {
    let request;
    try { request = JSON.parse(String(raw)); } catch { return; }
    if (request.type === 'TIME_SYNC_REQUEST' && !nova) { nova = true; novaConnections++; }
    if (request.type === 'STATE_SYNC_REQUESTED') socket.send(stateSync());
  });
});

// TCP proxy in front of the fixture server.
// pass: forward. blackhole: accept and never answer (the browser's attempt hangs). refuse: drop at once.
// freezeExisting() stops forwarding on the current connections without closing them.
let mode = 'pass';
const live = new Set();
const frozen = new Set();
const proxy = net.createServer(client => {
  live.add(client);
  client.on('close', () => live.delete(client));
  client.on('error', () => {});
  if (mode === 'refuse') { client.destroy(); return; }
  if (mode === 'blackhole') { client.on('data', () => {}); return; }
  const upstream = net.connect(wss.address().port, '127.0.0.1');
  live.add(upstream);
  upstream.on('close', () => { live.delete(upstream); client.destroy(); });
  upstream.on('error', () => {});
  client.on('close', () => upstream.destroy());
  client.on('data', data => { if (!frozen.has(client)) upstream.write(data); });
  upstream.on('data', data => { if (!frozen.has(client)) client.write(data); });
});
await new Promise((r, reject) => { proxy.once('error', reject); proxy.listen(proxyPort, '127.0.0.1', r); });
const cutAll = () => { for (const socket of live) socket.destroy(); };
const freezeExisting = () => { for (const socket of live) frozen.add(socket); };

const options = { headless: true };
if (process.env.NOVA_BROWSER_EXECUTABLE) options.executablePath = process.env.NOVA_BROWSER_EXECUTABLE;
const browser = await chromium.launch(options);
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const errors = [];
const management = { currentSession: { sessionId, status: 'ACTIVE', phase: 'OBSERVATION' },
  nextSession: null, deviceSwitch: null, assignmentConflict: false };
try {
  await context.route('**/api/auth/staff/session', route => route.fulfill({ json: { expiresAt: new Date(Date.now() + 7200000).toISOString() } }));
  // During an outage, session-management fails as well (shorter than the 30 s grace, so the target is kept).
  await context.route('**/api/admin/session-management', route => mode === 'pass'
    ? route.fulfill({ json: management })
    : route.fulfill({ status: 503, json: { error: 'UNAVAILABLE' } }));
  await context.route('**/nova/studio.js', route => route.fulfill({ contentType: 'text/javascript',
    body: 'window.vrmReady=true;window.renderSceneFrame=()=>{};' }));
  await context.route(/https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com)\//, route => route.abort());

  const output = await context.newPage();
  output.on('pageerror', error => errors.push(`output: ${error.message}`));
  await output.goto(`${base}/staff/nova/output`);
  await output.getByTestId('nova-output-root').waitFor({ timeout: 60000 });

  const control = await context.newPage();
  control.on('pageerror', error => errors.push(`control: ${error.message}`));
  await control.goto(`${base}/staff/nova/control`);
  const toggle = control.getByTestId('master-auto-toggle-btn');
  await toggle.waitFor({ timeout: 60000 });
  await control.getByTestId('selected-staff-session').filter({ hasText: sessionId }).waitFor();
  const armed = async () => (await toggle.textContent())?.includes('ARMED') ?? false;
  for (let attempt = 0; attempt < 30 && !(await armed()); attempt++) {
    if (await toggle.isEnabled()) await toggle.click();
    await delay(500);
  }
  assert.equal(await armed(), true, 'AUTO master can be armed once the session is confirmed (is Next dev using the proxy?)');

  const holdBadge = control.getByTestId('auto-hold-badge');
  const socketOpen = control.getByText('Server通信: OPEN');
  async function waitRecovered(label, limitMs, startedAt = Date.now()) {
    while (Date.now() - startedAt < limitMs) {
      if (await socketOpen.count() === 1 && await holdBadge.count() === 0) break;
      await delay(250);
    }
    const elapsed = Date.now() - startedAt;
    // textContent() waits for a missing element up to the default 30 s, so read with a short timeout.
    const holds = await holdBadge.textContent({ timeout: 500 }).catch(() => '');
    const status = await control.getByText(/^Server通信: /).textContent({ timeout: 500 }).catch(() => '');
    assert.equal(await socketOpen.count(), 1, `${label}: the Staff WebSocket reconnects within ${limitMs} ms (${status})`);
    assert.equal(await holdBadge.count(), 0, `${label}: no hold remains: ${holds}`);
    assert.equal(await armed(), true, `${label}: AUTO master stays ARMED`);
    console.log(`ok: ${label}: AUTO resumed ${elapsed} ms after the network came back`);
  }
  async function waitDisconnected(label) {
    await holdBadge.filter({ hasText: 'DISCONNECTED' }).waitFor({ timeout: 10000 });
    assert.equal(await armed(), true, `${label}: a disconnect only pauses AUTO`);
  }

  // 1. Packets are dropped for ~4 s: the existing connection dies and the reconnect attempt hangs.
  mode = 'blackhole';
  cutAll();
  await waitDisconnected('hang');
  await delay(4000);
  mode = 'pass';
  await waitRecovered('hang', Number(process.env.NOVA_BLIP_HANG_LIMIT_MS || 12000));

  // 2. Connection attempts fail fast for ~20 s (backoff would grow), then the network comes back.
  mode = 'refuse';
  cutAll();
  await waitDisconnected('outage');
  await delay(20000);
  mode = 'pass';
  await waitRecovered('outage', 8000);

  // 3. The connection still looks open but no longer answers. When the browser reports it is online,
  // NOVA checks the connection and replaces it once the check goes unanswered (5 s).
  const novaBefore = novaConnections;
  const staleStartedAt = Date.now();
  freezeExisting();
  await control.evaluate(() => window.dispatchEvent(new Event('online')));
  for (let i = 0; i < 48 && novaConnections === novaBefore; i++) await delay(250);
  assert.ok(novaConnections > novaBefore, 'stale: an unanswered connection is replaced');
  await waitRecovered('stale', 20000, staleStartedAt);

  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  cutAll();
  proxy.close();
  wss.close();
}
