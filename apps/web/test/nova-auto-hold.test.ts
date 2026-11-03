import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_NOVA_MANIFEST } from "../src/features/nova/cue-manifest.ts";
import {
  applyHoldReason,
  applyServerSnapshot,
  createInitialEngineState,
  handleCommandEnvelope,
  requestCue,
  setAssetsAndAudioReady,
  switchEngineSession,
  updateHoldReason,
} from "../src/features/nova/engine.ts";
import { buildFixtureSnapshot } from "../src/features/nova/fixtures.ts";
import type { NovaAutoHoldReason } from "../src/features/nova/model.ts";

const sessionId = "s-hold-01";

function armedState() {
  let state = createInitialEngineState({
    sessionId,
    manifest: DEFAULT_NOVA_MANIFEST,
    playerEpoch: "epoch-hold",
    nowMs: 1_000,
  });
  state = setAssetsAndAudioReady(state, { assetsReady: true, audioUnlocked: true, nowMs: 1_000 }).state;
  state = handleCommandEnvelope(state, {
    commandId: "arm", expectedRevision: state.run.revision,
    intent: { kind: "SET_MASTER_AUTO", armed: true },
  }, 1_000).state;
  assert.equal(state.masterAutoArmed, true);
  return state;
}

/** 時間切れで最終送信へ移った同期。AUTO が動ける状態なら Q05_SOURCE をすぐ開始する。 */
function timeoutSnapshot(forSessionId = sessionId) {
  return {
    ...buildFixtureSnapshot({
      presetId: "INTERFERENCE_STARTED", sessionId: forSessionId,
      connectionEpoch: "ep-hold", receivedSeq: 2, stateVersion: 10,
    }),
    phase: "FINAL_TRANSMISSION" as const,
    finalTransmissionReason: "TIMEOUT" as const,
  };
}

const transientReasons: NovaAutoHoldReason[] = [
  "DISCONNECTED", "SYNC_TIMEOUT", "AUTH_EXPIRED", "CONTROLLER_MISSING", "STORAGE_ERROR", "SESSION_SWITCH_PENDING",
];

test("一時的な保留ではマスターをOFFにせず、保留中は自動発話を止める", () => {
  for (const reason of transientReasons) {
    const held = updateHoldReason(armedState(), reason, true, 2_000);
    assert.equal(held.masterAutoArmed, true, reason);
    assert.deepEqual(held.autoHoldReasons, [reason]);
    assert.equal(held.evaluations.Q05_SOURCE.canAutoPlay, false, reason);
  }
  // 同期を受け取っても外れない保留の間は、条件が揃っても開始しない。
  const held = updateHoldReason(armedState(), "CONTROLLER_MISSING", true, 2_000);
  const synced = applyServerSnapshot(held, timeoutSnapshot(), { nowMs: 3_000 });
  assert.equal(synced.state.activeCueId, null);
  assert.equal(synced.effects.length, 0);
});

test("保留が外れたら、保留中に条件が揃った台詞を次の同期を待たずに開始する", () => {
  let state = updateHoldReason(armedState(), "CONTROLLER_MISSING", true, 2_000);
  state = applyServerSnapshot(state, timeoutSnapshot(), { nowMs: 3_000 }).state;
  assert.equal(state.activeCueId, null);

  const released = applyHoldReason(state, "CONTROLLER_MISSING", false, 4_000);
  assert.equal(released.state.masterAutoArmed, true);
  assert.deepEqual(released.state.autoHoldReasons, []);
  assert.equal(released.state.activeCueId, "Q05_SOURCE");
  assert.equal(released.effects.filter((effect) => effect.kind === "LOAD_AND_PLAY_CUE").length, 1);

  // ほかの保留が残っていれば開始しない。
  let twoHolds = updateHoldReason(armedState(), "CONTROLLER_MISSING", true, 2_000);
  twoHolds = updateHoldReason(twoHolds, "STORAGE_ERROR", true, 2_000);
  twoHolds = applyServerSnapshot(twoHolds, timeoutSnapshot(), { nowMs: 3_000 }).state;
  const stillHeld = applyHoldReason(twoHolds, "CONTROLLER_MISSING", false, 4_000);
  assert.equal(stillHeld.state.activeCueId, null);
  assert.equal(stillHeld.effects.length, 0);
});

test("別セッションの同期では止めるだけでマスターはOFFにせず、同じセッションに戻れば再開する", () => {
  const mismatch = applyServerSnapshot(armedState(), timeoutSnapshot("s-hold-other"), { nowMs: 2_000 });
  assert.equal(mismatch.sessionMismatchDetected, true);
  assert.equal(mismatch.state.masterAutoArmed, true);
  assert.deepEqual(mismatch.state.autoHoldReasons, ["SESSION_SWITCH_PENDING"]);
  assert.equal(mismatch.state.activeCueId, null);
  assert.equal(mismatch.state.run.sessionId, sessionId);

  const back = applyServerSnapshot(mismatch.state, timeoutSnapshot(), { nowMs: 3_000 });
  assert.equal(back.state.masterAutoArmed, true);
  assert.deepEqual(back.state.autoHoldReasons, []);
  assert.equal(back.state.activeCueId, "Q05_SOURCE");
});

test("通信が切れてつながり直しても、マスターはOFFにならず保留も残らない", () => {
  let state = updateHoldReason(armedState(), "DISCONNECTED", true, 2_000);
  state = updateHoldReason(state, "SYNC_TIMEOUT", true, 2_000);
  const reconnected = applyServerSnapshot(state, buildFixtureSnapshot({
    presetId: "OBSERVATION_INITIAL", sessionId, connectionEpoch: "ep-reconnected", receivedSeq: 1, stateVersion: 3,
  }), { nowMs: 5_000 });
  assert.equal(reconnected.state.masterAutoArmed, true);
  assert.deepEqual(reconnected.state.autoHoldReasons, []);
});

test("確認が要る保留（読み込み・素材の版の変更）ではマスターをOFFにする", () => {
  const loaded = createInitialEngineState({ sessionId, manifest: DEFAULT_NOVA_MANIFEST, nowMs: 1_000 });
  assert.equal(loaded.masterAutoArmed, false);
  assert.deepEqual(loaded.autoHoldReasons, ["INITIAL_OR_RECONNECTED"]);

  const unarmed = setAssetsAndAudioReady(loaded, { assetsReady: true, audioUnlocked: true, nowMs: 1_000 }).state;
  const switched = switchEngineSession(unarmed, { newSessionId: "s-hold-next", restoredRun: null, nowMs: 2_000 });
  assert.equal(switched.state.masterAutoArmed, false);
  assert.deepEqual(switched.state.autoHoldReasons, ["INITIAL_OR_RECONNECTED"]);

  const played = requestCue(armedState(), { cueId: "Q01_INTRO", cause: "MANUAL", nowMs: 2_000 }).state;
  const changed = setAssetsAndAudioReady(played, {
    assetsReady: true,
    manifest: { ...DEFAULT_NOVA_MANIFEST, manifestVersion: `${DEFAULT_NOVA_MANIFEST.manifestVersion}-next` },
    nowMs: 3_000,
  }).state;
  assert.equal(changed.masterAutoArmed, false);
  assert.ok(changed.autoHoldReasons.includes("MANIFEST_CHANGED"));

  // マスターを手でONにすると、確認が要る保留は外れる。
  const rearmed = handleCommandEnvelope(switched.state, {
    commandId: "rearm", expectedRevision: switched.state.run.revision,
    intent: { kind: "SET_MASTER_AUTO", armed: true },
  }, 3_000).state;
  assert.equal(rearmed.masterAutoArmed, true);
  assert.deepEqual(rearmed.autoHoldReasons, []);
});

test("セッション切替ではONのマスターを維持し、一時的な保留だけ引き継ぐ", () => {
  const switched = switchEngineSession(armedState(), { newSessionId: "s-hold-next", restoredRun: null, nowMs: 2_000 });
  assert.equal(switched.state.masterAutoArmed, true);
  assert.deepEqual(switched.state.autoHoldReasons, []);

  let held = updateHoldReason(armedState(), "DISCONNECTED", true, 2_000);
  held = updateHoldReason(held, "SESSION_SWITCH_PENDING", true, 2_000);
  const switchedWhileHeld = switchEngineSession(held, { newSessionId: "s-hold-next", restoredRun: null, nowMs: 3_000 });
  assert.equal(switchedWhileHeld.state.masterAutoArmed, true);
  assert.deepEqual(switchedWhileHeld.state.autoHoldReasons, ["DISCONNECTED"]);

  // 新しいセッションの同期が届けば、そのまま自動発話を再開できる。
  const synced = applyServerSnapshot(switched.state, buildFixtureSnapshot({
    presetId: "OBSERVATION_INITIAL", sessionId: "s-hold-next", connectionEpoch: "ep-next", receivedSeq: 1, stateVersion: 1,
  }), { nowMs: 4_000 });
  assert.equal(synced.state.masterAutoArmed, true);
  assert.deepEqual(synced.state.autoHoldReasons, []);
});
