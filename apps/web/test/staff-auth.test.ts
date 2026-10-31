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
  staffLoginPath,
  staffReturnPath,
} from "../src/features/staff/auth.ts";

const NOW = Date.parse("2026-10-30T10:00:00.000Z");

function respond(status: number, body?: unknown): typeof fetch {
  return async () => new Response(body === undefined ? null : JSON.stringify(body), { status });
}

test("有効な Cookie は期限までの残り時間になる", async () => {
  const fetchImpl = respond(200, { expiresAt: "2026-10-30T10:01:00.000Z" });
  assert.deepEqual(await checkStaffSession(fetchImpl, () => NOW), { status: "active", expiresInMs: 60_000 });
});

test("残り時間は端末の時計ではなく、応答の Date から測る", async () => {
  const body = JSON.stringify({ expiresAt: "2026-10-30T10:01:00.000Z" });
  const dated = (date: string): typeof fetch => async () => new Response(body, { status: 200, headers: { Date: date } });
  // 端末の時計が1時間進んでいても、Server では残り1分
  const deviceAhead = () => NOW + 3_600_000;
  assert.deepEqual(await checkStaffSession(dated("Fri, 30 Oct 2026 10:00:00 GMT"), deviceAhead),
    { status: "active", expiresInMs: 60_000 });
  // 端末の時計が遅れていても、Server で切れていればログインし直し
  assert.deepEqual(await checkStaffSession(dated("Fri, 30 Oct 2026 10:02:00 GMT"), () => NOW - 3_600_000),
    { status: "unauthenticated" });
  // 読めない Date は無いものとして端末の時計を使う
  assert.deepEqual(await checkStaffSession(dated("garbage"), () => NOW), { status: "active", expiresInMs: 60_000 });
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
  assert.ok(seen);
  const [input, init] = seen as [RequestInfo | URL, RequestInit];
  assert.equal(input, STAFF_SESSION_PATH);
  assert.equal(init.credentials, "same-origin");
  assert.equal(init.cache, "no-store");
  assert.ok(init.signal instanceof AbortSignal);
});

test("応答が止まった session 照会は期限で中断し、操作可能扱いにしない", async () => {
  let signal: AbortSignal | undefined;
  const neverResponds: typeof fetch = async (_input, init) => {
    signal = init?.signal ?? undefined;
    return new Promise<Response>(() => {});
  };
  assert.deepEqual(await checkStaffSession(neverResponds, () => NOW, 5), { status: "unavailable" });
  assert.equal(signal?.aborted, true);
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

test("ログイン要求が止まっても待機を解除する", async () => {
  let signal: AbortSignal | undefined;
  const neverResponds: typeof fetch = async (_input, init) => {
    signal = init?.signal ?? undefined;
    return new Promise<Response>(() => {});
  };
  assert.deepEqual(await loginStaff("pw", neverResponds, 5), { ok: false, reason: "offline" });
  assert.equal(signal?.aborted, true);
});

test("ログアウトは失効できたときだけ成功にする", async () => {
  let path: RequestInfo | URL | null = null;
  assert.equal(await logoutStaff(async (input) => { path = input; return new Response(null, { status: 204 }); }), true);
  assert.equal(path, STAFF_LOGOUT_PATH);
  assert.equal(await logoutStaff(respond(503, { error: "UNAVAILABLE" })), false);
  assert.equal(await logoutStaff(async () => { throw new TypeError("offline"); }), false);
});

test("ログアウト要求が止まっても再試行できる", async () => {
  let signal: AbortSignal | undefined;
  const neverResponds: typeof fetch = async (_input, init) => {
    signal = init?.signal ?? undefined;
    return new Promise<Response>(() => {});
  };
  assert.equal(await logoutStaff(neverResponds, 5), false);
  assert.equal(signal?.aborted, true);
});

test("ログインし直したら、開いていたスタッフ画面に戻す", () => {
  assert.equal(staffLoginPath("/staff"), "/staff/login");
  assert.equal(staffLoginPath("/staff/cue"), "/staff/login?next=%2Fstaff%2Fcue");
  assert.equal(staffReturnPath(new URL(staffLoginPath("/staff/cue"), "https://example.test").search), "/staff/cue");
  for (const path of ["/staff/nova/control", "/staff/nova/output", "/staff/nova/guide",
    "/staff/puzzles", "/staff/puzzles/easy", "/staff/puzzles/normal", "/staff/puzzles/hard"]) {
    assert.equal(staffReturnPath(new URL(staffLoginPath(path), "https://example.test").search), path);
  }
  assert.equal(staffReturnPath(""), "/staff");
});

test("決まったスタッフ画面以外へは戻さない", () => {
  for (const next of ["https://evil.example", "//evil.example", "/staff/login", "/staff/../join", "/join", "/staff/cue/",
    "/staff/puzzles/unknown", "/staff/puzzles/../login"]) {
    assert.equal(staffReturnPath(`?next=${encodeURIComponent(next)}`), "/staff");
    assert.equal(staffLoginPath(next), "/staff/login");
  }
});
