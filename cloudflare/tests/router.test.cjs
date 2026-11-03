const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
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

const { AFTER_STORY_AVAILABLE_UNTIL } = require("../../apps/game-server/src/storage/sessions.ts");
const AFTER_STORY_UNTIL = Date.parse(AFTER_STORY_AVAILABLE_UNTIL);
const STORY_PATHS = ["/after-story", "/after-story/", "/after-story/real-space", "/after-story/blc1?_rsc=test", "/%61fter-story", "/after-story%2Fblc1"];

test("the after-story deadline is the end of 2026-12-31 JST, shared with Participant Web", () => {
  assert.equal(new Date(AFTER_STORY_UNTIL).toISOString(), "2026-12-31T15:00:00.000Z");
  const web = readFileSync(resolve(__dirname, "../../apps/web/src/features/participant/after-story-deadline.ts"), "utf8");
  const [, publicUntil] = web.match(/AFTER_STORY_PUBLIC_UNTIL = "([^"]+)"/) ?? [];
  assert.equal(Date.parse(publicUntil), AFTER_STORY_UNTIL);
});

test("story HTML and RSC are public within the period: no Cookie check, not indexed, not cached", async () => {
  for (const path of STORY_PATHS) {
    const request = new Request(`https://example.test${path}`, { headers: { RSC: "1" } });
    const worker = createUnifiedWorker({ fetch: (actual) => {
      assert.equal(actual, request);
      return new Response("story", { headers: { "Cache-Control": "public, max-age=600", "Content-Type": "text/html" } });
    } }, { fetch: () => assert.fail("Must not ask the Game Server for Participant access") }, () => AFTER_STORY_UNTIL - 1);
    const response = await worker.fetch(request, {}, {});
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "story");
    assert.equal(response.headers.get("Content-Type"), "text/html");
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(response.headers.get("Cloudflare-CDN-Cache-Control"), "no-store");
    assert.match(response.headers.get("X-Robots-Tag"), /noindex/);
  }
});

test("after the deadline, story HTML and RSC are closed before Next or its cache", async () => {
  for (const path of STORY_PATHS) {
    const worker = createUnifiedWorker({ fetch: () => assert.fail("Must not expose story") },
      { fetch: () => assert.fail("Must not reach Game Server") }, () => AFTER_STORY_UNTIL);
    const response = await worker.fetch(new Request(`https://example.test${path}`), {}, {});
    assert.equal(response.status, 410);
    assert.match(await response.text(), /閲覧期限が終了しました/);
    assert.match(response.headers.get("Cache-Control"), /no-store/);
    assert.match(response.headers.get("X-Robots-Tag"), /noindex/);
  }
});

test("the removed after-story access API is no longer a Game Server path", async () => {
  const worker = createUnifiedWorker({ fetch: () => new Response("web", { status: 404 }) },
    { fetch: () => assert.fail("Must not route to Game Server") });
  assert.equal((await worker.fetch(new Request("https://example.test/api/auth/participant/after-story"), {}, {})).status, 404);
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
