const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const { fakeD1, migratedDatabase } = require("./support/fake-d1.cjs");
const { isMessage } = require("../src/protocol/transport.ts");
const { applyStatusReport } = require("../src/domain/device-switch.ts");

const originalLoad = Module._load;
Module._load = function (id, ...args) {
  if (id === "cloudflare:workers") return { DurableObject: class {
    constructor(ctx, env) { this.ctx = ctx; this.env = env; }
  } };
  return originalLoad.call(this, id, ...args);
};
let GameState, DeviceManager;
try {
  ({ GameState } = require("../src/durable-objects/game-state.ts"));
  ({ DeviceManager } = require("../src/durable-objects/device-manager.ts"));
} finally { Module._load = originalLoad; }

function storage(values) {
  const store = {
    get: async (key) => structuredClone(values.get(key)),
    put: async (key, value) => values.set(key, structuredClone(value)),
    delete: async (key) => values.delete(key),
  };
  store.transaction = async (callback) => callback(store);
  return store;
}
function socket(identity, device) {
  return {
    readyState: 1, sent: [],
    deserializeAttachment: () => ({ sessionId: "qr-session", requestedTeamId: "A", identity, ...(device ? { device } : {}) }),
    send(raw) { const message = JSON.parse(raw); assert.equal(isMessage(message), true); this.sent.push(message); },
    close() { this.readyState = 3; },
  };
}
function fixture() {
  const db = migratedDatabase();
  const credentialHash = "a".repeat(64);
  db.exec(`
    INSERT INTO game_sessions VALUES ('qr-session', NULL, NULL, '2099-01-01T00:00:00Z', 'now', 'now');
    INSERT INTO session_teams VALUES ('qr-session', 'A', 'now');
    INSERT INTO staff_sessions VALUES ('staff-1', 'staff-token-hash', 'now', '2099-01-01T00:00:00Z', NULL);
    INSERT INTO managed_devices
      (client_id, role, credential_hash, assigned_session_id, assigned_team_id, issued_at, assignment_version, assignment_switch_id)
      VALUES ('ar-1', 'AR', '${credentialHash}', 'qr-session', 'A', 'now', 1, 'switch-1');
  `);
  const staffIdentity = { role: "STAFF_WEB", staffSessionId: "staff-1", expiresAt: "2099-01-01T00:00:00Z" };
  const first = socket(staffIdentity), second = socket(staffIdentity);
  const ar = socket({ role: "AR", clientId: "ar-1", assignment: { sessionId: "qr-session", teamId: "A" }, expiresAt: null }, {
    credentialHash, assignmentVersion: 1, switchId: "switch-1", connectionId: "connection-1",
  });
  const device = {
    clientId: "ar-1", teamId: "A", previousVersion: 0, assignmentVersion: 1, assigned: true,
    gameConnection: { connectionId: "connection-1", assignmentVersion: 1, connectedAt: "now" },
    connectedReport: { requestId: "connected", at: "now" }, latestIssue: null, ready: null, failure: null,
  };
  const switchRecord = {
    switchId: "switch-1", requestId: "switch-request", requestHash: "hash", targetSessionId: "qr-session",
    createdAt: "now", devices: [device], completedAt: null, replacedAt: null,
  };
  const managerValues = new Map([["current_switch_id", "switch-1"], ["switch:switch-1", switchRecord]]);
  const env = { game_server_db: fakeD1(db) };
  const manager = new DeviceManager({ storage: storage(managerValues), getWebSockets: () => [] }, env);
  env.DEVICE_MANAGER = { getByName: () => manager };
  const ctx = { storage: storage(new Map()), getWebSockets: () => [first, second, ar] };
  const state = new GameState(ctx, env);
  const request = (requestId = crypto.randomUUID()) => JSON.stringify({
    protocolVersion: "0.1", type: "PARTICIPANT_JOIN_QR_REQUESTED", requestId, sessionId: "qr-session", teamId: null,
    timestamp: new Date().toISOString(), payload: { teamId: "A" },
  });
  const count = () => db.prepare("SELECT COUNT(*) n FROM participant_join_codes").get().n;
  return { db, state, first, second, ar, request, count, managerValues, ctx, env };
}

test("different Staff tabs cannot issue two valid QRs, even concurrently or after DO reconstruction", async () => {
  const f = fixture();
  try {
    await Promise.all([
      f.state.webSocketMessage(f.first, f.request()),
      f.state.webSocketMessage(f.second, f.request()),
    ]);
    assert.equal(f.count(), 1);
    assert.equal(f.ar.sent.length, 1);
    assert.deepEqual([f.first.sent[0].type, f.second.sent[0].type].sort(), ["ERROR", "PARTICIPANT_JOIN_QR_REQUESTED_RESULT"]);
    assert.equal([...f.first.sent, ...f.second.sent].find((message) => message.type === "ERROR").payload.code, "INVALID_STATE");
    await new GameState(f.ctx, f.env).webSocketMessage(f.second, f.request());
    assert.equal(f.count(), 1, "persisted DeviceManager state protects the QR after hibernation too");
  } finally { f.db.close(); }
});

test("concurrent retries of one request replay its RESULT without minting or sending again", async () => {
  const f = fixture();
  try {
    const request = f.request();
    await Promise.all([f.state.webSocketMessage(f.first, request), f.state.webSocketMessage(f.second, request)]);
    assert.equal(f.count(), 1);
    assert.equal(f.ar.sent.length, 1);
    assert.equal(f.first.sent[0].type, "PARTICIPANT_JOIN_QR_REQUESTED_RESULT");
    assert.equal(f.second.sent[0].type, "PARTICIPANT_JOIN_QR_REQUESTED_RESULT");
    assert.deepEqual(f.first.sent[0].payload, f.second.sent[0].payload);
  } finally { f.db.close(); }
});

test("an AR QR failure permits a replacement, and concurrent replacements still issue only once", async () => {
  const f = fixture();
  try {
    await f.state.webSocketMessage(f.first, f.request());
    const record = f.managerValues.get("switch:switch-1");
    record.devices[0].failure = { errorCode: "QR_RENDER_FAILED", retryable: true, issueRequestId: f.ar.sent[0].payload.issueRequestId, at: "now" };
    record.devices[0].ready = null;
    await Promise.all([f.state.webSocketMessage(f.first, f.request()), f.state.webSocketMessage(f.second, f.request())]);
    assert.equal(f.count(), 2);
    assert.equal(f.ar.sent.length, 2);
    assert.equal(f.db.prepare("SELECT COUNT(*) n FROM participant_join_codes WHERE revoked_at IS NULL").get().n, 1);
  } finally { f.db.close(); }
});

test("QR issuance interrupted by an aborted team claim can be retried by the original device", async () => {
  const f = fixture();
  try {
    await f.state.webSocketMessage(f.first, f.request());
    const record = f.managerValues.get("switch:switch-1");
    record.devices[0].failure = { errorCode: "QR_RENDER_FAILED", retryable: true, issueRequestId: f.ar.sent[0].payload.issueRequestId, at: "now" };
    const manager = f.env.DEVICE_MANAGER.getByName();
    const original = manager.recordQrIssue.bind(manager);
    let interrupt = true;
    manager.recordQrIssue = async (...args) => {
      if (!interrupt) return original(...args);
      interrupt = false;
      f.managerValues.set("pending_anonymous_claim", { teamId: "A", victim: null, prior: null });
      const result = await original(...args);
      f.managerValues.delete("pending_anonymous_claim"); // claim lost CAS, old device remains assigned
      return result;
    };
    await f.state.webSocketMessage(f.second, f.request());
    assert.equal(f.second.sent.at(-1).type, "ERROR");
    assert.equal(f.second.sent.at(-1).payload.code, "INVALID_STATE");
    assert.equal(f.ar.sent.length, 1, "the unrecorded QR is never delivered");
    await f.state.webSocketMessage(f.second, f.request());
    assert.equal(f.second.sent.at(-1).type, "PARTICIPANT_JOIN_QR_REQUESTED_RESULT");
    assert.equal(f.ar.sent.length, 2);
    assert.equal(f.db.prepare("SELECT COUNT(*) n FROM participant_join_codes WHERE revoked_at IS NULL AND redeemed_at IS NULL").get().n, 1);
  } finally { f.db.close(); }
});

test("a QR delivery failure recorded during an aborted claim permits reissue", async () => {
  const f = fixture();
  try {
    const manager = f.env.DEVICE_MANAGER.getByName();
    const original = manager.recordQrIssue.bind(manager);
    const send = f.ar.send;
    manager.recordQrIssue = async (...args) => {
      const result = await original(...args);
      f.managerValues.set("pending_anonymous_claim", { teamId: "A", victim: null, prior: null });
      return result;
    };
    f.ar.send = () => { throw Error("injected QR delivery failure"); };
    await f.state.webSocketMessage(f.first, f.request());
    const failed = f.managerValues.get("switch:switch-1").devices[0];
    assert.equal(failed.failure.errorCode, "QR_UNAVAILABLE");
    f.managerValues.delete("pending_anonymous_claim"); // the competing claim did not commit
    manager.recordQrIssue = original;
    f.ar.send = send;
    await f.state.webSocketClose(f.ar, 1006);
    f.ar.readyState = 1;
    const attachment = f.ar.deserializeAttachment();
    attachment.device.connectionId = "reconnected-after-failed-delivery";
    await manager.gameConnectionOpened(f.state.deviceNotice(attachment));
    const switched = f.managerValues.get("switch:switch-1");
    switched.devices[0] = applyStatusReport(switched, switched.devices[0], {
      status: "CONNECTED", switchId: "switch-1", assignmentVersion: 1, issueRequestId: null,
    }, "reconnected", Date.now()).device;
    await f.state.webSocketMessage(f.second, f.request());
    assert.equal(f.second.sent.at(-1).type, "PARTICIPANT_JOIN_QR_REQUESTED_RESULT");
    assert.equal(f.ar.sent.length, 1);
    assert.equal(f.managerValues.get("switch:switch-1").devices[0].failure, null);
  } finally { f.db.close(); }
});

test("an expired QR can be renewed without an AR failure report", async () => {
  const f = fixture();
  try {
    await f.state.webSocketMessage(f.first, f.request());
    f.managerValues.get("switch:switch-1").devices[0].latestIssue.expiresAt = "2000-01-01T00:00:00Z";
    f.db.exec("UPDATE participant_join_codes SET expires_at = '2000-01-01T00:00:00Z'");
    await f.state.webSocketMessage(f.second, f.request());
    assert.equal(f.second.sent.at(-1).type, "PARTICIPANT_JOIN_QR_REQUESTED_RESULT");
    assert.equal(f.count(), 2);
    assert.equal(f.ar.sent.length, 2);
  } finally { f.db.close(); }
});

for (const interruption of ["closed-socket", "send-error", "save-error"]) {
  test(`a ${interruption} after recording the issue permits reissue after reconnecting`, async () => {
    const f = fixture();
    try {
      const manager = f.env.DEVICE_MANAGER.getByName();
      const record = manager.recordQrIssue.bind(manager);
      const send = f.ar.send.bind(f.ar);
      const put = f.ctx.storage.put.bind(f.ctx.storage);
      const request = f.request();
      const issueRequestId = JSON.parse(request).requestId;
      manager.recordQrIssue = async (...args) => {
        const result = await record(...args);
        if (interruption === "closed-socket") f.ar.readyState = 3;
        return result;
      };
      if (interruption === "send-error") f.ar.send = () => { throw new Error("Disconnected before send"); };
      if (interruption === "save-error") f.ctx.storage.put = async () => { throw new Error("Storage unavailable"); };

      await f.state.webSocketMessage(f.first, request);
      const failed = f.managerValues.get("switch:switch-1").devices[0];
      assert.equal(f.ar.sent.length, 0);
      assert.equal(failed.failure.errorCode, "QR_UNAVAILABLE");
      assert.equal(failed.failure.issueRequestId, issueRequestId);

      manager.recordQrIssue = record;
      f.ar.send = send;
      f.ctx.storage.put = put;
      await f.state.webSocketClose(f.ar, 1006);
      f.ar.readyState = 1;
      const attachment = f.ar.deserializeAttachment();
      attachment.device.connectionId = "connection-2";
      await manager.gameConnectionOpened(f.state.deviceNotice(attachment));
      const switched = f.managerValues.get("switch:switch-1");
      switched.devices[0] = applyStatusReport(switched, switched.devices[0], {
        status: "CONNECTED", switchId: "switch-1", assignmentVersion: 1, issueRequestId: null,
      }, "reconnected", Date.now()).device;
      assert.equal(switched.devices[0].failure.errorCode, "QR_UNAVAILABLE");

      await f.state.webSocketMessage(f.second, f.request());
      assert.equal(f.second.sent.at(-1).type, "PARTICIPANT_JOIN_QR_REQUESTED_RESULT");
      assert.equal(f.ar.sent.length, 1);
      assert.equal(f.count(), 2);
      assert.equal(f.managerValues.get("switch:switch-1").devices[0].failure, null);
    } finally { f.db.close(); }
  });
}

test("only the first connection of a newly redeemed Access hides the AR's QR and marks the team JOINED", async () => {
  const f = fixture();
  try {
    await f.state.webSocketMessage(f.first, f.request());
    assert.equal(f.ar.sent.at(-1).type, "PARTICIPANT_JOIN_QR_SET");
    const joinedDevice = () => f.managerValues.get("switch:switch-1").devices[0];
    // A connection that was not redeemed just now (a fixture or older Access) announces nothing.
    await f.state.participantAccessRedeemed("A", "access-new");
    await f.state.announceParticipantJoined("qr-session", "A", "access-old");
    assert.equal(f.ar.sent.at(-1).type, "PARTICIPANT_JOIN_QR_SET");
    assert.equal(joinedDevice().participantJoinedAt ?? null, null);

    await f.state.announceParticipantJoined("qr-session", "A", "access-new");
    const joined = f.ar.sent.at(-1);
    assert.deepEqual([joined.type, joined.sessionId, joined.teamId, joined.payload], ["PARTICIPANT_JOINED", "qr-session", "A", {}]);
    assert.equal(typeof joinedDevice().participantJoinedAt, "string");
    const sent = f.ar.sent.length;
    // Its reconnect, even after DO reconstruction, does not announce again.
    await new GameState(f.ctx, f.env).announceParticipantJoined("qr-session", "A", "access-new");
    assert.equal(f.ar.sent.length, sent);
    // The used QR can be replaced for another phone without an AR failure report.
    await f.state.webSocketMessage(f.first, f.request());
    assert.equal(f.ar.sent.at(-1).type, "PARTICIPANT_JOIN_QR_SET");
    assert.equal(joinedDevice().participantJoinedAt, null);
  } finally { f.db.close(); }
});
