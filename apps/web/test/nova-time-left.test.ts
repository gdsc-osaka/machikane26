import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DEFAULT_NOVA_MANIFEST } from "../src/features/nova/cue-manifest.ts";
import {
  applyServerSnapshot,
  applyShutdownRemaining,
  createInitialEngineState,
  handleCommandEnvelope,
  handleMediaLifecycleEvent,
  setAssetsAndAudioReady,
  type NovaEngineState,
} from "../src/features/nova/engine.ts";
import { buildFixtureSnapshot, type NovaFixturePresetId } from "../src/features/nova/fixtures.ts";
import {
  buildLiveCuePlayPlan,
  TIME_LEFT_CAPTION_ONLY_SEC,
  type LiveStudioSceneData,
} from "../src/features/nova/live-studio-bridge.ts";
import type { NovaCueId } from "../src/features/nova/model.ts";
import {
  initialNovaShutdownTimer,
  novaRemainingSecForTimeLeft,
} from "../src/features/nova/shutdown-timer.ts";

const scenes = JSON.parse(
  readFileSync(new URL("../public/nova/scenes_manifest.json", import.meta.url), "utf8")
) as LiveStudioSceneData[];

function snapshot(presetId: NovaFixturePresetId, receivedSeq = 1) {
  return buildFixtureSnapshot({
    presetId, sessionId: "s-time-left", connectionEpoch: "ep-1", receivedSeq, stateVersion: 10 + receivedSeq,
  });
}

function command(state: NovaEngineState, id: string, intent: Parameters<typeof handleCommandEnvelope>[1]["intent"]) {
  return handleCommandEnvelope(state, { commandId: id, expectedRevision: state.run.revision, intent }, 1000).state;
}

/** Q03_REPAIR まで消化し、未知信号の受信中（INTERFERENCE）で AUTO を有効にした状態 */
function interferenceState(): NovaEngineState {
  let state = createInitialEngineState({
    sessionId: "s-time-left", manifest: DEFAULT_NOVA_MANIFEST, playerEpoch: "epoch-time-left", nowMs: 0,
  });
  state = setAssetsAndAudioReady(state, { assetsReady: true, audioUnlocked: true, nowMs: 0 }).state;
  for (const cueId of ["Q01_INTRO", "Q01_FILTER", "Q01_POSITION", "Q01_REPORT", "Q02_ANALYSIS", "Q03_WARNING", "Q03_REPAIR"] as const) {
    state = command(state, `skip-${cueId}`, { kind: "SKIP", cueId });
  }
  state = command(state, "arm", { kind: "SET_MASTER_AUTO", armed: true });
  return applyServerSnapshot(state, snapshot("INTERFERENCE_STARTED"), { nowMs: 1000 }).state;
}

function finish(state: NovaEngineState, nowMs: number) {
  const playbackId = state.activePlaybackId!;
  const playing = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_PLAYING", playerEpoch: state.playerEpoch, playbackId, durationSec: 5, nowMs,
  }).state;
  return handleMediaLifecycleEvent(playing, {
    kind: "MEDIA_ENDED", playerEpoch: playing.playerEpoch, playbackId, nowMs: nowMs + 5000,
  }).state;
}

test("残り10・5・3・1分になったら、それぞれ1回だけお知らせを喋る", () => {
  let state = interferenceState();
  const played: NovaCueId[] = [];
  let clock = 2000;
  for (let remaining = 18 * 60; remaining >= 0; remaining--) {
    clock += 1000;
    state = applyShutdownRemaining(state, remaining, clock).state;
    if (state.mediaState === "PREPARING" && state.activeCueId) {
      played.push(state.activeCueId);
      state = finish(state, clock);
    }
  }
  assert.deepEqual(played, ["TIME_LEFT_10", "TIME_LEFT_05", "TIME_LEFT_03", "TIME_LEFT_01"]);
  assert.ok(state.run.entries.filter((e) => e.cueId.startsWith("TIME_LEFT")).every((e) => e.cause === "AUTO"));
});

test("残り時間のお知らせは次の候補（NEXT）にならない", () => {
  const state = applyShutdownRemaining(interferenceState(), 900, 2000).state;
  assert.equal(state.nextCandidateCueId, "Q04_TRACE");
  const atTen = applyShutdownRemaining(state, 600, 3000).state;
  assert.equal(atTen.activeCueId, "TIME_LEFT_10");
  assert.equal(atTen.nextCandidateCueId, "Q04_TRACE");
});

test("Q04_TRACE の再生中に残り10分になったら、Q04_TRACE のあとにお知らせを喋る", () => {
  let state = applyShutdownRemaining(interferenceState(), 610, 2000).state;
  state = applyServerSnapshot(state, snapshot("INTERFERENCE_Q04_1_TEAM_UNLOCKED", 2), { nowMs: 3000 }).state;
  assert.equal(state.activeCueId, "Q04_TRACE");
  const q04PlaybackId = state.activePlaybackId!;
  state = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_PLAYING", playerEpoch: state.playerEpoch, playbackId: q04PlaybackId, durationSec: 34.1, nowMs: 3100,
  }).state;

  // Q04_TRACE（約34秒）の途中で残り10分を過ぎても割り込まない
  for (let remaining = 609; remaining >= 580; remaining--) {
    state = applyShutdownRemaining(state, remaining, 3100 + (610 - remaining) * 1000).state;
  }
  assert.equal(state.activeCueId, "Q04_TRACE");
  assert.equal(state.evaluations.TIME_LEFT_10.candidateStatus, "ELIGIBLE");

  state = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_ENDED", playerEpoch: state.playerEpoch, playbackId: q04PlaybackId, nowMs: 40_000,
  }).state;
  assert.equal(state.activeCueId, "TIME_LEFT_10", "Q04_TRACE が終わったら続けて残り10分のお知らせ");
});

test("お知らせの時刻から45秒以上遅れたら喋らない（言っている残り時間と表示がずれる）", () => {
  let state = interferenceState();
  // AUTO を止めている間に残り10分を過ぎた
  state = command(state, "disarm", { kind: "SET_MASTER_AUTO", armed: false });
  state = applyShutdownRemaining(state, 555, 2000).state;
  assert.equal(state.evaluations.TIME_LEFT_10.condition, "FALSE");
  state = command(state, "rearm", { kind: "SET_MASTER_AUTO", armed: true });
  state = applyShutdownRemaining(state, 554, 3000).state;
  assert.equal(state.mediaState, "IDLE");
});

test("全チームが大謎を完了したら（Q05_SOURCE 以降）お知らせしない", () => {
  let state = applyShutdownRemaining(interferenceState(), 400, 2000).state;
  state = command(state, "skip-q04", { kind: "SKIP", cueId: "Q04_TRACE" });
  state = command(state, "q05-auto-off", { kind: "SET_CUE_AUTO", cueId: "Q05_SOURCE", enabled: false });
  state = applyServerSnapshot(state, snapshot("INTERFERENCE_Q05_ALL_4_REVEALED", 2), { nowMs: 3000 }).state;
  state = applyShutdownRemaining(state, 300, 4000).state;
  assert.equal(state.mediaState, "IDLE");
  assert.equal(state.evaluations.TIME_LEFT_05.candidateStatus, "EXPIRED");
});

test("締切が分からない・「送信！」で止めたあとは残り秒数を渡さない", () => {
  const timer = initialNovaShutdownTimer();
  assert.equal(novaRemainingSecForTimeLeft(timer, { interferenceEndsAt: null }, 0), null);
  const endsAt = { interferenceEndsAt: new Date(600_500).toISOString() };
  assert.equal(novaRemainingSecForTimeLeft(timer, endsAt, 0), 601, "表示と同じく切り上げる");
  assert.equal(novaRemainingSecForTimeLeft({ ...timer, frozenRemainingSec: 300 }, endsAt, 0), null);
});

test("お知らせは直前の台詞のモニターを映したまま喋る。音声が無ければ字幕だけ出す", () => {
  const plan = buildLiveCuePlayPlan(scenes, "TIME_LEFT_05", { previousCueId: "Q04_TRACE" });
  assert.ok(plan);
  const q04Last = buildLiveCuePlayPlan(scenes, "Q04_TRACE")!.sceneData.chunks.at(-1)!;
  for (const chunk of plan.sceneData.chunks) {
    assert.equal(chunk.monitor_stage, q04Last.monitor_stage);
    assert.equal(chunk.comm_sub, q04Last.comm_sub);
  }
  if (!scenes.some((s) => s.id === "TIME_LEFT_05")) {
    assert.equal(plan.audioUrl, null);
    assert.equal(plan.durationSec, TIME_LEFT_CAPTION_ONLY_SEC);
    assert.equal(plan.sceneData.chunks[0].caption, "「自動遮断まで、残り5分です。急いでください。」");
  }
});
