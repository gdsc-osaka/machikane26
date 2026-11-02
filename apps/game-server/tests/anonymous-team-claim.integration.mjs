// Isolated real workerd + local D1 integration. No production endpoint or credentials.
// Optional AR_TEST_SERVER_ROOT points at a separate checkout under active development.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const ownRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const root = resolve(process.env.AR_TEST_SERVER_ROOT || ownRoot);
const gameDir = join(root, "apps/game-server");
const runtime = await mkdtemp(join(tmpdir(), "ar-claim-"));
const persist = join(runtime, "state");
const config = join(runtime, "wrangler.json");
const wrangler = join(root, "node_modules/wrangler/bin/wrangler.js");
const origin = "http://localhost:3000";
const sockets = [];
let worker;
let stage = "setup";
const env = { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" };
const local = ["--local", "--config", config, "--persist-to", persist];
const command = (...args) => execFileSync(process.execPath, [wrangler, ...args],
  { cwd: root, env, stdio: ["ignore", "ignore", "pipe"], timeout: 90000, windowsHide: true });
const envelope = (type, payload, sessionId = null, teamId = null, requestId = crypto.randomUUID()) =>
  ({ protocolVersion: "0.1", type, requestId, sessionId, teamId, timestamp: new Date().toISOString(), payload });
const anonId = () => `anon_${crypto.randomUUID()}`;
const freePort = async () => {
  const server = createServer(); await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  const port = server.address().port; await new Promise(ok => server.close(ok)); return port;
};

try {
  const port = await freePort(), base = `http://127.0.0.1:${port}`;
  await writeFile(config, JSON.stringify({
    name: "ar-claim-test", main: join(gameDir, "tests/worker-entry.ts"), compatibility_date: "2026-09-26",
    migrations: [{ tag: "v1", new_sqlite_classes: ["GameState", "DeviceManager", "HardwareHub", "ReservationDesk"] }],
    durable_objects: { bindings: [
      { name: "GAME_STATE", class_name: "GameState" }, { name: "DEVICE_MANAGER", class_name: "DeviceManager" },
      { name: "HARDWARE_HUB", class_name: "HardwareHub" }, { name: "RESERVATION_DESK", class_name: "ReservationDesk" },
    ] },
    d1_databases: [{ binding: "game_server_db", database_name: "game-server-db",
      database_id: "00000000-0000-0000-0000-000000000001", migrations_dir: join(gameDir, "migrations") }],
    vars: { APP_ENV: "development", TEST_SIGNAL_TOKEN: "local-test-signal", AR_DEVICE_TOKEN: "local-ar-token",
      HARDWARE_DEVICE_TOKEN: "local-hardware-token", DEV_ALLOWED_ORIGINS: origin,
      STAFF_PASSWORD_HASH: "pbkdf2-sha256$100000$fsAfBUxYtW6j_2MxsCr2DQ$UkqGKe8SwtTXJg-HOmSZXVV1GmkXNk_ftNveRuoCbzo" },
  }));
  command("d1", "migrations", "apply", "game-server-db", ...local);
  command("d1", "execute", "game-server-db", ...local, "--command",
    "INSERT OR IGNORE INTO game_puzzle_configs (id,correct_observation_yaw,correct_wavelength,correct_sensitivity,correct_ra,correct_dec) VALUES (1,210,590,'High',217,-62)");
  worker = spawn(process.execPath, [wrangler, "dev", ...local, "--ip", "127.0.0.1", "--port", String(port)],
    { cwd: root, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  // Drain worker output without ever logging tokens, QR codes, cookies, or join URLs.
  worker.stdout.resume(); worker.stderr.resume();
  let started = false;
  for (let i = 0; i < 200; i++) {
    if (worker.exitCode !== null) throw Error(`Local Worker exited (${worker.exitCode})`);
    try { if ((await fetch(`${base}/ws`)).status === 426) { started = true; break; } } catch {}
    await delay(100);
  }
  assert.ok(started, "local worker started");
  const { connectClient } = await import(pathToFileURL(join(gameDir, "tests/support/websocket-client.mjs")).href);
  async function http(path, method = "GET", body, cookie) {
    const res = await fetch(`${base}${path}`, { method, headers: { Origin: origin,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    const raw = await res.text(); return { status: res.status, headers: res.headers, body: raw ? JSON.parse(raw) : null };
  }
  async function connect(query = "", headers = {}, path = "/ws") {
    const result = await connectClient(base, query, headers, path); sockets.push(result.socket); return result;
  }
  async function request(client, message) {
    client.socket.send(JSON.stringify(message)); return client.wait(frame => frame.requestId === message.requestId);
  }
  async function hello(control, clientId, token = "") {
    const result = await request(control, envelope("CLIENT_HELLO", { role: "AR", clientId,
      clientVersion: "ar-claim-integration", deviceToken: token }));
    assert.equal(result.type, "CLIENT_HELLO_RESULT"); return result;
  }
  async function claim(control, teamId, takeover = false, occupant = null, version = null, id) {
    return request(control, envelope("AR_TEAM_CLAIM_REQUESTED", { teamId, takeover,
      expectedOccupantId: occupant, expectedAssignmentVersion: version }, null, null, id));
  }
  async function waitForGame(switchId, team, id, cookie) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const view = await http(`/api/admin/device-switches/${switchId}`, "GET", undefined, cookie);
      if (view.body.deviceSwitch.devices.some(device => device.teamId === team && device.clientId === id && device.gameConnected)) return;
      await delay(50);
    }
    throw Error("Timed out waiting for the verified game connection");
  }
  const login = await http("/api/auth/staff/login", "POST", { password: "local-staff-password" });
  stage = "session and legacy";
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const prepared = await http("/api/admin/sessions", "POST", { requestId: crypto.randomUUID() }, cookie);
  assert.equal(prepared.status, 200);
  const sessionId = prepared.body.sessionId;
  const legacyId = `legacy_${crypto.randomUUID()}`;
  const legacy = await http("/api/admin/devices", "POST", { clientId: legacyId, teamSlot: "D" }, cookie);
  assert.equal(legacy.status, 200);
  const legacyControl = await connect("", {}, "/ws/device-control");
  await hello(legacyControl, legacyId, legacy.body.credential);
  const switched = await http("/api/admin/device-switches", "POST", { requestId: crypto.randomUUID(),
    targetSessionId: sessionId, replaceIncomplete: true }, cookie);
  assert.equal(switched.status, 202);
  const switchId = switched.body.deviceSwitch.switchId;
  const legacyAssignment = (await legacyControl.wait("AR_SESSION_ASSIGNMENT_SET")).payload;
  const legacyGame = await connect(`sessionId=${sessionId}&teamId=D`);
  await hello(legacyGame, legacyId, legacy.body.credential); await legacyGame.wait("STATE_SYNC");
  assert.equal(legacyAssignment.teamId, "D");
  const staff = await connect(`role=STAFF_WEB&sessionId=${sessionId}`, { Origin: origin, Cookie: cookie });
  await staff.wait("STATE_SYNC");

  const ids = [anonId(), anonId(), anonId()];
  stage = "simultaneous initial claim";
  const controls = await Promise.all(ids.map(() => connect("", {}, "/ws/device-control")));
  for (let i = 0; i < ids.length; i++) await hello(controls[i], ids[i]);
  const pair = await Promise.all([claim(controls[0], "A"), claim(controls[1], "A")]);
  const winnerIndex = pair.findIndex(result => result.payload.status === "CLAIMED");
  const loserIndex = 1 - winnerIndex;
  assert.notEqual(winnerIndex, -1);
  const first = pair[winnerIndex].payload, conflict = pair[loserIndex].payload;
  assert.equal(conflict.status, "TEAM_IN_USE");
  assert.equal(conflict.occupantId, ids[winnerIndex]);
  assert.equal(conflict.assignmentVersion, first.assignmentVersion);
  const initial = (await controls[winnerIndex].wait("AR_SESSION_ASSIGNMENT_SET")).payload;
  stage = "first game connection and QR";
  assert.deepEqual([initial.switchId, initial.sessionId, initial.teamId], [switchId, sessionId, "A"]);
  let initialGame = await connect(`sessionId=${sessionId}&teamId=A`);
  await hello(initialGame, ids[winnerIndex]); await initialGame.wait("STATE_SYNC");
  await waitForGame(switchId, "A", ids[winnerIndex], cookie);
  const status = (control, assignment, value, issueRequestId = null) => request(control,
    envelope("AR_SESSION_SWITCH_STATUS", { switchId, assignmentVersion: assignment.assignmentVersion, status: value, issueRequestId }));
  assert.equal((await status(controls[winnerIndex], initial, "CONNECTED")).type, "AR_SESSION_SWITCH_STATUS_RESULT");
  const issue = await request(staff, envelope("PARTICIPANT_JOIN_QR_REQUESTED", { teamId: "A" }, sessionId));
  assert.equal(issue.type, "PARTICIPANT_JOIN_QR_REQUESTED_RESULT");
  let qr = await initialGame.wait("PARTICIPANT_JOIN_QR_SET");
  assert.equal((await status(controls[winnerIndex], initial, "READY", qr.payload.issueRequestId)).type, "AR_SESSION_SWITCH_STATUS_RESULT");
  const existingJoin = await http("/api/auth/participant/join", "POST", { joinCode: new URL(qr.payload.joinUrl).searchParams.get("code") });
  assert.equal(existingJoin.status, 200);
  const participantCookie = existingJoin.headers.get("set-cookie").split(";")[0];

  // Simulate backgrounding: both sockets close, the same installation reconnects without a token,
  // gets the same assignment and state, then requests a replacement for the QR it could not retain.
  stage = "background reconnect and QR reissue";
  controls[winnerIndex].socket.close(); await controls[winnerIndex].closed;
  stage = "background close game";
  initialGame.socket.close(); await initialGame.closed;
  stage = "background reconnect control";
  controls[winnerIndex] = await connect("", {}, "/ws/device-control");
  const restoredHello = await hello(controls[winnerIndex], ids[winnerIndex]);
  assert.equal(restoredHello.payload.assignedTeamId, "A");
  const restored = (await controls[winnerIndex].wait("AR_SESSION_ASSIGNMENT_SET")).payload;
  assert.deepEqual(restored, initial);
  stage = "background reclaim same team";
  assert.equal((await claim(controls[winnerIndex], "A")).payload.status, "CLAIMED");
  stage = "background reconnect game";
  initialGame = await connect(`sessionId=${sessionId}&teamId=A`);
  await hello(initialGame, ids[winnerIndex]);
  const resumed = await initialGame.wait("STATE_SYNC");
  assert.equal(resumed.sessionId, sessionId); assert.equal(resumed.teamId, "A");
  await waitForGame(switchId, "A", ids[winnerIndex], cookie);
  stage = "background connected report";
  assert.equal((await status(controls[winnerIndex], restored, "CONNECTED")).type, "AR_SESSION_SWITCH_STATUS_RESULT");
  const missingQr = await request(controls[winnerIndex], envelope("AR_SESSION_SWITCH_STATUS", {
    switchId, assignmentVersion: restored.assignmentVersion, status: "FAILED", issueRequestId: null,
    errorCode: "QR_UNAVAILABLE", retryable: true,
  }));
  assert.equal(missingQr.type, "AR_SESSION_SWITCH_STATUS_RESULT");
  stage = "background staff QR reissue";
  const reissue = await request(staff, envelope("PARTICIPANT_JOIN_QR_REQUESTED", { teamId: "A" }, sessionId));
  assert.equal(reissue.type, "PARTICIPANT_JOIN_QR_REQUESTED_RESULT");
  qr = await initialGame.wait("PARTICIPANT_JOIN_QR_SET");
  assert.equal((await status(controls[winnerIndex], restored, "READY", qr.payload.issueRequestId)).type, "AR_SESSION_SWITCH_STATUS_RESULT");

  // Cancellation sends no takeover. The incumbent and their game connection must remain current.
  stage = "confirmed takeover and old QR revocation";
  assert.equal((await http(`/api/admin/device-switches/${switchId}`, "GET", undefined, cookie)).body.deviceSwitch.devices.find(x => x.teamId === "A").clientId, ids[winnerIndex]);
  const staleConflict = (await claim(controls[2], "A")).payload;
  assert.equal(staleConflict.status, "TEAM_IN_USE");
  const won = await claim(controls[loserIndex], "A", true, conflict.occupantId, conflict.assignmentVersion);
  assert.equal(won.payload.status, "CLAIMED");
  const after = (await controls[loserIndex].wait("AR_SESSION_ASSIGNMENT_SET")).payload;
  assert.equal(after.teamId, "A");
  assert.equal((await claim(controls[2], "A", true, staleConflict.occupantId, staleConflict.assignmentVersion)).payload.status, "STALE");
  assert.equal(await controls[winnerIndex].closed, 4000);
  await initialGame.closed;
  const oldJoin = await http("/api/auth/participant/join", "POST", { joinCode: new URL(qr.payload.joinUrl).searchParams.get("code") });
  assert.notEqual(oldJoin.status, 200, "the abandoned unredeemed QR must be revoked at takeover");
  const existingSession = await http("/api/auth/participant/session", "GET", undefined, participantCookie);
  assert.equal(existingSession.status, 200, "the already joined participant must not be disconnected by an AR takeover");
  const replacement = await connect(`sessionId=${sessionId}&teamId=A`);
  stage = "replacement QR and participant continuity";
  await hello(replacement, ids[loserIndex]); await replacement.wait("STATE_SYNC");
  await waitForGame(switchId, "A", ids[loserIndex], cookie);
  assert.equal((await status(controls[loserIndex], after, "CONNECTED")).type, "AR_SESSION_SWITCH_STATUS_RESULT");
  const issue2 = await request(staff, envelope("PARTICIPANT_JOIN_QR_REQUESTED", { teamId: "A" }, sessionId));
  assert.equal(issue2.type, "PARTICIPANT_JOIN_QR_REQUESTED_RESULT");
  const qr2 = await replacement.wait("PARTICIPANT_JOIN_QR_SET");
  assert.equal((await status(controls[loserIndex], after, "READY", qr2.payload.issueRequestId)).type, "AR_SESSION_SWITCH_STATUS_RESULT");
  const joined = await http("/api/auth/participant/join", "POST", { joinCode: new URL(qr2.payload.joinUrl).searchParams.get("code") });
  assert.equal(joined.status, 200);
  assert.deepEqual(joined.body, { sessionId, teamId: "A" });

  // A competing B owner keeps B; rejecting A→B leaves the existing A assignment intact.
  stage = "failed move to occupied team";
  assert.equal((await claim(controls[2], "B")).payload.status, "CLAIMED");
  assert.equal((await claim(controls[loserIndex], "B")).payload.status, "TEAM_IN_USE");
  const management = await http("/api/admin/session-management", "GET", undefined, cookie);
  assert.equal(management.status, 200);
  assert.equal(management.body.assignmentConflict, false);
  assert.equal(management.body.deviceSwitch.devices.find(x => x.teamId === "A").clientId, ids[loserIndex]);
  assert.equal(management.body.deviceSwitch.devices.find(x => x.teamId === "B").clientId, ids[2]);
  // Send a new selection as soon as the previous RESULT arrives, without waiting for ASSIGNMENT_SET.
  // An old SET must precede the next claim's RESULT so the iPad cannot switch back to a stale team.
  stage = "sequential claim ordering";
  const order = [];
  controls[loserIndex].socket.on("message", raw => {
    const value = JSON.parse(raw.toString());
    if (["AR_TEAM_CLAIM_RESULT", "AR_SESSION_ASSIGNMENT_SET"].includes(value.type))
      order.push(`${value.type}:${value.payload.teamId}`);
  });
  assert.equal((await claim(controls[loserIndex], "C")).payload.status, "CLAIMED");
  assert.equal((await claim(controls[loserIndex], "A")).payload.status, "CLAIMED");
  await controls[loserIndex].wait(message => message.type === "AR_SESSION_ASSIGNMENT_SET" && message.payload.teamId === "C");
  const finalAssignment = (await controls[loserIndex].wait(message => message.type === "AR_SESSION_ASSIGNMENT_SET" && message.payload.teamId === "A")).payload;
  assert.deepEqual(order.slice(0, 4), ["AR_TEAM_CLAIM_RESULT:C", "AR_SESSION_ASSIGNMENT_SET:C",
    "AR_TEAM_CLAIM_RESULT:A", "AR_SESSION_ASSIGNMENT_SET:A"]);
  // Race an actual GAME_START against an actual Staff session switch. A lock cycle must not
  // leave either request hanging, regardless of which operation wins the race.
  stage = "concurrent game start and session switch";
  const finalGame = await connect(`sessionId=${sessionId}&teamId=A`);
  await hello(finalGame, ids[loserIndex]); await finalGame.wait("STATE_SYNC");
  await waitForGame(switchId, "A", ids[loserIndex], cookie);
  await status(controls[loserIndex], finalAssignment, "CONNECTED");
  const participant = await connect("role=PARTICIPANT_WEB", { Origin: origin, Cookie: joined.headers.get("set-cookie").split(";")[0] });
  await participant.wait("STATE_SYNC");
  const next = await http("/api/admin/sessions/next", "POST", { requestId: crypto.randomUUID() }, cookie);
  assert.equal(next.status, 200);
  const targetSessionId = next.body.preparation.sessionId;
  const startResult = request(staff, envelope("GAME_START_REQUESTED", {}, sessionId))
    .then(value => ({ type: value.type })).catch(() => ({ type: "SOCKET_CLOSED" }));
  const switchResult = http("/api/admin/device-switches", "POST", { requestId: crypto.randomUUID(),
    targetSessionId, replaceIncomplete: true, expectedCurrentSwitchId: switchId }, cookie);
  const [startOutcome, switchOutcome] = await Promise.race([
    Promise.all([startResult, switchResult]),
    delay(8000).then(() => { throw Error("concurrent start and switch timed out"); }),
  ]);
  assert.ok(["GAME_START_REQUESTED_RESULT", "ERROR", "SOCKET_CLOSED"].includes(startOutcome.type), startOutcome.type);
  assert.equal(switchOutcome.status, 202);
  const switchedManagement = await Promise.race([
    http("/api/admin/session-management", "GET", undefined, cookie),
    delay(8000).then(() => { throw Error("session management timed out after race"); }),
  ]);
  assert.equal(switchedManagement.status, 200);
  assert.equal(switchedManagement.body.deviceSwitch.targetSessionId, targetSessionId);
  assert.equal(switchedManagement.body.assignmentConflict, false);
  // Legacy Staff operations and anonymous claims share the DeviceManager lock. Exercise
  // registration, credential rotation and revocation concurrently with real team moves.
  stage = "concurrent legacy Staff operations and anonymous claims";
  async function within(promise, label) {
    return Promise.race([promise, delay(8000).then(() => { throw Error(`${label} timed out`); })]);
  }
  const legacyNewId = `legacy_${crypto.randomUUID()}`;
  const [registered, movedC] = await within(Promise.all([
    http("/api/admin/devices", "POST", { clientId: legacyNewId, teamSlot: "D" }, cookie),
    claim(controls[loserIndex], "C"),
  ]), "legacy registration and claim");
  assert.equal(registered.status, 200); assert.equal(movedC.payload.status, "CLAIMED");
  const [rotated, movedA] = await within(Promise.all([
    http("/api/admin/devices", "POST", { clientId: legacyNewId, teamSlot: "D" }, cookie),
    claim(controls[loserIndex], "A"),
  ]), "legacy credential rotation and claim");
  assert.equal(rotated.status, 200); assert.equal(movedA.payload.status, "CLAIMED");
  assert.notEqual(rotated.body.credential, registered.body.credential);
  const rotatedControl = await connect("", {}, "/ws/device-control");
  await hello(rotatedControl, legacyNewId, rotated.body.credential);
  const [revoked, movedCAgain] = await within(Promise.all([
    http(`/api/admin/devices/${legacyNewId}/revoke`, "POST", undefined, cookie),
    claim(controls[loserIndex], "C"),
  ]), "legacy revocation and claim");
  assert.equal(revoked.status, 200); assert.equal(movedCAgain.payload.status, "CLAIMED");
  assert.equal(await rotatedControl.closed, 1008);
  const finalManagement = await within(http("/api/admin/session-management", "GET", undefined, cookie), "management after legacy race");
  assert.equal(finalManagement.status, 200);
  assert.equal(finalManagement.body.assignmentConflict, false);
  assert.equal(finalManagement.body.deviceSwitch.devices.find(device => device.teamId === "C").clientId, ids[loserIndex]);
  const deviceList = await http("/api/admin/devices", "GET", undefined, cookie);
  assert.equal(deviceList.body.devices.some(device => device.clientId === legacyNewId), false);
  console.log("PASS: concurrent legacy Staff registration, credential rotation and revocation alongside anonymous team moves");
  console.log("PASS: real local workerd/D1; simultaneous claim, reconnect/same assignment/STATE_SYNC, QR reissue, cancellation, explicit takeover, old QR revocation, existing participant, CONNECTED→QR→READY, legacy credential, failed team move, sequential claim ordering, concurrent game start/session switch");
} catch (error) {
  console.error(`FAILED at ${stage}`);
  throw error;
} finally {
  for (const socket of sockets) socket.terminate();
  if (worker && worker.exitCode === null) {
    if (process.platform === "win32") { try { execFileSync("taskkill.exe", ["/PID", String(worker.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }); } catch {} }
    else worker.kill("SIGTERM");
  }
}
