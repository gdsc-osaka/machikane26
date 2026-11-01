import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DEFAULT_NOVA_MANIFEST } from "../src/features/nova/cue-manifest.ts";
import { applyServerSnapshot, createInitialEngineState, handleCommandEnvelope,
  handleMediaLifecycleEvent, setAssetsAndAudioReady } from "../src/features/nova/engine.ts";
import { buildFixtureSnapshot } from "../src/features/nova/fixtures.ts";
import { buildLiveCuePlayPlan } from "../src/features/nova/live-studio-bridge.ts";
import { NOVA_CUE_IDS, type NovaSnapshot } from "../src/features/nova/model.ts";
import { STOP_WAVE_EFFECT_START_DELAY_MS } from "../../game-server/src/config/game-timing.ts";

const now = Date.parse("2026-11-01T06:00:00Z");
function ready() {
  let state = setAssetsAndAudioReady(createInitialEngineState({ sessionId: "test", nowMs: now }),
    { assetsReady: true, audioUnlocked: true, nowMs: now }).state;
  state = { ...state, autoHoldReasons: [] };
  state.run.entries = NOVA_CUE_IDS.slice(0, NOVA_CUE_IDS.indexOf("Q05_COUNTDOWN")).map((cueId) => ({
    cueId, playbackId: cueId, cause: "MANUAL", status: "COMPLETED", startedAt: now - 2000, endedAt: now - 1000,
  }));
  return state;
}
function reservation(delayMs = STOP_WAVE_EFFECT_START_DELAY_MS): NovaSnapshot {
  return { ...buildFixtureSnapshot({ presetId: "FINAL_TRANSMISSION_READY", sessionId: "test",
    connectionEpoch: "test", receivedSeq: 2, stateVersion: 20, nowMs: now }),
    stopWaveEffectStarted: true, stopWaveEffectStartedAt: new Date(now + delayMs).toISOString(),
    stopWaveEffectEndsAt: new Date(now + delayMs + 15_000).toISOString() };
}

test("server reservation schedules the countdown once, including with normal AUTO off", () => {
  const result = applyServerSnapshot(ready(), reservation(), { nowMs: now });
  assert.equal(result.state.activeCueId, "Q05_COUNTDOWN");
  assert.equal(result.state.run.entries.at(-1)?.cause, "SYNC");
  const effect = result.effects.find((effect) => effect.kind === "LOAD_AND_PLAY_CUE");
  assert.equal(effect?.kind, "LOAD_AND_PLAY_CUE");
  if (effect?.kind !== "LOAD_AND_PLAY_CUE") return;
  assert.equal(effect.scheduledStartAtMs, now + STOP_WAVE_EFFECT_START_DELAY_MS - 2909);
  const duplicate = applyServerSnapshot(result.state, { ...reservation(), receivedSeq: 3 }, { nowMs: now + 100 });
  assert(!duplicate.effects.some((effect) => effect.kind === "LOAD_AND_PLAY_CUE"));
  assert.equal(duplicate.state.run.entries.filter((entry) => entry.cueId === "Q05_COUNTDOWN").length, 1);
});

test("late notifications, reconnects, disabled sync and inactive sessions do not emit a false countdown", () => {
  assert.equal(applyServerSnapshot(ready(), reservation(2000), { nowMs: now }).effects.length, 0);
  assert.equal(applyServerSnapshot(ready(), reservation(), { nowMs: now, isInitialOrReconnectedSync: true }).effects.length, 0);
  assert.equal(applyServerSnapshot(ready(), { ...reservation(), sessionStatus: "WAITING" }, { nowMs: now }).effects.length, 0);
  assert.equal(applyServerSnapshot(ready(), reservation(), { nowMs: now + 5000 }).effects.length, 0);
  const disabled = ready();
  disabled.manifest = { ...disabled.manifest, countdownSyncEnabled: false };
  assert.equal(applyServerSnapshot(disabled, reservation(), { nowMs: now }).effects.length, 0);
  const held = { ...ready(), autoHoldReasons: ["AUTH_EXPIRED" as const] };
  assert.equal(applyServerSnapshot(held, reservation(), { nowMs: now }).effects.length, 0);
});

test("STOP cancels a reserved countdown and a duplicate notification does not rearm it", () => {
  const reserved = applyServerSnapshot(ready(), reservation(), { nowMs: now }).state;
  const stopped = handleCommandEnvelope(reserved, { commandId: "stop", expectedRevision: reserved.run.revision,
    intent: { kind: "STOP_TO_IDLE" } }, now + 100).state;
  const duplicate = applyServerSnapshot(stopped, reservation(), { nowMs: now + 200 });
  assert.equal(duplicate.state.activeCueId, null);
  assert.equal(duplicate.effects.length, 0);
});

test("SYNC pause is refused and completion can still advance to success and ending", () => {
  let state = applyServerSnapshot(ready(), reservation(), { nowMs: now }).state;
  const playbackId = state.activePlaybackId!;
  state = handleMediaLifecycleEvent(state, { kind: "MEDIA_PLAYING", playerEpoch: state.playerEpoch,
    playbackId, durationSec: 4.685, nowMs: now + 2000 }).state;
  assert.equal(state.stopWaveSync.countdownSuppressedReason, null);
  const paused = handleCommandEnvelope(state, { commandId: "pause", expectedRevision: state.run.revision,
    intent: { kind: "PAUSE" } }, now + 2100);
  assert.equal(paused.result.accepted, false);
  state = handleMediaLifecycleEvent(state, { kind: "MEDIA_ENDED", playerEpoch: state.playerEpoch,
    playbackId, nowMs: now + 6000 }).state;
  state = { ...state, masterAutoArmed: true, localGates: { ...state.localGates, q05SuccessDeviceStableConfirmed: true } };
  const cleared = applyServerSnapshot(state, { ...reservation(), phase: "FINISHED", stateVersion: 21,
    gameClearedAt: new Date(now + 19000).toISOString() }, { nowMs: now + 19000 });
  assert.equal(cleared.state.activeCueId, "Q05_SUCCESS");
  const finished = handleMediaLifecycleEvent(cleared.state, { kind: "MEDIA_ENDED", playerEpoch: cleared.state.playerEpoch,
    playbackId: cleared.state.activePlaybackId!, nowMs: now + 35000 });
  assert.equal(finished.state.activeCueId, "Q06_ENDING");
});

test("the send marker matches the actual built-in audio and fits the server's preparation window", () => {
  const raw = JSON.parse(readFileSync(new URL("../public/nova/scenes_manifest.json", import.meta.url), "utf8"));
  const plan = buildLiveCuePlayPlan(raw, "Q05_COUNTDOWN")!;
  const cue = DEFAULT_NOVA_MANIFEST.cues.find((cue) => cue.cueId === "Q05_COUNTDOWN")!;
  const fire = plan.sceneData.chunks.find((chunk) => chunk.monitor_stage === "TRANSMIT_FIRE")!;
  assert.equal(Math.round(fire.start * 1000), cue.sendMarkerMs);
  assert(Math.abs(plan.durationSec - cue.expectedDurationSec) < 0.001);
  assert(STOP_WAVE_EFFECT_START_DELAY_MS > cue.sendMarkerMs! + 400);
});
