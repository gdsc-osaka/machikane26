import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { connectClient } from "../../apps/game-server/tests/support/websocket-client.mjs";

// Deliberately fixed to local-only: never pass production URLs/tokens to this test.
const baseUrl = "http://127.0.0.1:8790";
const sessionId = `unified-${Date.now()}`;
const opsSessionId = process.env.AR_INTEGRATION_SESSION_ID
  ?? readFileSync(".wrangler/unified-tests/ar-integration-session-id", "utf8").trim();
const opsToken = process.env.AR_INTEGRATION_OPERATOR_TOKEN ?? "local-unified-ops-token";
const clients = [];

function message(type, session, team, payload = {}) {
  return { protocolVersion: "0.1", type, requestId: crypto.randomUUID(),
    sessionId: session, teamId: team, timestamp: new Date().toISOString(), payload };
}

function operatorRequest(path, { method = "POST", token = opsToken, body = { requestId: crypto.randomUUID() } } = {}) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: method === "GET" ? undefined : JSON.stringify(body),
  });
}

try {
  const page = await fetch(baseUrl);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type"), /text\/html/);
  const html = await page.text();
  assert.match(html, /<html/);
  const asset = html.match(/(?:src|href)="([^" ]*\/_next\/static\/[^" ]+)"/);
  assert.ok(asset, "Next.js must serve its generated static assets");
  assert.equal((await fetch(new URL(asset[1], baseUrl))).status, 200);
  // apps/web/public is empty since the top page was removed (main c966076); the _next/static asset above covers the assets binding.
  assert.equal((await fetch(`${baseUrl}/ws`)).status, 426);
  assert.equal((await fetch(`${baseUrl}/ws`, { method: "POST" })).status, 404);
  const missing = await fetch(`${baseUrl}/_test/sessions/${sessionId}/interference/start`, { method: "POST" });
  assert.equal(missing.status, 404, "No test HTTP trigger in the unified production entry");

  const opsBase = `/api/ops/ar-integration/sessions/${opsSessionId}`;
  assert.equal((await operatorRequest(`${opsBase}/prepare`, { token: "wrong-token" })).status, 401);
  assert.equal((await operatorRequest(`${opsBase}/prepare`, { method: "GET" })).status, 405);
  assert.equal((await operatorRequest(`/api/ops/ar-integration/sessions/out-of-scope/prepare`)).status, 404);
  assert.equal((await operatorRequest(`${opsBase}/teams/Z/interference/clear`)).status, 400);

  const preparation = await operatorRequest(`${opsBase}/prepare`);
  assert.equal(preparation.status, 200);
  const prepared = await preparation.json();
  assert.equal(prepared.state.session.status, "ACTIVE");
  assert.equal(prepared.state.session.phase, "ANALYSIS");
  assert.deepEqual(prepared.state.teams.map(({ teamId }) => teamId), ["A", "B", "C", "D"]);

  const scopedA = await connectClient(baseUrl, `sessionId=${opsSessionId}&teamId=A`);
  const scopedB = await connectClient(baseUrl, `sessionId=${opsSessionId}&teamId=B`);
  const hardware = await connectClient(baseUrl, `sessionId=${opsSessionId}`);
  clients.push(scopedA, scopedB, hardware);
  for (const [client, role, clientId] of [[scopedA, "AR", "ops-ar-a"], [scopedB, "AR", "ops-ar-b"], [hardware, "HARDWARE", "ops-hardware"]]) {
    const hello = message("CLIENT_HELLO", null, null, {
      role, clientId, clientVersion: "integration-test",
      deviceToken: role === "AR" ? "local-unified-ar" : "local-unified-hardware",
    });
    client.socket.send(JSON.stringify(hello));
    assert.equal((await client.wait("CLIENT_HELLO_RESULT")).requestId, hello.requestId);
    const sync = await client.wait("STATE_SYNC");
    assert.equal(sync.payload.role, role);
    if (role === "AR") assert.equal(sync.payload.phase, "ANALYSIS");
  }

  const started = await operatorRequest(`${opsBase}/interference/start`);
  assert.equal(started.status, 200);
  const startResult = await started.json();
  assert.equal(startResult.state.session.phase, "INTERFERENCE");
  assert.equal((await scopedA.wait("INTERFERENCE_STARTED")).payload.phase, "INTERFERENCE");
  assert.equal((await scopedB.wait("INTERFERENCE_STARTED")).payload.phase, "INTERFERENCE");
  assert.equal((await hardware.wait("INTERFERENCE_STARTED")).payload.phase, "INTERFERENCE");

  const duplicateStart = await operatorRequest(`${opsBase}/interference/start`);
  assert.equal(duplicateStart.status, 200);
  assert.equal((await duplicateStart.json()).changed, false);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(scopedA.queue.some(({ type }) => type === "INTERFERENCE_STARTED"), false);

  const cleared = await operatorRequest(`${opsBase}/teams/A/interference/clear`);
  assert.equal(cleared.status, 200);
  assert.equal((await scopedA.wait("INTERFERENCE_CLEARED")).payload.cleared, true);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(scopedB.queue.some(({ type }) => type === "INTERFERENCE_CLEARED"), false);

  const removal = message("INTERFERENCE_REMOVAL_PRESENTED", opsSessionId, "A");
  scopedA.socket.send(JSON.stringify(removal));
  assert.equal((await scopedA.wait("INTERFERENCE_REMOVAL_PRESENTED_RESULT")).payload.finalPuzzleUnlocked, true);
  const completion = message("FINAL_PUZZLE_COMPLETED", opsSessionId, "A");
  scopedA.socket.send(JSON.stringify(completion));
  assert.equal((await scopedA.wait("FINAL_PUZZLE_COMPLETED_RESULT")).payload.accepted, true);
  scopedA.socket.send(JSON.stringify(message("STATE_SYNC_REQUESTED", opsSessionId, "A")));
  const finalSync = await scopedA.wait("STATE_SYNC");
  assert.equal(finalSync.payload.interferenceCleared, true);
  assert.equal(finalSync.payload.finalPuzzleUnlocked, true);
  assert.equal(finalSync.payload.coordinatesRevealed, true);

  // Exercise the public operator gateway with real RPC/storage and AR event delivery.
  for (const route of ["final-transmission/start", "stop-wave/start"]) {
    assert.equal((await operatorRequest(`${opsBase}/${route}`, { token: "wrong-token" })).status, 401);
    assert.equal((await operatorRequest(`/api/ops/ar-integration/sessions/out-of-scope/${route}`)).status, 404);
  }
  assert.equal((await operatorRequest(`${opsBase}/stop-wave/start`)).status, 409, "Cannot skip final transmission preparation");
  const final = await operatorRequest(`${opsBase}/final-transmission/start`);
  assert.equal(final.status, 200);
  assert.equal((await final.json()).state.session.phase, "FINAL_TRANSMISSION");
  for (const client of [scopedA, scopedB]) {
    assert.equal((await client.wait("FINAL_TRANSMISSION_STARTED")).payload.phase, "FINAL_TRANSMISSION");
  }
  assert.equal(hardware.queue.some(({ type }) => type === "FINAL_TRANSMISSION_STARTED"), false);

  const stopWaveRequestId = crypto.randomUUID();
  const stopWave = await operatorRequest(`${opsBase}/stop-wave/start`, { body: { requestId: stopWaveRequestId } });
  assert.equal(stopWave.status, 200);
  const reserved = await stopWave.json();
  const { startedAt, endsAt } = reserved.stopWave;
  assert.equal(Date.parse(endsAt) - Date.parse(startedAt), 15_000);
  for (const client of [scopedA, scopedB, hardware]) {
    assert.deepEqual((await client.wait("STOP_WAVE_EFFECT_STARTED")).payload, { started: true, startedAt, endsAt });
  }
  const replay = await operatorRequest(`${opsBase}/stop-wave/start`, { body: { requestId: stopWaveRequestId } });
  const replayed = await replay.json();
  assert.equal(replay.status, 200);
  assert.equal(replayed.replayed, true);
  assert.deepEqual(replayed.stopWave, reserved.stopWave);
  const duplicate = await operatorRequest(`${opsBase}/stop-wave/start`);
  const duplicated = await duplicate.json();
  assert.equal(duplicated.changed, false);
  assert.deepEqual(duplicated.stopWave, reserved.stopWave);
  assert.equal(scopedA.queue.some(({ type }) => type === "STOP_WAVE_EFFECT_STARTED"), false);
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, Date.parse(endsAt) - Date.now()) + 200));
  scopedA.socket.send(JSON.stringify(message("STATE_SYNC_REQUESTED", opsSessionId, "A")));
  const clearedSync = await scopedA.wait("STATE_SYNC");
  assert.equal(clearedSync.payload.phase, "FINISHED");
  assert.equal(clearedSync.payload.gameClearedAt, endsAt);
  assert.equal(clearedSync.payload.stopWaveEffectStartedAt, startedAt);
  assert.equal(scopedA.queue.some(({ type }) => type === "GAME_CLEARED"), false, "AR completes from endsAt and STATE_SYNC");
  await assert.rejects(connectClient(baseUrl, `sessionId=${sessionId}`, { Origin: "http://localhost:3000" }), /400/);
  await assert.rejects(connectClient(baseUrl, `role=STAFF_WEB&sessionId=${sessionId}`, { Origin: "http://localhost:3000" }), /401/);
  await assert.rejects(connectClient(baseUrl, `role=STAFF_WEB&sessionId=${sessionId}`, {
    Origin: "http://localhost:3000", Cookie: "machikane26_staff_session=fixture-staff",
  }), /401/, "A test Cookie must not pass the production Staff verifier (D1 staff_sessions)");

  // Staff: the login page is Next.js with no Basic auth; login/session/logout reach the Game Server
  // on the same host, and the issued Cookie admits the Staff WebSocket until logout.
  for (const path of ["/staff", "/staff/cue", "/staff/login"]) {
    const staffPage = await fetch(`${baseUrl}${path}`);
    assert.equal(staffPage.status, 200, path);
    assert.match(staffPage.headers.get("content-type"), /text\/html/, path);
    assert.equal(staffPage.headers.get("www-authenticate"), null, `${path} must not ask for Basic auth`);
  }
  const staffAuth = `${baseUrl}/api/auth/staff`;
  const staffLogin = (password) => fetch(`${staffAuth}/login`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
    body: JSON.stringify({ password }),
  });
  const staffSession = (cookie) => fetch(`${staffAuth}/session`, { headers: cookie ? { Cookie: cookie } : {} });
  assert.equal((await staffSession(null)).status, 401);
  assert.equal((await staffLogin("wrong-password")).status, 401);
  const staffLoggedIn = await staffLogin("local-unified-staff-password");
  assert.equal(staffLoggedIn.status, 200);
  const staffCookie = staffLoggedIn.headers.get("set-cookie").split(";")[0];
  const staffLive = await staffSession(staffCookie);
  assert.equal(staffLive.status, 200);
  assert.deepEqual(Object.keys(await staffLive.json()), ["expiresAt"]);
  const staff = await connectClient(baseUrl, `role=STAFF_WEB&sessionId=${sessionId}`, {
    Origin: "http://localhost:3000", Cookie: staffCookie,
  });
  clients.push(staff);
  assert.equal((await staff.wait("STATE_SYNC")).payload.role, "STAFF_WEB");
  const staffLogout = await fetch(`${staffAuth}/logout`, {
    method: "POST", headers: { Origin: "http://localhost:3000", Cookie: staffCookie },
  });
  assert.equal(staffLogout.status, 204);
  assert.equal((await staffSession(staffCookie)).status, 401);
  await assert.rejects(connectClient(baseUrl, `role=STAFF_WEB&sessionId=${sessionId}`, {
    Origin: "http://localhost:3000", Cookie: staffCookie,
  }), /401/, "A logged-out Staff Cookie must not reconnect");

  // Participant: the unified Worker routes the QR join to the Game Server; the Cookie it sets
  // (checked against the local D1) admits the Participant WebSocket on the same host.
  const issued = execFileSync(process.execPath, [
    fileURLToPath(new URL("../../apps/game-server/scripts/dev-issue-join-codes.mjs", import.meta.url)),
    "--session", sessionId, "--teams", "B", "--config", "../../wrangler.jsonc", "--persist-to", "../../.wrangler/unified-tests",
  ], { cwd: fileURLToPath(new URL("../../apps/game-server/", import.meta.url)), stdio: ["ignore", "pipe", "ignore"], encoding: "utf8" });
  const joinCode = /join\?code=(\S+)/.exec(issued)[1];
  const joined = await fetch(`${baseUrl}/api/auth/participant/join`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
    body: JSON.stringify({ joinCode }),
  });
  assert.equal(joined.status, 200);
  assert.deepEqual(await joined.json(), { sessionId, teamId: "B" });
  const participant = await connectClient(baseUrl, "role=PARTICIPANT_WEB", {
    Origin: "http://localhost:3000", Cookie: joined.headers.get("set-cookie").split(";")[0],
  });
  clients.push(participant);
  const participantSync = await participant.wait("STATE_SYNC");
  assert.equal(participantSync.sessionId, sessionId);
  assert.equal(participantSync.teamId, "B");
  // Other /api/auth paths (e.g. a future Staff login) stay with Next.js, not the Game Server.
  assert.notEqual((await fetch(`${baseUrl}/api/auth/login`, { method: "POST" })).headers.get("content-type"), "application/json");

  for (const role of ["AR", "HARDWARE"]) {
    const client = await connectClient(baseUrl, `sessionId=${sessionId}${role === "AR" ? "&teamId=A" : ""}`);
    clients.push(client);
    const hello = message("CLIENT_HELLO", null, null, {
      role, clientId: `unified-${role}`, clientVersion: "integration-test",
      deviceToken: role === "AR" ? "local-unified-ar" : "local-unified-hardware",
    });
    client.socket.send(JSON.stringify(hello));
    const result = await client.wait("CLIENT_HELLO_RESULT");
    assert.equal(result.requestId, hello.requestId);
    assert.equal(result.payload.accepted, true);
    assert.equal(result.payload.role, role);
    const initial = await client.wait("STATE_SYNC");
    assert.equal(initial.payload.role, role);
    assert.equal(Object.hasOwn(initial, "requestId"), false);
    assert.equal(Object.hasOwn(initial.payload, "revealedCoordinates"), false);
    if (role === "AR") {
      assert.equal(result.payload.assignedSessionId, sessionId);
      assert.equal(result.payload.assignedTeamId, "A");
      assert.equal(initial.payload.coordinatesRevealed, false);
    }
    client.socket.send(JSON.stringify(message("STATE_SYNC_REQUESTED",
      result.payload.assignedSessionId, result.payload.assignedTeamId)));
    const sync = await client.wait("STATE_SYNC");
    assert.equal(sync.payload.role, role);
    assert.equal(sync.stateVersion, initial.stateVersion);
  }

  const invalid = await connectClient(baseUrl, `sessionId=${sessionId}&teamId=A`);
  clients.push(invalid);
  invalid.socket.send(JSON.stringify(message("CLIENT_HELLO", null, null, {
    role: "AR", clientId: "unified-invalid", clientVersion: "integration-test", deviceToken: "invalid",
  })));
  assert.equal((await invalid.wait("ERROR")).payload.code, "UNAUTHENTICATED");
  console.log("PASS: unified pages/assets and bounded operator API; auth/scope/method/team checks; operator prepare/start/clear/final/stop-wave; AR/Hardware event delivery, reservation retries and completion sync; AR action flow; Participant QR join + Cookie WebSocket; Staff login page without Basic auth, login/session/WebSocket/logout; no test HTTP trigger");
} finally {
  for (const { socket } of clients) socket.terminate();
}
