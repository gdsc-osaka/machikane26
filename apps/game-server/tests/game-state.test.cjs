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

function setup(identity = null, deadline = Date.now() + 10_000, extraEnv = {}) {
  const values = new Map();
  const hardwareRelays = [];
  let activeHardwareSessionId = null;
  let hardwareRouteVersion = 0;
  let alarm = null;
  const socket = makeSocket(identity, deadline);
  const sockets = [socket];
  if (extraEnv.AUTO_START_PAIR) {
    const participantSocket = makeSocket(participant);
    const arSocket = makeSocket(arIdentity);
    arSocket.attachment.device = { credentialHash: "a".repeat(64), assignmentVersion: 1, switchId: "switch-01", connectionId: "connection-01" };
    sockets.push(participantSocket, arSocket);
  }
  const ctx = {
    getWebSockets: () => sockets,
    blockConcurrencyWhile: async (callback) => callback(),
    storage: {
      get: async (key) => values.get(key), put: async (key, value) => {
        if (typeof key === "object") for (const [name, item] of Object.entries(key)) values.set(name, item);
        else values.set(key, value);
      },
      delete: async (key) => values.delete(key),
      list: async ({ prefix }) => new Map([...values.entries()].filter(([key]) => key.startsWith(prefix))),
      getAlarm: async () => alarm, setAlarm: async (deadline) => { alarm = deadline; }, deleteAlarm: async () => { alarm = null; },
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
  const database = extraEnv.game_server_db;
  const env = { AR_DEVICE_TOKEN: "ar-token", HARDWARE_DEVICE_TOKEN: "hw-token", ...extraEnv,
    HARDWARE_HUB: extraEnv.HARDWARE_HUB ?? { getByName: () => ({
      readRouteState: async () => ({ activeSessionId: activeHardwareSessionId, stateVersion: hardwareRouteVersion }),
      setActiveSourceSession: async (request) => {
        if (request.expectedSessionId !== activeHardwareSessionId) {
          return { status: "conflict", activeSessionId: activeHardwareSessionId, stateVersion: hardwareRouteVersion };
        }
        if (request.targetSessionId !== activeHardwareSessionId) {
          activeHardwareSessionId = request.targetSessionId;
          hardwareRouteVersion += 1;
        }
        return { status: "accepted", activeSessionId: activeHardwareSessionId, stateVersion: hardwareRouteVersion };
      },
      relayHardwareEvent: async (request) => {
        hardwareRelays.push(request);
        return { status: "accepted", stateVersion: hardwareRelays.length };
      },
    }) },
    game_server_db: {
      batch(statements) { return database ? database.batch(statements) : Promise.resolve([]); },
      prepare(sql) {
        if (sql.includes("FROM staff_sessions WHERE staff_session_id = ?")) return {
          bind: () => ({ first: async () => ({ expires_at: "2099-01-01T00:00:00Z", revoked_at: null }) }),
        };
        if (!database && sql.includes("FROM participant_accesses WHERE participant_access_id = ?")) return {
          bind: () => ({ first: async () => ({ session_id: "session-01", team_id: "A", expires_at: "2099-01-01T00:00:00Z", revoked_at: null }) }),
        };
        if (!database && extraEnv.AUTO_START_PAIR && sql.includes("FROM managed_devices WHERE client_id = ?")) return {
          bind: () => ({ first: async () => ({ client_id: "ar-01", team_slot: "A", assigned_session_id: "session-01", assigned_team_id: "A", assignment_version: 1, assignment_switch_id: "switch-01", revoked_at: null, credential_hash: "a".repeat(64) }) }),
        };
        if (!database && sql.includes("FROM managed_devices")) return {
          bind: () => ({ first: async () => null }),
        };
        if (database) return database.prepare(sql);
        throw new Error(`unexpected SQL: ${sql}`);
      },
    },
  };
  return { state: new GameState(ctx, env), socket, sockets, values, ctx, hardwareRelays, alarm: () => alarm };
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

function startEnvironment(ready = true) {
  let source = null;
  let calls = 0;
  let currentSwitch = ready ? {
    current: true, replacedAt: null, targetSessionId: "session-01", completedAt: "2026-10-30T00:00:00.000Z",
    switchId: "switch-01", devices: [{ clientId: "ar-01", teamId: "A", assigned: true, assignmentVersion: 1 }],
  } : null;
  let afterUpdate = null;
  return {
    env: {
      AUTO_START_PAIR: ready,
      DEVICE_MANAGER: { getByName: () => ({ getSwitch: async () => currentSwitch }) },
      HARDWARE_HUB: { getByName: () => ({
        readRouteState: async () => ({ activeSessionId: source, stateVersion: calls }),
        setActiveSourceSession: async ({ expectedSessionId, targetSessionId }) => {
          calls++;
          if (source !== expectedSessionId) return { status: "conflict", activeSessionId: source, stateVersion: calls };
          source = targetSessionId;
          if (afterUpdate) { const callback = afterUpdate; afterUpdate = null; await callback(); }
          return { status: "accepted", activeSessionId: source, stateVersion: calls };
        },
        relayHardwareEvent: async () => ({ status: "accepted", stateVersion: 1 }),
      }) },
    },
    source: () => source, calls: () => calls,
    afterNextUpdate(callback) { afterUpdate = callback; },
    switchAway() { currentSwitch = null; },
    setSwitch(value) { currentSwitch = value; },
  };
}

const startAction = (requestId = randomUUID()) => ({
  kind: "startGame", requestId, sessionId: "session-01",
  actor: { kind: "staff", principalId: "staff-01", sessionId: "session-01", teamId: null },
});

test("game start requires an eligible live pair and sends ACTIVE state to Staff and Participant", async () => {
  const ready = startEnvironment();
  const { state, socket, sockets, values } = setup(staff, undefined, ready.env);
  await state.prepareSession("session-01");
  const participantSocket = makeSocket(participant);
  sockets.push(participantSocket);
  const request = message("GAME_START_REQUESTED", { sessionId: "session-01", teamId: null, payload: {} });
  await state.webSocketMessage(socket, JSON.stringify(request));
  assert.equal(socket.sent[0].type, "GAME_START_REQUESTED_RESULT");
  assert.equal(socket.sent[0].payload.ok, true);
  assert.equal(values.get("game_session_state").status, "ACTIVE");
  assert.equal(participantSocket.sent.at(-1).type, "STATE_SYNC");
  assert.equal(participantSocket.sent.at(-1).payload.sessionStatus, "ACTIVE");
  assert.equal(ready.source(), "session-01");

  await state.webSocketMessage(socket, JSON.stringify(request));
  assert.equal(ready.calls(), 1);
  const unready = startEnvironment(false);
  const waiting = setup(staff, undefined, unready.env);
  await waiting.state.prepareSession("session-01");
  await waiting.state.webSocketMessage(waiting.socket, JSON.stringify(message("GAME_START_REQUESTED", {
    sessionId: "session-01", teamId: null, payload: {},
  })));
  assert.equal(waiting.socket.sent.at(-1).payload.code, "INVALID_STATE");
  assert.equal(waiting.values.get("game_session_state").status, "WAITING");
  assert.equal(unready.calls(), 0);
});

test("a completed zero-device switch cannot start without a connected team", async () => {
  const ready = startEnvironment();
  const { state, values, sockets } = setup(staff, undefined, { ...ready.env, AUTO_START_PAIR: false,
    DEVICE_MANAGER: { getByName: () => ({ getSwitch: async () => ({
      current: true, replacedAt: null, targetSessionId: "session-01", completedAt: new Date().toISOString(),
      devices: [], deviceCount: 0, readyCount: 0,
    }) }) },
  });
  await state.prepareSession("session-01");
  assert.equal(sockets.some((socket) => socket.attachment.identity?.role === "AR"), false);
  const result = await state.applyGameAction(startAction());
  assert.equal(result.response.ok, false);
  assert.equal(values.get("game_session_state").status, "WAITING");
  assert.equal(ready.source(), null);
});

test("one live team starts an incompletely ready four-device switch; retries remain idempotent", async () => {
  const ready = startEnvironment();
  ready.setSwitch({ current: true, replacedAt: null, targetSessionId: "session-01", completedAt: null, switchId: "switch-01",
    devices: ["A", "B", "C", "D"].map((teamId) => ({ clientId: `ar-${teamId === "A" ? "01" : teamId}`, teamId, assigned: true, assignmentVersion: 1 })) });
  const { state, values, sockets } = setup(staff, undefined, ready.env);
  await state.prepareSession("session-01");
  const action = startAction();
  assert.equal((await state.applyGameAction(action)).response.ok, true);
  assert.equal(values.get("game_session_state").status, "ACTIVE");
  assert.equal(sockets.find((s) => s.attachment.identity?.role === "PARTICIPANT_WEB").sent.at(-1).payload.sessionStatus, "ACTIVE");
  sockets.forEach((s) => { if (s.attachment.identity?.role !== "STAFF_WEB") s.readyState = 3; });
  assert.equal((await state.applyGameAction(action)).response.ok, true, "a completed request replays even after disconnection");
  assert.equal(ready.calls(), 1);
});

test("game start rejects disconnected, mismatched, expired or revoked participants and stale AR assignments", async () => {
  for (const scenario of ["participant closed", "ar closed", "different team", "wrong session", "expired participant", "revoked participant", "stale switch", "stale assignment", "unassigned target"]) {
    const ready = startEnvironment();
    const { state, values, sockets } = setup(staff, undefined, ready.env);
    const participantSocket = sockets.find((s) => s.attachment.identity?.role === "PARTICIPANT_WEB");
    const arSocket = sockets.find((s) => s.attachment.identity?.role === "AR");
    if (scenario === "participant closed") participantSocket.readyState = 3;
    if (scenario === "ar closed") arSocket.readyState = 3;
    if (scenario === "different team") participantSocket.attachment.identity = { ...participant, teamId: "B" };
    if (scenario === "wrong session") participantSocket.attachment.identity = { ...participant, sessionId: "session-02" };
    if (scenario === "expired participant") participantSocket.attachment.identity = { ...participant, expiresAt: "2000-01-01T00:00:00Z" };
    if (scenario === "revoked participant") {
      const original = state.env.game_server_db.prepare;
      state.env.game_server_db.prepare = (sql) => sql.includes("FROM participant_accesses WHERE participant_access_id = ?")
        ? { bind: () => ({ first: async () => ({ session_id: "session-01", team_id: "A", expires_at: "2099-01-01T00:00:00Z", revoked_at: "2026-10-30T00:00:00Z" }) }) }
        : original(sql);
    }
    if (scenario === "stale switch") arSocket.attachment.device.switchId = "old-switch";
    if (scenario === "stale assignment") arSocket.attachment.device.assignmentVersion = 2;
    if (scenario === "unassigned target") ready.setSwitch({ current: true, replacedAt: null, targetSessionId: "session-01", completedAt: null, switchId: "switch-01",
      devices: [{ clientId: "ar-01", teamId: "A", assigned: true, assignmentVersion: 1 }, { clientId: "ar-02", teamId: "B", assigned: false, assignmentVersion: 1 }] });
    await state.prepareSession("session-01");
    const result = await state.applyGameAction(startAction());
    assert.equal(result.response.ok, false, scenario);
    assert.equal(values.get("game_session_state").status, "WAITING", scenario);
    assert.equal(ready.calls(), 0, scenario);
  }
});

test("a current unregistered test-token AR can form a team on a zero-device switch", async () => {
  const ready = startEnvironment();
  const { state, values, sockets } = setup(staff, undefined, { ...ready.env, AUTO_START_PAIR: false,
    DEVICE_MANAGER: { getByName: () => ({ getSwitch: async () => ({ current: true, replacedAt: null,
      switchId: "switch-empty", targetSessionId: "session-01", devices: [], completedAt: new Date().toISOString() }) }) },
  });
  sockets.push(makeSocket(participant), makeSocket(arIdentity));
  await state.prepareSession("session-01");
  assert.equal((await state.applyGameAction(startAction())).response.ok, true);
  assert.equal(values.get("game_session_state").status, "ACTIVE");
});

test("a team disconnecting while Hardware routing is updated cancels the pending start", async () => {
  const ready = startEnvironment();
  const { state, values, sockets } = setup(staff, undefined, ready.env);
  await state.prepareSession("session-01");
  ready.afterNextUpdate(() => { sockets.find((s) => s.attachment.identity?.role === "PARTICIPANT_WEB").readyState = 3; });
  const result = await state.applyGameAction(startAction());
  assert.equal(result.response.code, "INVALID_STATE");
  assert.equal(values.get("game_session_state").status, "WAITING");
  assert.equal(ready.source(), null);
  assert.equal(values.has("start_game_intent"), false);
});

test("a conflicting game-start request ID cannot switch the Hardware source", async () => {
  const ready = startEnvironment();
  const { state, values } = setup(staff, undefined, ready.env);
  await state.prepareSession("session-01");
  const action = startAction();
  values.set(`processed_request:${action.requestId}`, {
    requestId: action.requestId, requestType: "other", fingerprint: "other", stateVersion: 0,
    processedAt: "2026-10-30T00:00:00.000Z", response: { ok: true, stateVersion: 0 },
  });
  const result = await state.applyGameAction(action);
  assert.equal(result.response.code, "CONFLICT");
  assert.equal(ready.calls(), 0);
  assert.equal(ready.source(), null);
  assert.equal(values.get("game_session_state").status, "WAITING");
});

test("an uncertain Hub reply is recovered from a saved start intent after DO restart", async () => {
  const ready = startEnvironment();
  const { state, values, ctx } = setup(staff, undefined, ready.env);
  await state.prepareSession("session-01");
  const action = startAction();
  ready.afterNextUpdate(() => { throw new Error("reply lost"); });
  await assert.rejects(state.applyGameAction(action), /reply lost/);
  assert.equal(values.get("game_session_state").status, "WAITING");
  assert.equal(ready.source(), "session-01");
  assert.equal(values.get("start_game_intent").action.requestId, action.requestId);
  const restored = new GameState(ctx, state.env);
  await restored.alarm();
  assert.equal(values.get("game_session_state").status, "ACTIVE");
  assert.equal(values.has("start_game_intent"), false);
  assert.equal(ready.calls(), 1);
  assert.equal((await restored.applyGameAction(action)).replayed, true);
  assert.equal(ready.calls(), 1);
});

test("a crash after ACTIVE commit still republishes STATE_SYNC on recovery", async () => {
  const ready = startEnvironment();
  const { state, socket, values, ctx } = setup(staff, undefined, ready.env);
  await state.prepareSession("session-01");
  const action = startAction();
  state.publishAction = async () => { throw new Error("process stopped before sync"); };
  await assert.rejects(state.applyGameAction(action), /process stopped before sync/);
  assert.equal(values.get("game_session_state").status, "ACTIVE");
  assert.equal(values.has("start_game_intent"), true);
  await new GameState(ctx, state.env).alarm();
  assert.equal(socket.sent.at(-1).type, "STATE_SYNC");
  assert.equal(socket.sent.at(-1).payload.sessionStatus, "ACTIVE");
  assert.equal(values.has("start_game_intent"), false);
  assert.equal(ready.calls(), 1);
});

test("a different Staff principal cannot replay a pending start publication", async () => {
  const ready = startEnvironment();
  const { state, values, ctx } = setup(staff, undefined, ready.env);
  await state.prepareSession("session-01");
  const action = startAction();
  const publish = state.publishAction.bind(state);
  state.publishAction = async () => { throw new Error("publish interrupted"); };
  await assert.rejects(state.applyGameAction(action), /publish interrupted/);
  state.publishAction = publish;
  const collision = await state.applyGameAction({ ...action, actor: { ...action.actor, principalId: "staff-02" } });
  assert.equal(collision.response.code, "CONFLICT");
  assert.equal(values.has("start_game_intent"), true);
  await new GameState(ctx, state.env).alarm();
  assert.equal(values.has("start_game_intent"), false);
  assert.equal(ready.calls(), 1);
});

test("a QR request cannot reuse a pending start ID after an uncertain Hub failure", async () => {
  const ready = startEnvironment();
  const { state, socket, values } = setup(staff, undefined, ready.env);
  await state.prepareSession("session-01");
  const action = startAction();
  ready.afterNextUpdate(() => { throw new Error("Hub reply lost"); });
  await assert.rejects(state.applyGameAction(action), /Hub reply lost/);
  await state.webSocketMessage(socket, JSON.stringify(message("PARTICIPANT_JOIN_QR_REQUESTED", {
    requestId: action.requestId, sessionId: "session-01", teamId: null, payload: { teamId: "A" },
  })));
  assert.equal(socket.sent.at(-1).payload.code, "CONFLICT");
  assert.equal(values.has(`processed_request:${action.requestId}`), false);
  assert.equal(values.has("start_game_intent"), true);
});

test("another game action cannot claim a reserved start request ID during Hub I/O", async () => {
  const ready = startEnvironment();
  const { state, values } = setup(staff, undefined, ready.env);
  await state.prepareSession("session-01");
  let release;
  let entered;
  const enteredPromise = new Promise((resolve) => { entered = resolve; });
  ready.afterNextUpdate(() => { entered(); return new Promise((resolve) => { release = resolve; }); });
  const action = startAction();
  const starting = state.applyGameAction(action);
  await enteredPromise;
  const collision = await state.applyGameAction({ ...action, kind: "startInterference" });
  assert.equal(collision.response.code, "CONFLICT");
  release();
  assert.equal((await starting).response.ok, true);
  assert.equal(values.get("game_session_state").status, "ACTIVE");
  assert.equal(ready.source(), "session-01");
  assert.equal(values.get(`processed_request:${action.requestId}`).requestType, "startGame");
});

test("a DO commit failure after Hub update recovers without routing Hardware twice", async () => {
  const ready = startEnvironment();
  const { state, values, ctx } = setup(staff, undefined, ready.env);
  await state.prepareSession("session-01");
  const transaction = ctx.storage.transaction;
  let fail = true;
  ctx.storage.transaction = (callback) => transaction((tx) => callback({ ...tx, put: async (key, value) => {
    if (fail && key === "game_session_state") throw new Error("DO write failed");
    return tx.put(key, value);
  } }));
  const action = startAction();
  await assert.rejects(state.applyGameAction(action), /DO write failed/);
  assert.equal(values.get("game_session_state").status, "WAITING");
  assert.equal(values.has("start_game_intent"), true);
  fail = false;
  await new GameState(ctx, state.env).alarm();
  assert.equal(values.get("game_session_state").status, "ACTIVE");
  assert.equal(ready.calls(), 1);
  assert.equal(values.has("start_game_intent"), false);
});

test("a switch that changes during Hub routing cancels the pending game start", async () => {
  const ready = startEnvironment();
  const { state, values } = setup(staff, undefined, ready.env);
  await state.prepareSession("session-01");
  ready.afterNextUpdate(() => ready.switchAway());
  const result = await state.applyGameAction(startAction());
  assert.equal(result.response.code, "INVALID_STATE");
  assert.equal(values.get("game_session_state").status, "WAITING");
  assert.equal(ready.source(), null);
  assert.equal(values.has("start_game_intent"), false);
});

test("an already connected Staff socket closes before handling messages after revocation", async () => {
  const { state, socket } = setup(staff);
  state.env.game_server_db.prepare = () => ({ bind: () => ({ first: async () => ({ expires_at: "2099-01-01T00:00:00Z", revoked_at: "2026-10-30T00:00:00Z" }) }) });
  await state.webSocketMessage(socket, JSON.stringify(message("STATE_SYNC_REQUESTED", { sessionId: "session-01", teamId: null, payload: {} })));
  assert.equal(socket.closed.length, 1);
  assert.deepEqual(socket.sent, []);
});

test("a clock sample answers every authenticated role, and receivedAt is taken before revalidation", async () => {
  const timeSync = (changes = {}) => message("TIME_SYNC_REQUEST", { payload: {}, ...changes });
  for (const identity of [participant, staff, arIdentity, { ...arIdentity, assignment: null }]) {
    const { state, socket, values } = setup(identity);
    const request = timeSync();
    await state.webSocketMessage(socket, JSON.stringify(request));
    assert.equal(socket.sent.length, 1, identity.role);
    const [result] = socket.sent;
    assert.equal(result.type, "TIME_SYNC_RESULT");
    assert.equal(result.requestId, request.requestId);
    assert.equal(result.sessionId, null);
    assert.equal(result.teamId, null);
    assert.ok(Date.parse(result.payload.receivedAt) <= Date.parse(result.payload.sentAt));
    assert.equal(values.size, 0, "a clock sample creates no game state");
  }

  // A slow Staff revalidation is Server processing time, not network delay, so it must sit between the two.
  const { state, socket } = setup(staff);
  state.env.game_server_db.prepare = () => ({ bind: () => ({ first: async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
    return { expires_at: "2099-01-01T00:00:00Z", revoked_at: null };
  } }) });
  await state.webSocketMessage(socket, JSON.stringify(timeSync()));
  const { receivedAt, sentAt } = socket.sent[0].payload;
  assert.ok(Date.parse(sentAt) - Date.parse(receivedAt) >= 30, `${receivedAt} → ${sentAt}`);

  const unauthenticated = setup();
  await unauthenticated.state.webSocketMessage(unauthenticated.socket, JSON.stringify(timeSync()));
  assert.equal(unauthenticated.socket.sent[0].payload.code, "UNAUTHENTICATED");

  const scoped = setup(participant);
  await scoped.state.webSocketMessage(scoped.socket, JSON.stringify(timeSync({ sessionId: "session-01", teamId: "A" })));
  assert.equal(scoped.socket.sent[0].payload.code, "INVALID_MESSAGE", "a clock sample is not scoped to a session or team");
});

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

test("AR HELLO fails closed when the device registry cannot be read", async () => {
  const { state, socket } = setup(null, undefined, { game_server_db: {
    prepare() { throw new Error("D1 unavailable"); },
  } });
  await state.webSocketMessage(socket, JSON.stringify(message()));
  assert.equal(socket.sent.at(-1).payload.code, "UNAUTHENTICATED");
  assert.equal(socket.closed.length, 1);
  assert.equal(socket.attachment.identity, null);
});

test("authenticated Staff starts interference through the common action path exactly once", async () => {
  const { state, socket, values, hardwareRelays } = setup(staff);
  await state.prepareIntegrationSession("session-01", randomUUID());
  const start = () => ({
    protocolVersion: "0.1", type: "INTERFERENCE_START_REQUESTED", requestId: randomUUID(),
    sessionId: "session-01", teamId: null, timestamp: "2026-10-24T00:00:00.000Z", payload: {},
  });
  const first = start();
  await state.webSocketMessage(socket, JSON.stringify(first));
  assert.deepEqual(socket.sent.map(({ type }) => type), ["INTERFERENCE_START_REQUESTED_RESULT", "INTERFERENCE_STARTED"]);
  assert.equal(socket.sent[0].requestId, first.requestId);
  assert.equal(socket.sent[0].payload.ok, true);
  assert.equal(values.get("game_session_state").phase, "INTERFERENCE");
  assert.equal(values.get("game_session_state").stateVersion, 2);
  assert.equal(hardwareRelays.length, 1);
  assert.equal(hardwareRelays[0].sourceSessionId, "session-01");
  assert.equal(hardwareRelays[0].message.type, "INTERFERENCE_STARTED");

  const eventCount = socket.sent.filter(({ type }) => type === "INTERFERENCE_STARTED").length;
  await state.webSocketMessage(socket, JSON.stringify(start()));
  assert.equal(socket.sent.filter(({ type }) => type === "INTERFERENCE_STARTED").length, eventCount);
  assert.equal(socket.sent.at(-1).type, "INTERFERENCE_START_REQUESTED_RESULT");
  assert.equal(socket.sent.at(-1).stateVersion, 2);
  assert.equal(values.get("game_session_state").stateVersion, 2);
  assert.equal(hardwareRelays.length, 1, "replaying an action does not emit its Hardware effect again");
});

test("a temporary HardwareHub RPC failure leaves the committed Hardware event for alarm retry", async () => {
  let relayAttempts = 0;
  const hardwareHub = { getByName: () => ({ relayHardwareEvent: async () => {
    relayAttempts += 1;
    if (relayAttempts === 1) throw new Error("temporary RPC failure");
    return { status: "accepted", stateVersion: relayAttempts };
  } }) };
  const { state, values } = setup(staff, undefined, { HARDWARE_HUB: hardwareHub });
  await state.prepareIntegrationSession("session-01", randomUUID());
  await state.applyGameAction({
    kind: "startInterference", requestId: randomUUID(), sessionId: "session-01",
    actor: { kind: "operator", principalId: "test-operator", sessionId: "session-01", teamId: null },
  });

  const outboxKey = [...values.keys()].find((key) => key.startsWith("hardware_outbox:"));
  assert.ok(outboxKey);
  assert.equal(values.get("game_session_state").phase, "INTERFERENCE", "game state stays committed despite relay failure");
  assert.equal(relayAttempts, 1);

  values.set(outboxKey, { ...values.get(outboxKey), nextAttemptAt: Date.now() - 1 });
  await state.alarm();
  assert.equal(relayAttempts, 2);
  assert.equal([...values.keys()].some((key) => key.startsWith("hardware_outbox:")), false);
});

test("the last team's success sound and all-team dim event both relay at the same GameState version", async () => {
  const { state, hardwareRelays } = setup(participant);
  await state.prepareIntegrationSession("session-01", randomUUID());
  const operator = { kind: "operator", principalId: "test-operator", sessionId: "session-01", teamId: null };
  await state.applyGameAction({ kind: "startInterference", requestId: randomUUID(), sessionId: "session-01", actor: operator });
  for (const teamId of ["A", "B", "C", "D"]) {
    await state.applyGameAction({ kind: "forceClearInterference", requestId: randomUUID(), sessionId: "session-01", teamId, actor: operator });
  }

  const finalEffects = hardwareRelays.slice(-2);
  assert.deepEqual(finalEffects.map(({ message }) => message.type), ["INTERFERENCE_COMPLETED", "INTERFERENCE_ALL_TEAMS_COMPLETED"]);
  assert.equal(finalEffects[0].message.stateVersion, finalEffects[1].message.stateVersion);
  assert.notEqual(finalEffects[0].deliveryId, finalEffects[1].deliveryId);
});

test("interference start and the all-team dim carry one effectAt, kept across a Hardware relay retry", async (t) => {
  const now = Date.parse("2026-10-30T00:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const relays = [];
  let available = false;
  const { state, socket } = setup(staff, undefined, { HARDWARE_HUB: { getByName: () => ({
    relayHardwareEvent: async (request) => {
      if (!available) throw new Error("Hub temporarily unavailable");
      relays.push(request);
      return { status: "accepted", stateVersion: relays.length };
    },
  }) } });
  await state.prepareIntegrationSession("session-01", randomUUID());
  const operator = { kind: "operator", principalId: "test-operator", sessionId: "session-01", teamId: null };
  await state.applyGameAction({ kind: "startInterference", requestId: randomUUID(), sessionId: "session-01", actor: operator });
  const startAt = new Date(now + 500).toISOString();
  assert.equal(socket.sent.find(({ type }) => type === "INTERFERENCE_STARTED").payload.effectAt, startAt);

  available = true;
  t.mock.timers.setTime(now + 1500);
  await state.alarm();
  assert.equal(relays[0].message.type, "INTERFERENCE_STARTED");
  assert.equal(relays[0].message.payload.effectAt, startAt, "a retry relays the committed start time, not a later one");

  t.mock.timers.setTime(now + 60_000);
  for (const teamId of ["A", "B", "C", "D"]) {
    await state.applyGameAction({ kind: "forceClearInterference", requestId: randomUUID(), sessionId: "session-01", teamId, actor: operator });
  }
  const dim = relays.find(({ message }) => message.type === "INTERFERENCE_ALL_TEAMS_COMPLETED");
  assert.equal(dim.message.payload.effectAt, new Date(now + 60_500).toISOString());
});

test("the Hardware relay does not wait for socket revalidation, which checks every recipient once and at once", async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const lookups = [];
  const slowDatabase = {
    batch: async () => [],
    prepare(sql) {
      const statement = {
        bind: () => statement,
        first: async () => {
          if (sql.includes("FROM managed_devices")) { lookups.push(sql); await gate; }
          return null;
        },
        run: async () => ({}), all: async () => ({ results: [] }),
      };
      return statement;
    },
  };
  const relays = [];
  const { state, sockets } = setup(staff, undefined, { game_server_db: slowDatabase, HARDWARE_HUB: { getByName: () => ({
    relayHardwareEvent: async (request) => { relays.push(request); return { status: "accepted", stateVersion: relays.length }; },
  }) } });
  await state.prepareIntegrationSession("session-01", randomUUID());
  const ars = ["A", "B", "C", "D"].map((teamId) => makeSocket(
    { ...arIdentity, clientId: `ar-${teamId}`, assignment: { sessionId: "session-01", teamId } }, undefined, "session-01", null));
  sockets.push(...ars);
  const operator = { kind: "operator", principalId: "test-operator", sessionId: "session-01", teamId: null };
  const pending = state.applyGameAction({ kind: "startInterference", requestId: randomUUID(), sessionId: "session-01", actor: operator });
  for (let turn = 0; turn < 50 && (lookups.length < ars.length || relays.length === 0); turn++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(lookups.length, ars.length, "every AR is revalidated together, not after the one before it");
  assert.equal(relays.length, 1, "Hardware hears the effect while the AR checks are still waiting on D1");
  assert.equal(ars.some((ar) => ar.sent.length > 0), false);

  release();
  await pending;
  for (const ar of ars) assert.deepEqual(ar.sent.map(({ type }) => type), ["INTERFERENCE_STARTED"]);
  assert.equal(lookups.length, ars.length, "one check per socket per action");
});

test("stop-wave outbox retries beyond the one-shot TTL without moving its schedule or clear deadline", async (t) => {
  const now = Date.parse("2026-10-30T00:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const deliveries = [];
  let available = false;
  const { state, values, alarm } = setup(staff, undefined, { HARDWARE_HUB: { getByName: () => ({
    relayHardwareEvent: async (request) => {
      if (!available) throw new Error("Hub temporarily unavailable");
      deliveries.push(request);
      return { status: "accepted", stateVersion: 1 };
    },
  }) } });
  const initial = await state.initialize("session-01");
  values.set("game_session_state", { ...initial, status: "ACTIVE", phase: "FINAL_TRANSMISSION", stateVersion: 4 });
  const request = { kind: "startStopWaveEffect", requestId: randomUUID(), sessionId: "session-01",
    actor: { kind: "staff", principalId: "staff-01", sessionId: "session-01", teamId: null } };
  const reserved = await state.applyGameAction(request);
  assert.equal(alarm(), now + 1000);
  assert.equal([...values.keys()].some(k => k.startsWith("hardware_outbox:")), true);
  available = true;
  t.mock.timers.setTime(now + 12000);
  await state.alarm();
  assert.deepEqual(deliveries[0].message.payload, { started: true, ...reserved.response.stopWave });
  assert.equal([...values.keys()].some(k => k.startsWith("hardware_outbox:")), false);
  assert.equal(alarm(), now + 22000);
  await state.applyGameAction(request);
  assert.equal(deliveries.length, 1);
  t.mock.timers.setTime(now + 22000);
  await state.alarm();
  assert.equal(values.get("game_session_state").gameClearedAt, reserved.response.stopWave.endsAt);
});

test("Staff start persists its deadline before reporting success", async () => {
  const { state, socket, ctx } = setup(staff);
  await state.prepareIntegrationSession("session-01", randomUUID());
  const transaction = ctx.storage.transaction;
  let transactions = 0;
  ctx.storage.transaction = async (callback) => {
    if (++transactions === 2) throw new Error("simulated deadline storage failure");
    return transaction(callback);
  };
  const input = message("INTERFERENCE_START_REQUESTED", { sessionId: "session-01", teamId: null, payload: {} });
  await state.webSocketMessage(socket, JSON.stringify(input));
  assert.equal(socket.sent.some(({ type }) => type === "INTERFERENCE_START_REQUESTED_RESULT"), false);
  assert.equal(socket.sent.at(-1).payload.code, "INTERNAL_ERROR");
});

test("Staff can clear a team's interference on its behalf, once, and only during INTERFERENCE", async () => {
  const { state, socket, values } = setup(staff);
  await state.prepareIntegrationSession("session-01", randomUUID());
  const override = () => ({
    protocolVersion: "0.1", type: "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED", requestId: randomUUID(),
    sessionId: "session-01", teamId: null, timestamp: "2026-10-24T00:00:00.000Z", payload: { teamId: "A" },
  });

  // ANALYSIS のうちは受け付けない。中謎が始まっていないので「クリア扱い」する対象が無い
  const early = override();
  await state.webSocketMessage(socket, JSON.stringify(early));
  assert.equal(socket.sent.at(-1).type, "ERROR");
  assert.equal(socket.sent.at(-1).payload.code, "INVALID_STATE");
  // team state は session 準備時に作られているので、消えていないことではなく進んでいないことを見る
  assert.equal(values.get("team_state:A").interferenceCleared, false);

  await state.webSocketMessage(socket, JSON.stringify({
    protocolVersion: "0.1", type: "INTERFERENCE_START_REQUESTED", requestId: randomUUID(),
    sessionId: "session-01", teamId: null, timestamp: "2026-10-24T00:00:00.000Z", payload: {},
  }));

  const first = override();
  await state.webSocketMessage(socket, JSON.stringify(first));
  const result = socket.sent.find(({ requestId }) => requestId === first.requestId);
  assert.equal(result.type, "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED_RESULT");
  assert.equal(result.requestId, first.requestId);
  // 対象teamはEnvelopeではなくpayloadで返す（Staff宛てのEnvelopeのteamIdはnull）
  assert.equal(result.teamId, null);
  assert.deepEqual(result.payload, { ok: true, teamId: "A" });
  assert.equal(values.get("team_state:A").interferenceCleared, true);
  assert.equal(values.get("team_state:A").finalPuzzleUnlocked, true);
  assert.equal(socket.sent.at(-1).type, "STATE_SYNC");

  // 通常完了と同じ event なので、Staff自身の接続には INTERFERENCE_CLEARED は来ない（宛先は対象teamのAR）
  assert.equal(socket.sent.filter(({ type }) => type === "INTERFERENCE_CLEARED").length, 0);

  // 2回押しても状態は進めず、同じ stateVersion で ok を返す
  const version = values.get("game_session_state").stateVersion;
  await state.webSocketMessage(socket, JSON.stringify(override()));
  assert.equal(socket.sent.at(-1).type, "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED_RESULT");
  assert.equal(socket.sent.at(-1).stateVersion, version);
  assert.equal(values.get("game_session_state").stateVersion, version);
});

test("Staff can accept a team's coordinates on its behalf, and the TEAM_READY it sends is the normal one", async () => {
  const { state, socket, sockets, values } = setup(staff);
  const participantSocket = makeSocket(participant, undefined, "session-01", null);
  const otherTeamSocket = makeSocket({ ...participant, teamId: "B" }, undefined, "session-01", null);
  const arSocket = makeSocket(arIdentity, undefined, "session-01", null);
  sockets.push(participantSocket, otherTeamSocket, arSocket);
  const team = (changes) => ({
    teamId: "A", wavelength: null, sync: null, interferenceCleared: true,
    finalPuzzleUnlocked: true, coordinatesRevealed: false, ready: false, result: null,
    updatedAt: "2026-10-24T00:00:00.000Z", ...changes,
  });
  const session = (changes) => ({
    sessionId: "session-01", status: "ACTIVE", phase: "INTERFERENCE", stateVersion: 6,
    updatedAt: "2026-10-24T00:00:00.000Z", ...changes,
  });
  const override = () => ({
    protocolVersion: "0.1", type: "TEAM_READY_OVERRIDE_REQUESTED", requestId: randomUUID(),
    sessionId: "session-01", teamId: null, timestamp: "2026-10-24T00:00:00.000Z", payload: { teamId: "A" },
  });

  // 座標がまだARに出ていないteamは受け付けない。通常の COORDINATES_SUBMITTED と同じ条件
  values.set("game_session_state", session());
  values.set("team_state:A", team());
  await state.webSocketMessage(socket, JSON.stringify(override()));
  assert.equal(socket.sent.at(-1).type, "ERROR");
  assert.equal(socket.sent.at(-1).payload.code, "INVALID_STATE");
  assert.equal(values.get("team_state:A").ready, false);

  values.set("team_state:A", team({ coordinatesRevealed: true }));
  const first = override();
  await state.webSocketMessage(socket, JSON.stringify(first));
  assert.equal(values.get("team_state:A").ready, true);

  const result = socket.sent.find(({ requestId }) => requestId === first.requestId);
  assert.equal(result.type, "TEAM_READY_OVERRIDE_REQUESTED_RESULT");
  assert.equal(result.requestId, first.requestId);
  assert.equal(result.teamId, null);
  assert.deepEqual(result.payload, { ok: true, teamId: "A" });

  // 参加者が自分で入力したときと同じ TEAM_READY が、同じ宛先へ行く
  const ready = participantSocket.sent.filter(({ type }) => type === "TEAM_READY");
  assert.equal(ready.length, 1);
  assert.deepEqual(ready[0].payload, { ready: true });
  assert.equal(ready[0].teamId, "A");
  assert.equal(socket.sent.filter(({ type }) => type === "TEAM_READY").length, 1);
  assert.equal(otherTeamSocket.sent.length, 0);
  assert.equal(arSocket.sent.length, 0);

  // 2回押しても進めない
  const version = values.get("game_session_state").stateVersion;
  await state.webSocketMessage(socket, JSON.stringify(override()));
  assert.equal(socket.sent.at(-1).type, "TEAM_READY_OVERRIDE_REQUESTED_RESULT");
  assert.equal(values.get("game_session_state").stateVersion, version);
  assert.equal(participantSocket.sent.filter(({ type }) => type === "TEAM_READY").length, 1);

  // 最終送信が始まってからでも拾える（遅れたteamを置き去りにしない）。終了後は拒否
  for (const [phase, ok] of [["FINAL_TRANSMISSION", true], ["FINISHED", false]]) {
    values.set("game_session_state", session({ phase }));
    values.set("team_state:A", team({ coordinatesRevealed: true }));
    await state.webSocketMessage(socket, JSON.stringify(override()));
    assert.equal(values.get("team_state:A").ready, ok, phase);
  }
});

test("Staff's final puzzle Step override needs a connected AR, tells only that AR, and confirms only on Step 3", async () => {
  const { state, socket, sockets, values } = setup(staff);
  const participantSocket = makeSocket(participant, undefined, "session-01", null);
  const arSocket = makeSocket(arIdentity, undefined, "session-01", null);
  const team = (changes) => ({
    teamId: "A", wavelength: null, sync: null, interferenceCleared: true,
    finalPuzzleUnlocked: true, coordinatesRevealed: false, ready: false, result: null,
    updatedAt: "2026-10-24T00:00:00.000Z", ...changes,
  });
  const override = (targetStep) => ({
    protocolVersion: "0.1", type: "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED", requestId: randomUUID(),
    sessionId: "session-01", teamId: null, timestamp: "2026-10-24T00:00:00.000Z",
    payload: { teamId: "A", targetStep },
  });
  values.set("game_session_state", {
    sessionId: "session-01", status: "ACTIVE", phase: "INTERFERENCE", stateVersion: 6,
    updatedAt: "2026-10-24T00:00:00.000Z",
  });
  values.set("team_state:A", team());

  // Cache the refusal. Reconnecting requires a new requestId, not a retry of this one.
  await state.webSocketMessage(socket, JSON.stringify(override(3)));
  assert.equal(socket.sent.at(-1).type, "ERROR");
  assert.equal(socket.sent.at(-1).payload.code, "INVALID_STATE");
  assert.equal(socket.sent.at(-1).payload.retryable, false);
  assert.equal(values.get("team_state:A").coordinatesRevealed, false);

  sockets.push(participantSocket, arSocket);

  // The ordering version advances; no current AR Step is saved.
  for (const step of [1, 2]) {
    const before = values.get("game_session_state").stateVersion;
    await state.webSocketMessage(socket, JSON.stringify(override(step)));
    const result = socket.sent.at(-1);
    assert.equal(result.type, "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED_RESULT");
    assert.deepEqual(result.payload, { ok: true, teamId: "A", targetStep: step });
    assert.equal(values.get("game_session_state").stateVersion, before + 1, `step ${step}`);
    assert.equal(values.get("team_state:A").coordinatesRevealed, false, `step ${step}`);
    const sent = arSocket.sent.filter(({ type }) => type === "FINAL_PUZZLE_STEP_SET").at(-1);
    assert.equal(sent.payload.step, step);
    assert.equal(sent.teamId, "A");
    // 指示したStepはどこにも保存しない（再接続で過去の指示を自動適用しないため）
    assert.equal("targetStep" in values.get("team_state:A"), false);
  }
  // 大謎の進捗はAR内にあるので、参加者には届かない
  assert.equal(participantSocket.sent.filter(({ type }) => type === "FINAL_PUZZLE_STEP_SET").length, 0);

  // Step 3 のときだけサーバーも大謎完了として座標を解禁する
  const third = override(3);
  await state.webSocketMessage(socket, JSON.stringify(third));
  assert.equal(values.get("team_state:A").coordinatesRevealed, true);
  assert.equal(arSocket.sent.filter(({ type }) => type === "FINAL_PUZZLE_STEP_SET").at(-1).payload.step, 3);
  assert.equal(participantSocket.sent.filter(({ type }) => type === "FINAL_PUZZLE_COMPLETION_CONFIRMED").length, 1);
  assert.equal(socket.sent.find(({ requestId }) => requestId === third.requestId).type, "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED_RESULT");

  // 大謎が解放されていないteamには指定できない
  values.set("team_state:A", team({ finalPuzzleUnlocked: false }));
  await state.webSocketMessage(socket, JSON.stringify(override(1)));
  assert.equal(socket.sent.at(-1).type, "ERROR");
  assert.equal(socket.sent.at(-1).payload.code, "INVALID_STATE");
});

test("Staff operations are recorded in game_events, refusals included, with no inputs in the payload", async () => {
  const db = migratedDatabase();
  try {
    // game_events は session_id に外部キーがあり、node:sqlite は外部キーを既定で有効にする
    db.prepare("INSERT INTO game_sessions VALUES ('session-01', NULL, NULL, '2099-01-01T00:00:00.000Z', 'now', 'now')").run();
    const { state, socket, sockets, values } = setup(staff, undefined, { game_server_db: fakeD1(db) });
    const rows = () => db.prepare(
      `SELECT team_id, kind, type, state_version, outcome, error_code, payload FROM game_events ORDER BY rowid`,
    ).all();
    await state.prepareIntegrationSession("session-01", randomUUID());
    const send = (type, payload) => state.webSocketMessage(socket, JSON.stringify({
      protocolVersion: "0.1", type, requestId: randomUUID(), sessionId: "session-01", teamId: null,
      timestamp: "2026-10-24T00:00:00.000Z", payload,
    }));

    // 送り先のARがいないので断られる。断った操作も残す
    await send("FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED", { teamId: "A", targetStep: 3 });
    await send("INTERFERENCE_START_REQUESTED", {});
    await send("INTERFERENCE_CLEAR_OVERRIDE_REQUESTED", { teamId: "A" });
    await send("INTERFERENCE_CLEAR_OVERRIDE_REQUESTED", { teamId: "A" });

    // 押した操作（REQUEST）と、そのとき配信したevent（EVENT）の両方を残す
    assert.deepEqual(rows().map(({ kind, type, team_id, outcome, error_code }) => [kind, type, team_id, outcome, error_code]), [
      ["REQUEST", "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED", "A", "REJECTED", "INVALID_STATE"],
      ["REQUEST", "INTERFERENCE_START_REQUESTED", null, "APPLIED", null],
      ["EVENT", "INTERFERENCE_STARTED", null, null, null],
      ["REQUEST", "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED", "A", "APPLIED", null],
      ["EVENT", "INTERFERENCE_CLEARED", "A", null, null],
      ["EVENT", "INTERFERENCE_COMPLETED", "A", null, null],
      ["EVENT", "FINAL_PUZZLE_UNLOCKED", "A", null, null],
      // 2回目は状態が動かないので NOOP。押したこと自体は残るが、eventは配信していない
      ["REQUEST", "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED", "A", "NOOP", null],
    ]);
    // 入力値や正解は payload に書かない
    assert.deepEqual([...new Set(rows().map(({ payload }) => payload))], [null]);
    // 断ったものは stateVersion を持たない（状態に触っていない）
    assert.equal(rows()[0].state_version, null);
    assert.equal(rows()[3].state_version, values.get("game_session_state").stateVersion);
    assert.equal(sockets.length, 1);
  } finally { db.close(); }
});

test("force clear sends RESULT before ordered effects and syncs the unlocked AR/Web without disturbing other teams", async () => {
  const { state, socket, sockets, values } = setup(staff);
  await state.prepareIntegrationSession("session-01", randomUUID());
  const session = values.get("game_session_state");
  values.set("game_session_state", { ...session, phase: "INTERFERENCE", interferenceEndsAt: "2099-01-01T00:00:00.000Z" });
  for (const teamId of ["B", "C", "D"]) {
    values.set(`team_state:${teamId}`, { ...values.get(`team_state:${teamId}`), interferenceCleared: true, finalPuzzleUnlocked: true });
  }
  const target = makeSocket(arIdentity, undefined, "session-01", null);
  const web = makeSocket(participant, undefined, "session-01", null);
  const hw = makeSocket(hardware, undefined, "session-01", null);
  const other = makeSocket({ ...arIdentity, clientId: "other-ar", assignment: { sessionId: "session-01", teamId: "B" } }, undefined, "session-01", null);
  const differentSession = makeSocket({ ...arIdentity, assignment: { sessionId: "other", teamId: "A" } }, undefined, "other", null);
  // Put Web before AR/Hardware to detect per-socket batching that changes effect order.
  sockets.push(web, target, hw, other, differentSession);
  const trace = [];
  for (const client of sockets) {
    const send = client.send.bind(client);
    client.send = (raw) => { trace.push(JSON.parse(raw).type); send(raw); };
  }
  const input = message("INTERFERENCE_CLEAR_OVERRIDE_REQUESTED", { sessionId: "session-01", teamId: null, payload: { teamId: "A" } });
  await state.webSocketMessage(socket, JSON.stringify(input));
  assert.deepEqual(trace.slice(0, 5), [
    "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED_RESULT", "INTERFERENCE_CLEARED", "INTERFERENCE_COMPLETED",
    "FINAL_PUZZLE_UNLOCKED", "INTERFERENCE_ALL_TEAMS_COMPLETED",
  ]);
  for (const client of [target, web]) {
    const sync = client.sent.find(({ type }) => type === "STATE_SYNC");
    assert.equal(sync.payload.finalPuzzleUnlocked, true);
    assert.equal(sync.payload.coordinatesRevealed, false);
  }
  assert.equal(values.get("game_session_state").interferenceEndsAt, "2099-01-01T00:00:00.000Z");
  assert.equal(values.get("team_state:A").ready, false);
  assert.equal(other.sent.length, 0);
  assert.equal(differentSession.sent.length, 0);
  const count = hw.sent.length;
  await state.webSocketMessage(target, JSON.stringify(arActionMessage("INTERFERENCE_REMOVAL_PRESENTED")));
  assert.equal(target.sent.at(-1).type, "INTERFERENCE_REMOVAL_PRESENTED_RESULT");
  assert.equal(hw.sent.length, count);
  await state.webSocketMessage(socket, JSON.stringify(input));
  assert.equal(hw.sent.length, count);
});

test("参加者が回答すると、Staffの接続へ STATE_SYNC が押し出される", async () => {
  // 参加者の回答は D1 の正解設定を読むので、migration 済みのDBを用意する
  const db = migratedDatabase();
  db.prepare("INSERT INTO game_sessions VALUES ('session-01', NULL, NULL, '2099-01-01T00:00:00.000Z', 'now', 'now')").run();
  db.prepare("INSERT INTO session_teams VALUES ('session-01', 'A', 'now')").run();
  db.prepare("INSERT INTO observation_point_configs VALUES ('A-1', 'DEV', 'DEV', 'DEV')").run();
  db.exec("DELETE FROM game_puzzle_configs WHERE id = 1");
  db.prepare(`INSERT INTO game_puzzle_configs (id, correct_observation_yaw, correct_wavelength, correct_sensitivity, correct_ra, correct_dec)
    VALUES (1, 210, 590, 'High', 200, -25)`).run();
  const { state, socket: participantSocket, sockets, values } = setup(participant, undefined, { game_server_db: fakeD1(db) });
  const staffSocket = makeSocket(staff, undefined, "session-01", null);
  const arSocket = makeSocket(arIdentity, undefined, "session-01", null);
  sockets.push(staffSocket, arSocket);
  values.set("game_session_state", {
    sessionId: "session-01", status: "ACTIVE", phase: "OBSERVATION", stateVersion: 3,
    updatedAt: "2026-10-30T00:00:00.000Z",
  });

  await state.webSocketMessage(participantSocket, JSON.stringify({
    protocolVersion: "0.1", type: "OBSERVATION_SUBMITTED", requestId: randomUUID(),
    sessionId: "session-01", teamId: "A", timestamp: "2026-10-30T00:00:00.000Z",
    payload: { pointId: "A-1", yaw: 210 },
  }));

  // 小謎の結果は送信元にだけ返るので、Staffには RESULT もeventも飛ばない。
  // 画面を更新させるのは押し出した STATE_SYNC だけ
  const pushed = staffSocket.sent.filter(({ type }) => type === "STATE_SYNC");
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0].payload.role, "STAFF_WEB");
  assert.equal(pushed[0].requestId, undefined);
  // 参加者には結果が返り、ARには何も行かない
  assert.equal(participantSocket.sent.at(-1).type, "OBSERVATION_SUBMITTED_RESULT");
  assert.equal(arSocket.sent.length, 0);
  db.close();
});

test("team リセットは保存後に対象端末と Staff へ配信し、再接続時に初期状態を返す", async () => {
  const db = migratedDatabase();
  try {
    db.prepare("INSERT INTO game_sessions VALUES ('session-01', NULL, NULL, '2099-01-01T00:00:00.000Z', 'now', 'now')").run();
    db.prepare("INSERT INTO session_teams VALUES ('session-01', 'A', 'now')").run();
    const { state, socket, sockets, values, ctx } = setup(staff, undefined, { game_server_db: fakeD1(db) });
    const target = makeSocket(participant);
    const ar = makeSocket(arIdentity);
    const otherTeam = makeSocket({ ...participant, teamId: "B" }, undefined, "session-01", "B");
    const otherSession = makeSocket(staff, undefined, "other", null);
    sockets.push(target, ar, otherTeam, otherSession);
    values.set("game_session_state", { sessionId: "session-01", status: "ACTIVE", phase: "OBSERVATION", stateVersion: 3, updatedAt: "2026-10-30T00:00:00.000Z" });
    values.set("participant_progress:A", { observation: { yaw: 210, correct: true }, coordinatesSubmission: null });
    await state.webSocketMessage(socket, JSON.stringify(message("TEAM_RESET_REQUESTED", {
      sessionId: "session-01", teamId: null, payload: { teamId: "A" },
    })));
    assert.equal(socket.sent[0].type, "TEAM_RESET_REQUESTED_RESULT");
    for (const recipient of [socket, target, ar]) assert.equal(recipient.sent.filter(({ type }) => type === "TEAM_RESET").length, 1);
    assert.deepEqual(otherTeam.sent, []);
    assert.deepEqual(otherSession.sent, []);
    assert.equal(values.get("game_session_state").stateVersion, 4);
    const restored = new GameState(ctx, state.env);
    const reconnect = makeSocket(participant);
    sockets.push(reconnect);
    await restored.webSocketMessage(reconnect, JSON.stringify(message("STATE_SYNC_REQUESTED", {
      sessionId: "session-01", teamId: "A", payload: {},
    })));
    assert.equal(reconnect.sent.at(-1).payload.observation, null);
  } finally { db.close(); }
});

test("処理中の観測が終わってからリセットし、現在の回答だけを消す", async () => {
  const db = migratedDatabase();
  try {
    db.prepare("INSERT INTO game_sessions VALUES ('session-01', NULL, NULL, '2099-01-01T00:00:00.000Z', 'now', 'now')").run();
    db.prepare("INSERT INTO session_teams VALUES ('session-01', 'A', 'now')").run();
    db.prepare("INSERT INTO observation_point_configs VALUES ('A-1', 'DEV', 'DEV', 'DEV')").run();
    db.exec("DELETE FROM game_puzzle_configs WHERE id = 1");
    db.prepare(`INSERT INTO game_puzzle_configs (id, correct_observation_yaw, correct_wavelength, correct_sensitivity, correct_ra, correct_dec)
      VALUES (1, 210, 590, 'High', 200, -25)`).run();
    const delegate = fakeD1(db);
    let releaseInsert;
    let reachedInsert;
    const reached = new Promise((resolve) => { reachedInsert = resolve; });
    const pausedDb = { ...delegate, prepare(sql) {
      const statement = delegate.prepare(sql);
      if (!sql.includes("INSERT INTO observations")) return statement;
      return { ...statement, bind(...values) {
        const bound = statement.bind(...values);
        return { ...bound, run: async () => {
          reachedInsert();
          await new Promise((resolve) => { releaseInsert = resolve; });
          return bound.run();
        } };
      } };
    } };
    const { state, socket, sockets, values } = setup(staff, undefined, { game_server_db: pausedDb });
    const participantSocket = makeSocket(participant);
    sockets.push(participantSocket);
    values.set("game_session_state", { sessionId: "session-01", status: "ACTIVE", phase: "OBSERVATION", stateVersion: 3, updatedAt: "2026-10-30T00:00:00.000Z" });
    const submitting = state.webSocketMessage(participantSocket, JSON.stringify(message("OBSERVATION_SUBMITTED", {
      sessionId: "session-01", teamId: "A", payload: { pointId: "A-1", yaw: 210 },
    })));
    await reached;
    const resetting = state.webSocketMessage(socket, JSON.stringify(message("TEAM_RESET_REQUESTED", {
      sessionId: "session-01", teamId: null, payload: { teamId: "A" },
    })));
    releaseInsert();
    await Promise.all([submitting, resetting]);
    assert.equal(participantSocket.sent.some(({ type }) => type === "OBSERVATION_SUBMITTED_RESULT"), true);
    assert.equal(socket.sent.some(({ type }) => type === "TEAM_RESET_REQUESTED_RESULT"), true);
    assert.equal(values.get("participant_progress:A").observation, null);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM observations WHERE team_id = 'A'").get().count, 1);
  } finally { db.close(); }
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
  assert.deepEqual(socket.sent.find((m) => m.requestId === request.requestId).payload, { ok: true, phase: "FINAL_TRANSMISSION" });
  assert.equal(socket.sent.find((m) => m.requestId === request.requestId).requestId, request.requestId);
  assert.equal(webSockets.every((recipient) => recipient.sent.length === 1), true);
  await state.webSocketMessage(socket, JSON.stringify(request));
  await state.webSocketMessage(socket, JSON.stringify({ ...request, requestId: randomUUID() }));
  assert.equal(socket.sent.filter(({ type }) => type === "FINAL_TRANSMISSION_STARTED").length, 1);
  assert.equal(values.get("game_session_state").stateVersion, 3);

  // A new DO object and a newly connected AR/Web must restore from Storage, without replaying the event.
  const restored = new GameState(ctx, state.env);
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
  const { state, socket, sockets, values, ctx, alarm, hardwareRelays } = setup(staff);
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
  const startedAt = new Date(clock + 7_000).toISOString();
  const endsAt = new Date(clock + 22_000).toISOString();
  assert.deepEqual(response.payload, { ok: true, started: true, startedAt, endsAt });
  for (const recipient of [socket, web, ar]) {
    const event = recipient.sent.find(({ type }) => type === "STOP_WAVE_EFFECT_STARTED");
    assert.deepEqual(event.payload, { started: true, startedAt, endsAt });
    assert.equal(event.stateVersion, 5);
  }
  assert.deepEqual(pending.sent, []);
  assert.deepEqual(other.sent, []);
  assert.deepEqual(hard.sent, []);
  assert.deepEqual(hardwareRelays.at(-1).message.payload, { started: true, startedAt, endsAt });
  assert.equal(alarm(), clock + 10_000);
  await state.webSocketMessage(socket, JSON.stringify(request));
  await state.webSocketMessage(socket, JSON.stringify({ ...request, requestId: randomUUID() }));
  assert.equal(ar.sent.filter(({ type }) => type === "STOP_WAVE_EFFECT_STARTED").length, 1);

  // Reconstruct the DO before start and during playback; the absolute schedule is unchanged.
  const restored = new GameState(ctx, state.env);
  const reconnected = makeSocket(arIdentity);
  sockets.push(reconnected);
  const syncRequest = () => JSON.stringify(message("STATE_SYNC_REQUESTED", { sessionId: "session-01", teamId: "A", payload: {} }));
  for (const elapsed of [1_000, 9_000]) {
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
  assert.equal(alarm(), clock + 22_000);
  assert.equal(values.get("game_session_state").gameClearedAt, undefined);
  t.mock.timers.setTime(clock + 22_000);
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
  const restored = new GameState(ctx, state.env);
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
  t.mock.timers.setTime(clock + 22_000);
  const transaction = ctx.storage.transaction;
  ctx.storage.transaction = (callback) => transaction((tx) => callback({ ...tx,
    put: async (key, value) => { if (key === "team_state:B") throw new Error("unavailable"); return tx.put(key, value); },
  }));
  await assert.rejects(state.alarm(), /unavailable/);
  assert.equal(values.get("game_session_state").gameClearedAt, undefined);
  assert.equal(values.get("game_session_state").stateVersion, 5);
  assert.equal(socket.sent.some(({ type }) => type === "GAME_CLEARED"), false);
  assert.equal(alarm(), clock + 22_000);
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

test("a session switch finishes the session without setting GAME_CLEARED and is safe to replay", async () => {
  const database = {
    prepare(sql) {
      assert.match(sql, /after_story_available_until/);
      return { bind: () => ({ first: async () => null }) };
    },
  };
  const { state, socket, values } = setup(participant, undefined, { game_server_db: database });
  values.set("game_session_state", {
    sessionId: "session-01", status: "ACTIVE", phase: "INTERFERENCE", stateVersion: 8,
    updatedAt: "2026-10-30T00:00:00.000Z",
  });

  const finished = await state.finishForSessionSwitch("session-01");
  assert.equal(finished.status, "FINISHED");
  assert.equal(finished.phase, "INTERFERENCE", "the interrupted game phase remains available for diagnostics");
  assert.equal(finished.stateVersion, 9);
  assert.equal(Object.hasOwn(finished, "gameClearedAt"), false);
  assert.equal(socket.sent.at(-1).type, "STATE_SYNC");
  assert.equal(socket.sent.at(-1).payload.sessionStatus, "FINISHED");
  assert.equal(socket.sent.at(-1).payload.gameClearedAt, null);

  const replayed = await state.finishForSessionSwitch("session-01");
  assert.equal(replayed.stateVersion, 9, "replaying does not advance the version again");
  assert.equal(values.get("game_session_state").stateVersion, 9);
  assert.equal(socket.sent.at(-1).stateVersion, 9, "replay republishes the durable finished state");
});

test("switching a session with no initialized state creates a finished state", async () => {
  const { state, values } = setup();
  const finished = await state.finishForSessionSwitch("session-01");
  assert.deepEqual(
    { status: finished.status, phase: finished.phase, stateVersion: finished.stateVersion },
    { status: "FINISHED", phase: "OBSERVATION", stateVersion: 1 },
  );
  assert.equal(values.get("game_session_state").status, "FINISHED");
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

test("signed-degree answers are judged against the shared answers (game_puzzle_configs id = 1)", async () => {
  const { state, socket, values } = setup(participant);
  await state.prepareIntegrationSession("session-01", randomUUID());
  values.set("team_state:A", { ...values.get("team_state:A"), coordinatesRevealed: true });
  const queries = [];
  state.env.game_server_db = { prepare: (sql) => { queries.push(sql); return { first: async () => ({
    correct_observation_yaw: 210, correct_wavelength: 590, correct_sensitivity: "High", correct_ra: 200, correct_dec: -25,
  }) }; } };
  await state.webSocketMessage(socket, JSON.stringify(message("COORDINATES_SUBMITTED", {
    sessionId: "session-01", teamId: "A", payload: { coordinates: { ra: 200, dec: -25 } },
  })));
  const response = socket.sent.find((item) => item.type === "COORDINATES_SUBMITTED_RESULT" || item.type === "ERROR");
  assert.deepEqual(response.payload, { correct: true, raCorrect: true, decCorrect: true });
  assert.equal(values.get("team_state:A").ready, true);
  assert.equal(Object.hasOwn(response.payload, "coordinates"), false);
  assert.equal(queries.some((sql) => /FROM game_puzzle_configs WHERE id = 1/.test(sql)), true);
  assert.equal(queries.some((sql) => /team_puzzle_configs/.test(sql)), false, "never falls back to the legacy per-team table");
});

test("the last team's correct coordinates show every team the stop-wave button, and so does Staff's override", async () => {
  // Answer the shared puzzle answers only; Staff session checks still reach the fixture database.
  const withAnswers = (db) => ({ prepare: (sql) => /FROM game_puzzle_configs/.test(sql) ? { first: async () => ({
    correct_observation_yaw: 210, correct_wavelength: 590, correct_sensitivity: "High", correct_ra: 200, correct_dec: -25,
  }) } : db.prepare(sql) });
  const revealed = { interferenceCleared: true, finalPuzzleUnlocked: true, coordinatesRevealed: true };
  const submit = () => JSON.stringify(message("COORDINATES_SUBMITTED", {
    sessionId: "session-01", teamId: "A", payload: { coordinates: { ra: 200, dec: -25 } },
  }));

  // A and B joined. B is already ready, so A's correct answer is the last one.
  const { state, socket, sockets, values } = setup(participant);
  await state.prepareIntegrationSession("session-01", randomUUID());
  state.env.game_server_db = withAnswers(state.env.game_server_db);
  const staffSocket = makeSocket(staff, undefined, "session-01", null);
  sockets.push(staffSocket);
  values.set("game_session_state", { ...values.get("game_session_state"), phase: "INTERFERENCE" });
  values.set("participating_teams", ["A", "B"]);
  values.set("team_state:A", { ...values.get("team_state:A"), ...revealed });
  values.set("team_state:B", { ...values.get("team_state:B"), ...revealed, ready: true });
  await state.webSocketMessage(socket, submit());
  assert.equal(values.get("team_state:A").ready, true);
  const session = values.get("game_session_state");
  assert.equal(session.phase, "FINAL_TRANSMISSION");
  assert.equal(session.finalTransmissionReason, "ALL_READY");
  assert.equal(session.stopWaveEffectStartedAt, undefined);
  for (const recipient of [socket, staffSocket]) {
    assert.equal(recipient.sent.filter(({ type }) => type === "FINAL_TRANSMISSION_STARTED").length, 1);
  }
  assert.equal(staffSocket.sent.at(-1).type, "STATE_SYNC");
  assert.equal(staffSocket.sent.at(-1).payload.finalTransmissionReason, "ALL_READY");

  // While C and D (joined, not ready) are outstanding, A's answer only makes A ready.
  const waiting = setup(participant);
  await waiting.state.prepareIntegrationSession("session-01", randomUUID());
  waiting.state.env.game_server_db = withAnswers(waiting.state.env.game_server_db);
  waiting.values.set("game_session_state", { ...waiting.values.get("game_session_state"), phase: "INTERFERENCE" });
  waiting.values.set("participating_teams", ["A", "B", "C"]);
  waiting.values.set("team_state:A", { ...waiting.values.get("team_state:A"), ...revealed });
  waiting.values.set("team_state:B", { ...waiting.values.get("team_state:B"), ...revealed, ready: true });
  await waiting.state.webSocketMessage(waiting.socket, submit());
  assert.equal(waiting.values.get("team_state:A").ready, true);
  assert.equal(waiting.values.get("game_session_state").phase, "INTERFERENCE");
  assert.equal(waiting.socket.sent.some(({ type }) => type === "FINAL_TRANSMISSION_STARTED"), false);

  // Staff accepting C's coordinates on its behalf completes the set the same way.
  const override = setup(staff);
  await override.state.prepareIntegrationSession("session-01", randomUUID());
  override.values.set("game_session_state", { ...override.values.get("game_session_state"), phase: "INTERFERENCE" });
  override.values.set("participating_teams", ["A", "C"]);
  override.values.set("team_state:A", { ...override.values.get("team_state:A"), ...revealed, ready: true });
  override.values.set("team_state:C", { ...override.values.get("team_state:C"), ...revealed });
  await override.state.webSocketMessage(override.socket, JSON.stringify({
    protocolVersion: "0.1", type: "TEAM_READY_OVERRIDE_REQUESTED", requestId: randomUUID(),
    sessionId: "session-01", teamId: null, timestamp: "2026-10-24T00:00:00.000Z", payload: { teamId: "C" },
  }));
  assert.equal(override.values.get("game_session_state").phase, "FINAL_TRANSMISSION");
  assert.equal(override.values.get("game_session_state").finalTransmissionReason, "ALL_READY");
  assert.equal(override.socket.sent.filter(({ type }) => type === "FINAL_TRANSMISSION_STARTED").length, 1);
  assert.ok(override.socket.sent.some(({ type }) => type === "TEAM_READY_OVERRIDE_REQUESTED_RESULT"));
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
  assert.equal(Date.parse(endsAt) - Date.parse(values.get("game_session_state").updatedAt), 18 * 60 * 1000);
  await start(randomUUID()); // already INTERFERENCE: accepted without an event, the deadline does not move
  assert.equal(values.get("game_session_state").interferenceEndsAt, endsAt);

  await state.webSocketMessage(socket, JSON.stringify(message("STATE_SYNC_REQUESTED", { sessionId: "session-01", teamId: "A", payload: {} })));
  const sync = socket.sent.at(-1);
  assert.equal(sync.type, "STATE_SYNC");
  assert.equal(sync.payload.interferenceEndsAt, endsAt);
  assert.deepEqual([sync.payload.observation, sync.payload.coordinatesSubmission], [null, null]);
});

test("at the time limit the Alarm moves all teams to FINAL_TRANSMISSION after the HELLO timeout keeps working", async (t) => {
  const clock = Date.parse("2026-10-29T00:00:00.000Z");
  t.mock.timers.enable({ apis: ["Date"], now: clock });
  const { state, socket, sockets, values, ctx, alarm } = setup(staff);
  await state.prepareIntegrationSession("session-01", randomUUID());
  const webA = makeSocket(participant);
  const webB = makeSocket({ ...participant, participantAccessId: "access-02", teamId: "B" }, undefined, "session-01", "B");
  const ar = makeSocket(arIdentity);
  const pending = makeSocket(null, clock + 10_000);
  sockets.push(webA, webB, ar, pending);
  await state.applyGameAction({
    kind: "startInterference", requestId: randomUUID(), sessionId: "session-01",
    actor: { kind: "operator", principalId: "test-operator", sessionId: "session-01", teamId: null },
  });
  const endsAt = new Date(clock + 18 * 60 * 1000).toISOString();
  assert.equal(values.get("game_session_state").interferenceEndsAt, endsAt);
  const teamsBefore = ["A", "B", "C", "D"].map((teamId) => structuredClone(values.get(`team_state:${teamId}`)));
  const versionBefore = values.get("game_session_state").stateVersion;
  assert.equal(alarm(), clock + 10_000);

  t.mock.timers.setTime(clock + 10_000);
  await state.alarm();
  assert.equal(pending.closed[0].code, 1008);
  assert.equal(alarm(), Date.parse(endsAt));
  assert.equal(values.get("game_session_state").phase, "INTERFERENCE");

  t.mock.timers.setTime(Date.parse(endsAt) - 1);
  await state.alarm();
  assert.equal(values.get("game_session_state").phase, "INTERFERENCE");

  t.mock.timers.setTime(Date.parse(endsAt));
  await state.alarm();
  const session = values.get("game_session_state");
  assert.equal(session.phase, "FINAL_TRANSMISSION");
  assert.equal(session.stateVersion, versionBefore + 1);
  assert.equal(session.finalTransmissionReason, "TIMEOUT");
  assert.equal(session.stopWaveEffectStartedAt, undefined);
  assert.equal(session.gameClearedAt, undefined);
  assert.deepEqual(["A", "B", "C", "D"].map((teamId) => values.get(`team_state:${teamId}`)), teamsBefore);
  for (const recipient of [webA, webB, socket, ar]) {
    const started = recipient.sent.filter(({ type }) => type === "FINAL_TRANSMISSION_STARTED");
    assert.equal(started.length, 1);
    assert.equal(started[0].stateVersion, versionBefore + 1);
  }
  for (const recipient of [webA, webB, socket, ar]) {
    assert.equal(recipient.sent.some(({ type }) => type === "STOP_WAVE_EFFECT_STARTED" || type === "GAME_CLEARED"), false);
  }
  assert.equal(alarm(), null);

  const restored = new GameState(ctx, state.env);
  await restored.webSocketMessage(socket, JSON.stringify(message("STATE_SYNC_REQUESTED", {
    sessionId: "session-01", teamId: null, payload: {},
  })));
  const staffSync = socket.sent.findLast(({ type }) => type === "STATE_SYNC");
  assert.equal(staffSync.payload.finalTransmissionReason, "TIMEOUT", "NOVA can restore the committed reason after a DO restart");
  assert.equal(isMessage(staffSync), true);

  await state.alarm();
  await state.webSocketMessage(socket, JSON.stringify(message("FINAL_TRANSMISSION_REQUESTED", {
    sessionId: "session-01", teamId: null, payload: {},
  })));
  assert.equal(socket.sent.at(-1).type, "FINAL_TRANSMISSION_REQUESTED_RESULT");
  assert.equal(values.get("game_session_state").stateVersion, versionBefore + 1);
  for (const recipient of [webA, webB, socket, ar]) {
    assert.equal(recipient.sent.filter(({ type }) => type === "FINAL_TRANSMISSION_STARTED").length, 1);
  }
});

test("a Staff time limit adjustment reaches every Participant and Staff screen and moves the timeout", async (t) => {
  const clock = Date.parse("2026-10-29T00:00:00.000Z");
  t.mock.timers.enable({ apis: ["Date"], now: clock });
  const { state, socket, sockets, values, alarm } = setup(staff);
  await state.prepareIntegrationSession("session-01", randomUUID());
  const webA = makeSocket(participant);
  const ar = makeSocket(arIdentity);
  // NOVA's Control keeps its own Staff socket; the adjustment usually comes from another Staff tab.
  const nova = makeSocket(staff, Date.now() + 10_000, "session-01", null);
  sockets.push(webA, ar, nova);
  await state.applyGameAction({
    kind: "startInterference", requestId: randomUUID(), sessionId: "session-01",
    actor: { kind: "operator", principalId: "test-operator", sessionId: "session-01", teamId: null },
  });
  const startedAt = new Date(clock).toISOString();
  const endsAt = new Date(clock + 18 * 60 * 1000).toISOString();
  assert.equal(values.get("game_session_state").interferenceStartedAt, startedAt);

  t.mock.timers.setTime(clock + 60_000);
  for (const recipient of [webA, socket, ar, nova]) recipient.sent.length = 0;
  await state.webSocketMessage(socket, JSON.stringify(message("INTERFERENCE_DEADLINE_ADJUST_REQUESTED", {
    sessionId: "session-01", teamId: null, payload: { deltaSec: 120 },
  })));
  const extendedEndsAt = new Date(clock + 20 * 60 * 1000).toISOString();
  const result = socket.sent.find(({ type }) => type === "INTERFERENCE_DEADLINE_ADJUST_REQUESTED_RESULT");
  assert.deepEqual(result.payload, { ok: true, interferenceStartedAt: startedAt, interferenceEndsAt: extendedEndsAt });
  assert.equal(values.get("game_session_state").interferenceEndsAt, extendedEndsAt);

  const participantSync = webA.sent.findLast(({ type }) => type === "STATE_SYNC");
  assert.equal(isMessage(participantSync), true);
  assert.equal(participantSync.payload.interferenceEndsAt, extendedEndsAt);
  assert.equal(participantSync.payload.interferenceStartedAt, startedAt);
  const staffSync = socket.sent.findLast(({ type }) => type === "STATE_SYNC");
  assert.equal(isMessage(staffSync), true);
  assert.equal(staffSync.payload.interferenceEndsAt, extendedEndsAt, "NOVA reads the same limit from the Staff snapshot");
  assert.equal(staffSync.payload.interferenceStartedAt, startedAt);
  const novaSync = nova.sent.findLast(({ type }) => type === "STATE_SYNC");
  assert.equal(novaSync?.payload.interferenceEndsAt, extendedEndsAt, "NOVA's own Staff socket hears the moved limit too");
  assert.equal(ar.sent.some(({ type }) => type === "STATE_SYNC"), false, "AR has no time limit");

  // The original deadline no longer times out; the extended one does.
  t.mock.timers.setTime(Date.parse(endsAt));
  await state.alarm();
  assert.equal(values.get("game_session_state").phase, "INTERFERENCE");
  assert.equal(alarm(), Date.parse(extendedEndsAt));
  t.mock.timers.setTime(Date.parse(extendedEndsAt));
  await state.alarm();
  assert.equal(values.get("game_session_state").phase, "FINAL_TRANSMISSION");
  assert.equal(values.get("game_session_state").finalTransmissionReason, "TIMEOUT");

  await state.webSocketMessage(socket, JSON.stringify(message("INTERFERENCE_DEADLINE_ADJUST_REQUESTED", {
    sessionId: "session-01", teamId: null, payload: { deltaSec: 60 },
  })));
  assert.equal(socket.sent.at(-1).type, "ERROR");
  assert.equal(socket.sent.at(-1).payload.code, "INVALID_STATE");
});

test("a Staff rewind of a timed-out transmission brings every screen and AR back with a running time limit", async (t) => {
  const clock = Date.parse("2026-10-29T00:00:00.000Z");
  t.mock.timers.enable({ apis: ["Date"], now: clock });
  const { state, socket, sockets, values, alarm } = setup(staff);
  await state.prepareIntegrationSession("session-01", randomUUID());
  const webA = makeSocket(participant);
  const ar = makeSocket(arIdentity);
  sockets.push(webA, ar);
  await state.applyGameAction({
    kind: "startInterference", requestId: randomUUID(), sessionId: "session-01",
    actor: { kind: "operator", principalId: "test-operator", sessionId: "session-01", teamId: null },
  });
  const endsAt = clock + 18 * 60 * 1000;
  t.mock.timers.setTime(endsAt);
  await state.alarm();
  assert.equal(values.get("game_session_state").finalTransmissionReason, "TIMEOUT");
  assert.equal(alarm(), null);

  t.mock.timers.setTime(endsAt + 10_000);
  for (const recipient of [webA, socket, ar]) recipient.sent.length = 0;
  const request = message("PHASE_REWIND_REQUESTED", {
    sessionId: "session-01", teamId: null, payload: { fromPhase: "FINAL_TRANSMISSION" },
  });
  await state.webSocketMessage(socket, JSON.stringify(request));
  const result = socket.sent.find(({ requestId }) => requestId === request.requestId);
  assert.equal(isMessage(result), true);
  assert.equal(result.type, "PHASE_REWIND_REQUESTED_RESULT");
  assert.deepEqual(result.payload, { ok: true, phase: "INTERFERENCE" });
  const restartedEndsAt = new Date(endsAt + 70_000).toISOString();
  assert.equal(values.get("game_session_state").interferenceEndsAt, restartedEndsAt);
  assert.equal(alarm(), Date.parse(restartedEndsAt), "the time limit Alarm runs again");
  for (const recipient of [webA, socket, ar]) {
    const sync = recipient.sent.findLast(({ type }) => type === "STATE_SYNC");
    assert.equal(isMessage(sync), true);
    assert.equal(sync.payload.phase, "INTERFERENCE");
  }
  assert.equal(webA.sent.findLast(({ type }) => type === "STATE_SYNC").payload.interferenceEndsAt, restartedEndsAt);
  assert.equal(socket.sent.findLast(({ type }) => type === "STATE_SYNC").payload.finalTransmissionReason, null);

  // The stale screen cannot rewind again, and the new limit times out as usual.
  await state.webSocketMessage(socket, JSON.stringify({ ...request, requestId: randomUUID() }));
  assert.equal(socket.sent.at(-1).type, "ERROR");
  assert.equal(socket.sent.at(-1).payload.code, "INVALID_STATE");
  t.mock.timers.setTime(Date.parse(restartedEndsAt));
  await state.alarm();
  assert.equal(values.get("game_session_state").phase, "FINAL_TRANSMISSION");
  assert.equal(values.get("game_session_state").finalTransmissionReason, "TIMEOUT");
});

test("a Staff shortening into the past times out at once", async (t) => {
  const clock = Date.parse("2026-10-29T00:00:00.000Z");
  t.mock.timers.enable({ apis: ["Date"], now: clock });
  const { state, socket, sockets, values } = setup(staff);
  await state.prepareIntegrationSession("session-01", randomUUID());
  const webA = makeSocket(participant);
  sockets.push(webA);
  await state.applyGameAction({
    kind: "startInterference", requestId: randomUUID(), sessionId: "session-01",
    actor: { kind: "operator", principalId: "test-operator", sessionId: "session-01", teamId: null },
  });
  t.mock.timers.setTime(clock + 17 * 60 * 1000 + 30_000);
  await state.webSocketMessage(socket, JSON.stringify(message("INTERFERENCE_DEADLINE_ADJUST_REQUESTED", {
    sessionId: "session-01", teamId: null, payload: { deltaSec: -60 },
  })));
  assert.equal(socket.sent.some(({ type }) => type === "INTERFERENCE_DEADLINE_ADJUST_REQUESTED_RESULT"), true);
  const session = values.get("game_session_state");
  assert.equal(session.phase, "FINAL_TRANSMISSION");
  assert.equal(session.finalTransmissionReason, "TIMEOUT");
  assert.equal(webA.sent.filter(({ type }) => type === "FINAL_TRANSMISSION_STARTED").length, 1);
  assert.equal(webA.sent.findLast(({ type }) => type === "STATE_SYNC").payload.phase, "FINAL_TRANSMISSION");
});

test("with no Participant Web open, the time limit still advances and a reconnect restores the transmission screen", async (t) => {
  const clock = Date.parse("2026-10-29T00:00:00.000Z");
  t.mock.timers.enable({ apis: ["Date"], now: clock });
  const { state, sockets, values, ctx, alarm } = setup(participant);
  sockets.length = 0;
  await state.prepareIntegrationSession("session-01", randomUUID());
  await state.applyGameAction({
    kind: "startInterference", requestId: randomUUID(), sessionId: "session-01",
    actor: { kind: "operator", principalId: "test-operator", sessionId: "session-01", teamId: null },
  });
  const endsAt = values.get("game_session_state").interferenceEndsAt;
  assert.equal(alarm(), Date.parse(endsAt));

  // The Alarm runs on a fresh DO instance (eviction) after the deadline.
  t.mock.timers.setTime(Date.parse(endsAt) + 5_000);
  await new GameState(ctx, state.env).alarm();
  assert.equal(values.get("game_session_state").phase, "FINAL_TRANSMISSION");

  const reconnected = makeSocket(participant);
  sockets.push(reconnected);
  await new GameState(ctx, state.env).webSocketMessage(reconnected, JSON.stringify(message("STATE_SYNC_REQUESTED", {
    sessionId: "session-01", teamId: "A", payload: {},
  })));
  assert.deepEqual(reconnected.sent.map(({ type }) => type), ["STATE_SYNC"]);
  const sync = reconnected.sent[0].payload;
  assert.equal(sync.phase, "FINAL_TRANSMISSION");
  assert.equal(sync.finalPuzzleUnlocked, false);
  assert.equal(sync.stopWaveEffectStarted, false);
  assert.equal(sync.interferenceEndsAt, endsAt);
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
