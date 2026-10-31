import assert from "node:assert/strict";
import { test } from "node:test";
import { stopWaveTime } from "../src/features/participant/stop-wave-clock.ts";

test("予約時刻を待ち、途中復帰は実経過時間から描画し、終了後に再再生しない", () => {
  const start = "2026-10-30T00:00:03.000Z";
  const end = "2026-10-30T00:00:18.000Z";
  const at = (s: string) => Date.parse(`2026-10-30T00:00:${s}.000Z`);
  assert.deepEqual(stopWaveTime(start, end, at("02")), { phase: "waiting", elapsed: 0 });
  assert.deepEqual(stopWaveTime(start, end, at("09")), { phase: "playing", elapsed: 6000 });
  assert.deepEqual(stopWaveTime(start, end, at("18")), { phase: "ended", elapsed: 15000 });
  assert.deepEqual(stopWaveTime(start, end, at("30")), { phase: "ended", elapsed: 15000 });
});

test("時刻が不正なら発射せず、異なる尺は引き伸ばさない", () => {
  assert.equal(stopWaveTime(null, null, 0).phase, "invalid");
  assert.equal(stopWaveTime("invalid", "invalid", 0).phase, "invalid");
  assert.equal(stopWaveTime("2026-10-30T00:00:00Z", "2026-10-30T00:00:20Z", Date.parse("2026-10-30T00:00:17Z")).elapsed, 15000);
  assert.equal(stopWaveTime("2026-10-30T00:00:00Z", "2026-10-30T00:00:05Z", Date.parse("2026-10-30T00:00:06Z")).elapsed, 5000);
});
