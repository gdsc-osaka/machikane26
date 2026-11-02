import assert from "node:assert/strict";
import { test } from "node:test";
import {
  NOVA_SHUTDOWN_TIMER_SEC,
  freezeNovaShutdownTimer,
  initialNovaShutdownTimer,
  novaShutdownRemainingSec,
  novaTimerDeadline,
  showNovaShutdownTimer,
  toNovaShutdownTimerState,
} from "../src/features/nova/shutdown-timer.ts";
import {
  formatTimeLimit,
  timeLimitAdjustable,
  timeLimitAdjustmentLabel,
  timeLimitRemainingSec,
} from "../src/features/staff/time-limit.ts";

const start = Date.parse("2026-11-02T10:00:00.000Z");
const endsAt = new Date(start + NOVA_SHUTDOWN_TIMER_SEC * 1000).toISOString();

test("NOVA counts the Server deadline, so a Staff extension moves the projection too", () => {
  // Q03 の台詞で映す時点では、Server の締切からすでに 30 秒減っている（方針 a）
  const shown = showNovaShutdownTimer(initialNovaShutdownTimer(), start + 30_000);
  const state = toNovaShutdownTimerState(shown, { interferenceEndsAt: endsAt }, start + 30_000);
  assert.equal(state.formatted, "17:30");
  assert.equal(state.running, true);
  assert.equal(state.serverSynced, true);

  // Server が 1 分延長した STATE_SYNC を送れば、NOVA の中で何もしなくても表示が変わる
  const extended = new Date(Date.parse(endsAt) + 60_000).toISOString();
  assert.equal(toNovaShutdownTimerState(shown, { interferenceEndsAt: extended }, start + 30_000).formatted, "18:30");

  // 締切を過ぎたら 00:00 で止まる
  const ended = toNovaShutdownTimerState(shown, { interferenceEndsAt: endsAt }, start + 19 * 60_000);
  assert.equal(ended.formatted, "00:00");
  assert.equal(ended.running, false);
});

test("NOVA freezes at the countdown's send and ignores later deadline changes", () => {
  const shown = showNovaShutdownTimer(initialNovaShutdownTimer(), start);
  const frozen = freezeNovaShutdownTimer(shown, { interferenceEndsAt: endsAt }, start + 600_000);
  assert.equal(frozen.frozenRemainingSec, 480);
  const later = toNovaShutdownTimerState(frozen, { interferenceEndsAt: endsAt }, start + 700_000);
  assert.equal(later.formatted, "08:00");
  assert.equal(later.running, false);
  // 2回目の「送信！」でも最初の値のまま
  assert.equal(freezeNovaShutdownTimer(frozen, { interferenceEndsAt: endsAt }, start + 900_000).frozenRemainingSec, 480);
});

test("without a Server deadline NOVA counts a provisional 18 minutes from when it was shown", () => {
  const hidden = initialNovaShutdownTimer();
  assert.equal(novaShutdownRemainingSec(hidden, null, start), NOVA_SHUTDOWN_TIMER_SEC);
  assert.equal(toNovaShutdownTimerState(hidden, null, start).running, false);
  const shown = showNovaShutdownTimer(hidden, start);
  const state = toNovaShutdownTimerState(shown, { interferenceEndsAt: null }, start + 60_000);
  assert.equal(state.formatted, "17:00");
  assert.equal(state.serverSynced, false);
  // Server の締切が届いたらそちらが優先
  const later = new Date(start + 20 * 60_000).toISOString();
  assert.equal(toNovaShutdownTimerState(shown, { interferenceEndsAt: later }, start + 60_000).formatted, "19:00");
  // 表示し直しても仮の締切は延びない
  assert.equal(showNovaShutdownTimer({ ...shown, active: false }, start + 120_000).localEndsAtMs, shown.localEndsAtMs);
});

test("Staff time limit helpers follow the Server acceptance rule", () => {
  assert.equal(timeLimitRemainingSec(null, start), null);
  assert.equal(timeLimitRemainingSec("broken", start), null);
  assert.equal(timeLimitRemainingSec(endsAt, start + 60_000), 17 * 60);
  assert.equal(timeLimitRemainingSec(endsAt, start + 20 * 60_000), 0);
  assert.equal(timeLimitAdjustable("INTERFERENCE", endsAt, start), true);
  assert.equal(timeLimitAdjustable("INTERFERENCE", endsAt, Date.parse(endsAt)), false);
  assert.equal(timeLimitAdjustable("FINAL_TRANSMISSION", endsAt, start), false);
  assert.equal(timeLimitAdjustable("INTERFERENCE", null, start), false);
  assert.equal(formatTimeLimit(0.4), "00:01");
  assert.equal(formatTimeLimit(1080), "18:00");
  assert.deepEqual([-60, -10, 10, 60].map(timeLimitAdjustmentLabel), ["-1分", "-10秒", "+10秒", "+1分"]);
});

test("the projection counts the deadline from its own Staff socket, so it moves without the NOVA Control page", () => {
  const extended = new Date(Date.parse(endsAt) + 60_000).toISOString();
  const direct = { sessionId: "session-01", interferenceEndsAt: extended };
  // 進行画面で延長したが、NOVA操作画面は閉じていて snapshot は古いまま
  const fromControl = { interferenceEndsAt: endsAt };
  assert.deepEqual(novaTimerDeadline(direct, true, "session-01", fromControl), { interferenceEndsAt: extended });
  const shown = showNovaShutdownTimer(initialNovaShutdownTimer(), start);
  assert.equal(
    toNovaShutdownTimerState(shown, novaTimerDeadline(direct, true, "session-01", fromControl), start).formatted,
    "19:00",
  );
});

test("the projection falls back to the NOVA Control snapshot when its own socket cannot be trusted", () => {
  const direct = { sessionId: "session-01", interferenceEndsAt: endsAt };
  const fromControl = { interferenceEndsAt: "2026-11-02T10:20:00.000Z" };
  // 切れている・別の session・まだ受け取っていない
  assert.equal(novaTimerDeadline(direct, false, "session-01", fromControl), fromControl);
  assert.equal(novaTimerDeadline(direct, true, "session-02", fromControl), fromControl);
  assert.equal(novaTimerDeadline(direct, true, null, fromControl), fromControl);
  assert.equal(novaTimerDeadline(null, true, "session-01", fromControl), fromControl);
  assert.equal(novaTimerDeadline(null, false, "session-01", null), null);
});
