const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { executeGameAction, prepareIntegrationSession } = require("../src/storage/processed-requests.ts");
const { createInitialTeamState } = require("../src/domain/game-state.ts");
const { createGameActionEventDelivery, createGameActionResultMessage } = require("../src/application/game-action-messages.ts");
const { isMessage } = require("../src/protocol/transport.ts");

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

function memoryStorage(seedValues = new Map(), { failPutKey } = {}) {
  let values = new Map([...seedValues].map(([key, value]) => [key, structuredClone(value)]));
  let queue = Promise.resolve();
  return {
    snapshot: () => new Map([...values].map(([key, value]) => [key, structuredClone(value)])),
    transaction(callback) {
      const operation = async () => {
        const working = new Map([...values].map(([key, value]) => [key, structuredClone(value)]));
        const transaction = {
          async get(key) { return working.has(key) ? structuredClone(working.get(key)) : undefined; },
          async put(key, value) {
            if (key === failPutKey) throw new Error("simulated storage failure");
            working.set(key, structuredClone(value));
          },
        };
        const result = await callback(transaction);
        values = working;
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
  const actor = changes.actor ?? (kind === "startInterference" ? staffActor
    : kind === "confirmInterferenceCleared" ? operatorActor : arActor(teamId));
  return { kind, requestId: randomUUID(), sessionId: SESSION_ID, actor,
    ...(kind === "confirmInterferenceCleared" || kind === "interferenceRemovalPresented" || kind === "finalPuzzleCompleted" ? { teamId } : {}),
    ...changes };
}

async function prepareTeamForRemoval(storage, teamId = "A") {
  const start = await executeGameAction(storage, action("startInterference"), NOW);
  assert.equal(start.response.ok, true);
  await executeGameAction(storage, action("confirmInterferenceCleared", { teamId }), NOW);
}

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
