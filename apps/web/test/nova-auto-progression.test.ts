import assert from "node:assert/strict";
import { test } from "node:test";
import { pendingAutoServerAction, upcomingAutoServerAction } from "../src/features/nova/auto-progression.ts";
import { buildFixtureSnapshot } from "../src/features/nova/fixtures.ts";
import { createDefaultCueAutoEnabled, type NovaEntryStatus, type NovaRun } from "../src/features/nova/model.ts";

const sessionId = "s-auto-01";

function summary(phase: "OBSERVATION" | "ANALYSIS" | "INTERFERENCE", q02: NovaEntryStatus | null, changes = {}) {
  const run: NovaRun = {
    formatVersion: 1, runId: `${sessionId}:run`, sessionId, manifestVersion: "test", revision: 3,
    selectedCueId: "Q02_ANALYSIS", localShowStartedAt: null,
    entries: q02 === null ? [] : [{
      cueId: "Q02_ANALYSIS", playbackId: "pb-q02", status: q02, cause: "AUTO", startedAt: 1, endedAt: null,
    }],
  };
  const snapshot = {
    ...buildFixtureSnapshot({
      presetId: "OBSERVATION_ALL_4_CORRECT", sessionId, connectionEpoch: "ep", receivedSeq: 1, stateVersion: 5,
    }),
    phase,
  };
  return {
    masterAutoArmed: true, autoHoldReasons: [], cueAutoEnabled: createDefaultCueAutoEnabled(), run, snapshot,
    activePlaybackId: null as string | null, currentTimeSec: 0, durationSec: 0,
    ...changes,
  };
}

test("Q02 を流し始めたら「解析開始」、流し終えたら「未知信号」を、それぞれ1つの鍵で返す", () => {
  assert.equal(pendingAutoServerAction(summary("OBSERVATION", null), sessionId), null);
  assert.equal(pendingAutoServerAction(summary("OBSERVATION", "RESERVED"), sessionId), null, "準備中はまだ送らない");

  const analysis = pendingAutoServerAction(summary("OBSERVATION", "STARTED"), sessionId);
  assert.equal(analysis?.kind, "startAnalysis");
  assert.equal(analysis?.key, `${sessionId}:run:pb-q02:startAnalysis`);
  // 解析開始より先に Q02 が終わっても、まず解析開始を送る
  assert.equal(pendingAutoServerAction(summary("OBSERVATION", "COMPLETED"), sessionId)?.kind, "startAnalysis");

  assert.equal(pendingAutoServerAction(summary("ANALYSIS", "STARTED"), sessionId), null, "流している間は未知信号を送らない");
  const interference = pendingAutoServerAction(summary("ANALYSIS", "COMPLETED"), sessionId);
  assert.equal(interference?.kind, "startInterference");
  assert.equal(interference?.key, `${sessionId}:run:pb-q02:startInterference`);

  // 進行で先に進めていれば何も送らない
  assert.equal(pendingAutoServerAction(summary("INTERFERENCE", "COMPLETED"), sessionId), null);
});

test("SKIP・中断・失敗した Q02 では、未知信号を自動で送らない", () => {
  for (const status of ["SKIPPED", "INTERRUPTED", "FAILED", "REWOUND"] as const) {
    assert.equal(pendingAutoServerAction(summary("ANALYSIS", status), sessionId), null, status);
    assert.equal(pendingAutoServerAction(summary("OBSERVATION", status), sessionId), null, status);
  }
});

test("AUTO マスター・Q02 の個別 AUTO が OFF、保留中、別セッション、開始前なら送らない", () => {
  const off = (changes: object) => pendingAutoServerAction(summary("ANALYSIS", "COMPLETED", changes), sessionId);
  assert.equal(off({ masterAutoArmed: false }), null);
  assert.equal(off({ autoHoldReasons: ["DISCONNECTED"] }), null);
  assert.equal(off({ cueAutoEnabled: { ...createDefaultCueAutoEnabled(), Q02_ANALYSIS: false } }), null);
  assert.equal(pendingAutoServerAction(summary("ANALYSIS", "COMPLETED"), "s-other"), null);
  assert.equal(pendingAutoServerAction(summary("ANALYSIS", "COMPLETED"), null), null);
  const waiting = summary("OBSERVATION", "STARTED");
  assert.equal(pendingAutoServerAction({ ...waiting, snapshot: { ...waiting.snapshot, sessionStatus: "WAITING" } }, sessionId), null);
  assert.equal(pendingAutoServerAction({ ...waiting, snapshot: null }, sessionId), null);
});

test("Q02 を再演したときは、最後の再生で判定する", () => {
  const base = summary("ANALYSIS", "COMPLETED");
  const replaying = {
    ...base,
    run: {
      ...base.run,
      entries: [
        ...base.run.entries,
        { cueId: "Q02_ANALYSIS" as const, playbackId: "pb-q02-replay", status: "STARTED" as const, cause: "REPLAY" as const, startedAt: 2, endedAt: null },
      ],
    },
  };
  assert.equal(pendingAutoServerAction(replaying, sessionId), null, "再演の途中では未知信号を送らない");
});

test("Q02 を流している間は、終わりに送る「未知信号」を同じ鍵と残り秒数で予告する", () => {
  const playing = { activePlaybackId: "pb-q02", currentTimeSec: 12, durationSec: 17 };
  const upcoming = upcomingAutoServerAction(summary("ANALYSIS", "STARTED", playing), sessionId);
  assert.equal(upcoming?.kind, "startInterference");
  assert.equal(upcoming?.remainingSec, 5);
  // 流し終えたあとに送るものと同じ鍵なので、予告の時点で取りやめられる
  assert.equal(upcoming?.key, pendingAutoServerAction(summary("ANALYSIS", "COMPLETED"), sessionId)?.key);
  // 解析開始の返事を待っている間も予告する。長さが分からなければ残りは出さない
  const waiting = upcomingAutoServerAction(summary("OBSERVATION", "STARTED", { ...playing, durationSec: 0 }), sessionId);
  assert.equal(waiting?.kind, "startInterference");
  assert.equal(waiting?.remainingSec, null);

  for (const status of ["RESERVED", "COMPLETED", "SKIPPED", "REWOUND"] as const) {
    assert.equal(upcomingAutoServerAction(summary("ANALYSIS", status, playing), sessionId), null, status);
  }
  assert.equal(upcomingAutoServerAction(summary("ANALYSIS", "STARTED", { ...playing, masterAutoArmed: false }), sessionId), null);
  assert.equal(upcomingAutoServerAction(summary("INTERFERENCE", "STARTED", playing), sessionId), null);
});
