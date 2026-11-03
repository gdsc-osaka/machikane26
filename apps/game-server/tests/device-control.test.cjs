const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
const { resolve } = require("node:path");
const { isMessage, isDeviceControlMessage, parseMessage, sendJson } = require("../src/protocol/transport.ts");
const { authorizeMessage, authorizeDeviceControlMessage } = require("../src/protocol/permissions.ts");
const { CLIENT_MESSAGE_TYPES, DEVICE_CONTROL_MESSAGE_TYPES } = require("../src/protocol/generated/messages.ts");

const catalog = readFileSync(resolve(__dirname, "../../../packages/protocol/docs/message-catalog.md"), "utf8");
const examples = [...catalog.matchAll(/```json\s*([\s\S]*?)```/g)].map((match) => JSON.parse(match[1]));
const report = (status, errorCode) => (value) => value.type === "AR_SESSION_SWITCH_STATUS"
  && value.payload.status === status && (errorCode === undefined || value.payload.errorCode === errorCode);
const selectors = {
  assignment: (value) => value.type === "AR_SESSION_ASSIGNMENT_SET",
  connected: report("CONNECTED"),
  ready: report("READY"),
  "failed-connection": report("FAILED", "STATE_SYNC_TIMEOUT"),
  "failed-qr": report("FAILED", "QR_RENDER_FAILED"),
  "failed-unavailable": report("FAILED", "QR_UNAVAILABLE"),
  "status-result": (value) => value.type === "AR_SESSION_SWITCH_STATUS_RESULT",
  claim: (value) => value.type === "AR_TEAM_CLAIM_REQUESTED",
  "claim-result": (value) => value.type === "AR_TEAM_CLAIM_RESULT",
};
function example(name) {
  const value = examples.find(selectors[name]);
  assert.ok(value, "Missing catalog example: " + name);
  // Like the existing protocol tests, build the common envelope in the test.
  // The documented type/payload remain the source of the valid samples.
  return {
    protocolVersion: "0.1", sessionId: null, teamId: null, timestamp: "2026-10-26T09:00:00.000Z",
    ...(value.type === "AR_SESSION_ASSIGNMENT_SET" ? {} : { requestId: randomUUID() }),
    ...structuredClone(value),
  };
}
const identity = { role: "AR", clientId: "ar-A", expiresAt: null, assignment: { sessionId: "session-02", teamId: "A" } };
const attachment = { sessionId: "session-02", requestedTeamId: "A", identity };
const withPayload = (message, change) => ({ ...message, payload: { ...message.payload, ...change } });

test("catalog device-control examples validate and contain no game scope/stateVersion", () => {
  for (const name of Object.keys(selectors)) {
    const value = example(name);
    assert.equal(isMessage(value), true, name);
    assert.equal(parseMessage(JSON.stringify(value)).ok, true, name);
    assert.equal(isDeviceControlMessage(value), true, name);
    assert.equal(value.sessionId, null);
    assert.equal(value.teamId, null);
    assert.equal(Object.hasOwn(value, "stateVersion"), false);
    for (const change of [{ sessionId: "session-02" }, { teamId: "A" }, { stateVersion: 0 }, { unexpected: true }]) {
      assert.equal(isMessage({ ...value, ...change }), false, name + ": " + JSON.stringify(change));
    }
    assert.equal(isMessage(withPayload(value, { clientId: "spoofed" })), false, name);
  }
});

test("assignment requires a bounded version, target and server-event envelope", () => {
  const value = example("assignment");
  for (const change of [
    { switchId: "" }, { switchId: "bad id" }, { switchId: "s".repeat(65) },
    { assignmentVersion: 0 }, { assignmentVersion: -1 }, { assignmentVersion: 1.5 },
    { assignmentVersion: Number.MAX_SAFE_INTEGER + 1 }, { assignmentVersion: "12" },
    { sessionId: "" }, { sessionId: "bad id" }, { teamId: "E" }, { teamId: null },
  ]) assert.equal(isMessage(withPayload(value, change)), false, JSON.stringify(change));
  assert.equal(isMessage(withPayload(value, { assignmentVersion: Number.MAX_SAFE_INTEGER })), true);
  assert.equal(isMessage({ ...value, requestId: example("ready").requestId }), false);
  for (const key of ["switchId", "assignmentVersion", "sessionId", "teamId"]) {
    const payload = { ...value.payload };
    delete payload[key];
    assert.equal(isMessage({ ...value, payload }), false, key);
  }
});

test("CONNECTED/READY reports distinguish QR correlation and require requestId", () => {
  const connected = example("connected");
  const ready = example("ready");
  assert.equal(isMessage(withPayload(connected, { issueRequestId: ready.payload.issueRequestId })), false);
  for (const value of [connected, ready]) {
    assert.equal(isMessage({ ...value, requestId: undefined }), false);
    assert.equal(isMessage({ ...value, requestId: "not-a-uuid" }), false);
    assert.equal(isMessage(withPayload(value, { status: "PENDING" })), false);
    assert.equal(isMessage(withPayload(value, { issueRequestId: undefined })), false);
    assert.equal(isMessage(withPayload(value, { errorCode: "QR_RENDER_FAILED", retryable: true })), false);
  }
  for (const issueRequestId of [null, "not-a-uuid"]) {
    assert.equal(isMessage(withPayload(ready, { issueRequestId })), false);
  }
});

test("FAILED binds QR failures to an issue and requires a known error and retry policy", () => {
  const connection = example("failed-connection");
  const qr = example("failed-qr");
  for (const value of [connection, qr, example("failed-unavailable")]) {
    assert.equal(isMessage(withPayload(value, { errorCode: "INTERNAL_ERROR" })), false);
    assert.equal(isMessage(withPayload(value, { retryable: undefined })), false);
    assert.equal(isMessage(withPayload(value, { retryable: "true" })), false);
    assert.equal(isMessage(withPayload(value, { issueRequestId: undefined })), false);
  }
  for (const errorCode of ["GAME_CONNECTION_FAILED", "GAME_AUTHENTICATION_FAILED", "ASSIGNMENT_MISMATCH", "STATE_SYNC_TIMEOUT"]) {
    assert.equal(isMessage(withPayload(connection, { errorCode, retryable: false })), true);
    assert.equal(isMessage(withPayload(qr, { errorCode })), false);
  }
  for (const errorCode of ["QR_RENDER_FAILED", "QR_EXPIRED"]) {
    assert.equal(isMessage(withPayload(qr, { errorCode })), true);
    assert.equal(isMessage(withPayload(connection, { errorCode })), false);
  }
  assert.equal(isMessage(withPayload(qr, { errorCode: "QR_UNAVAILABLE" })), true);
});

test("management RESULT remains server-only despite having requestId and no stateVersion", (t) => {
  t.mock.method(console, "error", () => {});
  const result = example("status-result");
  assert.equal(CLIENT_MESSAGE_TYPES.includes(result.type), false);
  assert.equal(CLIENT_MESSAGE_TYPES.includes("AR_SESSION_SWITCH_STATUS"), true);
  assert.equal(CLIENT_MESSAGE_TYPES.includes("AR_TEAM_CLAIM_REQUESTED"), true);
  assert.equal(CLIENT_MESSAGE_TYPES.includes("AR_TEAM_CLAIM_RESULT"), false);
  assert.deepEqual([...DEVICE_CONTROL_MESSAGE_TYPES].sort(), [
    "AR_SESSION_ASSIGNMENT_SET", "AR_SESSION_SWITCH_STATUS", "AR_SESSION_SWITCH_STATUS_RESULT",
	"AR_TEAM_CLAIM_REQUESTED", "AR_TEAM_CLAIM_RESULT",
  ]);
  assert.equal(isMessage({ ...result, requestId: undefined }), false);
  assert.equal(isMessage(withPayload(result, { ok: false })), false);
  const sent = [];
  const socket = { send(raw) { sent.push(JSON.parse(raw)); }, close() {} };
  assert.equal(sendJson(socket, example("assignment")), true);
  assert.equal(sendJson(socket, result), true);
  assert.equal(sendJson(socket, example("ready")), false);
  assert.equal(sent.length, 2);
});

test("game connections reject control messages, including authenticated assigned AR", () => {
  for (const value of [example("connected"), example("ready"), example("failed-connection")]) {
    assert.equal(authorizeMessage(value, attachment), "FORBIDDEN");
    assert.equal(authorizeMessage(value, { ...attachment, identity: { ...identity, assignment: null } }), "FORBIDDEN");
    assert.equal(authorizeDeviceControlMessage(value, identity), null);
    assert.equal(authorizeDeviceControlMessage(value, { ...identity, assignment: null }), null);
    assert.equal(authorizeDeviceControlMessage({ ...value, sessionId: "session-02" }, identity), "FORBIDDEN");
  }
});

test("management authorizer permits only AR HELLO/status, never Web, Hardware or server messages", () => {
  const ready = example("ready");
  const hello = { ...ready, type: "CLIENT_HELLO", payload: { role: "AR", clientId: "ar-A", clientVersion: "test", deviceToken: "test-only" } };
  assert.equal(isMessage(hello), true);
  assert.equal(authorizeDeviceControlMessage(hello, null), null);
  assert.equal(authorizeDeviceControlMessage(hello, identity), "INVALID_STATE");
  assert.equal(authorizeDeviceControlMessage(ready, null), "UNAUTHENTICATED");
  for (const role of ["PARTICIPANT_WEB", "STAFF_WEB", "HARDWARE"]) {
    assert.equal(authorizeDeviceControlMessage(ready, { ...identity, role }), "FORBIDDEN", role);
    assert.equal(authorizeDeviceControlMessage(withPayload(hello, { role }), null), "FORBIDDEN", role);
  }
  for (const value of [example("assignment"), example("status-result"), { ...ready, type: "STATE_SYNC_REQUESTED", payload: {} }]) {
    assert.equal(authorizeDeviceControlMessage(value, identity), "FORBIDDEN", value.type);
  }
});

test("rejections use the existing session-independent ERROR envelope", () => {
  const ready = example("ready");
  for (const code of ["FORBIDDEN", "INVALID_STATE", "CONFLICT"]) {
    const error = { ...ready, type: "ERROR", payload: { code, message: "Rejected status", retryable: false } };
    assert.equal(isMessage(error), true, code);
  }
});
