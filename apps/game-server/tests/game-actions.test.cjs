const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { executeGameAction, prepareIntegrationSession } = require("../src/storage/processed-requests.ts");
const { createInitialTeamState } = require("../src/domain/game-state.ts");
const { TEAM_IDS } = require("../src/domain/ids.ts");
const { createGameActionEventDelivery, createGameActionResultMessage } = require("../src/application/game-action-messages.ts");
const { isMessage } = require("../src/protocol/transport.ts");
const { createGameActionAuditEntries } = require("../src/application/game-action-audit.ts");
const { reconcileGameDeadlines } = require("../src/storage/game-deadlines.ts");

const SESSION_ID = "session-01";
const NOW = "2026-10-24T00:00:00.000Z";
const staffActor = { kind: "staff", principalId: "staff-01", sessionId: SESSION_ID, teamId: null };
const operatorActor = { kind: "operator", principalId: "operator-01", sessionId: SESSION_ID, teamId: null };
const arActor = (teamId = "A", sessionId = SESSION_ID) => ({ kind: "ar", principalId: `ar-${teamId}`, sessionId, teamId });

function seed({ phase = "ANALYSIS", status = "ACTIVE", sessionId = SESSION_ID, teams = ["A", "B", "C", "D"] } = {}) {
  const values = new Map([["game_session_state", { sessionId, status, phase, stateVersion: 4, updatedAt: NOW }]]);
  for (const teamId of teams) values.set(`team_state:${teamId}`, createInitialTeamState(teamId, NOW));
  return values;
}

function memoryStorage(seedValues = new Map(), { failPutKey, initialAlarm = null } = {}) {
  let values = new Map([...seedValues].map(([key, value]) => [key, structuredClone(value)]));
  let alarm = initialAlarm;
  let queue = Promise.resolve();
  return {
    snapshot: () => new Map([...values].map(([key, value]) => [key, structuredClone(value)])),
    alarm: () => alarm,
    transaction(callback) {
      const operation = async () => {
        const working = new Map([...values].map(([key, value]) => [key, structuredClone(value)]));
        let nextAlarm = alarm;
        const transaction = {
          async getAlarm() { return nextAlarm; },
          async setAlarm(value) {
            if (failPutKey === "alarm") throw new Error("simulated storage failure");
            nextAlarm = value;
          },
          async deleteAlarm() { nextAlarm = null; },
          async get(key) { return working.has(key) ? structuredClone(working.get(key)) : undefined; },
          async put(key, value) {
            if (key === failPutKey) throw new Error("simulated storage failure");
            working.set(key, structuredClone(value));
          },
        };
        const result = await callback(transaction);
        values = working;
        alarm = nextAlarm;
        return result;
      };
      const result = queue.then(operation);
      queue = result.catch(() => {});
      return result;
    },
  };
}

function action(kind, changes = {}) {
  const teamId = changes.teamId ?? "A";
  const actor = changes.actor ?? (["startInterference", "startFinalTransmission", "startStopWaveEffect"].includes(kind) ? staffActor
    : kind === "confirmInterferenceCleared" ? operatorActor : arActor(teamId));
  return { kind, requestId: randomUUID(), sessionId: SESSION_ID, actor,
    ...(kind === "confirmInterferenceCleared" || kind === "interferenceRemovalPresented" || kind === "finalPuzzleCompleted" ? { teamId } : {}),
    ...changes };
}

function stepAction(targetStep = 2, changes = {}) {
  return action("setFinalPuzzleStep", { actor: staffActor, teamId: "A", targetStep, ...changes });
}

function stepSeed(changes = {}) {
  const initial = seed({ phase: "INTERFERENCE", ...changes });
  const team = initial.get("team_state:A");
  initial.set("team_state:A", { ...team, interferenceCleared: true, finalPuzzleUnlocked: true });
  return initial;
}

const connectedAr = () => ({ targetArConnected: true, participatingTeamIds: TEAM_IDS });

test("step overrides save a command version, never an intermediate Step, and reveal coordinates only at Step 3", async () => {
  for (const targetStep of [1, 2, 3]) {
    const initial = stepSeed();
    const storage = memoryStorage(initial);
    const request = stepAction(targetStep);
    const result = await executeGameAction(storage, request, NOW, connectedAr);
    assert.equal(result.response.ok, true);
    assert.equal(result.response.stateVersion, 5);
    assert.deepEqual(Object.keys(result.session).sort(), Object.keys(initial.get("game_session_state")).sort());
    const instruction = createGameActionEventDelivery(result.events[0]);
    assert.equal(isMessage(instruction.message), true);
    assert.equal(instruction.message.type, "FINAL_PUZZLE_STEP_SET");
    assert.deepEqual(instruction.message.payload, { overrideRequestId: request.requestId, step: targetStep });
    assert.deepEqual(instruction.audiences, [{ scope: "team", teamId: "A", roles: ["AR"] }]);
    const reply = createGameActionResultMessage(request, result.response, NOW);
    assert.equal(isMessage(reply), true);
    assert.equal(reply.type, "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED_RESULT");
    assert.equal(reply.teamId, null);
    assert.deepEqual(reply.payload, { ok: true, teamId: "A", targetStep });
    const savedTeam = storage.snapshot().get("team_state:A");
    assert.deepEqual(savedTeam, { ...initial.get("team_state:A"), coordinatesRevealed: targetStep === 3 });
    assert.equal(result.events.filter(({ kind }) => kind === "finalPuzzleCompletionConfirmed").length, targetStep === 3 ? 1 : 0);
    for (const teamId of ["B", "C", "D"]) assert.deepEqual(storage.snapshot().get(`team_state:${teamId}`), initial.get(`team_state:${teamId}`));
    const audit = createGameActionAuditEntries(request, result);
    assert.equal(audit[0].payload, undefined);
    assert.equal(audit.some(({ type }) => type === "FINAL_PUZZLE_STEP_SET"), true);
    assert.equal(JSON.stringify(audit).includes("correct_ra"), false);
  }
});

test("step rescue requires an active unlocked INTERFERENCE team and a connected AR", async () => {
  for (const status of ["WAITING", "ACTIVE", "FINISHED"]) {
    for (const phase of ["OBSERVATION", "ANALYSIS", "INTERFERENCE", "FINAL_TRANSMISSION", "FINISHED"]) {
      const initial = stepSeed({ status, phase });
      const storage = memoryStorage(initial);
      const result = await executeGameAction(storage, stepAction(), NOW, connectedAr);
      const allowed = status === "ACTIVE" && phase === "INTERFERENCE";
      assert.equal(result.response.ok, allowed, `${status}/${phase}`);
      if (!allowed) assert.deepEqual(storage.snapshot().get("game_session_state"), initial.get("game_session_state"));
    }
  }
  for (const scenario of ["locked", "cleared", "offline", "invalid-step"]) {
    const initial = stepSeed();
    if (scenario === "locked") initial.get("team_state:A").finalPuzzleUnlocked = false;
    if (scenario === "cleared") initial.get("game_session_state").gameClearedAt = NOW;
    const storage = memoryStorage(initial);
    const result = await executeGameAction(storage, stepAction(scenario === "invalid-step" ? 0 : 2), NOW,
      () => ({ targetArConnected: scenario !== "offline" }));
    assert.equal(result.response.code, "INVALID_STATE", scenario);
    assert.deepEqual(result.events, []);
    assert.deepEqual(storage.snapshot().get("team_state:A"), initial.get("team_state:A"));
  }
});

test("only unscoped Staff/operator actors from the same session can issue Step rescue", async () => {
  for (const actor of [staffActor, operatorActor]) {
    const result = await executeGameAction(memoryStorage(stepSeed()), stepAction(2, { actor }), NOW, connectedAr);
    assert.equal(result.response.ok, true);
  }
  for (const actor of [arActor(), { ...staffActor, teamId: "A" }, { ...staffActor, sessionId: "other" }, { ...operatorActor, teamId: "A" }]) {
    const initial = stepSeed();
    const storage = memoryStorage(initial);
    const result = await executeGameAction(storage, stepAction(2, { actor }), NOW, connectedAr);
    assert.equal(result.response.code, "FORBIDDEN");
    assert.deepEqual(storage.snapshot(), initial);
  }
});

test("completed teams cannot roll back, while a new Step 3 command does not repeat the Web completion", async () => {
  const initial = stepSeed();
  initial.get("team_state:A").coordinatesRevealed = true;
  initial.get("team_state:A").ready = true;
  const storage = memoryStorage(initial);
  for (const targetStep of [1, 2]) {
    assert.equal((await executeGameAction(storage, stepAction(targetStep), NOW, connectedAr)).response.code, "INVALID_STATE");
  }
  const result = await executeGameAction(storage, stepAction(3), NOW, connectedAr);
  assert.equal(result.response.ok, true);
  assert.deepEqual(result.events.map(({ kind }) => kind), ["finalPuzzleStepSet"]);
  assert.deepEqual(storage.snapshot().get("team_state:A"), initial.get("team_state:A"));
});

test("stored Step results replay without an AR and a changed target/actor is a CONFLICT", async () => {
  const storage = memoryStorage(stepSeed());
  const offlineRequest = stepAction();
  const rejected = await executeGameAction(storage, offlineRequest, NOW);
  assert.equal(rejected.response.code, "INVALID_STATE");
  const rejectedReplay = await executeGameAction(storage, offlineRequest, NOW, connectedAr);
  assert.equal(rejectedReplay.replayed, true);
  assert.equal(rejectedReplay.response.code, "INVALID_STATE");
  const request = stepAction();
  const accepted = await executeGameAction(storage, request, NOW, connectedAr);
  const replay = await executeGameAction(storage, request, NOW, () => { throw new Error("Replay must not check connection"); });
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.response, accepted.response);
  assert.deepEqual(replay.events, []);
  const replayAudit = createGameActionAuditEntries(request, replay);
  assert.equal(replayAudit.length, 1);
  assert.equal(replayAudit[0].outcome, "NOOP");
  for (const change of [{ targetStep: 3 }, { teamId: "B" }, { actor: operatorActor }]) {
    assert.equal((await executeGameAction(storage, { ...request, ...change }, NOW, connectedAr)).response.code, "CONFLICT");
  }
});

test("concurrent normal completion, new overrides and resends publish completion once", async () => {
  for (const normalFirst of [false, true]) {
    const storage = memoryStorage(stepSeed());
    const request = stepAction(3);
    const normal = action("finalPuzzleCompleted");
    const requests = normalFirst ? [normal, request, request, stepAction(3)] : [request, request, normal, stepAction(3)];
    const results = await Promise.all(requests.map((input) => executeGameAction(storage, input, NOW, connectedAr)));
    assert.equal(results.every(({ response }) => response.ok), true);
    assert.equal(results.flatMap(({ events }) => events).filter(({ kind }) => kind === "finalPuzzleCompletionConfirmed").length, 1);
    assert.equal(results.flatMap(({ events }) => events).filter(({ kind }) => kind === "finalPuzzleStepSet").length, 2);
    assert.equal(storage.snapshot().get("team_state:A").coordinatesRevealed, true);
  }
});

test("saving a Step override rolls back its coordinate unlock and version on failure", async () => {
  const initial = stepSeed();
  const request = stepAction(3);
  const storage = memoryStorage(initial, { failPutKey: `processed_request:${request.requestId}` });
  await assert.rejects(executeGameAction(storage, request, NOW, connectedAr), /simulated storage failure/);
  assert.deepEqual(storage.snapshot(), initial);
});

test("force clear unlocks without AR or D1, preserves other progress, and late AR completion emits no effects", async () => {
  for (const actor of [staffActor, operatorActor]) {
    const initial = seed({ phase: "INTERFERENCE" });
    initial.get("game_session_state").interferenceEndsAt = "2099-01-01T00:00:00.000Z";
    const storage = memoryStorage(initial);
    const request = action("forceClearInterference", { actor, teamId: "A" });
    const cleared = await executeGameAction(storage, request, NOW);
    assert.equal(cleared.response.ok, true);
    assert.equal(cleared.response.stateVersion, 5);
    assert.deepEqual(cleared.events.map(({ kind }) => kind), [
      "interferenceCleared", "teamInterferenceCompleted", "finalPuzzleUnlocked",
    ]);
    assert.equal(cleared.events.map(createGameActionEventDelivery).every(({ message }) => isMessage(message)), true);
    assert.deepEqual(storage.snapshot().get("team_state:A"), {
      ...initial.get("team_state:A"), interferenceCleared: true, finalPuzzleUnlocked: true,
    });
    assert.equal(cleared.session.interferenceEndsAt, initial.get("game_session_state").interferenceEndsAt);
    for (const teamId of ["B", "C", "D"]) assert.deepEqual(storage.snapshot().get(`team_state:${teamId}`), initial.get(`team_state:${teamId}`));
    for (const input of [request, { ...request, requestId: randomUUID() }, action("interferenceRemovalPresented")]) {
      const result = await executeGameAction(storage, input, NOW);
      assert.equal(result.response.ok, true);
      assert.equal(result.changed, false);
      assert.deepEqual(result.events, []);
    }
  }
});

test("force clear completes an already-cleared team and dims only after the last team unlocks", async () => {
  const storage = memoryStorage(seed({ phase: "INTERFERENCE" }));
  await executeGameAction(storage, action("confirmInterferenceCleared"), NOW);
  for (const teamId of ["A", "B", "C", "D"]) {
    const result = await executeGameAction(storage, action("forceClearInterference", { actor: staffActor, teamId }), NOW);
    assert.equal(result.response.ok, true);
    assert.equal(result.events.some(({ kind }) => kind === "allTeamsInterferenceCompleted"), teamId === "D");
  }
  const repeated = await executeGameAction(storage, action("forceClearInterference", { actor: staffActor, teamId: "D" }), NOW);
  assert.deepEqual(repeated.events, []);
});

test("force clear rejects wrong actors, inactive phases and stop-wave/clear states; a failed save rolls back", async () => {
  for (const [changes, actor, code] of [
    [{ phase: "ANALYSIS" }, staffActor, "INVALID_STATE"],
    [{ phase: "FINAL_TRANSMISSION" }, staffActor, "INVALID_STATE"],
    [{ phase: "FINISHED" }, staffActor, "INVALID_STATE"],
    [{ status: "FINISHED" }, staffActor, "INVALID_STATE"],
    [{}, arActor(), "FORBIDDEN"],
    [{}, { ...staffActor, sessionId: "other" }, "FORBIDDEN"],
    [{ gameClearedAt: NOW }, staffActor, "INVALID_STATE"],
    [{ stopWaveEffectStartedAt: NOW }, staffActor, "INVALID_STATE"],
  ]) {
    const initial = seed({ phase: "INTERFERENCE" });
    Object.assign(initial.get("game_session_state"), changes);
    const storage = memoryStorage(initial);
    const result = await executeGameAction(storage, action("forceClearInterference", { actor, teamId: "A" }), NOW);
    assert.equal(result.response.code, code);
    assert.deepEqual(result.events, []);
    assert.deepEqual(storage.snapshot().get("team_state:A"), initial.get("team_state:A"));
  }
  const initial = seed({ phase: "INTERFERENCE" });
  const request = action("forceClearInterference", { actor: staffActor, teamId: "A" });
  const storage = memoryStorage(initial, { failPutKey: `processed_request:${request.requestId}` });
  await assert.rejects(executeGameAction(storage, request, NOW), /simulated storage failure/);
  assert.deepEqual(storage.snapshot(), initial);
});

async function prepareTeamForRemoval(storage, teamId = "A") {
  const start = await executeGameAction(storage, action("startInterference"), NOW);
  assert.equal(start.response.ok, true);
  await executeGameAction(storage, action("confirmInterferenceCleared", { teamId }), NOW);
}

test("stop-wave reservation saves its schedule, request result and Alarm together", async () => {
  const initial = seed({ phase: "FINAL_TRANSMISSION" });
  initial.get("team_state:A").ready = true;
  const storage = memoryStorage(initial);
  const request = action("startStopWaveEffect");
  const reservation = await executeGameAction(storage, request, NOW);
  // 7 s for NOVA's "停止波の送信を開始します。3、2、1……送信！", then the 15 s effect.
  const schedule = { startedAt: "2026-10-24T00:00:07.000Z", endsAt: "2026-10-24T00:00:22.000Z" };
  assert.deepEqual(reservation.response, { ok: true, stateVersion: 5, stopWave: schedule });
  assert.deepEqual(Object.keys(storage.snapshot().get("game_session_state")).sort(), [
    ...Object.keys(initial.get("game_session_state")), "stopWaveEffectStartedAt", "stopWaveEffectEndsAt",
  ].sort());
  assert.equal(storage.snapshot().get("team_state:A").result, null);
  assert.equal(storage.alarm(), Date.parse(schedule.endsAt));
  assert.deepEqual(storage.snapshot().get(`processed_request:${request.requestId}`).response, reservation.response);
  const reply = createGameActionResultMessage(request, reservation.response, NOW);
  assert.equal(isMessage(reply), true);
  assert.equal(reply.type, "STOP_WAVE_EFFECT_REQUESTED_RESULT");
  assert.deepEqual(reply.payload, { ok: true, started: true, ...schedule });
  const delivery = createGameActionEventDelivery(reservation.events[0]);
  assert.equal(reservation.events.length, 1);
  assert.equal(isMessage(delivery.message), true);
  assert.equal(delivery.message.type, "STOP_WAVE_EFFECT_STARTED");
  assert.deepEqual(delivery.message.payload, { started: true, ...schedule });
  assert.deepEqual(delivery.audiences, [{ scope: "session", roles: ["PARTICIPANT_WEB", "STAFF_WEB", "AR"] }]);
});

test("stop-wave retries, concurrent requests and changed timing config retain the original schedule", async () => {
  const storage = memoryStorage(seed({ phase: "FINAL_TRANSMISSION" }));
  const request = action("startStopWaveEffect");
  const [first, replay, second] = await Promise.all([
    executeGameAction(storage, request, NOW),
    executeGameAction(storage, request, "2026-10-24T00:00:05.000Z", { startDelayMs: 9_000, durationMs: 99_000 }),
    executeGameAction(storage, action("startStopWaveEffect"), "2026-10-24T00:00:06.000Z"),
  ]);
  assert.deepEqual(replay.response, first.response);
  assert.deepEqual(second.response, first.response);
  assert.equal(replay.replayed, true);
  assert.equal([first, replay, second].flatMap(({ events }) => events).length, 1);
  assert.equal(storage.alarm(), Date.parse(first.response.stopWave.endsAt));
  assert.equal(storage.snapshot().get("game_session_state").stateVersion, 5);
  const conflict = await executeGameAction(storage, { ...request, actor: { ...staffActor, principalId: "other-staff" } }, NOW);
  assert.equal(conflict.response.code, "CONFLICT");
});

test("Staff and the integration operator can reserve a stop wave only after final transmission preparation", async () => {
  for (const status of ["WAITING", "ACTIVE", "FINISHED"]) {
    for (const phase of ["OBSERVATION", "ANALYSIS", "INTERFERENCE", "FINAL_TRANSMISSION", "FINISHED"]) {
      const storage = memoryStorage(seed({ status, phase }));
      const result = await executeGameAction(storage, action("startStopWaveEffect"), NOW);
      assert.equal(result.response.ok, status === "ACTIVE" && phase === "FINAL_TRANSMISSION", `${status}/${phase}`);
      if (!result.response.ok) assert.equal(result.response.code, "INVALID_STATE");
    }
  }
  for (const actor of [arActor(), { ...operatorActor, teamId: "A" }, { ...operatorActor, sessionId: "other" }, { ...staffActor, sessionId: "other" }]) {
    const storage = memoryStorage(seed({ phase: "FINAL_TRANSMISSION" }));
    assert.equal((await executeGameAction(storage, action("startStopWaveEffect", { actor }), NOW)).response.code, "FORBIDDEN");
    assert.equal(storage.alarm(), null);
  }
});

test("reservation failure rolls back both state and Alarm, and an earlier HELLO Alarm is preserved", async () => {
  for (const fail of ["alarm", "request"]) {
    const request = action("startStopWaveEffect");
    const storage = memoryStorage(seed({ phase: "FINAL_TRANSMISSION" }), {
      failPutKey: fail === "alarm" ? "alarm" : `processed_request:${request.requestId}`,
    });
    const before = storage.snapshot();
    await assert.rejects(executeGameAction(storage, request, NOW), /simulated storage failure/);
    assert.deepEqual(storage.snapshot(), before);
    assert.equal(storage.alarm(), null);
  }
  const early = Date.parse(NOW) + 1_000;
  const storage = memoryStorage(seed({ phase: "FINAL_TRANSMISSION" }), { initialAlarm: early });
  await executeGameAction(storage, action("startStopWaveEffect"), NOW);
  assert.equal(storage.alarm(), early);
});

test("deadline recovery clears all teams once regardless of readiness and retains the formal session", async () => {
  const initial = seed({ phase: "FINAL_TRANSMISSION" });
  initial.get("team_state:A").ready = true;
  const storage = memoryStorage(initial);
  const request = action("startStopWaveEffect");
  const reservation = await executeGameAction(storage, request, NOW);
  const endsAt = reservation.response.stopWave.endsAt;
  assert.deepEqual(await reconcileGameDeadlines(storage, [], "2026-10-24T00:00:21.999Z"), []);
  await storage.transaction(async (tx) => {
    await tx.put("team_state:A", { ...await tx.get("team_state:A"), ready: false });
    await tx.put("team_state:B", { ...await tx.get("team_state:B"), ready: true });
  });
  const events = await reconcileGameDeadlines(storage, [], "2026-10-24T00:00:22.000Z");
  const completed = storage.snapshot().get("game_session_state");
  assert.equal(completed.phase, "FINISHED");
  assert.equal(completed.status, "ACTIVE");
  assert.equal(completed.gameClearedAt, endsAt);
  assert.equal(completed.stateVersion, 6);
  assert.equal(storage.snapshot().get("team_state:A").result, "CLEARED");
  for (const teamId of ["B", "C", "D"]) assert.equal(storage.snapshot().get(`team_state:${teamId}`).result, "CLEARED");
  assert.equal(storage.snapshot().get("team_state:A").ready, false);
  assert.equal(storage.snapshot().get("team_state:B").ready, true);
  const delivery = createGameActionEventDelivery(events[0]);
  assert.equal(isMessage(delivery.message), true);
  assert.equal(delivery.message.type, "GAME_CLEARED");
  assert.deepEqual(delivery.message.payload, { clearedAt: endsAt });
  assert.deepEqual(delivery.audiences, [{ scope: "session", roles: ["PARTICIPANT_WEB", "STAFF_WEB"] }]);
  assert.equal(storage.alarm(), null);
  assert.deepEqual(await reconcileGameDeadlines(storage, [], "2026-10-24T00:01:00.000Z"), []);
  assert.equal(storage.snapshot().get("game_session_state").stateVersion, 6);
  const replay = await executeGameAction(storage, request, "2026-10-24T00:01:00.000Z");
  assert.deepEqual(replay.response, reservation.response);
  const repeated = await executeGameAction(storage, action("startStopWaveEffect"), "2026-10-24T00:01:00.000Z");
  assert.deepEqual(repeated.response.stopWave, reservation.response.stopWave);
  assert.deepEqual(repeated.events, []);
});

test("recovery restores a missing Alarm, chooses the earliest deadline and rolls back a failed completion", async () => {
  const original = memoryStorage(seed({ phase: "FINAL_TRANSMISSION" }));
  const reservation = await executeGameAction(original, action("startStopWaveEffect"), NOW);
  const recovered = memoryStorage(original.snapshot());
  const hello = Date.parse(NOW) + 3_000;
  assert.deepEqual(await reconcileGameDeadlines(recovered, [hello], NOW), []);
  assert.equal(recovered.alarm(), hello);
  await reconcileGameDeadlines(recovered, [], "2026-10-24T00:00:03.000Z");
  assert.equal(recovered.alarm(), Date.parse(reservation.response.stopWave.endsAt));
  const failing = memoryStorage(recovered.snapshot(), { failPutKey: "team_state:B", initialAlarm: recovered.alarm() });
  const before = failing.snapshot();
  await assert.rejects(reconcileGameDeadlines(failing, [], "2026-10-24T00:00:22.000Z"), /simulated storage failure/);
  assert.deepEqual(failing.snapshot(), before);
  assert.equal(failing.alarm(), recovered.alarm());
  assert.equal((await reconcileGameDeadlines(recovered, [], "2026-10-24T00:00:22.000Z")).length, 1);
});

test("final transmission preserves team progress and prepares Web/AR without starting an effect", async () => {
  const initial = seed({ phase: "INTERFERENCE" });
  Object.assign(initial.get("team_state:A"), {
    wavelength: 590, sync: "High", interferenceCleared: true,
    finalPuzzleUnlocked: true, coordinatesRevealed: true, ready: true,
  });
  const storage = memoryStorage(initial);
  const request = action("startFinalTransmission");
  const result = await executeGameAction(storage, request, NOW);
  assert.deepEqual(result.response, { ok: true, stateVersion: 5 });
  assert.equal(result.changed, true);
  assert.equal(storage.snapshot().get("game_session_state").phase, "FINAL_TRANSMISSION");
  for (const teamId of ["A", "B", "C", "D"]) {
    assert.deepEqual(storage.snapshot().get(`team_state:${teamId}`), initial.get(`team_state:${teamId}`));
  }
  const response = createGameActionResultMessage(request, result.response, NOW);
  assert.equal(isMessage(response), true);
  assert.equal(response.type, "FINAL_TRANSMISSION_REQUESTED_RESULT");
  assert.equal(response.requestId, request.requestId);
  assert.deepEqual(response.payload, { ok: true, phase: "FINAL_TRANSMISSION" });
  assert.equal(result.events.length, 1);
  const delivery = createGameActionEventDelivery(result.events[0]);
  assert.equal(isMessage(delivery.message), true);
  assert.equal(delivery.message.type, "FINAL_TRANSMISSION_STARTED");
  assert.equal(delivery.message.teamId, null);
  assert.equal(Object.hasOwn(delivery.message, "requestId"), false);
  assert.deepEqual(delivery.audiences, [{ scope: "session", roles: ["PARTICIPANT_WEB", "STAFF_WEB", "AR"] }]);
  assert.equal(storage.snapshot().get("game_session_state").gameClearedAt, undefined);
});

test("final transmission accepts only active interference or an already prepared active session", async () => {
  for (const status of ["WAITING", "ACTIVE", "FINISHED"]) {
    for (const phase of ["OBSERVATION", "ANALYSIS", "INTERFERENCE", "FINAL_TRANSMISSION", "FINISHED"]) {
      const storage = memoryStorage(seed({ status, phase }));
      const result = await executeGameAction(storage, action("startFinalTransmission"), NOW);
      const allowed = status === "ACTIVE" && ["INTERFERENCE", "FINAL_TRANSMISSION"].includes(phase);
      assert.equal(result.response.ok, allowed, `${status}/${phase}`);
      assert.equal(result.changed, allowed && phase === "INTERFERENCE");
      if (!allowed) assert.equal(result.response.code, "INVALID_STATE");
      assert.equal(storage.snapshot().get("game_session_state").phase, allowed ? "FINAL_TRANSMISSION" : phase);
    }
  }
  const initial = seed({ phase: "FINAL_TRANSMISSION" });
  initial.get("game_session_state").gameClearedAt = NOW;
  const storage = memoryStorage(initial);
  const result = await executeGameAction(storage, action("startFinalTransmission"), NOW);
  assert.deepEqual(result.response, { ok: false, stateVersion: 4, code: "INVALID_STATE" });
  assert.deepEqual(storage.snapshot().get("game_session_state"), initial.get("game_session_state"));
});

test("final transmission cannot be invoked by AR, a team-scoped operator, or another session", async () => {
  for (const actor of [arActor(), { ...operatorActor, teamId: "A" }, { ...operatorActor, sessionId: "other" }, { ...staffActor, teamId: "A" }, { ...staffActor, sessionId: "other" }]) {
    const storage = memoryStorage(seed({ phase: "INTERFERENCE" }));
    const before = storage.snapshot();
    const result = await executeGameAction(storage, action("startFinalTransmission", { actor }), NOW);
    assert.equal(result.response.code, "FORBIDDEN");
    assert.deepEqual(storage.snapshot(), before);
  }
});

test("the integration operator uses the same final transmission and stop-wave schedule, including retries", async () => {
  const storage = memoryStorage(seed({ phase: "INTERFERENCE" }));
  const final = await executeGameAction(storage, action("startFinalTransmission", { actor: operatorActor }), NOW);
  assert.equal(final.response.ok, true);
  assert.equal(final.session.phase, "FINAL_TRANSMISSION");
  const request = action("startStopWaveEffect", { actor: operatorActor });
  const reserved = await executeGameAction(storage, request, NOW);
  assert.equal(reserved.response.ok, true);
  assert.equal(reserved.events[0].kind, "stopWaveEffectStarted");
  assert.equal(storage.alarm(), Date.parse(reserved.response.stopWave.endsAt));
  const replay = await executeGameAction(storage, request, "2026-10-28T00:00:00.000Z");
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.response, reserved.response);
  assert.deepEqual(replay.events, []);
});

test("concurrent final transmission requests and retries change the phase and emit events only once", async () => {
  const storage = memoryStorage(seed({ phase: "INTERFERENCE" }));
  const request = action("startFinalTransmission");
  const executions = await Promise.all([
    executeGameAction(storage, request, NOW),
    executeGameAction(storage, request, NOW),
    executeGameAction(storage, action("startFinalTransmission"), NOW),
  ]);
  assert.equal(executions.every(({ response }) => response.ok), true);
  assert.deepEqual(executions[1].response, executions[0].response);
  assert.equal(executions[1].replayed, true);
  assert.equal(executions.filter(({ changed }) => changed).length, 1);
  assert.equal(executions.flatMap(({ events }) => events).length, 1);
  assert.equal(storage.snapshot().get("game_session_state").stateVersion, 5);
});

test("final transmission rolls back the phase when recording the request fails", async () => {
  const request = action("startFinalTransmission");
  const storage = memoryStorage(seed({ phase: "INTERFERENCE" }), { failPutKey: `processed_request:${request.requestId}` });
  const before = storage.snapshot();
  await assert.rejects(executeGameAction(storage, request, NOW), /simulated storage failure/);
  assert.deepEqual(storage.snapshot(), before);
});

test("game actions persist the ordered flow and target only the intended roles", async () => {
  const storage = memoryStorage(seed());
  const startAction = action("startInterference");
  const start = await executeGameAction(storage, startAction, NOW);
  assert.equal(start.response.ok, true);
  assert.equal(start.changed, true);
  assert.equal(start.response.stateVersion, 5);
  assert.equal(isMessage(createGameActionResultMessage(startAction, start.response, NOW)), true);
  const startDelivery = createGameActionEventDelivery(start.events[0]);
  assert.deepEqual(startDelivery.audiences, [{ scope: "session", roles: ["PARTICIPANT_WEB", "STAFF_WEB", "AR", "HARDWARE"] }]);
  assert.equal(isMessage(startDelivery.message), true);
  assert.equal(startDelivery.message.type, "INTERFERENCE_STARTED");

  const cleared = await executeGameAction(storage, action("confirmInterferenceCleared"), NOW);
  assert.equal(cleared.response.ok, true);
  assert.equal(cleared.response.stateVersion, 6);
  const clearedDelivery = createGameActionEventDelivery(cleared.events[0]);
  assert.equal(clearedDelivery.message.type, "INTERFERENCE_CLEARED");
  assert.equal(isMessage(clearedDelivery.message), true);
  assert.deepEqual(clearedDelivery.audiences, [{ scope: "team", teamId: "A", roles: ["AR"] }]);

  const removalAction = action("interferenceRemovalPresented");
  const unlocked = await executeGameAction(storage, removalAction, NOW);
  assert.equal(unlocked.response.ok, true);
  const removalResult = createGameActionResultMessage(removalAction, unlocked.response, NOW);
  assert.equal(removalResult.type, "INTERFERENCE_REMOVAL_PRESENTED_RESULT");
  assert.equal(isMessage(removalResult), true);
  assert.equal(unlocked.events.map((event) => event.kind).join(","), "teamInterferenceCompleted,finalPuzzleUnlocked");
  const unlockedDeliveries = unlocked.events.map(createGameActionEventDelivery);
  assert.equal(unlockedDeliveries.every(({ message }) => isMessage(message)), true);
  assert.equal(unlocked.events.some((event) => JSON.stringify(event).includes("coordinates")), false);
  assert.equal(storage.snapshot().get("team_state:A").finalPuzzleUnlocked, true);

  const completionAction = action("finalPuzzleCompleted");
  const completed = await executeGameAction(storage, completionAction, NOW);
  assert.equal(completed.response.ok, true);
  assert.equal(createGameActionResultMessage(completionAction, completed.response, NOW).type, "FINAL_PUZZLE_COMPLETED_RESULT");
  assert.equal(isMessage(createGameActionResultMessage(completionAction, completed.response, NOW)), true);
  const completionDelivery = createGameActionEventDelivery(completed.events[0]);
  assert.equal(isMessage(completionDelivery.message), true);
  assert.deepEqual(completionDelivery.audiences, [
    { scope: "team", teamId: "A", roles: ["PARTICIPANT_WEB"] },
    { scope: "session", roles: ["STAFF_WEB"] },
  ]);
  assert.equal(storage.snapshot().get("team_state:A").coordinatesRevealed, true);
  assert.equal(storage.snapshot().get("game_session_state").stateVersion, 8);
});

test("out-of-order and wrong-team/session actions cannot partially advance state", async () => {
  const storage = memoryStorage(seed());
  const before = storage.snapshot();
  const earlyRemovalRequest = action("interferenceRemovalPresented");
  const earlyRemoval = await executeGameAction(storage, earlyRemovalRequest, NOW);
  assert.deepEqual(earlyRemoval.response, { ok: false, stateVersion: 4, code: "INVALID_STATE" });
  assert.equal(earlyRemoval.events.length, 0);
  assert.equal(storage.snapshot().get("game_session_state").stateVersion, 4);
  assert.equal(storage.snapshot().get("team_state:A").finalPuzzleUnlocked, false);
  assert.equal(storage.snapshot().has(`processed_request:${earlyRemovalRequest.requestId}`), true);
  assert.equal(before.get("game_session_state").phase, "ANALYSIS");

  const wrongTeam = await executeGameAction(storage, action("interferenceRemovalPresented", { actor: arActor("B") }), NOW);
  assert.deepEqual(wrongTeam.response, { ok: false, stateVersion: 4, code: "FORBIDDEN" });
  assert.equal(storage.snapshot().get("game_session_state").stateVersion, 4);

  const wrongSession = await executeGameAction(storage, action("finalPuzzleCompleted", { sessionId: "other-session", actor: arActor("A", "other-session") }), NOW);
  assert.deepEqual(wrongSession.response, { ok: false, stateVersion: 4, code: "SESSION_NOT_FOUND" });
  assert.equal(storage.snapshot().get("game_session_state").stateVersion, 4);
});

test("same request is serialized, returns its cached result, and never repeats events", async () => {
  const storage = memoryStorage(seed());
  const request = action("startInterference");
  const [first, second] = await Promise.all([
    executeGameAction(storage, request, NOW),
    executeGameAction(storage, request, NOW),
  ]);
  assert.equal(first.response.ok, true);
  assert.equal(first.events.length, 1);
  assert.equal(second.replayed, true);
  assert.deepEqual(second.response, first.response);
  assert.equal(second.events.length, 0);
  assert.equal(storage.snapshot().get("game_session_state").stateVersion, 5);

  const conflictingReuse = await executeGameAction(storage, { ...request, kind: "confirmInterferenceCleared", teamId: "A", actor: operatorActor }, NOW);
  assert.deepEqual(conflictingReuse.response, { ok: false, stateVersion: 5, code: "CONFLICT" });
  assert.equal(conflictingReuse.events.length, 0);
  assert.equal(storage.snapshot().get("game_session_state").stateVersion, 5);
});

test("different request IDs do not repeat an already-completed transition", async () => {
  const storage = memoryStorage(seed());
  await executeGameAction(storage, action("startInterference"), NOW);
  const secondStart = await executeGameAction(storage, action("startInterference"), NOW);
  assert.equal(secondStart.response.ok, true);
  assert.equal(secondStart.changed, false);
  assert.equal(secondStart.response.stateVersion, 5);
  assert.equal(secondStart.events.length, 0);
  assert.equal(storage.snapshot().get("game_session_state").stateVersion, 5);
});

test("an invalid-state result remains stable if the game advances before the client retries", async () => {
  const storage = memoryStorage(seed());
  const removalRequest = action("interferenceRemovalPresented");
  const rejected = await executeGameAction(storage, removalRequest, NOW);
  assert.equal(rejected.response.ok, false);
  assert.equal(rejected.response.code, "INVALID_STATE");

  await prepareTeamForRemoval(storage);
  const retry = await executeGameAction(storage, removalRequest, NOW);
  assert.equal(retry.replayed, true);
  assert.deepEqual(retry.response, rejected.response);
  assert.equal(retry.events.length, 0);
  assert.equal(storage.snapshot().get("team_state:A").finalPuzzleUnlocked, false);

  const freshRequest = await executeGameAction(storage, action("interferenceRemovalPresented"), NOW);
  assert.equal(freshRequest.response.ok, true);
  assert.equal(storage.snapshot().get("team_state:A").finalPuzzleUnlocked, true);
});

test("storage failure rolls back both game state and the processed request", async () => {
  const initial = seed();
  const request = action("startInterference");
  const storage = memoryStorage(initial, { failPutKey: `processed_request:${request.requestId}` });
  const before = storage.snapshot();
  await assert.rejects(executeGameAction(storage, request, NOW), /simulated storage failure/);
  assert.deepEqual(storage.snapshot(), before);
});

test("the all-team hardware event is emitted only by the final team's first unlock", async () => {
  const storage = memoryStorage(seed({ phase: "INTERFERENCE" }));
  for (const teamId of ["A", "B", "C"]) {
    const team = storage.snapshot().get(`team_state:${teamId}`);
    await storage.transaction(async (transaction) => transaction.put(`team_state:${teamId}`, {
      ...team, interferenceCleared: true, finalPuzzleUnlocked: true, updatedAt: NOW,
    }));
  }
  const lastTeamBefore = storage.snapshot().get("team_state:D");
  await storage.transaction(async (transaction) => transaction.put("team_state:D", {
    ...lastTeamBefore, interferenceCleared: true, updatedAt: NOW,
  }));
  const finalTeam = await executeGameAction(storage, action("interferenceRemovalPresented", { teamId: "D" }), NOW);
  assert.equal(finalTeam.response.ok, true);
  assert.deepEqual(finalTeam.events.map((event) => event.kind), [
    "teamInterferenceCompleted", "finalPuzzleUnlocked", "allTeamsInterferenceCompleted",
  ]);
  assert.equal(finalTeam.events.map(createGameActionEventDelivery).every(({ message }) => isMessage(message)), true);
  const retryWithNewId = await executeGameAction(storage, action("interferenceRemovalPresented", { teamId: "D" }), NOW);
  assert.equal(retryWithNewId.changed, false);
  assert.equal(retryWithNewId.events.length, 0);
});

test("integration preparation creates a fresh active Analysis session and refuses to reset progress", async () => {
  const storage = memoryStorage(new Map());
  const requestId = randomUUID();
  const prepared = await prepareIntegrationSession(storage, "ops-session", requestId, NOW);
  assert.equal(prepared.response.ok, true);
  assert.equal(prepared.changed, true);
  assert.equal(prepared.session.status, "ACTIVE");
  assert.equal(prepared.session.phase, "ANALYSIS");
  assert.equal(prepared.session.stateVersion, 1);
  assert.deepEqual(prepared.teams.map(({ teamId }) => teamId), ["A", "B", "C", "D"]);

  const retry = await prepareIntegrationSession(storage, "ops-session", requestId, "2026-10-25T00:00:00.000Z");
  assert.equal(retry.replayed, true);
  assert.equal(retry.changed, false);
  assert.deepEqual(retry.response, prepared.response);

  const collidingStart = action("startInterference", {
    requestId,
    sessionId: "ops-session",
    actor: { kind: "operator", principalId: "operator-ops", sessionId: "ops-session", teamId: null },
  });
  const conflict = await executeGameAction(storage, collidingStart, NOW);
  assert.equal(conflict.response.ok, false);
  assert.equal(conflict.response.code, "CONFLICT");
  assert.equal(storage.snapshot().get("game_session_state").phase, "ANALYSIS");

  const advancedRequest = action("startInterference", {
    sessionId: "ops-session",
    actor: { kind: "operator", principalId: "operator-ops", sessionId: "ops-session", teamId: null },
  });
  const started = await executeGameAction(storage, advancedRequest, NOW);
  assert.equal(started.response.ok, true, "the authenticated operator API uses the same interference transition");
  const before = storage.snapshot();
  const refused = await prepareIntegrationSession(storage, "ops-session", randomUUID(), NOW);
  assert.equal(refused.response.ok, false);
  assert.equal(refused.response.code, "INVALID_STATE");
  assert.deepEqual(storage.snapshot(), before);
});

test("the interference time limit moves every team to FINAL_TRANSMISSION once, at the deadline only", async () => {
  const endsAt = "2026-10-24T00:18:00.000Z";
  const initial = seed({ phase: "INTERFERENCE" });
  initial.get("game_session_state").interferenceEndsAt = endsAt;
  // A is ready, B is still on the middle puzzle, C/D never started: none of it is a condition.
  Object.assign(initial.get("team_state:A"), { interferenceCleared: true, finalPuzzleUnlocked: true, coordinatesRevealed: true, ready: true });
  const storage = memoryStorage(initial);
  const hello = Date.parse(NOW) + 10_000;

  assert.deepEqual(await reconcileGameDeadlines(storage, [hello], NOW), []);
  assert.equal(storage.alarm(), hello, "the HELLO timeout still comes first");
  assert.deepEqual(await reconcileGameDeadlines(storage, [], "2026-10-24T00:17:59.999Z"), []);
  assert.equal(storage.snapshot().get("game_session_state").phase, "INTERFERENCE");
  assert.equal(storage.alarm(), Date.parse(endsAt));

  const events = await reconcileGameDeadlines(storage, [], "2026-10-24T00:18:00.500Z");
  const session = storage.snapshot().get("game_session_state");
  assert.equal(session.phase, "FINAL_TRANSMISSION");
  assert.equal(session.finalTransmissionReason, "TIMEOUT");
  assert.equal(session.status, "ACTIVE");
  assert.equal(session.stateVersion, 5);
  assert.equal(session.stopWaveEffectStartedAt, undefined);
  assert.equal(session.gameClearedAt, undefined);
  for (const teamId of ["A", "B", "C", "D"]) {
    assert.deepEqual(storage.snapshot().get(`team_state:${teamId}`), initial.get(`team_state:${teamId}`));
  }
  assert.equal(events.length, 1);
  const delivery = createGameActionEventDelivery(events[0]);
  assert.equal(isMessage(delivery.message), true);
  assert.equal(delivery.message.type, "FINAL_TRANSMISSION_STARTED");
  assert.equal(delivery.message.stateVersion, 5);
  assert.deepEqual(delivery.message.payload, { phase: "FINAL_TRANSMISSION" });
  assert.deepEqual(delivery.audiences, [{ scope: "session", roles: ["PARTICIPANT_WEB", "STAFF_WEB", "AR"] }]);
  assert.equal(storage.alarm(), null);

  // A late or repeated Alarm, and a Staff request after the deadline, do not move or notify again.
  assert.deepEqual(await reconcileGameDeadlines(storage, [], "2026-10-24T00:19:00.000Z"), []);
  const staff = await executeGameAction(storage, action("startFinalTransmission"), "2026-10-24T00:19:00.000Z");
  assert.deepEqual(staff.response, { ok: true, stateVersion: 5 });
  assert.deepEqual(staff.events, []);
  assert.equal(storage.snapshot().get("game_session_state").stateVersion, 5);
  assert.equal(storage.snapshot().get("game_session_state").finalTransmissionReason, "TIMEOUT", "Staff retries must preserve the timeout reason");
});

test("the time limit does nothing after Staff started the final transmission or the session ended", async () => {
  const endsAt = "2026-10-24T00:18:00.000Z";
  const early = seed({ phase: "INTERFERENCE" });
  early.get("game_session_state").interferenceEndsAt = endsAt;
  const storage = memoryStorage(early);
  const staff = await executeGameAction(storage, action("startFinalTransmission"), NOW);
  assert.equal(staff.events.length, 1);
  assert.equal(storage.snapshot().get("game_session_state").finalTransmissionReason, "STAFF");
  assert.deepEqual(await reconcileGameDeadlines(storage, [], "2026-10-24T00:18:00.000Z"), []);
  assert.equal(storage.snapshot().get("game_session_state").stateVersion, 5);
  assert.equal(storage.alarm(), null);

  for (const changes of [{ status: "FINISHED" }, { gameClearedAt: NOW }, { phase: "FINISHED" }]) {
    const settled = seed({ phase: "INTERFERENCE" });
    Object.assign(settled.get("game_session_state"), { interferenceEndsAt: endsAt, ...changes });
    const before = structuredClone(settled.get("game_session_state"));
    const ended = memoryStorage(settled);
    assert.deepEqual(await reconcileGameDeadlines(ended, [], "2026-10-24T00:19:00.000Z"), []);
    assert.deepEqual(ended.snapshot().get("game_session_state"), before);
    assert.equal(ended.alarm(), null);
  }
});

test("every judged team READY shows the stop-wave button by itself, once, and Staff can still go first", async () => {
  const endsAt = "2026-10-24T00:18:00.000Z";
  const readyTeam = { interferenceCleared: true, finalPuzzleUnlocked: true, coordinatesRevealed: true, ready: true };
  const initial = seed({ phase: "INTERFERENCE" });
  initial.get("game_session_state").interferenceEndsAt = endsAt;
  Object.assign(initial.get("team_state:A"), readyTeam);
  Object.assign(initial.get("team_state:B"), readyTeam);
  const storage = memoryStorage(initial);

  // C joined and has not entered its coordinates: nothing moves.
  assert.deepEqual(await reconcileGameDeadlines(storage, [], NOW, ["A", "B", "C"]), []);
  assert.equal(storage.snapshot().get("game_session_state").phase, "INTERFERENCE");
  assert.equal(storage.alarm(), Date.parse(endsAt));
  // With no QR join record all four teams are judged, so C and D still hold it back.
  assert.deepEqual(await reconcileGameDeadlines(storage, [], NOW), []);

  // Only A and B joined: both are ready, so every team moves on before the time limit.
  const events = await reconcileGameDeadlines(storage, [], NOW, ["A", "B"]);
  const session = storage.snapshot().get("game_session_state");
  assert.equal(session.phase, "FINAL_TRANSMISSION");
  assert.equal(session.finalTransmissionReason, "ALL_READY");
  assert.equal(session.stateVersion, 5);
  assert.equal(session.stopWaveEffectStartedAt, undefined, "the stop wave itself still waits for Staff");
  assert.deepEqual(events.map(({ kind }) => kind), ["finalTransmissionStarted"]);
  assert.equal(createGameActionEventDelivery(events[0]).message.type, "FINAL_TRANSMISSION_STARTED");
  assert.equal(storage.alarm(), null, "the time limit no longer applies");

  // Repeats, the time limit and a late Staff request change nothing and keep the reason.
  assert.deepEqual(await reconcileGameDeadlines(storage, [], "2026-10-24T00:18:00.000Z", ["A", "B"]), []);
  const staff = await executeGameAction(storage, action("startFinalTransmission"), NOW);
  assert.deepEqual(staff.response, { ok: true, stateVersion: 5 });
  assert.equal(storage.snapshot().get("game_session_state").finalTransmissionReason, "ALL_READY");

  // Staff moving on first stays a Staff transition, even once the teams turn out to be ready.
  const allReady = seed({ phase: "INTERFERENCE" });
  for (const teamId of TEAM_IDS) Object.assign(allReady.get(`team_state:${teamId}`), readyTeam);
  const early = memoryStorage(allReady);
  await executeGameAction(early, action("startFinalTransmission"), NOW);
  assert.deepEqual(await reconcileGameDeadlines(early, [], NOW, ["A"]), []);
  assert.equal(early.snapshot().get("game_session_state").finalTransmissionReason, "STAFF");

  // Every team ready outside INTERFERENCE is left alone.
  const analysis = seed({ phase: "ANALYSIS" });
  for (const teamId of TEAM_IDS) Object.assign(analysis.get(`team_state:${teamId}`), readyTeam);
  const notYet = memoryStorage(analysis);
  assert.deepEqual(await reconcileGameDeadlines(notYet, [], NOW), []);
  assert.equal(notYet.snapshot().get("game_session_state").phase, "ANALYSIS");
});

function adjust(deltaSec, changes = {}) {
  const { teamId: _, ...base } = action("adjustInterferenceDeadline", { actor: staffActor, deltaSec, ...changes });
  return base;
}

test("Staff extends and shortens the interference time limit, and the Alarm follows it", async () => {
  const startedAt = "2026-10-24T00:00:00.000Z";
  const endsAt = "2026-10-24T00:18:00.000Z";
  const initial = seed({ phase: "INTERFERENCE" });
  Object.assign(initial.get("game_session_state"), { interferenceStartedAt: startedAt, interferenceEndsAt: endsAt });
  const storage = memoryStorage(initial, { initialAlarm: Date.parse(endsAt) });

  const request = adjust(60);
  const extended = await executeGameAction(storage, request, "2026-10-24T00:10:00.000Z");
  assert.deepEqual(extended.response, {
    ok: true, stateVersion: 5, interference: { startedAt, endsAt: "2026-10-24T00:19:00.000Z" },
  });
  assert.equal(extended.changed, true);
  assert.deepEqual(extended.events, [], "the new limit reaches clients as a STATE_SYNC, not an event");
  let session = storage.snapshot().get("game_session_state");
  assert.equal(session.interferenceEndsAt, "2026-10-24T00:19:00.000Z");
  assert.equal(session.interferenceStartedAt, startedAt, "the count start never moves");
  assert.equal(session.stateVersion, 5);

  const result = createGameActionResultMessage(request, extended.response);
  assert.equal(isMessage(result), true);
  assert.equal(result.type, "INTERFERENCE_DEADLINE_ADJUST_REQUESTED_RESULT");
  assert.deepEqual(result.payload, { ok: true, interferenceStartedAt: startedAt, interferenceEndsAt: "2026-10-24T00:19:00.000Z" });
  const audit = createGameActionAuditEntries(request, extended);
  assert.equal(audit[0].type, "INTERFERENCE_DEADLINE_ADJUST_REQUESTED");
  assert.equal(audit[0].outcome, "APPLIED");

  // A resend of the same request does not add another minute; a different payload is a conflict.
  const replay = await executeGameAction(storage, request, "2026-10-24T00:10:01.000Z");
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.response, extended.response);
  assert.equal(storage.snapshot().get("game_session_state").interferenceEndsAt, "2026-10-24T00:19:00.000Z");
  const conflict = await executeGameAction(storage, { ...request, deltaSec: 10 }, "2026-10-24T00:10:01.000Z");
  assert.equal(conflict.response.code, "CONFLICT");

  // The old Alarm fires early: nothing times out and it is re-armed for the extended limit.
  assert.deepEqual(await reconcileGameDeadlines(storage, [], "2026-10-24T00:18:00.000Z"), []);
  assert.equal(storage.alarm(), Date.parse("2026-10-24T00:19:00.000Z"));

  const shortened = await executeGameAction(storage, adjust(-120), "2026-10-24T00:18:00.000Z");
  assert.equal(shortened.response.ok, true);
  session = storage.snapshot().get("game_session_state");
  assert.equal(session.interferenceEndsAt, "2026-10-24T00:18:00.000Z", "a shortening into the past ends the limit now");
  assert.equal(storage.alarm(), Date.parse("2026-10-24T00:18:00.000Z"), "a shortened limit arms an earlier Alarm");
  const events = await reconcileGameDeadlines(storage, [], "2026-10-24T00:18:00.000Z");
  assert.deepEqual(events.map(({ kind }) => kind), ["finalTransmissionStarted"]);
  assert.equal(storage.snapshot().get("game_session_state").finalTransmissionReason, "TIMEOUT");

  const late = await executeGameAction(storage, adjust(60), "2026-10-24T00:18:01.000Z");
  assert.equal(late.response.code, "INVALID_STATE", "the limit cannot move after the final transmission started");
});

test("the time limit adjustment is Staff-only and needs a running, unexpired limit", async () => {
  const endsAt = "2026-10-24T00:18:00.000Z";
  const before = seed({ phase: "ANALYSIS" });
  const notStarted = await executeGameAction(memoryStorage(before), adjust(60), NOW);
  assert.equal(notStarted.response.code, "INVALID_STATE");

  const running = seed({ phase: "INTERFERENCE" });
  running.get("game_session_state").interferenceEndsAt = endsAt;
  for (const actor of [operatorActor, arActor("A")]) {
    const forbidden = await executeGameAction(memoryStorage(running), adjust(60, { actor }), NOW);
    assert.equal(forbidden.response.code, "FORBIDDEN");
  }
  for (const deltaSec of [0, 601, -601, 1.5]) {
    const invalid = await executeGameAction(memoryStorage(running), adjust(deltaSec), NOW);
    assert.equal(invalid.response.code, "INVALID_STATE", `deltaSec ${deltaSec}`);
  }
  const expired = await executeGameAction(memoryStorage(running), adjust(60), endsAt);
  assert.equal(expired.response.code, "INVALID_STATE", "a passed deadline is about to time out, not to be extended");

  // Sessions saved before interferenceStartedAt existed derive it from the fixed 18 minutes.
  const storage = memoryStorage(running);
  const legacy = await executeGameAction(storage, adjust(-30), NOW);
  assert.deepEqual(legacy.response.interference, { startedAt: NOW, endsAt: "2026-10-24T00:17:30.000Z" });
  assert.equal(storage.snapshot().get("game_session_state").interferenceStartedAt, NOW);
});

function rewind(fromPhase, changes = {}) {
  const { teamId: _, ...base } = action("rewindPhase", { actor: staffActor, fromPhase, ...changes });
  return base;
}

test("Staff moves a mistaken analysis start back to observation, only from ANALYSIS", async () => {
  const storage = memoryStorage(seed({ phase: "ANALYSIS" }));
  const request = rewind("ANALYSIS");
  const rewound = await executeGameAction(storage, request, NOW);
  assert.deepEqual(rewound.response, { ok: true, stateVersion: 5 });
  assert.equal(rewound.changed, true);
  assert.deepEqual(rewound.events, [], "every screen follows the earlier phase from a fresh STATE_SYNC");
  const session = storage.snapshot().get("game_session_state");
  assert.equal(session.phase, "OBSERVATION");
  assert.equal(session.status, "ACTIVE");

  const result = createGameActionResultMessage(request, rewound.response);
  assert.equal(isMessage(result), true);
  assert.equal(result.type, "PHASE_REWIND_REQUESTED_RESULT");
  assert.deepEqual(result.payload, { ok: true, phase: "OBSERVATION" });
  const audit = createGameActionAuditEntries(request, rewound);
  assert.equal(audit[0].type, "PHASE_REWIND_REQUESTED");
  assert.equal(audit[0].outcome, "APPLIED");

  // A resend returns the stored result; a new request from the stale screen cannot go back further.
  const replay = await executeGameAction(storage, request, NOW);
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.response, rewound.response);
  const conflict = await executeGameAction(storage, { ...request, fromPhase: "FINAL_TRANSMISSION" }, NOW);
  assert.equal(conflict.response.code, "CONFLICT");
  const again = await executeGameAction(storage, rewind("ANALYSIS"), NOW);
  assert.equal(again.response.code, "INVALID_STATE");
  assert.equal(storage.snapshot().get("game_session_state").stateVersion, 5);

  // The analysis can start again as usual.
  const restart = await executeGameAction(storage, action("startAnalysis", { actor: staffActor }), NOW);
  assert.equal(restart.response.ok, true);
  assert.equal(storage.snapshot().get("game_session_state").phase, "ANALYSIS");
});

test("the unknown signal, the stop wave and other phases cannot be rewound, and only Staff may rewind", async () => {
  for (const [phase, fromPhase] of [["INTERFERENCE", "ANALYSIS"], ["INTERFERENCE", "FINAL_TRANSMISSION"],
    ["OBSERVATION", "ANALYSIS"], ["FINISHED", "FINAL_TRANSMISSION"]]) {
    const result = await executeGameAction(memoryStorage(seed({ phase })), rewind(fromPhase), NOW);
    assert.equal(result.response.code, "INVALID_STATE", `${phase} from ${fromPhase}`);
  }
  const waiting = await executeGameAction(memoryStorage(seed({ phase: "ANALYSIS", status: "WAITING" })), rewind("ANALYSIS"), NOW);
  assert.equal(waiting.response.code, "INVALID_STATE");

  const reserved = seed({ phase: "FINAL_TRANSMISSION" });
  Object.assign(reserved.get("game_session_state"), {
    interferenceEndsAt: "2026-10-24T00:18:00.000Z", finalTransmissionReason: "STAFF",
    stopWaveEffectStartedAt: "2026-10-24T00:00:07.000Z", stopWaveEffectEndsAt: "2026-10-24T00:00:22.000Z",
  });
  const afterReservation = await executeGameAction(memoryStorage(reserved), rewind("FINAL_TRANSMISSION"), NOW);
  assert.equal(afterReservation.response.code, "INVALID_STATE", "sound, LED and AR are already scheduled");

  for (const actor of [operatorActor, arActor("A")]) {
    const forbidden = await executeGameAction(memoryStorage(seed({ phase: "ANALYSIS" })), rewind("ANALYSIS", { actor }), NOW);
    assert.equal(forbidden.response.code, "FORBIDDEN");
  }
});

test("Staff moves the stop-wave button back to interference, with time left and without an automatic return", async () => {
  const startedAt = "2026-10-24T00:00:00.000Z";
  const endsAt = "2026-10-24T00:18:00.000Z";
  const readyTeam = { interferenceCleared: true, finalPuzzleUnlocked: true, coordinatesRevealed: true, ready: true };
  const initial = seed({ phase: "INTERFERENCE" });
  Object.assign(initial.get("game_session_state"), { interferenceStartedAt: startedAt, interferenceEndsAt: endsAt });
  for (const teamId of TEAM_IDS) Object.assign(initial.get(`team_state:${teamId}`), readyTeam);
  const storage = memoryStorage(initial);

  // Every team READY moved on by itself; Staff wanted to wait.
  await reconcileGameDeadlines(storage, [], "2026-10-24T00:10:00.000Z");
  assert.equal(storage.snapshot().get("game_session_state").finalTransmissionReason, "ALL_READY");
  const rewound = await executeGameAction(storage, rewind("FINAL_TRANSMISSION"), "2026-10-24T00:10:30.000Z");
  assert.deepEqual(rewound.response, { ok: true, stateVersion: 6 });
  let session = storage.snapshot().get("game_session_state");
  assert.equal(session.phase, "INTERFERENCE");
  assert.equal(session.finalTransmissionReason, undefined);
  assert.equal(session.interferenceEndsAt, endsAt, "plenty of time was left, so the limit is unchanged");
  assert.equal(session.interferenceStartedAt, startedAt);
  assert.equal(session.finalTransmissionRewoundAt, "2026-10-24T00:10:30.000Z");
  for (const teamId of TEAM_IDS) assert.equal(storage.snapshot().get(`team_state:${teamId}`).ready, true, "team progress is kept");
  assert.deepEqual(createGameActionResultMessage(rewind("FINAL_TRANSMISSION"), rewound.response).payload,
    { ok: true, phase: "INTERFERENCE" });

  // The teams are still READY, but the button now waits for Staff; the time limit runs again.
  assert.deepEqual(await reconcileGameDeadlines(storage, [], "2026-10-24T00:11:00.000Z"), []);
  assert.equal(storage.snapshot().get("game_session_state").phase, "INTERFERENCE");
  assert.equal(storage.alarm(), Date.parse(endsAt));
  const staff = await executeGameAction(storage, action("startFinalTransmission"), "2026-10-24T00:12:00.000Z");
  assert.equal(staff.events.length, 1);
  session = storage.snapshot().get("game_session_state");
  assert.equal(session.phase, "FINAL_TRANSMISSION");
  assert.equal(session.finalTransmissionReason, "STAFF");
});

test("rewinding a timed-out final transmission gives the time limit back at least a minute", async () => {
  const endsAt = "2026-10-24T00:18:00.000Z";
  const initial = seed({ phase: "INTERFERENCE" });
  Object.assign(initial.get("game_session_state"), { interferenceEndsAt: endsAt });
  const storage = memoryStorage(initial);
  await reconcileGameDeadlines(storage, [], endsAt);
  assert.equal(storage.snapshot().get("game_session_state").finalTransmissionReason, "TIMEOUT");

  const at = "2026-10-24T00:18:20.000Z";
  const rewound = await executeGameAction(storage, rewind("FINAL_TRANSMISSION"), at);
  assert.equal(rewound.response.ok, true);
  const session = storage.snapshot().get("game_session_state");
  assert.equal(session.phase, "INTERFERENCE");
  assert.equal(session.interferenceEndsAt, "2026-10-24T00:19:20.000Z");
  assert.equal(session.interferenceStartedAt, "2026-10-24T00:00:00.000Z", "legacy sessions derive the start");

  // It does not time out straight back, and Staff can extend the limit as usual.
  assert.deepEqual(await reconcileGameDeadlines(storage, [], at), []);
  assert.equal(storage.alarm(), Date.parse("2026-10-24T00:19:20.000Z"));
  const extended = await executeGameAction(storage, adjust(60), at);
  assert.equal(extended.response.interference.endsAt, "2026-10-24T00:20:20.000Z");
  const events = await reconcileGameDeadlines(storage, [], "2026-10-24T00:20:20.000Z");
  assert.deepEqual(events.map(({ kind }) => kind), ["finalTransmissionStarted"]);
  assert.equal(storage.snapshot().get("game_session_state").finalTransmissionReason, "TIMEOUT");
});

/** 参加チームを facts で渡す。渡さない場合は従来どおり A〜D の全チームを見る。 */
function participating(teamIds) {
  return () => ({ targetArConnected: false, currentDeviceSwitchReady: false, participatingTeamIds: teamIds });
}

test("dimming fires once every participating team has unlocked, ignoring teams that never joined", async () => {
  const storage = memoryStorage(seed({ phase: "INTERFERENCE" }));
  const facts = participating(["A", "B"]);

  const first = await executeGameAction(storage, action("forceClearInterference", { actor: staffActor, teamId: "A" }), NOW, facts);
  assert.equal(first.response.ok, true);
  assert.equal(first.events.some(({ kind }) => kind === "allTeamsInterferenceCompleted"), false);

  const second = await executeGameAction(storage, action("forceClearInterference", { actor: staffActor, teamId: "B" }), NOW, facts);
  assert.equal(second.response.ok, true);
  // C と D は参加していないので、未解決のままでも発火する。
  assert.equal(second.events.some(({ kind }) => kind === "allTeamsInterferenceCompleted"), true);
});

test("dimming waits for every participating team, not just the first two", async () => {
  const storage = memoryStorage(seed({ phase: "INTERFERENCE" }));
  const facts = participating(["A", "B", "C"]);
  for (const teamId of ["A", "B"]) {
    const result = await executeGameAction(storage, action("forceClearInterference", { actor: staffActor, teamId }), NOW, facts);
    assert.equal(result.events.some(({ kind }) => kind === "allTeamsInterferenceCompleted"), false, teamId);
  }
  const last = await executeGameAction(storage, action("forceClearInterference", { actor: staffActor, teamId: "C" }), NOW, facts);
  assert.equal(last.events.some(({ kind }) => kind === "allTeamsInterferenceCompleted"), true);
});

test("with no team recorded as joined, dimming keeps the old all-four rule", async () => {
  // Staff-only sessions (a phone that never connected, integration runs) must still be able to
  // reach the dim by force-clearing every team. An empty list must not mean "fire immediately".
  const storage = memoryStorage(seed({ phase: "INTERFERENCE" }));
  const facts = participating([]);
  for (const teamId of ["A", "B", "C"]) {
    const result = await executeGameAction(storage, action("forceClearInterference", { actor: staffActor, teamId }), NOW, facts);
    assert.equal(result.events.some(({ kind }) => kind === "allTeamsInterferenceCompleted"), false, teamId);
  }
  const last = await executeGameAction(storage, action("forceClearInterference", { actor: staffActor, teamId: "D" }), NOW, facts);
  assert.equal(last.events.some(({ kind }) => kind === "allTeamsInterferenceCompleted"), true);
});

test("a team outside the participating set completing does not relay the dim again", async () => {
  const storage = memoryStorage(seed({ phase: "INTERFERENCE" }));
  const facts = participating(["A", "B"]);
  const fired = [];
  for (const teamId of ["A", "B", "C", "D"]) {
    const result = await executeGameAction(storage, action("forceClearInterference", { actor: staffActor, teamId }), NOW, facts);
    if (result.events.some(({ kind }) => kind === "allTeamsInterferenceCompleted")) fired.push(teamId);
  }
  assert.deepEqual(fired, ["B"], "参加チームが揃った1回だけ発火する");
});

test("a team joining late dims again once it finishes, which Hardware applies without losing a stop wave", async () => {
  const storage = memoryStorage(seed({ phase: "INTERFERENCE" }));
  for (const teamId of ["A", "B"]) {
    await executeGameAction(storage, action("forceClearInterference", { actor: staffActor, teamId }), NOW, participating(["A", "B"]));
  }
  // Cが遅れて入場し、参加チームが増えた状態でCが完了する。参加している全チームが
  // 解き終わった時点なので、ここで減光して構わない。受け取るのはHardwareだけで、
  // hubは進行中の停止波を残す（hardware-hub-routing の updatePersistentEffects）。
  const late = await executeGameAction(
    storage, action("forceClearInterference", { actor: staffActor, teamId: "C" }), NOW, participating(["A", "B", "C"]),
  );
  assert.equal(late.response.ok, true);
  assert.equal(late.events.some(({ kind }) => kind === "allTeamsInterferenceCompleted"), true);
});
