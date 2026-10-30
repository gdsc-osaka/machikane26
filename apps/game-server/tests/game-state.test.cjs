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
      delete: async (key) => values.delete(key),
      list: async ({ prefix }) => new Map([...values.entries()].filter(([key]) => key.startsWith(prefix))),
      getAlarm: async () => alarm, setAlarm: async (deadline) => { alarm = deadline; }, deleteAlarm: async () => { alarm = null; },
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
  const database = extraEnv.game_server_db;
  const env = { AR_DEVICE_TOKEN: "ar-token", HARDWARE_DEVICE_TOKEN: "hw-token", ...extraEnv,
    HARDWARE_HUB: extraEnv.HARDWARE_HUB ?? { getByName: () => ({ relayHardwareEvent: async (request) => {
      hardwareRelays.push(request);
      return { status: "accepted", stateVersion: hardwareRelays.length };
    } }) },
    game_server_db: {
      batch(statements) { return database ? database.batch(statements) : Promise.resolve([]); },
      prepare(sql) {
        if (sql.includes("FROM staff_sessions WHERE staff_session_id = ?")) return {
          bind: () => ({ first: async () => ({ expires_at: "2099-01-01T00:00:00Z", revoked_at: null }) }),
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

test("an already connected Staff socket closes before handling messages after revocation", async () => {
  const { state, socket } = setup(staff);
  state.env.game_server_db.prepare = () => ({ bind: () => ({ first: async () => ({ expires_at: "2099-01-01T00:00:00Z", revoked_at: "2026-10-30T00:00:00Z" }) }) });
  await state.webSocketMessage(socket, JSON.stringify(message("STATE_SYNC_REQUESTED", { sessionId: "session-01", teamId: null, payload: {} })));
  assert.equal(socket.closed.length, 1);
  assert.deepEqual(socket.sent, []);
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
