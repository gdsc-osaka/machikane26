const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const { randomUUID } = require("node:crypto");
const { isMessage } = require("../src/protocol/transport.ts");
const { fakeD1, migratedDatabase } = require("./support/fake-d1.cjs");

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
        let nextAlarm = alarm;
        const transaction = {
          getAlarm: async () => nextAlarm,
          setAlarm: async (value) => { nextAlarm = value; },
          deleteAlarm: async () => { nextAlarm = null; },
          get: async (key) => working.has(key) ? structuredClone(working.get(key)) : undefined,
          put: async (key, value) => working.set(key, structuredClone(value)),
        };
        const result = await callback(transaction);
        values.clear();
        for (const [key, value] of working) values.set(key, value);
        alarm = nextAlarm;
        return result;
      },
    },
  };
  return { state: new GameState(ctx, { AR_DEVICE_TOKEN: "ar-token", HARDWARE_DEVICE_TOKEN: "hw-token" }), socket, sockets, values, ctx, alarm: () => alarm };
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

test("Staff final transmission is persisted before delivery, scoped to its session, and restored on reconnect", async () => {
  const { state, socket, sockets, values, ctx } = setup(staff);
  await state.prepareIntegrationSession("session-01", randomUUID());
  await state.applyGameAction({
    kind: "startInterference", requestId: randomUUID(), sessionId: "session-01",
    actor: { kind: "staff", principalId: "staff-01", sessionId: "session-01", teamId: null },
  });
  socket.sent.length = 0;
  const webSockets = ["A", "B", "C", "D"].map((teamId) => makeSocket({ ...participant, teamId }));
  const arSockets = ["A", "B", "C", "D"].map((teamId) => makeSocket({ ...arIdentity,
    clientId: `ar-${teamId}`, assignment: { sessionId: "session-01", teamId } }));
  const peerStaff = makeSocket({ ...staff, staffSessionId: "staff-02" });
  const excluded = [
    makeSocket(hardware), makeSocket(), makeSocket({ ...arIdentity, assignment: null }),
    makeSocket({ ...participant, sessionId: "other" }, undefined, "other"),
    makeSocket(staff, undefined, "other"),
    makeSocket({ ...arIdentity, assignment: { sessionId: "other", teamId: "A" } }, undefined, "other"),
  ];
  const recipients = [socket, ...webSockets, ...arSockets, peerStaff];
  sockets.push(...webSockets, ...arSockets, peerStaff, ...excluded);
  const request = message("FINAL_TRANSMISSION_REQUESTED", { sessionId: "session-01", teamId: null, payload: {} });
  for (const recipient of recipients) {
    const send = recipient.send.bind(recipient);
    recipient.send = (raw) => {
      assert.equal(values.get("game_session_state").phase, "FINAL_TRANSMISSION");
      assert.equal(values.has(`processed_request:${request.requestId}`), true);
      send(raw);
    };
  }
  const teams = ["A", "B", "C", "D"].map((teamId) => structuredClone(values.get(`team_state:${teamId}`)));
  await state.webSocketMessage(socket, JSON.stringify(request));
  assert.equal(values.get("game_session_state").stateVersion, 3);
  assert.deepEqual(["A", "B", "C", "D"].map((teamId) => values.get(`team_state:${teamId}`)), teams);
  for (const recipient of recipients) {
    assert.equal(recipient.sent.filter(({ type }) => type === "FINAL_TRANSMISSION_STARTED").length, 1);
  }
  for (const recipient of excluded) assert.deepEqual(recipient.sent, []);
  assert.deepEqual(socket.sent.at(-1).payload, { ok: true, phase: "FINAL_TRANSMISSION" });
  assert.equal(socket.sent.at(-1).requestId, request.requestId);
  assert.equal(webSockets.every((recipient) => recipient.sent.length === 1), true);
  await state.webSocketMessage(socket, JSON.stringify(request));
  await state.webSocketMessage(socket, JSON.stringify({ ...request, requestId: randomUUID() }));
  assert.equal(socket.sent.filter(({ type }) => type === "FINAL_TRANSMISSION_STARTED").length, 1);
  assert.equal(values.get("game_session_state").stateVersion, 3);

  // A new DO object and a newly connected AR/Web must restore from Storage, without replaying the event.
  const restored = new GameState(ctx, {});
  for (const identity of [participant, staff, arIdentity]) {
    const reconnect = makeSocket(identity);
    sockets.push(reconnect);
    await restored.webSocketMessage(reconnect, JSON.stringify(message("STATE_SYNC_REQUESTED", {
      sessionId: "session-01", teamId: identity.role === "STAFF_WEB" ? null : "A", payload: {},
    })));
    assert.equal(reconnect.sent.length, 1);
    assert.equal(reconnect.sent[0].type, "STATE_SYNC");
    assert.equal(reconnect.sent[0].stateVersion, 3);
    assert.equal(reconnect.sent[0].payload.phase, "FINAL_TRANSMISSION");
    assert.equal(reconnect.sent[0].payload.stopWaveEffectStarted, false);
    assert.equal(reconnect.sent[0].payload.gameClearedAt, null);
  }
});

test("final transmission rejects non-Staff, unauthenticated and wrong-session requests without advancing state", async () => {
  for (const identity of [null, participant, arIdentity, hardware, staff]) {
    const { state, socket, values } = setup(identity);
    const request = message("FINAL_TRANSMISSION_REQUESTED", {
      sessionId: identity === staff ? "other" : "session-01", teamId: null, payload: {},
    });
    await state.webSocketMessage(socket, JSON.stringify(request));
    assert.equal(socket.sent[0].type, "ERROR");
    assert.equal(socket.sent[0].payload.code, identity === null ? "UNAUTHENTICATED" : "FORBIDDEN");
    assert.equal(socket.sent[0].requestId, request.requestId);
    assert.equal(values.size, 0);
  }
});

test("stop-wave transport shares one schedule, combines HELLO deadlines, restores AR state and clears only Web", async (t) => {
  const clock = Date.parse("2026-10-29T00:00:00.000Z");
  t.mock.timers.enable({ apis: ["Date"], now: clock });
  const { state, socket, sockets, values, ctx, alarm } = setup(staff);
  const current = await state.initialize("session-01");
  values.set("game_session_state", { ...current, status: "ACTIVE", phase: "FINAL_TRANSMISSION", stateVersion: 4 });
  for (const teamId of ["A", "B", "C", "D"]) await state.initializeTeam(teamId);
  values.get("team_state:A").ready = true;
  const web = makeSocket(participant);
  const ar = makeSocket(arIdentity);
  const hard = makeSocket(hardware);
  const pending = makeSocket(null, clock + 10_000);
  const other = makeSocket({ ...participant, sessionId: "other" }, undefined, "other");
  sockets.push(web, ar, hard, pending, other);
  const request = message("STOP_WAVE_EFFECT_REQUESTED", { sessionId: "session-01", teamId: null, payload: {} });
  await state.webSocketMessage(socket, JSON.stringify(request));
  const response = socket.sent.find(({ type }) => type === "STOP_WAVE_EFFECT_REQUESTED_RESULT");
  const startedAt = new Date(clock + 2_000).toISOString();
  const endsAt = new Date(clock + 17_000).toISOString();
  assert.deepEqual(response.payload, { ok: true, started: true, startedAt, endsAt });
  for (const recipient of [socket, web, ar, hard]) {
    const event = recipient.sent.find(({ type }) => type === "STOP_WAVE_EFFECT_STARTED");
    assert.deepEqual(event.payload, { started: true, startedAt, endsAt });
    assert.equal(event.stateVersion, 5);
  }
  assert.deepEqual(pending.sent, []);
  assert.deepEqual(other.sent, []);
  assert.equal(alarm(), clock + 10_000);
  await state.webSocketMessage(socket, JSON.stringify(request));
  await state.webSocketMessage(socket, JSON.stringify({ ...request, requestId: randomUUID() }));
  assert.equal(ar.sent.filter(({ type }) => type === "STOP_WAVE_EFFECT_STARTED").length, 1);

  // Reconstruct the DO before start and during playback; the absolute schedule is unchanged.
  const restored = new GameState(ctx, {});
  const reconnected = makeSocket(arIdentity);
  sockets.push(reconnected);
  const syncRequest = () => JSON.stringify(message("STATE_SYNC_REQUESTED", { sessionId: "session-01", teamId: "A", payload: {} }));
  for (const elapsed of [1_000, 7_000]) {
    t.mock.timers.setTime(clock + elapsed);
    await restored.webSocketMessage(reconnected, syncRequest());
    const sync = reconnected.sent.at(-1);
    assert.equal(sync.type, "STATE_SYNC");
    assert.equal(sync.payload.phase, "FINAL_TRANSMISSION");
    assert.equal(sync.payload.stopWaveEffectStarted, true);
    assert.equal(sync.payload.stopWaveEffectStartedAt, startedAt);
    assert.equal(sync.payload.stopWaveEffectEndsAt, endsAt);
    assert.equal(sync.payload.gameClearedAt, null);
  }
  t.mock.timers.setTime(clock + 10_000);
  await restored.alarm();
  assert.equal(pending.closed[0].code, 1008);
  assert.equal(alarm(), clock + 17_000);
  assert.equal(values.get("game_session_state").gameClearedAt, undefined);
  t.mock.timers.setTime(clock + 17_000);
  await restored.alarm();
  assert.equal(values.get("game_session_state").phase, "FINISHED");
  assert.equal(values.get("game_session_state").status, "ACTIVE");
  assert.equal(values.get("game_session_state").gameClearedAt, endsAt);
  assert.equal(values.get("team_state:A").result, "CLEARED");
  assert.equal(values.get("team_state:B").result, "CLEARED");
  for (const recipient of [socket, web]) {
    assert.deepEqual(recipient.sent.filter(({ type }) => type === "GAME_CLEARED").map(({ payload }) => payload), [{ clearedAt: endsAt }]);
  }
  for (const recipient of [ar, reconnected, hard, other]) {
    assert.equal(recipient.sent.some(({ type }) => type === "GAME_CLEARED"), false);
  }
  assert.equal(alarm(), null);
  await restored.alarm();
  assert.equal(web.sent.filter(({ type }) => type === "GAME_CLEARED").length, 1);
  await restored.webSocketMessage(reconnected, syncRequest());
  assert.equal(reconnected.sent.at(-1).payload.phase, "FINISHED");
  assert.equal(reconnected.sent.at(-1).payload.gameClearedAt, endsAt);
  assert.equal(reconnected.sent.filter(({ type }) => type === "STOP_WAVE_EFFECT_STARTED").length, 0);
});

test("a new DO recovers an overdue effect from STATE_SYNC without replaying its start", async (t) => {
  const clock = Date.parse("2026-10-29T00:00:00.000Z");
  t.mock.timers.enable({ apis: ["Date"], now: clock });
  const { state, socket, values, ctx, alarm } = setup(staff);
  const initial = await state.initialize("session-01");
  values.set("game_session_state", { ...initial, status: "ACTIVE", phase: "FINAL_TRANSMISSION", stateVersion: 5,
    stopWaveEffectStartedAt: new Date(clock - 20_000).toISOString(),
    stopWaveEffectEndsAt: new Date(clock - 5_000).toISOString() });
  const restored = new GameState(ctx, {});
  await restored.webSocketMessage(socket, JSON.stringify(message("STATE_SYNC_REQUESTED", {
    sessionId: "session-01", teamId: null, payload: {},
  })));
  assert.deepEqual(socket.sent.map(({ type }) => type), ["GAME_CLEARED", "STATE_SYNC"]);
  assert.equal(socket.sent.at(-1).payload.phase, "FINISHED");
  assert.equal(socket.sent.at(-1).payload.sessionStatus, "ACTIVE");
  assert.equal(values.get("team_state:C").result, "CLEARED");
  assert.equal(values.get("team_state:A").result, "CLEARED");
  assert.equal(alarm(), null);
  await restored.alarm();
  assert.equal(socket.sent.filter(({ type }) => type === "GAME_CLEARED").length, 1);
});

test("an Alarm storage failure is retried without a partial clear or duplicate event", async (t) => {
  const clock = Date.parse("2026-10-29T00:00:00.000Z");
  t.mock.timers.enable({ apis: ["Date"], now: clock });
  const { state, socket, values, ctx, alarm } = setup(staff);
  const initial = await state.initialize("session-01");
  values.set("game_session_state", { ...initial, status: "ACTIVE", phase: "FINAL_TRANSMISSION", stateVersion: 4 });
  await state.webSocketMessage(socket, JSON.stringify(message("STOP_WAVE_EFFECT_REQUESTED", {
    sessionId: "session-01", teamId: null, payload: {},
  })));
  t.mock.timers.setTime(clock + 17_000);
  const transaction = ctx.storage.transaction;
  ctx.storage.transaction = (callback) => transaction((tx) => callback({ ...tx,
    put: async (key, value) => { if (key === "team_state:B") throw new Error("unavailable"); return tx.put(key, value); },
  }));
  await assert.rejects(state.alarm(), /unavailable/);
  assert.equal(values.get("game_session_state").gameClearedAt, undefined);
  assert.equal(values.get("game_session_state").stateVersion, 5);
  assert.equal(socket.sent.some(({ type }) => type === "GAME_CLEARED"), false);
  assert.equal(alarm(), clock + 17_000);
  ctx.storage.transaction = transaction;
  await state.alarm();
  await state.alarm();
  assert.equal(values.get("game_session_state").stateVersion, 6);
  assert.equal(socket.sent.filter(({ type }) => type === "GAME_CLEARED").length, 1);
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

test("a participant answer recovers an overdue stop wave before accepting further progress", async (t) => {
  const clock = Date.parse("2026-10-29T00:00:00.000Z");
  t.mock.timers.enable({ apis: ["Date"], now: clock });
  const { state, socket, values, ctx } = setup(participant);
  await state.prepareIntegrationSession("session-01", randomUUID());
  const endsAt = new Date(clock - 5_000).toISOString();
  values.set("game_session_state", {
    ...values.get("game_session_state"), phase: "FINAL_TRANSMISSION",
    stopWaveEffectStartedAt: new Date(clock - 20_000).toISOString(), stopWaveEffectEndsAt: endsAt,
  });
  values.set("team_state:A", { ...values.get("team_state:A"), coordinatesRevealed: true });
  const db = migratedDatabase();
  try {
    db.prepare("INSERT INTO game_sessions VALUES ('session-01', NULL, NULL, '2099-01-01T00:00:00.000Z', 'now', 'now')").run();
    db.prepare("INSERT INTO session_teams VALUES ('session-01', 'A', 'now')").run();
    const restored = new GameState(ctx, { game_server_db: fakeD1(db) });
    const request = message("COORDINATES_SUBMITTED", {
      sessionId: "session-01", teamId: "A", payload: { coordinates: { ra: 200, dec: -25 } },
    });
    await restored.webSocketMessage(socket, JSON.stringify(request));
    assert.equal(values.get("game_session_state").phase, "FINISHED");
    assert.equal(values.get("game_session_state").gameClearedAt, endsAt);
    assert.equal(values.get("team_state:A").ready, false);
    assert.equal(values.get("team_state:A").result, "CLEARED");
    assert.deepEqual(socket.sent.map(({ type }) => type), ["GAME_CLEARED", "ERROR"]);
    assert.equal(socket.sent.at(-1).requestId, request.requestId);
    assert.equal(socket.sent.at(-1).payload.code, "INVALID_STATE");
  } finally { db.close(); }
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
