const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { handleArIntegrationOpsRequest, isArIntegrationOpsPath } = require("../src/ops/ar-integration.ts");

const BASE = "/api/ops/ar-integration/sessions/ops-session";
const TOKEN = "operator-test-secret";

function createEnv(overrides = {}) {
  const calls = [];
  const session = { sessionId: "ops-session", status: "ACTIVE", phase: "ANALYSIS", stateVersion: 1 };
  const env = {
    AR_INTEGRATION_OPERATOR_TOKEN: TOKEN,
    AR_INTEGRATION_SESSION_ID: "ops-session",
    GAME_STATE: { getByName(sessionId) {
      assert.equal(sessionId, "ops-session");
      return {
        async prepareIntegrationSession(actualSessionId, requestId) {
          calls.push({ kind: "prepare", sessionId: actualSessionId, requestId });
          return { response: { ok: true, stateVersion: 1 }, session, teams: [], changed: true, replayed: false };
        },
        async applyGameAction(action) {
          calls.push(action);
          return {
            response: { ok: true, stateVersion: 2 }, events: [], changed: true, replayed: false,
            session: { ...session, status: "ACTIVE", phase: "INTERFERENCE", stateVersion: 2 },
            teams: [{ teamId: "A", interferenceCleared: true }],
          };
        },
        async getState() { return { ...session, phase: "INTERFERENCE", stateVersion: 2 }; },
        async getTeamState(teamId) { return { teamId, interferenceCleared: true }; },
      };
    } },
    ...overrides,
  };
  return { env, calls };
}

function request(path, { method = "POST", token = TOKEN, body = { requestId: randomUUID() } } = {}) {
  return new Request(`https://example.test${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: method === "GET" ? undefined : JSON.stringify(body),
  });
}

test("operator API is isolated under its prefix and fails closed before RPC", async () => {
  assert.equal(isArIntegrationOpsPath("/api/ops/ar-integration/sessions/x/prepare"), true);
  assert.equal(isArIntegrationOpsPath("/api/ops/ar-integrations/sessions/x/prepare"), false);
  const cases = [
    [request(`${BASE}/prepare`, { token: "wrong" }), createEnv(), 401],
    [request(`${BASE}/prepare`), createEnv({ AR_INTEGRATION_OPERATOR_TOKEN: undefined }), 503],
    [request(`${BASE.replace("ops-session", "other-session")}/prepare`), createEnv(), 404],
    [request(`${BASE}/prepare`, { method: "GET" }), createEnv(), 405],
    [request(`${BASE}/teams/Z/interference/clear`), createEnv(), 400],
    [request(`${BASE}/prepare`, { body: { requestId: "not-a-uuid" } }), createEnv(), 400],
  ];
  for (const [input, setup, status] of cases) {
    const response = await handleArIntegrationOpsRequest(input, setup.env);
    assert.equal(response.status, status);
    assert.deepEqual(setup.calls, []);
  }
});

test("prepare, start and team clear use typed game actions with operator identity", async () => {
  const { env, calls } = createEnv();
  const prepareId = randomUUID();
  const prepared = await handleArIntegrationOpsRequest(request(`${BASE}/prepare`, { body: { requestId: prepareId } }), env);
  assert.equal(prepared.status, 200);
  assert.equal((await prepared.json()).state.session.phase, "ANALYSIS");
  assert.deepEqual(calls[0], { kind: "prepare", sessionId: "ops-session", requestId: prepareId });

  const startId = randomUUID();
  const started = await handleArIntegrationOpsRequest(request(`${BASE}/interference/start`, { body: { requestId: startId } }), env);
  assert.equal(started.status, 200);
  assert.equal((await started.json()).state.session.phase, "INTERFERENCE");
  assert.deepEqual(calls[1], {
    kind: "startInterference", requestId: startId, sessionId: "ops-session",
    actor: { kind: "operator", principalId: "ar-integration-operator", sessionId: "ops-session", teamId: null },
  });

  const clearId = randomUUID();
  const cleared = await handleArIntegrationOpsRequest(request(`${BASE}/teams/A/interference/clear`, { body: { requestId: clearId } }), env);
  assert.equal(cleared.status, 200);
  assert.equal((await cleared.json()).state.team.interferenceCleared, true);
  assert.deepEqual(calls[2], {
    kind: "confirmInterferenceCleared", requestId: clearId, sessionId: "ops-session", teamId: "A",
    actor: { kind: "operator", principalId: "ar-integration-operator", sessionId: "ops-session", teamId: null },
  });
});
