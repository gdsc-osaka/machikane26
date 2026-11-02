// Run: node --experimental-strip-types apps/web/e2e/nova-resync-workerd.integration.mjs
// Requires local workspace dependencies (npm ci). The Worker always binds to 127.0.0.1.
// Isolated local Workerd + D1 probe of the actual Nova adapter and real stop-wave event.
// Real server frames are used; one pre-event STATE_SYNC is intentionally delayed at
// the client boundary to force the race. Nothing reaches a public endpoint.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const gameDir = join(root, 'apps/game-server');
const req = createRequire(join(root, 'package.json'));
const WS = req('ws');
const runtime = await mkdtemp(join(tmpdir(), 'nova-adapter-probe-'));
const config = join(runtime, 'wrangler.json');
const persist = join(runtime, 'state');
const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
const origin = 'http://localhost:3000';
const testCookie = 'machikane26_staff_session=fixture-staff';
const sessionId = `nova-probe-${Date.now()}`;
const sockets = [];
const env = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', WRANGLER_SEND_METRICS: 'false',
  XDG_CONFIG_HOME: join(runtime, 'xdg-config') };
// This fixture never needs the user's Cloudflare account or API credentials.
for (const name of ['CLOUDFLARE_API_TOKEN', 'CF_API_TOKEN', 'CLOUDFLARE_API_KEY', 'CLOUDFLARE_EMAIL',
  'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_BASE_URL']) delete env[name];
const local = ['--local', '--config', config, '--persist-to', persist];
const command = (...args) => execFileSync(process.execPath, [wrangler, ...args], {
  cwd: root, env, stdio: ['ignore', 'ignore', 'pipe'], timeout: 90000, windowsHide: true,
});
async function waitUntil(predicate, description, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (predicate()) return; await delay(20); }
  throw Error(`Timed out: ${description}`);
}
let worker, adapter, operator, deliverHeld, holdNext = false, held = null;
let stage = 'setup';
let stopEventAt = null, lastStateSyncRequestAt = null;
const sentTypes = [];
const frameTypes = [];
const snapshots = [];
const statuses = [];
const previousWebSocket = globalThis.WebSocket;
class InstrumentedWebSocket {
  static OPEN = WS.OPEN;
  constructor(url) {
    this.socket = new WS(url, { headers: { Origin: origin, Cookie: testCookie } });
    sockets.push(this.socket);
    deliverHeld = frame => this.onmessage?.({ data: frame });
    this.socket.on('open', () => this.onopen?.());
    this.socket.on('close', code => this.onclose?.({ code }));
    this.socket.on('error', () => this.onerror?.());
    this.socket.on('message', data => {
      const text = data.toString();
      const type = JSON.parse(text).type;
      frameTypes.push(type);
      if (type === 'STOP_WAVE_EFFECT_STARTED') stopEventAt = performance.now();
      if (type === 'STATE_SYNC' && holdNext) {
        holdNext = false;
        held = text;
        return;
      }
      this.onmessage?.({ data: text });
    });
  }
  get readyState() { return this.socket.readyState; }
  send(text) {
    const type = JSON.parse(text).type;
    sentTypes.push(type);
    if (type === 'STATE_SYNC_REQUESTED') lastStateSyncRequestAt = performance.now();
    this.socket.send(text);
  }
  close() { this.socket.close(); }
}

try {
  const portServer = createServer();
  await new Promise(ok => portServer.listen(0, '127.0.0.1', ok));
  const port = portServer.address().port;
  await new Promise(ok => portServer.close(ok));
  const base = `http://127.0.0.1:${port}`;
  await writeFile(config, JSON.stringify({
    name: 'nova-adapter-probe', main: join(gameDir, 'tests/worker-entry.ts'), compatibility_date: '2026-09-26',
    migrations: [{ tag: 'v1', new_sqlite_classes: ['GameState', 'DeviceManager', 'HardwareHub', 'ReservationDesk'] }],
    durable_objects: { bindings: [
      { name: 'GAME_STATE', class_name: 'GameState' }, { name: 'DEVICE_MANAGER', class_name: 'DeviceManager' },
      { name: 'HARDWARE_HUB', class_name: 'HardwareHub' }, { name: 'RESERVATION_DESK', class_name: 'ReservationDesk' },
    ] },
    d1_databases: [{ binding: 'game_server_db', database_name: 'game-server-db',
      database_id: '00000000-0000-0000-0000-000000000001', migrations_dir: join(gameDir, 'migrations') }],
    vars: { APP_ENV: 'development', TEST_SIGNAL_TOKEN: 'local-test-signal', DEV_ALLOWED_ORIGINS: origin },
  }));
  command('d1', 'migrations', 'apply', 'game-server-db', ...local);
  worker = spawn(process.execPath, [wrangler, 'dev', ...local, '--ip', '127.0.0.1', '--port', String(port)],
    { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  worker.stdout.resume(); worker.stderr.resume();
  let started = false;
  for (let i = 0; i < 200; i++) {
    if (worker.exitCode !== null) throw Error(`Worker exited (${worker.exitCode})`);
    try { if ((await fetch(`${base}/ws`)).status === 426) { started = true; break; } } catch {}
    await delay(100);
  }
  assert.ok(started, 'isolated workerd starts');
  stage = 'prepare local fixture phase';
  const setState = await fetch(`${base}/_test/sessions/${sessionId}/state`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-Signal-Token': 'local-test-signal' },
    body: JSON.stringify({ status: 'ACTIVE', phase: 'FINAL_TRANSMISSION' }) });
  assert.equal(setState.status, 200);
  const { connectClient } = await import(pathToFileURL(join(gameDir, 'tests/support/websocket-client.mjs')).href);
  operator = await connectClient(base, `sessionId=${sessionId}&role=STAFF_WEB`, { Origin: origin, Cookie: testCookie });
  sockets.push(operator.socket);
  await operator.wait('STATE_SYNC');
  globalThis.WebSocket = InstrumentedWebSocket;
  const { createNovaStaffSocketAdapter } = await import(pathToFileURL(join(root, 'apps/web/src/features/nova/server-adapter.ts')).href);
  const { novaStopWaveFrame } = await import(pathToFileURL(join(root, 'apps/web/src/features/nova/stop-wave.ts')).href);
  stage = 'connect real adapter';
  adapter = createNovaStaffSocketAdapter({ url: `${base.replace(/^http/, 'ws')}/ws`, sessionId, syncTimeoutMs: 5000,
    callbacks: { onSnapshot: snapshot => snapshots.push(snapshot), onStatusChange: value => statuses.push(value), onSyncTimeoutChange() {} } });
  await waitUntil(() => statuses.includes('open') && snapshots.length > 0, 'real staff adapter initial snapshot');
  assert.equal(snapshots.at(-1).stopWaveEffectStarted, false);
  stage = 'hold real pre-event STATE_SYNC';
  holdNext = true;
  assert.equal(adapter.requestStateSync(), true);
  await waitUntil(() => held !== null, 'pre-event snapshot is held');
  const before = sentTypes.filter(type => type === 'STATE_SYNC_REQUESTED').length;
  const message = { protocolVersion: '0.1', type: 'STOP_WAVE_EFFECT_REQUESTED', requestId: crypto.randomUUID(),
    sessionId, teamId: null, timestamp: new Date().toISOString(), payload: {} };
  stage = 'issue stop-wave via real staff socket';
  operator.socket.send(JSON.stringify(message));
  const response = await operator.wait(frame => frame.requestId === message.requestId);
  assert.equal(response.type, 'STOP_WAVE_EFFECT_REQUESTED_RESULT');
  assert.equal(response.payload.ok, true);
  await waitUntil(() => frameTypes.includes('STOP_WAVE_EFFECT_STARTED'), 'real stop-wave broadcast');
  await waitUntil(() => sentTypes.filter(type => type === 'STATE_SYNC_REQUESTED').length > before, 'urgent sync while old snapshot held', 1800);
  await waitUntil(() => snapshots.some(snapshot => snapshot.stopWaveEffectStarted), 'actual scheduled snapshot');
  const scheduled = snapshots.find(snapshot => snapshot.stopWaveEffectStarted);
  assert.equal(scheduled.sessionId, sessionId);
  assert.equal(scheduled.phase, 'FINAL_TRANSMISSION');
  assert.equal(scheduled.stopWaveEffectStartedAt, response.payload.startedAt);
  assert.equal(scheduled.stopWaveEffectEndsAt, response.payload.endsAt);
  assert.equal(novaStopWaveFrame(scheduled, sessionId, Date.parse(response.payload.startedAt) + 1).visible, true,
    'real Server schedule makes the projection eligible when its start arrives');
  const urgentLatencyMs = Math.round(lastStateSyncRequestAt - stopEventAt);
  const stale = held;
  held = null;
  deliverHeld(stale);
  await delay(300);
  assert.equal(snapshots.at(-1).stopWaveEffectStarted, true, 'late stale snapshot cannot undo the scheduled state');
  console.log(JSON.stringify({ result: 'PASS', mode: 'isolated local workerd/D1; real adapter and Staff websocket',
    checks: ['real STOP_WAVE event', 'real stale snapshot held at client boundary', 'urgent real sync',
      'scheduled snapshot contains server times and is projection-eligible', 'late stale snapshot ignored'],
    stateSyncRequests: sentTypes.filter(type => type === 'STATE_SYNC_REQUESTED').length, urgentLatencyMs }));
} catch (error) {
  console.error(`FAILED stage=${stage}: ${error.message}`);
  process.exitCode = 1;
} finally {
  adapter?.close();
  for (const socket of sockets) socket.terminate();
  worker?.kill();
  globalThis.WebSocket = previousWebSocket;
}
