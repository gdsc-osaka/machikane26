// 参加登録（join.ts）の応答の読み方のテスト。
//   npm test --workspace @machikane26/web
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkParticipantRegistration,
  PARTICIPANT_JOIN_PATH,
  parseJoinResponse,
  redeemJoinCode,
  redeemMockJoinCode,
} from "../src/features/participant/join.ts";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("200 の teamId でチームが決まる", async () => {
  assert.deepEqual(await parseJoinResponse(json(200, { sessionId: "s1", teamId: "C" })), {
    ok: true,
    teamId: "C",
  });
});

test("失敗の error を、画面で出し分ける理由にする", async () => {
  const cases = [
    [401, "UNAUTHENTICATED", "invalid"],
    [401, "REVOKED", "invalid"],
    [401, "EXPIRED", "expired"],
    [409, "ALREADY_REDEEMED", "used"],
    [503, "UNAVAILABLE", "unavailable"],
  ] as const;
  for (const [status, error, reason] of cases) {
    assert.deepEqual(await parseJoinResponse(json(status, { error })), { ok: false, reason });
  }
});

test("決めていない形の応答は、Server に届かなかったものとして扱う", async () => {
  // Server 側が未実装だと Next.js の 404（HTML）が返る
  assert.deepEqual(await parseJoinResponse(new Response("<html>", { status: 404 })), {
    ok: false,
    reason: "unavailable",
  });
  assert.deepEqual(await parseJoinResponse(json(200, { teamId: "E" })), {
    ok: false,
    reason: "unavailable",
  });
});

test("join code を POST し、通信エラーは unavailable にする", async () => {
  let called: { url: string; init?: RequestInit } | null = null;
  const ok = await redeemJoinCode("abc", async (url, init) => {
    called = { url: String(url), init };
    return json(200, { sessionId: "s1", teamId: "A" });
  });
  assert.deepEqual(ok, { ok: true, teamId: "A" });
  assert.equal(called!.url, PARTICIPANT_JOIN_PATH);
  assert.equal(called!.init?.method, "POST");
  assert.equal(called!.init?.body, JSON.stringify({ joinCode: "abc" }));

  const failed = await redeemJoinCode("abc", async () => {
    throw new TypeError("Failed to fetch");
  });
  assert.deepEqual(failed, { ok: false, reason: "unavailable" });
});

test("モックの join code は A〜D / teamA〜teamD", () => {
  assert.deepEqual(redeemMockJoinCode("teamB"), { ok: true, teamId: "B" });
  assert.deepEqual(redeemMockJoinCode("d"), { ok: true, teamId: "D" });
  assert.deepEqual(redeemMockJoinCode("E"), { ok: false, reason: "invalid" });
});

test("つながらないときの参加登録の確認: 200 は登録あり、401 は QR の読み取り直し、それ以外は判断しない", async () => {
  const reply = (status: number) => (async () => new Response("{}", { status })) as unknown as typeof fetch;
  assert.equal(await checkParticipantRegistration(reply(200)), "registered");
  assert.equal(await checkParticipantRegistration(reply(401)), "unregistered");
  assert.equal(await checkParticipantRegistration(reply(503)), "unknown");
  assert.equal(await checkParticipantRegistration((async () => { throw new Error("offline"); }) as unknown as typeof fetch), "unknown");
});
