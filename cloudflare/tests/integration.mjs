import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { connectClient } from "../../apps/game-server/tests/support/websocket-client.mjs";

// Deliberately fixed to local-only: never pass production URLs/tokens to this test.
const baseUrl = "http://127.0.0.1:8790";
const sessionId = `unified-${Date.now()}`;
const clients = [];

function message(type, session, team, payload = {}) {
  return { protocolVersion: "0.1", type, requestId: crypto.randomUUID(),
    sessionId: session, teamId: team, timestamp: new Date().toISOString(), payload };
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
  assert.equal((await fetch(`${baseUrl}/next.svg`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/ws`)).status, 426);
  assert.equal((await fetch(`${baseUrl}/ws`, { method: "POST" })).status, 404);
  const missing = await fetch(`${baseUrl}/_test/sessions/${sessionId}/interference/start`, { method: "POST" });
  assert.equal(missing.status, 404, "No test HTTP trigger in the unified production entry");
  await assert.rejects(connectClient(baseUrl, `sessionId=${sessionId}`, { Origin: "http://localhost:3000" }), /400/);
  await assert.rejects(connectClient(baseUrl, `role=STAFF_WEB&sessionId=${sessionId}`, { Origin: "http://localhost:3000" }), /401/);
  await assert.rejects(connectClient(baseUrl, `role=STAFF_WEB&sessionId=${sessionId}`, {
    Origin: "http://localhost:3000", Cookie: "machikane26_staff_session=fixture-staff",
  }), /503/, "A test Cookie must not bypass the unimplemented production verifier");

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
  console.log("PASS: unified Next.js HTML/static assets, Participant QR join + Cookie WebSocket, WebSocket admission, AR/Hardware HELLO and resync, invalid token, no test HTTP trigger");
} finally {
  for (const { socket } of clients) socket.terminate();
}
