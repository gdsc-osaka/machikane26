const test = require("node:test");
const assert = require("node:assert/strict");
const { createUnifiedWorker } = require("../router.ts");

test("pages, assets and HTTP APIs go to Next.js with the original request/env/context", async () => {
  const env = {};
  const ctx = {};
  for (const path of ["/", "/staff", "/staff/login", "/staff/cue", "/api/auth/login", "/_next/static/test.js", "/ws-other"]) {
    const request = new Request(`https://example.test${path}`);
    const expected = new Response("web");
    const worker = createUnifiedWorker({ fetch: (actual, actualEnv, actualCtx) => {
      assert.equal(actual, request);
      assert.equal(actualEnv, env);
      assert.equal(actualCtx, ctx);
      return expected;
    } }, { fetch: () => assert.fail("Must not route to Game Server") });
    assert.equal(await worker.fetch(request, env, ctx), expected);
  }
});

test("/ws and the Participant QR join stay at the Game Server boundary, including rejected methods", async () => {
  for (const [path, method] of [
    ["/ws?sessionId=test", "GET"], ["/ws?sessionId=test", "POST"], ["/ws?sessionId=test", "OPTIONS"],
    ["/api/auth/participant/join", "POST"], ["/api/auth/participant/join", "GET"],
    ["/api/auth/participant/session", "GET"],
    ["/api/auth/staff/login", "POST"], ["/api/auth/staff/logout", "POST"],
    ["/api/auth/staff/session", "GET"], ["/api/auth/staff/session", "POST"],
    ["/api/admin/sessions", "POST"], ["/api/admin/device-switches/current", "GET"],
    ["/ws/device-control", "GET"],
  ]) {
    const request = new Request(`https://example.test${path}`, { method });
    const expected = new Response("rejected", { status: 403 });
    const env = {};
    const ctx = {};
    const worker = createUnifiedWorker({ fetch: () => assert.fail("Must not bypass Game Server") }, {
      fetch: (actual, actualEnv, actualCtx) => {
        assert.equal(actual, request);
        assert.equal(actualEnv, env);
        assert.equal(actualCtx, ctx);
        return expected;
      },
    });
    assert.equal(await worker.fetch(request, env, ctx), expected);
  }
});

test("only the bounded operator API prefix goes to Game Server; other APIs still reach Next", async () => {
  const paths = [
    ["/api/ops/ar-integration/sessions/session-1/prepare", "game"],
    ["/api/ops/ar-integration/unknown", "game"],
    ["/api/ops/ar-integrations/sessions/session-1/prepare", "web"],
    ["/api/auth/session", "web"],
    ["/api/auth/staff", "web"],
    ["/api/auth/staff/session/extra", "web"],
    ["/api/administrator", "web"],
    ["/ws/device-control/extra", "web"],
  ];
  for (const [path, expectedTarget] of paths) {
    let reached;
    const worker = createUnifiedWorker({ fetch: () => { reached = "web"; return new Response("web"); } }, {
      fetch: () => { reached = "game"; return new Response("game"); },
    });
    const response = await worker.fetch(new Request(`https://example.test${path}`), {}, {});
    assert.equal(reached, expectedTarget);
    assert.equal(await response.text(), expectedTarget);
  }
});
