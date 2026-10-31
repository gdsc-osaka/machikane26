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
    ["/api/auth/participant/after-story", "GET"], ["/api/auth/participant/after-story", "POST"],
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

test("story HTML, RSC, encoded routes and trailing slashes require authorization before Next or its cache", async () => {
  for (const path of ["/after-story", "/after-story/", "/after-story/real-space", "/after-story/blc1?_rsc=test", "/%61fter-story", "/after-story%2Fblc1"]) {
    let rendered = false;
    const worker = createUnifiedWorker({ fetch: () => { rendered = true; return new Response("private story"); } }, {
      fetch: (request) => {
        assert.equal(new URL(request.url).pathname, "/api/auth/participant/after-story");
        assert.equal(request.headers.get("Cookie"), null);
        return Response.json({ error: "UNAUTHENTICATED" }, { status: 401 });
      },
    });
    const response = await worker.fetch(new Request(`https://example.test${path}`, { headers: { RSC: "1" } }), {}, {});
    assert.equal(rendered, false);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("Location"), "https://example.test/setup");
    assert.match(response.headers.get("Cache-Control"), /no-store/);
  }
});

test("authorized story responses preserve content but cannot be publicly cached", async () => {
  const request = new Request("https://example.test/after-story/blc1", { headers: { Cookie: "participant=token" } });
  const worker = createUnifiedWorker({ fetch: (actual) => {
    assert.equal(actual, request);
    return new Response("story", { headers: { "Cache-Control": "public, max-age=600", "Content-Type": "text/html" } });
  } }, { fetch: (actual) => {
    assert.equal(actual.headers.get("Cookie"), "participant=token");
    return Response.json({ afterStoryAvailableUntil: "2099-01-01T00:00:00Z" });
  } });
  const response = await worker.fetch(request, {}, {});
  assert.equal(await response.text(), "story");
  assert.equal(response.headers.get("Content-Type"), "text/html");
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(response.headers.get("Cloudflare-CDN-Cache-Control"), "no-store");
});

test("uncleared sessions return to their own game; unavailable verification fails closed", async () => {
  for (const [status, body] of [[403, { error: "NOT_CLEARED", teamId: "B" }], [503, { error: "UNAVAILABLE" }]]) {
    const worker = createUnifiedWorker({ fetch: () => assert.fail("Must not expose story") }, {
      fetch: () => Response.json(body, { status }),
    });
    const response = await worker.fetch(new Request("https://example.test/after-story"), {}, {});
    assert.equal(response.status, status === 403 ? 303 : 503);
    if (status === 403) assert.equal(response.headers.get("Location"), "https://example.test/teamB/standby");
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

test("reserve API paths go to the Game Server while the page stays on Next.js", async () => {
  const env = {};
  const ctx = {};
  for (const path of ["/api/reserve/availability?size=2&difficulty=EASY", "/api/reserve/book", "/api/reserve/staff/day?date=2026-11-01"]) {
    const worker = createUnifiedWorker(
      { fetch: () => assert.fail(`Must not route ${path} to Next.js`) },
      { fetch: () => new Response("game") },
    );
    assert.equal(await (await worker.fetch(new Request(`https://example.test${path}`), env, ctx)).text(), "game");
  }

  const pageWorker = createUnifiedWorker(
    { fetch: () => new Response("web") },
    { fetch: () => assert.fail("Must not route the reserve page to Game Server") },
  );
  assert.equal(await (await pageWorker.fetch(new Request("https://example.test/reserve"), env, ctx)).text(), "web");
});
