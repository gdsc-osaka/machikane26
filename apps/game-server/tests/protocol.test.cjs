const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { parseMessage, isMessage, isDeviceControlMessage, requestIdOf, sendJson } = require("../src/protocol/transport.ts");
const { CLIENT_ROLES, authorizeMessage } = require("../src/protocol/permissions.ts");
const { MESSAGE_TYPES, CLIENT_MESSAGE_TYPES } = require("../src/protocol/generated/messages.ts");
const { TRANSPORT_POLICY, reconnectDelay } = require("../src/config/transport.ts");
const { helloExpired } = require("../src/websocket/connection.ts");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");

const request = (type = "STATE_SYNC_REQUESTED", changes = {}) => ({
  protocolVersion: "0.1", type, requestId: randomUUID(), sessionId: "session-01", teamId: "A",
  timestamp: "2026-10-17T00:00:00Z", payload: {}, ...changes,
});
const attachment = (role, changes = {}) => ({
  sessionId: "session-01", requestedTeamId: null,
  identity: role === "PARTICIPANT_WEB" ? { role, participantAccessId: "access-01", sessionId: "session-01", teamId: "A", expiresAt: "2099-01-01T00:00:00Z" }
    : role === "STAFF_WEB" ? { role, staffSessionId: "staff-01", expiresAt: "2099-01-01T00:00:00Z" }
    : role === "AR" ? { role, clientId: "ar-01", expiresAt: null, assignment: { sessionId: "session-01", teamId: "A" } }
    : { role, clientId: "hw-01", expiresAt: null }, ...changes,
});
const hello = () => request("CLIENT_HELLO", { sessionId: null, teamId: null, payload: {
  role: "AR", clientId: "ar-01", clientVersion: "test", deviceToken: "secret-never-log",
} });

test("all catalog JSON examples validate, covering every defined message type", () => {
  const catalog = readFileSync(resolve(__dirname, "../../../packages/protocol/docs/message-catalog.md"), "utf8");
  const seen = new Set();
  for (const match of catalog.matchAll(/```json\s*([\s\S]*?)```/g)) {
    const example = JSON.parse(match[1]);
    if (!example.type) continue;
    seen.add(example.type);
    let valid = false;
    // Catalog intentionally omits Envelopes. Try only schema-permitted envelope
    // combinations; payloads remain byte-for-byte those in the documentation.
    for (const sessionId of ["session-01", null]) for (const teamId of ["A", null]) {
      for (const hasRequestId of [true, false]) for (const hasStateVersion of [true, false]) {
        const envelope = { protocolVersion: "0.1", sessionId, teamId, timestamp: "2026-10-17T00:00:00Z",
          ...(hasRequestId ? { requestId: randomUUID() } : {}), ...(hasStateVersion ? { stateVersion: 0 } : {}), ...example };
        valid ||= isMessage(envelope);
      }
    }
    assert.equal(valid, true, `Catalog example: ${example.type} ${example.payload?.role ?? ""}`);
  }
  assert.deepEqual([...seen].sort(), [...MESSAGE_TYPES].sort());
});

test("schema validation includes UTF-8, UUID, date-time, version, unknown fields and client stateVersion", () => {
  assert.equal(parseMessage(JSON.stringify(request())).ok, true);
  assert.equal(parseMessage(new TextEncoder().encode(JSON.stringify(request())).buffer).ok, true);
  assert.equal(parseMessage(new Uint8Array([0xff]).buffer).code, "INVALID_JSON");
  assert.equal(parseMessage("{").code, "INVALID_JSON");
  for (const value of [null, [], 1, "text"]) assert.equal(parseMessage(JSON.stringify(value)).code, "INVALID_MESSAGE");
  for (const change of [{ requestId: "not-a-uuid" }, { timestamp: "2026-02-30T00:00:00Z" }, { timestamp: "yesterday" },
    { unexpected: true }, { payload: { unexpected: true } }, { stateVersion: 0 }, { sessionId: "bad id" },
    { teamId: "E" }, { requestId: undefined }]) {
    assert.equal(parseMessage(JSON.stringify(request(undefined, change))).code, "INVALID_MESSAGE", JSON.stringify(change));
  }
  assert.equal(parseMessage(JSON.stringify(request(undefined, { protocolVersion: "0.2" }))).code, "UNSUPPORTED_VERSION");
  assert.equal(parseMessage(JSON.stringify(request("NO_SUCH_TYPE"))).code, "UNKNOWN_TYPE");
});

test("only schema-valid request IDs are reflected into errors", () => {
  const valid = request();
  assert.equal(requestIdOf(valid), valid.requestId);
  assert.equal(parseMessage(JSON.stringify({ ...valid, payload: { extra: 1 } })).requestId, valid.requestId);
  assert.equal(requestIdOf({ requestId: "secret-or-malformed" }), undefined);
});

test("HELLO and conditional payloads are strict", () => {
  assert.equal(isMessage(hello()), true);
  for (const changes of [{ role: "STAFF_WEB" }, { clientId: "bad id" }, { clientVersion: "x".repeat(33) }, { extra: true }]) {
    assert.equal(isMessage({ ...hello(), payload: { ...hello().payload, ...changes } }), false);
  }
  assert.equal(isMessage(request("FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED", { teamId: null, payload: { teamId: "A", targetStep: 4 } })), false);
  assert.equal(isMessage(request("COORDINATES_SUBMITTED", { payload: { coordinates: { ra: 360, dec: 45 } } })), false);
  assert.equal(isMessage(request("COORDINATES_SUBMITTED", { payload: { coordinates: { ra: 200, dec: -25 } } })), true);
  assert.equal(isMessage(request("COORDINATES_SUBMITTED", { payload: { coordinates: { ra: 200, dec: -91 } } })), false);
});

test("AR completion and override payloads unlock preloaded coordinates without sending values", () => {
  const result = request("FINAL_PUZZLE_COMPLETED_RESULT", { stateVersion: 1, payload: { accepted: true } });
  assert.equal(isMessage(result), true);
  for (const coordinates of [null, { ra: 12, dec: 45 }]) {
    assert.equal(isMessage({ ...result, payload: { ...result.payload, coordinates } }), false);
  }
  assert.equal(isMessage({ ...result, payload: { accepted: false } }), false);
  assert.equal(isMessage({ ...result, payload: {} }), false);
  for (const step of [1, 2, 3]) {
    const event = { ...request("FINAL_PUZZLE_STEP_SET"), stateVersion: 1,
      payload: { overrideRequestId: randomUUID(), step } };
    delete event.requestId;
    assert.equal(isMessage(event), true);
    for (const coordinates of [null, { ra: 12, dec: 45 }]) {
      assert.equal(isMessage({ ...event, payload: { ...event.payload, coordinates } }), false);
    }
    assert.equal(isMessage({ ...event, payload: { step } }), false);
    assert.equal(isMessage({ ...event, payload: { ...event.payload, step: 4 } }), false);
  }
  assert.equal(isMessage(request("COORDINATES_SUBMITTED", { payload: { coordinates: { ra: 12, dec: 45 } } })), true);
});

test("AR connection guide examples match the current wire contract", () => {
  const guide = readFileSync(resolve(__dirname, "../docs/real-ar-integration.md"), "utf8");
  const examples = [...guide.matchAll(/```json\s*([\s\S]*?)```/g)].map((match) => JSON.parse(match[1]));
  assert.equal(examples.length, 5);
  for (const example of examples) assert.equal(isMessage(example), true, example.type);
  const hello = examples.find((value) => value.type === "CLIENT_HELLO");
  const result = examples.find((value) => value.type === "CLIENT_HELLO_RESULT");
  const sync = examples.find((value) => value.type === "STATE_SYNC");
  const resync = examples.find((value) => value.type === "STATE_SYNC_REQUESTED");
  assert.equal(hello.requestId, result.requestId);
  assert.notEqual(resync.requestId, hello.requestId);
  assert.equal(resync.sessionId, result.payload.assignedSessionId);
  assert.equal(resync.teamId, result.payload.assignedTeamId);
  assert.equal(Object.hasOwn(sync.payload, "revealedCoordinates"), false);
});

test("role policy covers every schema client message, and never accepts server events", () => {
  assert.deepEqual(Object.keys(CLIENT_ROLES).sort(), [...CLIENT_MESSAGE_TYPES].sort());
  for (const type of CLIENT_MESSAGE_TYPES) {
    for (const role of ["PARTICIPANT_WEB", "STAFF_WEB", "AR", "HARDWARE"]) {
      const msg = type === "CLIENT_HELLO" ? hello() : request(type, { teamId: role === "STAFF_WEB" || role === "HARDWARE" ? null : "A",
        sessionId: role === "HARDWARE" ? null : "session-01" });
      const result = authorizeMessage(msg, attachment(role));
      if (type === "CLIENT_HELLO") assert.equal(result, role === "AR" || role === "HARDWARE" ? "INVALID_STATE" : "FORBIDDEN");
      else if (isDeviceControlMessage(msg)) assert.equal(result, "FORBIDDEN", `Game channel: ${role}: ${type}`);
      else if (CLIENT_ROLES[type].includes(role)) assert.equal(result, null, `${role}: ${type}`);
      else assert.equal(result, "FORBIDDEN", `${role}: ${type}`);
    }
  }
  for (const type of MESSAGE_TYPES.filter((type) => !CLIENT_MESSAGE_TYPES.includes(type))) {
    assert.equal(authorizeMessage(request(type), attachment("STAFF_WEB")), "FORBIDDEN", type);
  }
});

test("verified session/team and unassigned device scopes cannot be spoofed", () => {
  for (const role of ["PARTICIPANT_WEB", "AR"]) {
    assert.equal(authorizeMessage(request(undefined, { teamId: "B" }), attachment(role)), "FORBIDDEN");
    assert.equal(authorizeMessage(request(undefined, { sessionId: "other" }), attachment(role)), "FORBIDDEN");
  }
  assert.equal(authorizeMessage(request(undefined, { sessionId: "other", teamId: null }), attachment("STAFF_WEB")), "FORBIDDEN");
  for (const conn of [attachment("HARDWARE"), attachment("AR", { identity: { role: "AR", clientId: "unassigned", expiresAt: null, assignment: null } })]) {
    assert.equal(authorizeMessage(request(undefined, { sessionId: null, teamId: null }), conn), null);
    assert.equal(authorizeMessage(request(), conn), "FORBIDDEN");
    assert.equal(authorizeMessage(request("FINAL_PUZZLE_COMPLETED"), conn), "FORBIDDEN");
  }
  assert.equal(authorizeMessage(request(), attachment("AR", { identity: null })), "UNAUTHENTICATED");
  assert.equal(authorizeMessage(hello(), attachment("AR", { identity: null })), null);
  const expired = attachment("PARTICIPANT_WEB");
  expired.identity.expiresAt = "2020-01-01T00:00:00Z";
  assert.equal(authorizeMessage(request(), expired), "UNAUTHENTICATED");
});

test("message limits count UTF-8 bytes, not JS characters", () => {
  assert.equal(parseMessage(" ".repeat(TRANSPORT_POLICY.maxMessageBytes + 1)).closeCode, 1009);
  assert.equal(parseMessage("あ".repeat(TRANSPORT_POLICY.maxMessageBytes / 2)).closeCode, 1009);
  assert.equal(parseMessage(new ArrayBuffer(TRANSPORT_POLICY.maxMessageBytes + 1)).closeCode, 1009);
});

test("outbound validation and one failed socket do not stop another recipient", (t) => {
  t.mock.method(console, "error", () => {});
  const event = { ...request("INTERFERENCE_STARTED", { teamId: null, payload: { phase: "INTERFERENCE", effectAt: "2026-10-17T00:00:00.500Z" } }), stateVersion: 1 };
  delete event.requestId;
  const sent = [];
  const broken = { send() { throw new Error("closed"); }, close() {} };
  const healthy = { send(raw) { sent.push(JSON.parse(raw)); }, close() {} };
  for (const socket of [broken, healthy]) sendJson(socket, event);
  assert.deepEqual(sent, [event]);
  assert.equal(sendJson(healthy, { ...event, extra: true }), false);
  assert.equal(sendJson(healthy, request()), false);
  assert.equal(sendJson(healthy, { protocolVersion: "0.1", type: "STATE_SYNC", sessionId: null, teamId: null,
    timestamp: "2026-10-17T00:00:00Z", stateVersion: 0,
    payload: { role: "HARDWARE", activeEffects: [{ unsupportedValue: 1n }] } }), false);
  assert.equal(sent.length, 1);
});

test("HELLO expiry is persisted in attachment; reconnect backoff is bounded", () => {
  const conn = attachment("AR", { identity: null, helloDeadline: 10_000 });
  assert.equal(helloExpired(conn, 9_999), false);
  assert.equal(helloExpired(conn, 10_000), true);
  assert.equal(helloExpired(attachment("AR"), 10_000), false);
  assert.equal(helloExpired(attachment("AR", { identity: null }), 10_000), true);
  assert.equal(reconnectDelay(0, () => 1), 1_000);
  assert.equal(reconnectDelay(100, () => 1), 30_000);
  assert.equal(reconnectDelay(100, () => 0), 15_000);
});
