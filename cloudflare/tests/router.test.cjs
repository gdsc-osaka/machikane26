const test = require("node:test");
const assert = require("node:assert/strict");
const { createUnifiedWorker } = require("../router.ts");

test("pages, assets and HTTP APIs go to Next.js with the original request/env/context", async () => {
  const env = {};
  const ctx = {};
  for (const path of ["/", "/staff", "/api/auth/login", "/_next/static/test.js", "/ws-other"]) {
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
