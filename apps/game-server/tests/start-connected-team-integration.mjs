// Run against the isolated local test Worker and D1, never the production Worker.
// See docs/testing.md for migration and isolated Worker startup instructions.
import assert from "node:assert/strict";
import { connectClient } from "./support/websocket-client.mjs";

const baseUrl = "http://127.0.0.1:8795";
const origin = "http://localhost:3000";
const sockets = [];
const teams = ["A", "B", "C", "D"];
const run = Date.now().toString(36);
const envelope = (type, sessionId, teamId, payload = {}, requestId = crypto.randomUUID()) =>
  ({ protocolVersion: "0.1", type, requestId, sessionId, teamId, timestamp: new Date().toISOString(), payload });

async function http(path, { method = "GET", body, cookie } = {}) {
  const response = await fetch(`${baseUrl}${path}`, { method, headers: {
    ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    ...(method === "GET" ? {} : { Origin: origin }), ...(cookie ? { Cookie: cookie } : {}),
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, headers: response.headers, body: await response.json() };
}
async function client(query = "", headers = {}, path = "/ws") {
  const result = await connectClient(baseUrl, query, headers, path);
  sockets.push(result.socket);
  return result;
}
async function request(connection, message) {
  connection.socket.send(JSON.stringify(message));
  return connection.wait((value) => value.requestId === message.requestId);
}

try {
  const login = await http("/api/auth/staff/login", { method: "POST", body: { password: "local-staff-password" } });
  assert.equal(login.status, 200);
  const staffCookie = login.headers.get("set-cookie").split(";")[0];
  const prepared = await http("/api/admin/sessions", { method: "POST", body: { requestId: crypto.randomUUID() }, cookie: staffCookie });
  assert.equal(prepared.status, 200);
  const sessionId = prepared.body.sessionId;
  const devices = {};
  for (const team of teams) {
    const clientId = `start-${run}-${team}`;
    const registered = await http("/api/admin/devices", { method: "POST", body: { clientId, teamSlot: team }, cookie: staffCookie });
    assert.equal(registered.status, 200);
    devices[team] = { clientId, credential: registered.body.credential };
  }
  for (const team of ["A", "B"]) {
    const device = devices[team];
    device.control = await client("", {}, "/ws/device-control");
    const hello = await request(device.control, envelope("CLIENT_HELLO", null, null, {
      role: "AR", clientId: device.clientId, clientVersion: "integration-test", deviceToken: device.credential,
    }));
    assert.equal(hello.type, "CLIENT_HELLO_RESULT");
  }
  const switched = await http("/api/admin/device-switches", { method: "POST", cookie: staffCookie,
    body: { requestId: crypto.randomUUID(), targetSessionId: sessionId, replaceIncomplete: true } });
  assert.equal(switched.status, 202);
  const switchId = switched.body.deviceSwitch.switchId;
  for (const team of ["A", "B"]) {
    const assignment = await devices[team].control.wait("AR_SESSION_ASSIGNMENT_SET");
    assert.equal(assignment.payload.sessionId, sessionId);
  }
  async function connectGame(team) {
    const device = devices[team];
    const game = await client(`sessionId=${sessionId}&teamId=${team}`);
    const hello = await request(game, envelope("CLIENT_HELLO", null, null, {
      role: "AR", clientId: device.clientId, clientVersion: "integration-test", deviceToken: device.credential,
    }));
    assert.equal(hello.type, "CLIENT_HELLO_RESULT");
    await game.wait("STATE_SYNC");
    device.game = game;
  }
  await connectGame("A");
  await connectGame("B");
  const staff = await client(`role=STAFF_WEB&sessionId=${sessionId}`, { Origin: origin, Cookie: staffCookie });
  await staff.wait("STATE_SYNC");
  const start = () => request(staff, envelope("GAME_START_REQUESTED", sessionId, null));
  const beforeJoin = await start();
  assert.equal(beforeJoin.type, "ERROR");
  assert.equal(beforeJoin.payload.code, "INVALID_STATE", "AR alone is not a connected team");

  const status = (statusName, issueRequestId = null) => request(devices.A.control, envelope("AR_SESSION_SWITCH_STATUS", null, null, {
    switchId, assignmentVersion: 1, status: statusName, issueRequestId,
  }));
  assert.equal((await status("CONNECTED")).type, "AR_SESSION_SWITCH_STATUS_RESULT");
  const issue = await request(staff, envelope("PARTICIPANT_JOIN_QR_REQUESTED", sessionId, null, { teamId: "A" }));
  assert.equal(issue.type, "PARTICIPANT_JOIN_QR_REQUESTED_RESULT");
  const qr = await devices.A.game.wait("PARTICIPANT_JOIN_QR_SET");
  assert.equal((await status("READY", qr.payload.issueRequestId)).type, "AR_SESSION_SWITCH_STATUS_RESULT");
  const join = await http("/api/auth/participant/join", { method: "POST", body: { joinCode: new URL(qr.payload.joinUrl).searchParams.get("code") } });
  assert.equal(join.status, 200);
  assert.equal(join.body.teamId, "A");
  const participant = await client("role=PARTICIPANT_WEB", { Origin: origin, Cookie: join.headers.get("set-cookie").split(";")[0] });
  assert.equal((await participant.wait("STATE_SYNC")).payload.sessionStatus, "WAITING");

  devices.A.game.socket.close();
  await devices.A.game.closed;
  const mismatched = await start();
  assert.equal(mismatched.type, "ERROR");
  assert.equal(mismatched.payload.code, "INVALID_STATE", "A participant and B AR must not form a team");
  await connectGame("A");
  assert.equal((await status("CONNECTED")).type, "AR_SESSION_SWITCH_STATUS_RESULT");
  assert.equal((await status("READY", qr.payload.issueRequestId)).type, "AR_SESSION_SWITCH_STATUS_RESULT");
  const view = (await http(`/api/admin/device-switches/${switchId}`, { cookie: staffCookie })).body.deviceSwitch;
  assert.equal(view.deviceCount, 4);
  assert.equal(view.readyCount, 1);
  assert.equal(view.completedAt, null);
  const accepted = await start();
  assert.equal(accepted.type, "GAME_START_REQUESTED_RESULT");
  assert.equal(accepted.payload.ok, true);
  const active = await participant.wait((value) => value.type === "STATE_SYNC" && value.payload.sessionStatus === "ACTIVE");
  assert.equal(active.payload.teamId, "A");
  console.log("PASS: one connected team starts 1/4; absent and mismatched teams rejected; participant receives ACTIVE");
} finally {
  for (const socket of sockets) socket.terminate();
}
