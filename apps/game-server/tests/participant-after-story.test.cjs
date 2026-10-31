const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { fakeD1, migratedDatabase } = require("./support/fake-d1.cjs");
const { createWorker } = require("../src/worker.ts");

const NOW = Date.parse("2026-10-31T01:00:00Z");
const FUTURE = "2027-01-01T00:00:00+09:00";
const cookie = "machikane26_participant_access=local-after-story-token";

function fixture() {
  const db = migratedDatabase();
  db.prepare("INSERT INTO game_sessions VALUES ('story-session', NULL, NULL, ?, 'now', 'now')").run(FUTURE);
  db.exec("INSERT INTO session_teams VALUES ('story-session', 'A', 'now')");
  db.prepare("INSERT INTO participant_accesses VALUES ('access-story', ?, 'story-session', 'A', 'now', ?, NULL)")
    .run(createHash("sha256").update("local-after-story-token").digest("hex"), FUTURE);
  const calls = [];
  const env = {
    game_server_db: fakeD1(db),
    GAME_STATE: { getByName(sessionId) {
      calls.push(sessionId);
      return { getState: async () => env.state };
    } },
    state: { sessionId: "story-session", status: "ACTIVE", phase: "FINISHED", gameClearedAt: new Date(NOW - 1_000).toISOString() },
  };
  const request = (options = {}) => createWorker().fetch(new Request("https://example.test/api/auth/participant/after-story?sessionId=other&teamId=D", {
    headers: { Cookie: cookie }, ...options,
  }), env);
  return { db, env, calls, request };
}

test("after-story uses the Cookie's cleared session and remains available after Staff ends it", async (t) => {
  t.mock.method(Date, "now", () => NOW);
  const f = fixture();
  try {
    for (const status of ["ACTIVE", "FINISHED"]) {
      f.env.state.status = status;
      const response = await f.request();
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { afterStoryAvailableUntil: new Date(FUTURE).toISOString() });
      assert.match(response.headers.get("Cache-Control"), /no-store/);
    }
    assert.deepEqual(f.calls, ["story-session", "story-session"]);
  } finally { f.db.close(); }
});

test("in-progress effects, Staff termination without a clear and missing state do not unlock the story", async (t) => {
  t.mock.method(Date, "now", () => NOW);
  const f = fixture();
  try {
    for (const state of [
      { status: "ACTIVE", phase: "OBSERVATION" },
      { status: "ACTIVE", phase: "FINAL_TRANSMISSION", stopWaveEffectStartedAt: "2026-10-31T00:59:00Z" },
      { status: "FINISHED", phase: "INTERFERENCE" }, null,
    ]) {
      f.env.state = state;
      const response = await f.request();
      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), { error: "NOT_CLEARED", teamId: "A" });
    }
  } finally { f.db.close(); }
});

test("missing, duplicate, revoked and expired Cookies never reach game state", async (t) => {
  t.mock.method(Date, "now", () => NOW);
  const f = fixture();
  try {
    assert.equal((await f.request({ headers: {} })).status, 401);
    assert.equal((await f.request({ headers: { Cookie: `${cookie}; ${cookie}` } })).status, 401);
    f.db.exec("UPDATE participant_accesses SET revoked_at = 'now'");
    assert.equal((await f.request()).status, 401);
    f.db.prepare("UPDATE participant_accesses SET revoked_at = NULL, expires_at = ?").run(new Date(NOW).toISOString());
    assert.equal((await f.request()).status, 401);
    assert.deepEqual(f.calls, []);
  } finally { f.db.close(); }
});

test("the session's current deadline is enforced even when the Cookie expires later", async (t) => {
  t.mock.method(Date, "now", () => NOW);
  const f = fixture();
  try {
    f.db.prepare("UPDATE game_sessions SET after_story_available_until = ?").run(new Date(NOW).toISOString());
    const response = await f.request();
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "EXPIRED" });
  } finally { f.db.close(); }
});

test("storage failures and unsupported methods cannot expose the story", async (t) => {
  t.mock.method(Date, "now", () => NOW);
  const f = fixture();
  try {
    assert.equal((await f.request({ method: "POST" })).status, 405);
    f.env.GAME_STATE.getByName = () => { throw new Error("Unavailable"); };
    assert.equal((await f.request()).status, 503);
  } finally { f.db.close(); }
});
