const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { resolve } = require("node:path");
const { handleArIntegrationOpsRequest, isArIntegrationOpsPath } = require("../src/ops/ar-integration.ts");

const BASE = "/api/ops/ar-integration/sessions/ops-session";
const TOKEN = "operator-test-secret";
const SCHEDULE = { startedAt: "2026-10-28T00:00:02.000Z", endsAt: "2026-10-28T00:00:17.000Z" };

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
            response: { ok: true, stateVersion: 2, ...(action.kind === "startStopWaveEffect" ? { stopWave: SCHEDULE } : {}) }, events: [], changed: true, replayed: false,
            session: { ...session, status: "ACTIVE", phase: ["startFinalTransmission", "startStopWaveEffect"].includes(action.kind) ? "FINAL_TRANSMISSION" : "INTERFERENCE", stateVersion: 2 },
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

test("new operator routes enforce authentication, session scope and request validation before RPC", async () => {
  for (const route of ["final-transmission/start", "stop-wave/start"]) {
    for (const [input, setup, status] of [
      [request(`${BASE}/${route}`, { token: "wrong" }), createEnv(), 401],
      [request(`${BASE}/${route}`), createEnv({ AR_INTEGRATION_OPERATOR_TOKEN: undefined }), 503],
      [request(`${BASE}/${route}`), createEnv({ AR_INTEGRATION_SESSION_ID: undefined }), 503],
      [request(`${BASE.replace("ops-session", "other-session")}/${route}`), createEnv(), 404],
      [request(`${BASE}/${route}`, { method: "GET" }), createEnv(), 405],
      [request(`${BASE}/${route}`, { body: { requestId: "invalid" } }), createEnv(), 400],
      [request(`${BASE}/${route}`, { body: { requestId: randomUUID(), teamId: "A" } }), createEnv(), 400],
    ]) {
      assert.equal((await handleArIntegrationOpsRequest(input, setup.env)).status, status);
      assert.deepEqual(setup.calls, []);
    }
  }
});

test("operator final/stop-wave routes invoke existing actions and return the reserved schedule", async () => {
  const { env, calls } = createEnv();
  for (const [route, kind] of [["final-transmission/start", "startFinalTransmission"], ["stop-wave/start", "startStopWaveEffect"]]) {
    const requestId = randomUUID();
    const response = await handleArIntegrationOpsRequest(request(`${BASE}/${route}`, { body: { requestId } }), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.state.session.phase, "FINAL_TRANSMISSION");
    assert.equal(body.teamId, null);
    assert.deepEqual(calls.at(-1), {
      kind, requestId, sessionId: "ops-session",
      actor: { kind: "operator", principalId: "ar-integration-operator", sessionId: "ops-session", teamId: null },
    });
    if (kind === "startStopWaveEffect") assert.deepEqual(body.stopWave, SCHEDULE);
    else assert.equal(Object.hasOwn(body, "stopWave"), false);
  }
  env.GAME_STATE.getByName = () => ({ applyGameAction: async () => ({ response: { ok: false, code: "INVALID_STATE", stateVersion: 1 } }) });
  assert.equal((await handleArIntegrationOpsRequest(request(`${BASE}/stop-wave/start`), env)).status, 409);
});

test("CLI maps commands to bounded HTTP routes and rejects unexpected arguments", () => {
  const harness = `
    import assert from 'node:assert/strict';
    import { pathToFileURL } from 'node:url';
    globalThis.fetch = async (url, options) => {
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.Authorization, 'Bearer operator-test-secret');
      assert.match(JSON.parse(options.body).requestId, /^[0-9a-f-]{36}$/);
      return Response.json({ path: new URL(url).pathname });
    };
    await import(pathToFileURL(process.argv[1]).href);
  `;
  const run = (...args) => spawnSync(process.execPath, ["--input-type=module", "--eval", harness, resolve(__dirname, "../scripts/ar-integration.mjs"), ...args], {
    encoding: "utf8", env: { ...process.env, AR_INTEGRATION_BASE_URL: "https://example.test", AR_INTEGRATION_SESSION_ID: "ops-session", AR_INTEGRATION_OPERATOR_TOKEN: TOKEN },
  });
  for (const [args, route] of [
    [["prepare"], "prepare"], [["start"], "interference/start"], [["clear", "A"], "teams/A/interference/clear"],
    [["final"], "final-transmission/start"], [["stop-wave"], "stop-wave/start"],
  ]) {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).path, `${BASE}/${route}`);
  }
  for (const args of [["unknown"], ["clear", "Z"], ["final", "A"], ["stop-wave", "extra"]]) {
    assert.equal(run(...args).status, 2);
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

test("Step operator route validates authentication, session, team and the exact targetStep body before RPC", async () => {
  const path = `${BASE}/teams/A/final-puzzle/step`;
  const body = { requestId: randomUUID(), targetStep: 2 };
  for (const [input, setup, status] of [
    [request(path, { token: "wrong", body }), createEnv(), 401],
    [request(path, { body }), createEnv({ AR_INTEGRATION_OPERATOR_TOKEN: undefined }), 503],
    [request(path, { body }), createEnv({ AR_INTEGRATION_SESSION_ID: undefined }), 503],
    [request(path.replace("ops-session", "other-session"), { body }), createEnv(), 404],
    [request(path, { method: "GET" }), createEnv(), 405],
    [request(path.replace("teams/A", "teams/Z"), { body }), createEnv(), 400],
    ...[undefined, null, 0, 4, 1.5, "2"].map((targetStep) => [request(path, { body: { ...body, targetStep } }), createEnv(), 400]),
    [request(path, { body: { ...body, extra: true } }), createEnv(), 400],
    [request(path, { body: { ...body, requestId: "invalid" } }), createEnv(), 400],
    [request(`${BASE}/prepare`, { body }), createEnv(), 400],
  ]) {
    assert.equal((await handleArIntegrationOpsRequest(input, setup.env)).status, status);
    assert.deepEqual(setup.calls, []);
  }
});

test("Step operator route uses the common game action without impersonating Staff", async () => {
  const { env, calls } = createEnv();
  const requestId = randomUUID();
  const path = `${BASE}/teams/A/final-puzzle/step`;
  const response = await handleArIntegrationOpsRequest(request(path, { body: { requestId, targetStep: 3 } }), env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.targetStep, 3);
  assert.equal(body.teamId, "A");
  assert.deepEqual(calls[0], {
    kind: "setFinalPuzzleStep", requestId, sessionId: "ops-session", teamId: "A", targetStep: 3,
    actor: { kind: "operator", principalId: "ar-integration-operator", sessionId: "ops-session", teamId: null },
  });
  env.GAME_STATE.getByName = () => ({ applyGameAction: async () => ({ response: { ok: false, code: "INVALID_STATE", stateVersion: 2 } }) });
  const rejected = await handleArIntegrationOpsRequest(request(path, { body: { requestId: randomUUID(), targetStep: 2 } }), env);
  assert.equal(rejected.status, 409);
  assert.equal((await rejected.json()).error, "INVALID_STATE");
});

test("force-clear is scoped and authenticated, and keeps the old clear as a separate round-trip test", async () => {
  const path = `${BASE}/teams/A/interference/force-clear`;
  for (const [input, status] of [
    [request(path, { token: "wrong" }), 401],
    [request(path.replace("ops-session", "other-session")), 404],
    [request(path.replace("teams/A", "teams/Z")), 400],
    [request(path, { body: { requestId: randomUUID(), targetStep: 3 } }), 400],
  ]) {
    const { env, calls } = createEnv();
    assert.equal((await handleArIntegrationOpsRequest(input, env)).status, status);
    assert.deepEqual(calls, []);
  }
  const { env, calls } = createEnv();
  const requestId = randomUUID();
  assert.equal((await handleArIntegrationOpsRequest(request(path, { body: { requestId } }), env)).status, 200);
  assert.deepEqual(calls[0], {
    kind: "forceClearInterference", requestId, sessionId: "ops-session", teamId: "A",
    actor: { kind: "operator", principalId: "ar-integration-operator", sessionId: "ops-session", teamId: null },
  });
});

test("CLI routes step A 1/2/3 and rejects ambiguous or extra arguments before sending", () => {
  const harness = `
    import assert from 'node:assert/strict';
    import { pathToFileURL } from 'node:url';
    globalThis.fetch = async (url, options) => {
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.Authorization, 'Bearer operator-test-secret');
      const { requestId, ...payload } = JSON.parse(options.body);
      assert.match(requestId, /^[0-9a-f-]{36}$/);
      return Response.json({ path: new URL(url).pathname, payload });
    };
    await import(pathToFileURL(process.argv[1]).href);
  `;
  const run = (...args) => spawnSync(process.execPath, ["--input-type=module", "--eval", harness, resolve(__dirname, "../scripts/ar-integration.mjs"), ...args], {
    encoding: "utf8", env: { ...process.env, AR_INTEGRATION_BASE_URL: "https://example.test", AR_INTEGRATION_SESSION_ID: "ops-session", AR_INTEGRATION_OPERATOR_TOKEN: TOKEN },
  });
  for (const targetStep of [1, 2, 3]) {
    const result = run("step", "A", String(targetStep));
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { path: `${BASE}/teams/A/final-puzzle/step`, payload: { targetStep } });
  }
  for (const args of [["step", "A"], ["step", "Z", "2"], ["step", "A", "0"], ["step", "A", "2.0"], ["step", "A", "2", "extra"], ["clear", "A", "2"]]) {
    assert.equal(run(...args).status, 2);
  }
  for (const [args, route] of [[["prepare"], "prepare"], [["start"], "interference/start"], [["clear", "B"], "teams/B/interference/clear"], [["force-clear", "B"], "teams/B/interference/force-clear"]]) {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { path: `${BASE}/${route}`, payload: {} });
  }
});
