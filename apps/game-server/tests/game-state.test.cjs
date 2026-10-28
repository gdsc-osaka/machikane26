const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const { randomUUID } = require("node:crypto");
const { isMessage } = require("../src/protocol/transport.ts");

// The runtime integration script separately exercises the real workerd class.
const originalLoad = Module._load;
Module._load = function (id, ...args) {
  if (id === "cloudflare:workers") return { DurableObject: class {
    constructor(ctx, env) { this.ctx = ctx; this.env = env; }
  } };
  return originalLoad.call(this, id, ...args);
};
let GameState;
try { ({ GameState } = require("../src/durable-objects/game-state.ts")); }
finally { Module._load = originalLoad; }

function makeSocket(identity = null, deadline = Date.now() + 10_000, sessionId = "session-01", requestedTeamId = "A") {
  return {
    readyState: 1, sent: [], closed: [],
    attachment: { sessionId, requestedTeamId, identity, helloDeadline: deadline },
    deserializeAttachment() { return this.attachment; },
    serializeAttachment(value) { this.attachment = value; },
    send(raw) { const message = JSON.parse(raw); assert.equal(isMessage(message), true); this.sent.push(message); },
    close(code, reason) { this.closed.push({ code, reason }); this.readyState = 3; },
  };
}

function setup(identity = null, deadline = Date.now() + 10_000) {
  const values = new Map();
  let alarm = null;
  const socket = makeSocket(identity, deadline);
  const sockets = [socket];
  const ctx = {
    getWebSockets: () => sockets,
    storage: {
      get: async (key) => values.get(key), put: async (key, value) => {
        if (typeof key === "object") for (const [name, item] of Object.entries(key)) values.set(name, item);
        else values.set(key, value);
      },
      getAlarm: async () => alarm, setAlarm: async (deadline) => { alarm = deadline; },
      transaction: async (callback) => {
        const working = new Map([...values].map(([key, value]) => [key, structuredClone(value)]));
        const transaction = {
          get: async (key) => working.has(key) ? structuredClone(working.get(key)) : undefined,
          put: async (key, value) => working.set(key, structuredClone(value)),
        };
        const result = await callback(transaction);
        values.clear();
        for (const [key, value] of working) values.set(key, value);
        return result;
      },
    },
  };
  // No registered AR devices: HELLO falls back to the shared test token.
  const noDevices = { prepare: () => ({ bind: () => ({ first: async () => null }) }) };
  const env = { AR_DEVICE_TOKEN: "ar-token", HARDWARE_DEVICE_TOKEN: "hw-token", game_server_db: noDevices };
  return { state: new GameState(ctx, env), socket, sockets, values, ctx, alarm: () => alarm };
}
const message = (type = "CLIENT_HELLO", changes = {}) => ({
  protocolVersion: "0.1", type, requestId: randomUUID(), sessionId: null, teamId: null,
  timestamp: "2026-10-17T00:00:00Z",
  payload: { role: "AR", clientId: "ar-01", clientVersion: "test", deviceToken: "ar-token" }, ...changes,
});
const participant = { role: "PARTICIPANT_WEB", participantAccessId: "access-01", sessionId: "session-01", teamId: "A", expiresAt: "2099-01-01T00:00:00Z" };
const arIdentity = { role: "AR", clientId: "ar-01", assignment: { sessionId: "session-01", teamId: "A" }, expiresAt: null };
const staff = { role: "STAFF_WEB", staffSessionId: "staff-01", expiresAt: "2099-01-01T00:00:00Z" };
const hardware = { role: "HARDWARE", clientId: "hardware-01", expiresAt: null };

function arActionMessage(type) {
  return message(type, { sessionId: "session-01", teamId: "A", timestamp: "2026-10-24T00:00:00.000Z", payload: {} });
}

test("DO rejects invalid/unauthenticated messages before creating game state", async () => {
  for (const input of ["{", JSON.stringify(message(undefined, { requestId: "bad" })), JSON.stringify(message("FINAL_PUZZLE_COMPLETED", { sessionId: "session-01", teamId: "A", payload: {} }))]) {
    const { state, socket, values } = setup();
    await state.webSocketMessage(socket, input);
    assert.equal(socket.sent[0].type, "ERROR");
    assert.equal(values.size, 0);
  }
});

test("authenticated Staff starts interference through the common action path exactly once", async () => {
  const { state, socket, values } = setup(staff);
  await state.prepareIntegrationSession("session-01", randomUUID());
  const start = () => ({
    protocolVersion: "0.1", type: "INTERFERENCE_START_REQUESTED", requestId: randomUUID(),
    sessionId: "session-01", teamId: null, timestamp: "2026-10-24T00:00:00.000Z", payload: {},
  });
  const first = start();
  await state.webSocketMessage(socket, JSON.stringify(first));
  assert.deepEqual(socket.sent.map(({ type }) => type), ["INTERFERENCE_STARTED", "INTERFERENCE_START_REQUESTED_RESULT"]);
  assert.equal(socket.sent[1].requestId, first.requestId);
  assert.equal(socket.sent[1].payload.ok, true);
  assert.equal(values.get("game_session_state").phase, "INTERFERENCE");
  assert.equal(values.get("game_session_state").stateVersion, 2);

  const eventCount = socket.sent.filter(({ type }) => type === "INTERFERENCE_STARTED").length;
  await state.webSocketMessage(socket, JSON.stringify(start()));
  assert.equal(socket.sent.filter(({ type }) => type === "INTERFERENCE_STARTED").length, eventCount);
  assert.equal(socket.sent.at(-1).type, "INTERFERENCE_START_REQUESTED_RESULT");
  assert.equal(socket.sent.at(-1).stateVersion, 2);
  assert.equal(values.get("game_session_state").stateVersion, 2);
});

test("DO HELLO result echoes requestId; STATE_SYNC has stateVersion but no requestId", async () => {
  const { state, socket, values } = setup();
  const hello = message();
  await state.webSocketMessage(socket, JSON.stringify(hello));
  assert.equal(socket.sent[0].type, "CLIENT_HELLO_RESULT");
  assert.equal(socket.sent[0].requestId, hello.requestId);
  assert.equal(socket.sent[1].type, "STATE_SYNC");
  assert.equal(socket.sent[1].stateVersion, 0);
  assert.equal(Object.hasOwn(socket.sent[1], "requestId"), false);
  assert.equal(values.size, 2);
  await state.webSocketMessage(socket, JSON.stringify(message("STATE_SYNC_REQUESTED", { sessionId: "session-01", teamId: "A", payload: {} })));
  assert.equal(socket.sent.at(-1).type, "STATE_SYNC");
});

test("DO authentication failures and HELLO timeouts close without writing game state", async () => {
  const invalid = setup();
  await invalid.state.webSocketMessage(invalid.socket, JSON.stringify(message(undefined, { payload: { ...message().payload, deviceToken: "wrong" } })));
  assert.equal(invalid.socket.sent[0].payload.code, "UNAUTHENTICATED");
  assert.equal(invalid.socket.closed[0].code, 1008);
  assert.equal(invalid.values.size, 0);
  const expired = setup(null, Date.now() - 1);
  await expired.state.webSocketMessage(expired.socket, JSON.stringify(message()));
  assert.equal(expired.socket.closed[0].code, 1008);
  assert.equal(expired.values.size, 0);
});

test("assigned and unassigned AR sync contains only the coordinate-unlock state", async () => {
  for (const assigned of [true, false]) {
    const { state, socket, values } = setup();
    socket.attachment.requestedTeamId = assigned ? "A" : null;
    await state.webSocketMessage(socket, JSON.stringify(message()));
    const initial = socket.sent[1];
    assert.equal(initial.payload.assigned, assigned);
    assert.equal(initial.payload.coordinatesRevealed, assigned ? false : null);
    assert.equal(Object.hasOwn(initial.payload, "revealedCoordinates"), false);
    assert.equal(isMessage({ ...initial, payload: { ...initial.payload, revealedCoordinates: null } }), false);
    if (assigned) {
      const team = values.get("team_state:A");
      values.set("team_state:A", { ...team, coordinatesRevealed: true });
    }
    await state.webSocketMessage(socket, JSON.stringify(message("STATE_SYNC_REQUESTED", {
      sessionId: assigned ? "session-01" : null, teamId: assigned ? "A" : null, payload: {},
    })));
    const restored = socket.sent.at(-1);
    assert.equal(restored.type, "STATE_SYNC");
    assert.equal(restored.payload.coordinatesRevealed, assigned ? true : null);
    assert.equal(Object.hasOwn(restored.payload, "revealedCoordinates"), false);
    assert.equal(Object.hasOwn(restored.payload, "coordinates"), false);
    assert.equal(socket.closed.length, 0);
  }
});

test("participant and staff snapshots expose stored measurements as wavelength and sensitivity", async () => {
  for (const identity of [participant, staff]) {
    const { state, socket, values } = setup(identity);
    const team = await state.initializeTeam("A");
    values.set("team_state:A", { ...team, wavelength: 590, sync: "High" });
    await state.webSocketMessage(socket, JSON.stringify(message("STATE_SYNC_REQUESTED", {
      sessionId: "session-01", teamId: identity.role === "PARTICIPANT_WEB" ? "A" : null, payload: {},
    })));
    const snapshot = socket.sent.at(-1);
    assert.equal(snapshot.type, "STATE_SYNC");
    const measurement = identity.role === "PARTICIPANT_WEB"
      ? snapshot.payload : snapshot.payload.teams.find((value) => value.teamId === "A");
    assert.equal(measurement.wavelength, 590);
    assert.equal(measurement.sensitivity, "High");
    assert.equal(Object.hasOwn(measurement, "sync"), false);
    assert.equal(values.get("team_state:A").sync, "High");
  }
});

test("signed-degree answers are judged correctly and legacy coordinates fail closed", async () => {
  for (const format of ["degrees", "legacy"]) {
    const { state, socket, values } = setup(participant);
    await state.prepareIntegrationSession("session-01", randomUUID());
    values.set("team_state:A", { ...values.get("team_state:A"), coordinatesRevealed: true });
    state.env.game_server_db = { prepare: () => ({ bind: () => ({ first: async () => ({
      correct_observation_yaw: 210, correct_wavelength: 590, correct_sensitivity: "High",
      correct_ra: 200, correct_dec: -25, coordinate_format: format,
    }) }) }) };
    await state.webSocketMessage(socket, JSON.stringify(message("COORDINATES_SUBMITTED", {
      sessionId: "session-01", teamId: "A", payload: { coordinates: { ra: 200, dec: -25 } },
    })));
    const response = socket.sent.find((item) => item.type === "COORDINATES_SUBMITTED_RESULT" || item.type === "ERROR");
    if (format === "degrees") {
      assert.deepEqual(response.payload, { correct: true, raCorrect: true, decCorrect: true });
      assert.equal(values.get("team_state:A").ready, true);
    } else {
      assert.equal(response.payload.code, "INVALID_STATE");
      assert.equal(values.get("team_state:A").ready, false);
    }
    assert.equal(Object.hasOwn(response.payload, "coordinates"), false);
  }
});

test("production DO exposes no inspection or HTTP test mutation routes", async () => {
  const { state, values } = setup();
  assert.equal((await state.fetch(new Request("https://internal/state"))).status, 404);
  assert.equal((await state.fetch(new Request("https://internal/internal/test/interference/start?sessionId=session-01", { method: "POST" }))).status, 404);
  assert.equal(values.size, 0);
});

test("DO ignores already-queued messages after a connection starts closing", async () => {
  const { state, socket, values } = setup();
  socket.readyState = 2;
  await state.webSocketMessage(socket, JSON.stringify(message()));
  assert.equal(values.size, 0);
  assert.equal(socket.sent.length, 0);
  assert.equal(socket.attachment.identity, null);
});

test("DO alarm closes expired pending sockets and reschedules the next pending deadline", async () => {
  const expired = setup(null, Date.now() - 1);
  await expired.state.alarm();
  assert.equal(expired.socket.closed[0].code, 1008);
  assert.equal(expired.values.size, 0);
  const pending = setup();
  await pending.state.alarm();
  assert.equal(pending.alarm(), pending.socket.attachment.helloDeadline);
  assert.equal(pending.socket.closed.length, 0);
  const authenticated = setup(participant, Date.now() - 1);
  await authenticated.state.alarm();
  assert.equal(authenticated.socket.closed.length, 0);
});

test("DO distinguishes bad JSON, unknown types, versions, roles, targets and unavailable handlers", async () => {
  const cases = [
    ["{", "INVALID_JSON"],
    [message("UNKNOWN"), "UNKNOWN_TYPE"],
    [message("STATE_SYNC_REQUESTED", { protocolVersion: "0.2", payload: {} }), "UNSUPPORTED_VERSION"],
    [message("STATE_SYNC_REQUESTED", { sessionId: "session-01", teamId: "A", payload: { extra: 1 } }), "INVALID_MESSAGE"],
    [message("INTERFERENCE_START_REQUESTED", { sessionId: "session-01", payload: {} }), "FORBIDDEN"],
    [message("OBSERVATION_SUBMITTED", { sessionId: "other", teamId: "A", payload: { pointId: "A-1", yaw: 210 } }), "FORBIDDEN"],
    [message("COORDINATES_SUBMITTED", { sessionId: "session-01", teamId: "B", payload: { coordinates: { ra: 12, dec: 45 } } }), "FORBIDDEN"],
    [message("COORDINATES_SUBMITTED", { sessionId: "session-01", teamId: "A", payload: { coordinates: { ra: 12, dec: 45 } } }), "INVALID_STATE"],
  ];
  for (const [input, expected] of cases) {
    const { state, socket, values } = setup(participant);
    await state.webSocketMessage(socket, typeof input === "string" ? input : JSON.stringify(input));
    assert.equal(socket.sent[0].payload.code, expected);
    if (typeof input !== "string") assert.equal(socket.sent[0].requestId, input.requestId);
    assert.equal(values.size, 0);
  }
});

test("assigned AR game actions persist state, echo request results, and notify scoped recipients once", async () => {
  const { state, socket: arSocket, sockets, values } = setup(arIdentity);
  const participantSocket = makeSocket(participant, undefined, "session-01", null);
  const otherTeamSocket = makeSocket({ ...participant, teamId: "B" }, undefined, "session-01", null);
  const staffSocket = makeSocket(staff, undefined, "session-01", null);
  const hardwareSocket = makeSocket(hardware, undefined, "session-01", null);
  sockets.push(participantSocket, otherTeamSocket, staffSocket, hardwareSocket);
  values.set("game_session_state", {
    sessionId: "session-01", status: "ACTIVE", phase: "INTERFERENCE", stateVersion: 4,
    updatedAt: "2026-10-24T00:00:00.000Z",
  });
  values.set("team_state:A", {
    teamId: "A", wavelength: null, sync: null, interferenceCleared: true,
    finalPuzzleUnlocked: false, coordinatesRevealed: false, ready: false, result: null,
    updatedAt: "2026-10-24T00:00:00.000Z",
  });

  const removal = arActionMessage("INTERFERENCE_REMOVAL_PRESENTED");
  await state.webSocketMessage(arSocket, JSON.stringify(removal));
  const removalResult = arSocket.sent.at(-1);
  assert.equal(removalResult.type, "INTERFERENCE_REMOVAL_PRESENTED_RESULT");
  assert.equal(removalResult.requestId, removal.requestId);
  assert.deepEqual(removalResult.payload, { ok: true, finalPuzzleUnlocked: true });
  assert.equal(values.get("team_state:A").finalPuzzleUnlocked, true);
  assert.equal(participantSocket.sent.at(-1).type, "FINAL_PUZZLE_UNLOCKED");
  assert.equal(participantSocket.sent.at(-1).teamId, "A");
  assert.equal(otherTeamSocket.sent.length, 0);
  assert.equal(hardwareSocket.sent.at(-1).type, "INTERFERENCE_COMPLETED");

  const completion = arActionMessage("FINAL_PUZZLE_COMPLETED");
  await state.webSocketMessage(arSocket, JSON.stringify(completion));
  const completionResult = arSocket.sent.at(-1);
  assert.equal(completionResult.type, "FINAL_PUZZLE_COMPLETED_RESULT");
  assert.equal(completionResult.requestId, completion.requestId);
  assert.deepEqual(completionResult.payload, { accepted: true });
  assert.equal(values.get("team_state:A").coordinatesRevealed, true);
  assert.equal(participantSocket.sent.at(-1).type, "FINAL_PUZZLE_COMPLETION_CONFIRMED");
  assert.equal(staffSocket.sent.at(-1).type, "FINAL_PUZZLE_COMPLETION_CONFIRMED");
  assert.equal(otherTeamSocket.sent.length, 0);
  assert.deepEqual(participantSocket.sent.at(-1).payload, { coordinatesRevealed: true });

  const participantCompletionEvents = participantSocket.sent.filter((sent) => sent.type === "FINAL_PUZZLE_COMPLETION_CONFIRMED");
  const staffCompletionEvents = staffSocket.sent.filter((sent) => sent.type === "FINAL_PUZZLE_COMPLETION_CONFIRMED");
  const finalVersion = values.get("game_session_state").stateVersion;
  await state.webSocketMessage(arSocket, JSON.stringify(completion));
  assert.equal(arSocket.sent.at(-1).type, "FINAL_PUZZLE_COMPLETED_RESULT");
  assert.equal(values.get("game_session_state").stateVersion, finalVersion);
  assert.equal(participantSocket.sent.filter((sent) => sent.type === "FINAL_PUZZLE_COMPLETION_CONFIRMED").length, participantCompletionEvents.length);
  assert.equal(staffSocket.sent.filter((sent) => sent.type === "FINAL_PUZZLE_COMPLETION_CONFIRMED").length, staffCompletionEvents.length);
});

test("AR notifications reject wrong teams and invalid game order without advancing game state", async () => {
  const { state, socket, values } = setup(arIdentity);
  values.set("game_session_state", {
    sessionId: "session-01", status: "ACTIVE", phase: "INTERFERENCE", stateVersion: 4,
    updatedAt: "2026-10-24T00:00:00.000Z",
  });
  values.set("team_state:A", {
    teamId: "A", wavelength: null, sync: null, interferenceCleared: false,
    finalPuzzleUnlocked: false, coordinatesRevealed: false, ready: false, result: null,
    updatedAt: "2026-10-24T00:00:00.000Z",
  });

  const wrongTeam = arActionMessage("INTERFERENCE_REMOVAL_PRESENTED");
  wrongTeam.teamId = "B";
  await state.webSocketMessage(socket, JSON.stringify(wrongTeam));
  assert.equal(socket.sent.at(-1).type, "ERROR");
  assert.equal(socket.sent.at(-1).requestId, wrongTeam.requestId);
  assert.equal(socket.sent.at(-1).payload.code, "FORBIDDEN");
  assert.equal(values.get("game_session_state").stateVersion, 4);

  const tooEarly = arActionMessage("INTERFERENCE_REMOVAL_PRESENTED");
  await state.webSocketMessage(socket, JSON.stringify(tooEarly));
  assert.equal(socket.sent.at(-1).type, "ERROR");
  assert.equal(socket.sent.at(-1).requestId, tooEarly.requestId);
  assert.equal(socket.sent.at(-1).payload.code, "INVALID_STATE");
  assert.equal(values.get("game_session_state").stateVersion, 4);
  assert.equal(values.get("team_state:A").finalPuzzleUnlocked, false);
});

test("only an assigned AR can submit the connected game notifications", async () => {
  const request = arActionMessage("FINAL_PUZZLE_COMPLETED");
  for (const [identity, expectedCode] of [
    [null, "UNAUTHENTICATED"],
    [{ ...arIdentity, assignment: null }, "FORBIDDEN"],
    [participant, "FORBIDDEN"],
  ]) {
    const { state, socket, values } = setup(identity);
    await state.webSocketMessage(socket, JSON.stringify(request));
    assert.equal(socket.sent.at(-1).type, "ERROR");
    assert.equal(socket.sent.at(-1).requestId, request.requestId);
    assert.equal(socket.sent.at(-1).payload.code, expectedCode);
    assert.equal(values.size, 0);
  }
});

test("DO size limit and expired Web identity close before state mutation", async () => {
  const large = setup(participant);
  await large.state.webSocketMessage(large.socket, "a".repeat(65537));
  assert.equal(large.socket.closed[0].code, 1009);
  assert.equal(large.values.size, 0);
  const expired = setup({ ...participant, expiresAt: "2020-01-01T00:00:00Z" });
  await expired.state.webSocketMessage(expired.socket, JSON.stringify(message("STATE_SYNC_REQUESTED", { sessionId: "session-01", teamId: "A", payload: {} })));
  assert.equal(expired.socket.closed[0].code, 1008);
  assert.equal(expired.values.size, 0);
});

test("DO converts storage failures to retryable INTERNAL_ERROR without leaking exception text", async () => {
  const { state, socket, ctx } = setup(participant);
  ctx.storage.get = async () => { throw new Error("database-password-secret"); };
  await state.webSocketMessage(socket, JSON.stringify(message("STATE_SYNC_REQUESTED", { sessionId: "session-01", teamId: "A", payload: {} })));
  assert.equal(socket.sent[0].payload.code, "INTERNAL_ERROR");
  assert.equal(socket.sent[0].payload.retryable, true);
  assert.equal(JSON.stringify(socket.sent).includes("database-password-secret"), false);
  assert.equal(socket.closed[0].code, 1011);
});

function setupJoinQr({ arTeamId = "A", teamRegistered = true } = {}) {
  const staffIdentity = { role: "STAFF_WEB", staffSessionId: "staff-01", expiresAt: "2099-01-01T00:00:00Z" };
  const socketFor = (attachment) => ({
    readyState: 1, sent: [], attachment,
    deserializeAttachment() { return this.attachment; },
    send(raw) { const value = JSON.parse(raw); assert.equal(isMessage(value), true); this.sent.push(value); },
    close() { this.readyState = 3; },
  });
  const staff = socketFor({ sessionId: "session-01", requestedTeamId: null, identity: staffIdentity });
  const ar = socketFor({
    sessionId: "session-01", requestedTeamId: arTeamId,
    identity: { role: "AR", clientId: "ar-01", expiresAt: null, assignment: { sessionId: "session-01", teamId: arTeamId } },
  });
  const values = new Map();
  const batches = [];
  const db = {
    prepare: (sql) => ({
      bind: (...params) => ({ sql, params, first: async () => (teamRegistered ? { 1: 1 } : null) }),
    }),
    batch: async (statements) => { batches.push(statements); return statements.map(() => ({ meta: { changes: 1 } })); },
  };
  const ctx = {
    getWebSockets: () => [staff, ar],
    storage: { get: async (key) => values.get(key), put: async (key, value) => values.set(key, value) },
  };
  const state = new GameState(ctx, { game_server_db: db, APP_ENV: "development" });
  const request = (teamId = "A", requestId = randomUUID()) => message("PARTICIPANT_JOIN_QR_REQUESTED", {
    requestId, sessionId: "session-01", teamId: null, payload: { teamId },
  });
  return { state, staff, ar, values, batches, request };
}

test("Staff QR request issues a join code and shows its URL only on the team's AR", async () => {
  const { state, staff, ar, values, batches, request } = setupJoinQr();
  const input = request("A");
  await state.webSocketMessage(staff, JSON.stringify(input));
  const [result] = staff.sent;
  assert.equal(result.type, "PARTICIPANT_JOIN_QR_REQUESTED_RESULT");
  assert.equal(result.requestId, input.requestId);
  assert.equal(result.payload.teamId, "A");
  assert.equal(JSON.stringify(result).includes("join?code="), false);
  const [shown] = ar.sent;
  assert.equal(shown.type, "PARTICIPANT_JOIN_QR_SET");
  assert.equal(shown.teamId, "A");
  assert.equal(shown.payload.issueRequestId, input.requestId);
  assert.equal(shown.payload.expiresAt, result.payload.expiresAt);
  const lifetime = Date.parse(shown.payload.expiresAt) - Date.now();
  assert.ok(lifetime > 24 * 60_000 && lifetime <= 25 * 60_000);
  const code = /^http:\/\/localhost:3000\/join\?code=([A-Za-z0-9_-]{24})$/.exec(shown.payload.joinUrl)?.[1];
  assert.ok(code);
  // One batch: revoke the team's unused codes, then store only the new code's hash.
  assert.equal(batches.length, 1);
  assert.match(batches[0][0].sql, /UPDATE participant_join_codes SET revoked_at/);
  assert.equal(batches[0][1].params.includes(code), false);
  assert.equal(batches[0][1].params[0], require("node:crypto").createHash("sha256").update(code).digest("hex"));

  // A resend returns the saved result without a new code or a second QR on the AR.
  await state.webSocketMessage(staff, JSON.stringify(input));
  assert.deepEqual(staff.sent[1].payload, result.payload);
  assert.equal(batches.length, 1);
  assert.equal(ar.sent.length, 1);
  await state.webSocketMessage(staff, JSON.stringify({ ...input, payload: { teamId: "B" } }));
  assert.equal(staff.sent[2].payload.code, "CONFLICT");
  assert.equal(values.size, 1);
});

test("Staff QR request is rejected without the team's AR, for an unregistered team, and from other roles", async () => {
  const noAr = setupJoinQr({ arTeamId: "B" });
  await noAr.state.webSocketMessage(noAr.staff, JSON.stringify(noAr.request("A")));
  assert.equal(noAr.staff.sent[0].payload.code, "INVALID_STATE");
  assert.equal(noAr.batches.length, 0);
  assert.equal(noAr.ar.sent.length, 0);

  const unregistered = setupJoinQr({ teamRegistered: false });
  await unregistered.state.webSocketMessage(unregistered.staff, JSON.stringify(unregistered.request("A")));
  assert.equal(unregistered.staff.sent[0].payload.code, "TEAM_NOT_FOUND");
  assert.equal(unregistered.ar.sent.length, 0);
  assert.equal(unregistered.values.size, 0);

  const fromAr = setupJoinQr();
  await fromAr.state.webSocketMessage(fromAr.ar, JSON.stringify(fromAr.request("A")));
  assert.equal(fromAr.ar.sent[0].payload.code, "FORBIDDEN");
  assert.equal(fromAr.batches.length, 0);
});

test("the Participant time limit is fixed once at the interference start and survives a restart", async () => {
  const { state, socket, values } = setup(participant);
  await state.prepareIntegrationSession("session-01", randomUUID());
  const start = (requestId) => state.applyGameAction({
    kind: "startInterference", requestId, sessionId: "session-01",
    actor: { kind: "operator", principalId: "test-operator", sessionId: "session-01", teamId: null },
  });
  await start(randomUUID());
  const endsAt = values.get("game_session_state").interferenceEndsAt;
  assert.equal(Date.parse(endsAt) - Date.parse(values.get("game_session_state").updatedAt), 20 * 60 * 1000);
  await start(randomUUID()); // already INTERFERENCE: accepted without an event, the deadline does not move
  assert.equal(values.get("game_session_state").interferenceEndsAt, endsAt);

  await state.webSocketMessage(socket, JSON.stringify(message("STATE_SYNC_REQUESTED", { sessionId: "session-01", teamId: "A", payload: {} })));
  const sync = socket.sent.at(-1);
  assert.equal(sync.type, "STATE_SYNC");
  assert.equal(sync.payload.interferenceEndsAt, endsAt);
  assert.deepEqual([sync.payload.observation, sync.payload.coordinatesSubmission], [null, null]);
});

test("Participant STATE_SYNC restores the team's last answers and the saved stop wave / clear times", async () => {
  const { state, socket, values } = setup(participant);
  await state.prepareIntegrationSession("session-01", randomUUID());
  values.set("game_session_state", {
    ...values.get("game_session_state"), phase: "FINAL_TRANSMISSION",
    stopWaveEffectStartedAt: "2026-10-27T10:00:03.000Z", stopWaveEffectEndsAt: "2026-10-27T10:00:18.000Z",
    gameClearedAt: "2026-10-27T10:00:18.000Z",
  });
  values.set("participant_progress:A", {
    observation: { yaw: 210, correct: true },
    coordinatesSubmission: { coordinates: { ra: 200, dec: -25 }, raCorrect: true, decCorrect: false },
  });
  await state.webSocketMessage(socket, JSON.stringify(message("STATE_SYNC_REQUESTED", { sessionId: "session-01", teamId: "A", payload: {} })));
  const { payload } = socket.sent.at(-1);
  assert.equal(payload.stopWaveEffectStarted, true);
  assert.equal(payload.stopWaveEffectStartedAt, "2026-10-27T10:00:03.000Z");
  assert.equal(payload.gameClearedAt, "2026-10-27T10:00:18.000Z");
  assert.deepEqual(payload.observation, { yaw: 210, correct: true });
  assert.deepEqual(payload.coordinatesSubmission, { coordinates: { ra: 200, dec: -25 }, raCorrect: true, decCorrect: false });
});

test("Participant STATE_SYNC takes the after-story deadline from D1 game_sessions once, and falls back when it cannot be read", async () => {
  const { state, socket, values } = setup(participant);
  let reads = 0;
  state.env.game_server_db = { prepare: () => ({ bind: () => ({ first: async () => {
    reads += 1;
    return { after_story_available_until: "2027-01-01T00:00:00+09:00" };
  } }) }) };
  const sync = async () => {
    await state.webSocketMessage(socket, JSON.stringify(message("STATE_SYNC_REQUESTED", { sessionId: "session-01", teamId: "A", payload: {} })));
    return socket.sent.at(-1).payload.afterStoryAvailableUntil;
  };
  assert.equal(await sync(), "2026-12-31T15:00:00.000Z");
  assert.equal(await sync(), "2026-12-31T15:00:00.000Z");
  assert.equal(reads, 1, "read once, then kept in DO Storage");
  assert.equal(values.get("after_story_available_until"), "2026-12-31T15:00:00.000Z");

  const broken = setup(participant);
  broken.state.env.game_server_db = { prepare: () => { throw new Error("D1 down"); } };
  await broken.state.webSocketMessage(broken.socket, JSON.stringify(message("STATE_SYNC_REQUESTED", { sessionId: "session-01", teamId: "A", payload: {} })));
  assert.equal(broken.socket.sent.at(-1).payload.afterStoryAvailableUntil, "2026-12-31T15:00:00.000Z");
  assert.equal(broken.values.has("after_story_available_until"), false);
});
