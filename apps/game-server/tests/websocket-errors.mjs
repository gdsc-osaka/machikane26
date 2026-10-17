import assert from "node:assert/strict";
import { connectClient } from "./support/websocket-client.mjs";
import validator from "../src/protocol/generated/validator.cjs";

const baseUrl = "http://127.0.0.1:8788";
const sessionId = `errors-${Date.now()}`;
const sockets = [];
const message = (type, changes = {}) => ({
  protocolVersion: "0.1", type, requestId: crypto.randomUUID(), sessionId, teamId: "A",
  timestamp: new Date().toISOString(), payload: {}, ...changes,
});

async function connect(query, headers = {}) {
  const client = await connectClient(baseUrl, query, headers);
  sockets.push(client.socket);
  return client;
}

async function expectError(client, input, code) {
  client.socket.send(typeof input === "string" ? input : JSON.stringify(input));
  const result = await client.wait("ERROR");
  assert.equal(result.payload.code, code);
  assert.equal(result.payload.retryable, false);
  if (typeof input !== "string" && validator.validateRequestId(input.requestId)) assert.equal(result.requestId, input.requestId);
  else assert.equal(Object.hasOwn(result, "requestId"), false);
}

async function closedCode(client, label) {
  let timer;
  try {
    return await Promise.race([client.closed, new Promise((_, reject) => {
      // workerd's Alarm-triggered Close frame arrives at the HELLO deadline,
      // but local TCP shutdown can lag behind it until ws's close timeout.
      timer = setTimeout(() => reject(new Error(`Close handshake timed out: ${label}`)), 35_000);
    })]);
  } finally { clearTimeout(timer); }
}

try {
  const participant = await connect("role=PARTICIPANT_WEB", {
    Origin: "http://localhost:3000", Cookie: `machikane26_participant_access=fixture-participant:${sessionId}:A`,
  });
  const initial = await participant.wait("STATE_SYNC");
  await expectError(participant, "{", "INVALID_JSON");
  await expectError(participant, message("UNKNOWN_TYPE"), "UNKNOWN_TYPE");
  await expectError(participant, message("STATE_SYNC_REQUESTED", { protocolVersion: "0.2" }), "UNSUPPORTED_VERSION");
  await expectError(participant, message("STATE_SYNC_REQUESTED", { extra: true }), "INVALID_MESSAGE");
  await expectError(participant, message("STATE_SYNC_REQUESTED", { requestId: "bad-id" }), "INVALID_MESSAGE");
  await expectError(participant, message("STATE_SYNC_REQUESTED", { teamId: "B" }), "FORBIDDEN");
  await expectError(participant, message("STATE_SYNC_REQUESTED", { sessionId: `${sessionId}-other` }), "FORBIDDEN");
  await expectError(participant, message("INTERFERENCE_START_REQUESTED", { teamId: null }), "FORBIDDEN");
  await expectError(participant, message("COORDINATES_SUBMITTED", { payload: { coordinates: { ra: 12, dec: 45 } } }), "INVALID_STATE");
  participant.socket.send(JSON.stringify(message("STATE_SYNC_REQUESTED")));
  const sync = await participant.wait("STATE_SYNC");
  assert.equal(sync.stateVersion, initial.stateVersion);
  assert.equal(Object.hasOwn(sync, "requestId"), false);
  console.log("PASS: schema/version/role/team/session failures are rejected without advancing state.");

  const unauthenticated = await connect(`sessionId=${sessionId}`);
  await expectError(unauthenticated, message("STATE_SYNC_REQUESTED", { sessionId: null, teamId: null }), "UNAUTHENTICATED");
  assert.equal(await closedCode(unauthenticated, "unauthenticated"), 1008);

  const oversized = await connect(`sessionId=${sessionId}`);
  await expectError(oversized, "a".repeat(65537), "INVALID_MESSAGE");
  assert.equal(await closedCode(oversized, "oversized"), 1009);

  const pending = await connect(`sessionId=${sessionId}-timeout`);
  const timeout = await pending.wait("ERROR", 15_000);
  assert.equal(timeout.payload.code, "UNAUTHENTICATED");
  assert.equal(await closedCode(pending, "HELLO timeout"), 1008);
  console.log("PASS: unauthenticated requests, oversized messages and HELLO timeout close correctly.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  for (const socket of sockets) socket.terminate();
}
