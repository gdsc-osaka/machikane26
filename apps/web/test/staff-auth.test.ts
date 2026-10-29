// スタッフのログイン（features/staff/auth.ts）の応答の読み方のテスト。
//   npm test --workspace @machikane26/web
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkStaffSession,
  loginStaff,
  logoutStaff,
  STAFF_LOGIN_PATH,
  STAFF_LOGOUT_PATH,
  STAFF_SESSION_PATH,
} from "../src/features/staff/auth.ts";

const NOW = Date.parse("2026-10-30T10:00:00.000Z");

function respond(status: number, body?: unknown): typeof fetch {
  return async () => new Response(body === undefined ? null : JSON.stringify(body), { status });
}

test("有効な Cookie は期限までの残り時間になる", async () => {
  const fetchImpl = respond(200, { expiresAt: "2026-10-30T10:01:00.000Z" });
  assert.deepEqual(await checkStaffSession(fetchImpl, () => NOW), { status: "active", expiresInMs: 60_000 });
});

test("401 と、期限を過ぎた expiresAt はログインし直しにする", async () => {
  assert.deepEqual(await checkStaffSession(respond(401, { error: "UNAUTHENTICATED" }), () => NOW),
    { status: "unauthenticated" });
  assert.deepEqual(await checkStaffSession(respond(200, { expiresAt: "2026-10-30T10:00:00.000Z" }), () => NOW),
    { status: "unauthenticated" });
});

test("Server 障害・通信失敗・決めていない形の応答は、ログアウト扱いにしない", async () => {
  const cases: (typeof fetch)[] = [
    respond(503, { error: "UNAVAILABLE" }),
    respond(500),
    respond(200, { expiresAt: "not-a-date" }),
    respond(200, {}),
    async () => new Response("<html>", { status: 200 }),
    async () => { throw new TypeError("Failed to fetch"); },
  ];
  for (const fetchImpl of cases) {
    assert.deepEqual(await checkStaffSession(fetchImpl, () => NOW), { status: "unavailable" });
  }
});

test("状態確認は Cookie を送り、キャッシュを使わない", async () => {
  let seen: [RequestInfo | URL, RequestInit | undefined] | null = null;
  await checkStaffSession(async (input, init) => { seen = [input, init]; return new Response(null, { status: 401 }); });
  assert.deepEqual(seen, [STAFF_SESSION_PATH, { credentials: "same-origin", cache: "no-store" }]);
});

test("ログインの失敗を、画面で出し分ける理由にする", async () => {
  const cases = [
    [401, "wrong-password"],
    [429, "rate-limited"],
    [503, "unavailable"],
    [400, "rejected"],
    [403, "rejected"],
  ] as const;
  for (const [status, reason] of cases) {
    assert.deepEqual(await loginStaff("pw", respond(status, { error: "X" })), { ok: false, reason });
  }
  assert.deepEqual(await loginStaff("pw", async () => { throw new TypeError("offline"); }),
    { ok: false, reason: "offline" });
});

test("ログインはパスワードを JSON 本文で送る", async () => {
  let seen: [RequestInfo | URL, RequestInit | undefined] | null = null;
  const result = await loginStaff("correct horse", async (input, init) => {
    seen = [input, init];
    return new Response(JSON.stringify({ expiresAt: "2026-10-30T20:00:00.000Z" }), { status: 200 });
  });
  assert.deepEqual(result, { ok: true });
  assert.ok(seen);
  const [input, init] = seen as [RequestInfo | URL, RequestInit];
  assert.equal(input, STAFF_LOGIN_PATH);
  assert.equal(init.method, "POST");
  assert.equal(init.body, JSON.stringify({ password: "correct horse" }));
});

test("ログアウトは失効できたときだけ成功にする", async () => {
  let path: RequestInfo | URL | null = null;
  assert.equal(await logoutStaff(async (input) => { path = input; return new Response(null, { status: 204 }); }), true);
  assert.equal(path, STAFF_LOGOUT_PATH);
  assert.equal(await logoutStaff(respond(503, { error: "UNAVAILABLE" })), false);
  assert.equal(await logoutStaff(async () => { throw new TypeError("offline"); }), false);
});
