import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluateStopWaveSync,
  summarizeObservations,
  validateCanonicalTeamSet,
} from "../src/features/nova/conditions.ts";
import {
  DEFAULT_NOVA_MANIFEST,
  inspectSelectedAssets,
  validateManifestJson,
} from "../src/features/nova/cue-manifest.ts";
import {
  applyServerSnapshot,
  createInitialEngineState,
  handleCommandEnvelope,
  handleMediaLifecycleEvent,
  requestCue,
  setAssetsAndAudioReady,
  switchEngineSession,
  updateHoldReason,
} from "../src/features/nova/engine.ts";
import { buildFixtureSnapshot } from "../src/features/nova/fixtures.ts";
import { pendingAutoServerAction } from "../src/features/nova/auto-progression.ts";
import { NOVA_AUTO_CUE_IDS, NOVA_CUE_IDS } from "../src/features/nova/model.ts";
import {
  createNewNovaRun,
  findUnfinishedEntryOnReload,
  loadNovaRunForSession,
  saveNovaRun,
  type StorageLike,
} from "../src/features/nova/run-storage.ts";
import {
  createVersionTracker,
  evaluateIncomingStateSync,
  parseIncomingStaffFrame,
  shouldPollForQ04Unlock,
  toNovaSnapshot,
} from "../src/features/nova/server-adapter.ts";
import { validateNovaChannelMessage } from "../src/features/nova/window-channel.ts";
import { staffSocketUrl, staffWebSocketEndpoint } from "../src/lib/staff-connection.ts";

test("NOVA接続先はStaffと同じ設定を使い、古いセッションIDを必ず上書きする", () => {
  const endpoint = staffWebSocketEndpoint("https://example.test/staff/nova/control");
  assert.equal(endpoint, "wss://example.test/ws");
  const url = new URL(staffSocketUrl("wss://example.test/ws?sessionId=old&role=PARTICIPANT_WEB", "current"));
  assert.equal(url.searchParams.get("sessionId"), "current");
  assert.equal(url.searchParams.get("role"), "STAFF_WEB");
});

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  public failOnSet = false;

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failOnSet) {
      throw new Error("QuotaExceededError: Simulated storage failure");
    }
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }
}

function createReadyState(nowMs = 1_000_000) {
  const base = createInitialEngineState({
    sessionId: "s-test-01",
    manifest: DEFAULT_NOVA_MANIFEST,
    playerEpoch: "epoch-test-1",
    nowMs,
  });
  return setAssetsAndAudioReady(base, {
    assetsReady: true,
    audioUnlocked: true,
    nowMs,
  }).state;
}

function timeoutSnapshot() {
  return {
    ...buildFixtureSnapshot({
      presetId: "INTERFERENCE_STARTED", sessionId: "s-test-01",
      connectionEpoch: "ep-1", receivedSeq: 2, stateVersion: 10,
    }),
    phase: "FINAL_TRANSMISSION" as const,
    finalTransmissionReason: "TIMEOUT" as const,
  };
}

function armAuto(state: ReturnType<typeof createReadyState>) {
  return handleCommandEnvelope(state, {
    commandId: "arm-timeout-test", expectedRevision: state.run.revision,
    intent: { kind: "SET_MASTER_AUTO", armed: true },
  }, 1000).state;
}

test("時間切れなら大謎もQ04も未完了でQ05_SOURCEへ進み、重複同期では再演しない", () => {
  const snapshot = timeoutSnapshot();
  assert(snapshot.teams.every((team) => !team.coordinatesRevealed));
  const applied = applyServerSnapshot(armAuto(createReadyState()), snapshot, { nowMs: 2000 });
  assert.equal(applied.state.activeCueId, "Q05_SOURCE");
  assert.equal(applied.state.run.entries[0].cause, "AUTO");
  assert.equal(applied.effects.filter((effect) => effect.kind === "LOAD_AND_PLAY_CUE").length, 1);

  const repeated = applyServerSnapshot(applied.state, { ...snapshot, receivedSeq: 3 }, { nowMs: 2100 });
  assert.equal(repeated.state.activePlaybackId, applied.state.activePlaybackId);
  assert.equal(repeated.effects.length, 0);

  const playing = handleMediaLifecycleEvent(repeated.state, {
    kind: "MEDIA_PLAYING", playerEpoch: repeated.state.playerEpoch,
    playbackId: repeated.state.activePlaybackId!, durationSec: 30, nowMs: 2200,
  }).state;
  const ended = handleMediaLifecycleEvent(playing, {
    kind: "MEDIA_ENDED", playerEpoch: playing.playerEpoch,
    playbackId: playing.activePlaybackId!, nowMs: 32_200,
  }).state;
  const after = applyServerSnapshot(ended, { ...snapshot, receivedSeq: 4, stateVersion: 11 }, { nowMs: 33_000 });
  assert.equal(ended.activeCueId, "Q05_SEND_GUIDE", "最終送信段階なら信号源の説明後に送信案内へ自動でつながる");
  assert.equal(after.state.activePlaybackId, ended.activePlaybackId, "重複同期では送信案内を再演しない");
  assert.equal(after.effects.length, 0);
});

test("時間切れはQ03/Q04の準備中・再生中にも割り込み、旧再生の終了通知を無視する", () => {
  for (const cueId of ["Q03_WARNING", "Q04_TRACE"] as const) {
    for (const playing of [false, true]) {
      let state = armAuto(createReadyState());
      state = handleCommandEnvelope(state, {
        commandId: "confirm-warning", expectedRevision: state.run.revision,
        intent: { kind: "SET_LOCAL_GATE", gate: "q03WarningOutputConfirmed", confirmed: true },
      }, 1050).state;
      state = requestCue(state, { cueId, cause: "MANUAL", nowMs: 1100 }).state;
      const oldPlaybackId = state.activePlaybackId!;
      if (playing) state = handleMediaLifecycleEvent(state, {
        kind: "MEDIA_PLAYING", playerEpoch: state.playerEpoch,
        playbackId: oldPlaybackId, durationSec: 30, nowMs: 1200,
      }).state;
      const applied = applyServerSnapshot(state, timeoutSnapshot(), { nowMs: 2000 });
      assert.equal(applied.state.activeCueId, "Q05_SOURCE", `${cueId} / playing=${playing}`);
      assert.equal(applied.state.run.entries.find((entry) => entry.playbackId === oldPlaybackId)?.status, "INTERRUPTED");
      const stale = handleMediaLifecycleEvent(applied.state, {
        kind: "MEDIA_ENDED", playerEpoch: state.playerEpoch, playbackId: oldPlaybackId, nowMs: 2100,
      });
      assert.equal(stale.accepted, false);
      assert.equal(stale.state.activeCueId, "Q05_SOURCE");
    }
  }
});

test("手動での最終送信・理由未送信は大謎完了条件を飛ばさない", () => {
  for (const finalTransmissionReason of ["STAFF", null, undefined] as const) {
    const applied = applyServerSnapshot(armAuto(createReadyState()), {
      ...timeoutSnapshot(), finalTransmissionReason,
    }, { nowMs: 2000 });
    assert.equal(applied.state.evaluations.Q05_SOURCE.condition, "FALSE");
    // 段階を追う記録の保存（PERSIST_RUN）だけで、再生は始めない
    assert.deepEqual(applied.effects.map((e) => e.kind), ["PERSIST_RUN"]);
  }
});

test("時間切れでもAUTO解除・個別OFF・一時停止・再接続保留を越えて再生しない", () => {
  const ready = createReadyState();
  const armed = armAuto(ready);
  const individualOff = handleCommandEnvelope(armed, {
    commandId: "off-source", expectedRevision: armed.run.revision,
    intent: { kind: "SET_CUE_AUTO", cueId: "Q05_SOURCE", enabled: false },
  }, 1100).state;
  const preparing = requestCue(armed, { cueId: "Q04_TRACE", cause: "MANUAL", nowMs: 1100 }).state;
  const paused = { ...preparing, mediaState: "PAUSED" as const };
  for (const state of [ready, individualOff, paused, updateHoldReason(armed, "CONTROLLER_MISSING", true, 1200)]) {
    const applied = applyServerSnapshot(state, timeoutSnapshot(), { nowMs: 2000 });
    assert.deepEqual(applied.effects.filter((e) => e.kind !== "PERSIST_RUN"), []);
    assert.notEqual(applied.state.activeCueId, "Q05_SOURCE");
  }
  // 再接続後の同期は通常の同期と同じに扱う。通信断の保留は外れ、時間切れの台詞を開始する。
  const disconnected = updateHoldReason(armed, "DISCONNECTED", true, 1200);
  assert.equal(disconnected.masterAutoArmed, true);
  const reconnected = applyServerSnapshot(disconnected, timeoutSnapshot(), { nowMs: 2000 });
  assert.equal(reconnected.state.masterAutoArmed, true);
  assert.deepEqual(reconnected.state.autoHoldReasons, []);
  assert.equal(reconnected.state.activeCueId, "Q05_SOURCE");
});

test("Staff同期から時間切れの理由をNOVAへ渡し、未送信はnullにする", () => {
  const payload = {
    role: "STAFF_WEB" as const, sessionStatus: "ACTIVE" as const,
    phase: "FINAL_TRANSMISSION" as const, teams: [], participatingTeamIds: [],
    stopWaveEffectStarted: false, stopWaveEffectStartedAt: null, stopWaveEffectEndsAt: null, gameClearedAt: null,
  };
  for (const reason of ["STAFF", "TIMEOUT", null, undefined] as const) {
    const snapshot = toNovaSnapshot({
      payload: { ...payload, finalTransmissionReason: reason }, sessionId: "s-test-01",
      connectionEpoch: "ep-1", receivedSeq: 1, stateVersion: 10,
    });
    assert.equal(snapshot.finalTransmissionReason, reason ?? null);
  }
});

test("T01: 通信なし（Server未接続）でも Q01_INTRO〜Q06_ENDING をスタッフの手動クリックで全編進行できる", () => {
  let state = createReadyState(10_000);
  assert.equal(state.snapshot, null);
  assert.equal(state.mediaState, "IDLE");

  // Confirm required local gates for Q05_SUCCESS (and manual-without-server gate)
  for (const gate of [
    "q05TimeLimitRescueConfirmed",
    "q05ManualSuccessWithoutServerConfirmed",
  ] as const) {
    state = handleCommandEnvelope(
      state,
      {
        commandId: `gate-${gate}`,
        expectedRevision: state.run.revision,
        intent: { kind: "SET_LOCAL_GATE", gate, confirmed: true },
      },
      10_100
    ).state;
  }

  // Play all cues manually, the stop-wave countdown included
  const manualSequence = NOVA_CUE_IDS;
  let clock = 20_000;

  for (const cueId of manualSequence) {
    const playCmd = handleCommandEnvelope(
      state,
      {
        commandId: `play-${cueId}`,
        expectedRevision: state.run.revision,
        intent: { kind: "PLAY", cueId },
      },
      clock
    );
    assert.equal(playCmd.result.accepted, true, `${cueId} should be accepted manually`);
    state = playCmd.state;
    assert.equal(state.mediaState, "PREPARING");
    assert.equal(state.activeCueId, cueId);

    const pbId = state.activePlaybackId!;
    clock += 100;
    state = handleMediaLifecycleEvent(state, {
      kind: "MEDIA_PLAYING",
      playerEpoch: state.playerEpoch,
      playbackId: pbId,
      durationSec: 10,
      nowMs: clock,
    }).state;
    assert.equal(state.mediaState, "PLAYING");

    clock += 1000;
    state = handleMediaLifecycleEvent(state, {
      kind: "MEDIA_ENDED",
      playerEpoch: state.playerEpoch,
      playbackId: pbId,
      nowMs: clock,
    }).state;
    assert.equal(state.mediaState, "IDLE");
    assert.equal(state.evaluations[cueId].candidateStatus, "CONSUMED");
  }

  assert.equal(state.nextCandidateCueId, null, "All sequential cues should be consumed");
  assert.equal(state.activeIdleId, "IDLE_WAVE_END");
});

test("T02: 小謎進捗 — 現行main（observationフィールド無し）はUNKNOWN扱いとし0件と断定しない。PR #61形式では未入力・不正解・4/4正解・再提出による不正解への変化を正しく反映する", () => {
  // 1. Current main compatibility (no observation field on StaffTeamState)
  const snapUnknown = buildFixtureSnapshot({
    presetId: "OBSERVATION_UNKNOWN_MAIN",
    sessionId: "s-test-01",
    connectionEpoch: "ep-1",
    receivedSeq: 1,
    stateVersion: 1,
  });
  const summaryUnknown = summarizeObservations(snapUnknown);
  assert.equal(summaryUnknown.state, "UNKNOWN");
  assert.equal(summaryUnknown.correctCount, null, "Do not claim 0 correct when UNKNOWN");

  let state = createReadyState();
  // Advance Q01 so Q02_ANALYSIS prerequisite is met
  for (const q1 of ["Q01_INTRO", "Q01_FILTER", "Q01_POSITION", "Q01_REPORT"] as const) {
    state = handleCommandEnvelope(
      state,
      {
        commandId: `skip-${q1}`,
        expectedRevision: state.run.revision,
        intent: { kind: "SKIP", cueId: q1 },
      },
      1000
    ).state;
  }

  state = applyServerSnapshot(state, snapUnknown, { nowMs: 2000 }).state;
  assert.equal(state.evaluations.Q02_ANALYSIS.condition, "UNKNOWN");
  assert.equal(state.evaluations.Q02_ANALYSIS.canAutoPlay, false);

  // 2. Partial (2 correct, 1 incorrect, 1 unsubmitted) -> FALSE
  const snapPartial = buildFixtureSnapshot({
    presetId: "OBSERVATION_PARTIAL_2_OF_4",
    sessionId: "s-test-01",
    connectionEpoch: "ep-1",
    receivedSeq: 2,
    stateVersion: 2,
  });
  state = applyServerSnapshot(state, snapPartial, { nowMs: 3000 }).state;
  assert.equal(state.evaluations.Q02_ANALYSIS.condition, "FALSE");

  // 3. All 4 teams correct -> TRUE
  const snapAll4 = buildFixtureSnapshot({
    presetId: "OBSERVATION_ALL_4_CORRECT",
    sessionId: "s-test-01",
    connectionEpoch: "ep-1",
    receivedSeq: 3,
    stateVersion: 3,
  });
  state = applyServerSnapshot(state, snapAll4, { nowMs: 4000 }).state;
  assert.equal(state.evaluations.Q02_ANALYSIS.condition, "TRUE");
  assert.equal(state.evaluations.Q02_ANALYSIS.candidateStatus, "ELIGIBLE");

  // 4. If a team re-submits an incorrect yaw before Q02 is played, condition must return to FALSE (no sticky cumulative flag!)
  const snapReverted = buildFixtureSnapshot({
    presetId: "OBSERVATION_PARTIAL_2_OF_4",
    sessionId: "s-test-01",
    connectionEpoch: "ep-1",
    receivedSeq: 4,
    stateVersion: 3, // Even with equal stateVersion!
  });
  state = applyServerSnapshot(state, snapReverted, { nowMs: 5000 }).state;
  assert.equal(
    state.evaluations.Q02_ANALYSIS.condition,
    "FALSE",
    "Must not keep sticky true flag when latest observation.correct becomes false"
  );
});

test("T03: Q04_TRACE は finalPuzzleUnlocked、Q05_SOURCE は全4チームの coordinatesRevealed で判定し、ready や 3チーム配列と混同しない", () => {
  // Canonical team set validation rejects empty or 3-team arrays
  assert.equal(validateCanonicalTeamSet([]).valid, false);
  assert.equal(
    validateCanonicalTeamSet([
      {
        teamId: "A",
        observationStatus: "CORRECT",
        interferenceCleared: true,
        finalPuzzleUnlocked: true,
        coordinatesRevealed: true,
        ready: true,
      },
    ]).valid,
    false
  );

  let state = createReadyState();
  for (const prereq of [
    "Q01_INTRO",
    "Q01_FILTER",
    "Q01_POSITION",
    "Q01_REPORT",
    "Q02_ANALYSIS",
    "Q03_WARNING",
    "Q03_REPAIR",
  ] as const) {
    state = handleCommandEnvelope(
      state,
      {
        commandId: `skip-${prereq}`,
        expectedRevision: state.run.revision,
        intent: { kind: "SKIP", cueId: prereq },
      },
      1000
    ).state;
  }

  // Q04: 1 team finalPuzzleUnlocked = true -> Q04_TRACE is TRUE & ELIGIBLE
  const snapQ04 = buildFixtureSnapshot({
    presetId: "INTERFERENCE_Q04_1_TEAM_UNLOCKED",
    sessionId: "s-test-01",
    connectionEpoch: "ep-1",
    receivedSeq: 1,
    stateVersion: 5,
  });
  state = applyServerSnapshot(state, snapQ04, { nowMs: 2000 }).state;
  assert.equal(state.evaluations.Q04_TRACE.condition, "TRUE");
  assert.equal(state.evaluations.Q04_TRACE.candidateStatus, "ELIGIBLE");
  assert.equal(state.evaluations.Q05_SOURCE.condition, "FALSE");

  // Skip Q04_TRACE, then inject Q05 where all 4 have coordinatesRevealed=true, but only 2 have ready=true
  state = handleCommandEnvelope(
    state,
    {
      commandId: "skip-Q04",
      expectedRevision: state.run.revision,
      intent: { kind: "SKIP", cueId: "Q04_TRACE" },
    },
    2500
  ).state;

  const snapQ05 = buildFixtureSnapshot({
    presetId: "INTERFERENCE_Q05_ALL_4_REVEALED",
    sessionId: "s-test-01",
    connectionEpoch: "ep-1",
    receivedSeq: 2,
    stateVersion: 6,
  });
  state = applyServerSnapshot(state, snapQ05, { nowMs: 3000 }).state;
  assert.equal(
    state.evaluations.Q05_SOURCE.condition,
    "TRUE",
    "Q05_SOURCE must be TRUE when all 4 teams have coordinatesRevealed=true even if ready is 2/4"
  );
  assert.equal(state.evaluations.Q05_SOURCE.candidateStatus, "ELIGIBLE");
});

test("T04 & T20: 同一 stateVersion の STATE_SYNC は破棄せず受理して receivedSeq を進め、小さい stateVersion や古い connectionEpoch は破棄する", () => {
  let tracker = createVersionTracker("s-test-01", "epoch-A");
  const snapBase = buildFixtureSnapshot({
    presetId: "OBSERVATION_PARTIAL_2_OF_4",
    sessionId: "s-test-01",
    connectionEpoch: "epoch-A",
    receivedSeq: 1,
    stateVersion: 10,
  });

  const first = evaluateIncomingStateSync(tracker, {
    sessionId: "s-test-01",
    connectionEpoch: "epoch-A",
    stateVersion: 10,
    payload: {
      role: "STAFF_WEB",
      sessionStatus: "ACTIVE",
      phase: "OBSERVATION",
      teams: [],
      stopWaveEffectStarted: false,
      stopWaveEffectStartedAt: null,
      stopWaveEffectEndsAt: null,
      gameClearedAt: null,
    participatingTeamIds: [],
    },
  });
  assert.equal(first.accepted, true);
  if (first.accepted) {
    tracker = first.tracker;
    assert.equal(first.snapshot.receivedSeq, 1);
  }

  // Equal stateVersion (10) -> must be accepted and increment receivedSeq to 2!
  const secondEqual = evaluateIncomingStateSync(tracker, {
    sessionId: "s-test-01",
    connectionEpoch: "epoch-A",
    stateVersion: 10,
    payload: {
      role: "STAFF_WEB",
      sessionStatus: "ACTIVE",
      phase: "OBSERVATION",
      teams: snapBase.teams as never,
      stopWaveEffectStarted: false,
      stopWaveEffectStartedAt: null,
      stopWaveEffectEndsAt: null,
      gameClearedAt: null,
    participatingTeamIds: [],
    },
  });
  assert.equal(secondEqual.accepted, true, "Equal stateVersion must be accepted");
  if (secondEqual.accepted) {
    tracker = secondEqual.tracker;
    assert.equal(secondEqual.snapshot.receivedSeq, 2);
  }

  // Smaller stateVersion (9 < 10) -> rejected
  const staleVer = evaluateIncomingStateSync(tracker, {
    sessionId: "s-test-01",
    connectionEpoch: "epoch-A",
    stateVersion: 9,
    payload: {
      role: "STAFF_WEB",
      sessionStatus: "ACTIVE",
      phase: "OBSERVATION",
      teams: [],
      stopWaveEffectStarted: false,
      stopWaveEffectStartedAt: null,
      stopWaveEffectEndsAt: null,
      gameClearedAt: null,
    participatingTeamIds: [],
    },
  });
  assert.equal(staleVer.accepted, false);
  if (!staleVer.accepted) {
    assert.equal(staleVer.reason, "STALE_VERSION");
  }

  // Older connectionEpoch -> rejected
  const staleEpoch = evaluateIncomingStateSync(tracker, {
    sessionId: "s-test-01",
    connectionEpoch: "epoch-OLD",
    stateVersion: 99,
    payload: {
      role: "STAFF_WEB",
      sessionStatus: "ACTIVE",
      phase: "OBSERVATION",
      teams: [],
      stopWaveEffectStarted: false,
      stopWaveEffectStartedAt: null,
      stopWaveEffectEndsAt: null,
      gameClearedAt: null,
    participatingTeamIds: [],
    },
  });
  assert.equal(staleEpoch.accepted, false);
  if (!staleEpoch.accepted) {
    assert.equal(staleEpoch.reason, "STALE_EPOCH");
  }
});

test("T05: 手動再生とAUTO発火の同時競合 — 単一入口 requestCue により直列化され、二重再生されない", () => {
  let state = createReadyState();
  for (const q1 of ["Q01_INTRO", "Q01_FILTER", "Q01_POSITION", "Q01_REPORT"] as const) {
    state = handleCommandEnvelope(
      state,
      {
        commandId: `skip-${q1}`,
        expectedRevision: state.run.revision,
        intent: { kind: "SKIP", cueId: q1 },
      },
      1000
    ).state;
  }

  // Manual request starts PREPARING Q02_ANALYSIS
  const manualRes = requestCue(state, {
    cueId: "Q02_ANALYSIS",
    cause: "MANUAL",
    nowMs: 2000,
  });
  assert.equal(manualRes.accepted, true);
  state = manualRes.state;
  assert.equal(state.mediaState, "PREPARING");

  // Simultaneous AUTO request or second manual click while PREPARING must be rejected
  const autoRes = requestCue(state, {
    cueId: "Q02_ANALYSIS",
    cause: "AUTO",
    nowMs: 2001,
  });
  assert.equal(autoRes.accepted, false);

  const duplicateManual = requestCue(state, {
    cueId: "Q02_ANALYSIS",
    cause: "MANUAL",
    nowMs: 2002,
  });
  assert.equal(duplicateManual.accepted, false);
  assert.equal(
    state.run.entries.filter((e) => e.cueId === "Q02_ANALYSIS").length,
    1,
    "Only a single entry must be reserved"
  );
});

test("T06: Q03_REPAIR の再生中に Q04_TRACE 条件が成立しても割り込まず、Q03_REPAIR 終了後に再生される", () => {
  let state = createReadyState();
  for (const prereq of [
    "Q01_INTRO",
    "Q01_FILTER",
    "Q01_POSITION",
    "Q01_REPORT",
    "Q02_ANALYSIS",
    "Q03_WARNING",
  ] as const) {
    state = handleCommandEnvelope(
      state,
      {
        commandId: `skip-${prereq}`,
        expectedRevision: state.run.revision,
        intent: { kind: "SKIP", cueId: prereq },
      },
      1000
    ).state;
  }

  // Enable Q04 AUTO and arm Master AUTO
  state = handleCommandEnvelope(
    state,
    {
      commandId: "enable-q04-auto",
      expectedRevision: state.run.revision,
      intent: { kind: "SET_CUE_AUTO", cueId: "Q04_TRACE", enabled: true },
    },
    1100
  ).state;
  state = handleCommandEnvelope(
    state,
    {
      commandId: "arm-master",
      expectedRevision: state.run.revision,
      intent: { kind: "SET_MASTER_AUTO", armed: true },
    },
    1200
  ).state;

  // Start playing Q03_REPAIR
  const startQ03 = requestCue(state, {
    cueId: "Q03_REPAIR",
    cause: "MANUAL",
    nowMs: 2000,
  });
  state = startQ03.state;
  const q03PlaybackId = state.activePlaybackId!;
  state = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_PLAYING",
    playerEpoch: state.playerEpoch,
    playbackId: q03PlaybackId,
    durationSec: 44.7,
    nowMs: 2100,
  }).state;
  assert.equal(state.activeCueId, "Q03_REPAIR");

  // While Q03_REPAIR is playing, Server sends finalPuzzleUnlocked=true for Team A
  const snapQ04 = buildFixtureSnapshot({
    presetId: "INTERFERENCE_Q04_1_TEAM_UNLOCKED",
    sessionId: "s-test-01",
    connectionEpoch: "ep-1",
    receivedSeq: 1,
    stateVersion: 10,
  });
  const duringPlay = applyServerSnapshot(state, snapQ04, {
    nowMs: 5000,
  });
  state = duringPlay.state;

  // Must NOT interrupt Q03_REPAIR
  assert.equal(state.activeCueId, "Q03_REPAIR");
  assert.equal(state.mediaState, "PLAYING");

  // Now Q03_REPAIR finishes -> Q04_TRACE should automatically trigger!
  const afterQ03Ended = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_ENDED",
    playerEpoch: state.playerEpoch,
    playbackId: q03PlaybackId,
    nowMs: 46_800,
  });
  state = afterQ03Ended.state;
  assert.equal(
    state.activeCueId,
    "Q04_TRACE",
    "Q04_TRACE must auto-trigger immediately after Q03_REPAIR finishes"
  );
  assert.equal(state.mediaState, "PREPARING");
});

test("T07: 古い playbackId または古い playerEpoch の ended/progress イベントは無視され、現在の再生を壊さない", () => {
  let state = createReadyState();
  const playRes = requestCue(state, {
    cueId: "Q01_INTRO",
    cause: "MANUAL",
    nowMs: 1000,
  });
  state = playRes.state;
  const currentPb = state.activePlaybackId!;

  state = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_PLAYING",
    playerEpoch: state.playerEpoch,
    playbackId: currentPb,
    durationSec: 47.9,
    nowMs: 1100,
  }).state;

  // Stale playbackId ended event
  const stalePbRes = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_ENDED",
    playerEpoch: state.playerEpoch,
    playbackId: "pb-stale-old-id",
    nowMs: 1200,
  });
  assert.equal(stalePbRes.accepted, false);
  assert.equal(stalePbRes.state.mediaState, "PLAYING");
  assert.equal(stalePbRes.state.activeCueId, "Q01_INTRO");

  // Stale playerEpoch ended event
  const staleEpochRes = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_ENDED",
    playerEpoch: "epoch-old-999",
    playbackId: currentPb,
    nowMs: 1300,
  });
  assert.equal(staleEpochRes.accepted, false);
  assert.equal(staleEpochRes.state.mediaState, "PLAYING");
});

test("T08 & T09: 再接続後の同期でもマスターはOFFにならず、フェーズ進行済みの古いキューは EXPIRED になり再生しない", () => {
  let state = createReadyState();
  // Arm Master AUTO (all target cues have cueAutoEnabled=true by default)
  state = handleCommandEnvelope(
    state,
    {
      commandId: "c3",
      expectedRevision: state.run.revision,
      intent: { kind: "SET_MASTER_AUTO", armed: true },
    },
    1200
  ).state;

  // Simulate reconnect where phase is already INTERFERENCE and Team A has unlocked final puzzle
  const snapReconnect = buildFixtureSnapshot({
    presetId: "INTERFERENCE_Q04_1_TEAM_UNLOCKED",
    sessionId: "s-test-01",
    connectionEpoch: "ep-reconnected",
    receivedSeq: 1,
    stateVersion: 25,
  });
  state = updateHoldReason(state, "DISCONNECTED", true, 1500);
  const res = applyServerSnapshot(state, snapReconnect, {
    nowMs: 2000,
  });
  state = res.state;

  assert.equal(state.masterAutoArmed, true, "A reconnect must not disarm Master AUTO");
  assert.deepEqual(state.autoHoldReasons, []);
  assert.equal(state.activeCueId, null, "Must not replay cues of a phase that has already passed");

  // Q01 and Q02 must be marked EXPIRED because phase is already INTERFERENCE
  assert.equal(state.evaluations.Q01_INTRO.candidateStatus, "EXPIRED");
  assert.equal(state.evaluations.Q02_ANALYSIS.candidateStatus, "EXPIRED");
});

test("T09 (Polling): Q04_TRACE 用の限定 STATE_SYNC_REQUESTED ポーリング条件が phase=INTERFERENCE・Q04未再生・IDLE のときだけ true になる", () => {
  assert.equal(
    shouldPollForQ04Unlock({
      socketOpen: true,
      phase: "INTERFERENCE",
      q04Consumed: false,
      mediaState: "IDLE",
    }),
    true
  );
  assert.equal(
    shouldPollForQ04Unlock({
      socketOpen: true,
      phase: "INTERFERENCE",
      q04Consumed: true,
      mediaState: "IDLE",
    }),
    false,
    "Must stop polling once Q04_TRACE is consumed"
  );
  assert.equal(
    shouldPollForQ04Unlock({
      socketOpen: true,
      phase: "INTERFERENCE",
      q04Consumed: false,
      mediaState: "PLAYING",
    }),
    false,
    "Must not poll while another video is playing"
  );
  assert.equal(
    shouldPollForQ04Unlock({
      socketOpen: true,
      phase: "OBSERVATION",
      q04Consumed: false,
      mediaState: "IDLE",
    }),
    false
  );
});

test("T11: BroadcastChannel メッセージ検証と commandId 重複排除・古い expectedRevision の拒否", () => {
  // Invalid protocol version rejected
  const invalidMsg = validateNovaChannelMessage({
    localProtocolVersion: 999,
    type: "HELLO",
    senderId: "x",
    role: "CONTROLLER",
    sentAt: Date.now(),
  });
  assert.equal(invalidMsg.ok, false);

  const state = createReadyState();
  const env = {
    commandId: "dup-cmd-1",
    expectedRevision: state.run.revision,
    intent: { kind: "PLAY" as const, cueId: "Q01_INTRO" as const },
  };

  const first = handleCommandEnvelope(state, env, 1000);
  assert.equal(first.result.accepted, true);
  assert.equal(first.effects.length, 2);

  // Sending the exact same commandId again returns cached result with 0 new effects
  const second = handleCommandEnvelope(first.state, env, 1050);
  assert.equal(second.result.accepted, true);
  assert.equal(second.effects.length, 0);

  // Sending a new commandId with stale expectedRevision is rejected
  const staleCmd = handleCommandEnvelope(
    first.state,
    {
      commandId: "new-cmd-stale-rev",
      expectedRevision: 1, // current is 2
      intent: { kind: "SELECT_CUE", cueId: "Q01_FILTER" },
    },
    1100
  );
  assert.equal(staleCmd.result.accepted, false);
});

test("T12: 再読み込み時、STARTED または RESERVED の未確定 entry が残っていれば RECOVERY 状態に入り、自動で先頭から再演しない", () => {
  const mem = new MemoryStorage();
  const run = createNewNovaRun({
    sessionId: "s-reload-test",
    manifestVersion: DEFAULT_NOVA_MANIFEST.manifestVersion,
  });
  run.entries.push({
    cueId: "Q01_INTRO",
    playbackId: "pb-interrupted-reload",
    status: "STARTED",
    cause: "MANUAL",
    startedAt: 1000,
    endedAt: null,
    lastPositionSec: 18.4,
  });
  saveNovaRun(run, mem);

  const loaded = loadNovaRunForSession("s-reload-test", mem);
  assert.ok(loaded);
  const unfinished = findUnfinishedEntryOnReload(loaded);
  assert.equal(unfinished?.cueId, "Q01_INTRO");

  const reloadedState = createInitialEngineState({
    sessionId: "s-reload-test",
    manifest: DEFAULT_NOVA_MANIFEST,
    existingRun: loaded,
  });

  assert.equal(reloadedState.mediaState, "RECOVERY");
  assert.equal(reloadedState.recoveryCueId, "Q01_INTRO");
  assert.equal(reloadedState.recoveryLastPositionSec, 18.4);

  // Staff chooses MARK_COMPLETED to move on without re-playing
  const resolved = handleCommandEnvelope(
    reloadedState,
    {
      commandId: "rec-1",
      expectedRevision: reloadedState.run.revision,
      intent: {
        kind: "RECOVER_DECISION",
        cueId: "Q01_INTRO",
        decision: "MARK_COMPLETED",
      },
    },
    5000
  );
  assert.equal(resolved.result.accepted, true);
  assert.equal(resolved.state.recoveryCueId, null);
  assert.equal(
    resolved.state.evaluations.Q01_INTRO.candidateStatus,
    "CONSUMED"
  );
});

test("T13: セッション切替時、旧sessionの再生中台詞を INTERRUPTED で保存・停止し、playerEpoch を更新してAUTOを解除する", () => {
  let state = createReadyState();
  const playRes = requestCue(state, {
    cueId: "Q01_INTRO",
    cause: "MANUAL",
    nowMs: 1000,
  });
  state = playRes.state;
  const oldEpoch = state.playerEpoch;
  const oldPb = state.activePlaybackId!;

  //Incoming snapshot from a different session triggers SESSION_SWITCH_PENDING without auto-switching
  const otherSnap = buildFixtureSnapshot({
    presetId: "OBSERVATION_INITIAL",
    sessionId: "s-test-02-new",
    connectionEpoch: "ep-2",
    receivedSeq: 1,
    stateVersion: 1,
  });
  const mismatchRes = applyServerSnapshot(state, otherSnap, { nowMs: 2000 });
  assert.equal(mismatchRes.sessionMismatchDetected, true);
  assert.equal(
    mismatchRes.state.autoHoldReasons.includes("SESSION_SWITCH_PENDING"),
    true
  );
  assert.equal(mismatchRes.state.run.sessionId, "s-test-01");

  // Staff confirms session switch
  const switched = switchEngineSession(mismatchRes.state, {
    newSessionId: "s-test-02-new",
    restoredRun: null,
    nowMs: 3000,
  });

  assert.equal(switched.oldRunFinalized.sessionId, "s-test-01");
  assert.equal(switched.oldRunFinalized.entries[0].status, "INTERRUPTED");
  assert.equal(switched.state.run.sessionId, "s-test-02-new");
  assert.notEqual(switched.state.playerEpoch, oldEpoch);
  assert.equal(switched.state.masterAutoArmed, false);

  // Late event from old session epoch is ignored
  const lateEv = handleMediaLifecycleEvent(switched.state, {
    kind: "MEDIA_ENDED",
    playerEpoch: oldEpoch,
    playbackId: oldPb,
    nowMs: 3100,
  });
  assert.equal(lateEv.accepted, false);
});

test("T14 & T15: 停止波カウントダウンの有効・無効と startedAt〜endsAt 共通時刻追従、および Q05_SUCCESS の gameClearedAt 待ち", () => {
  let state = createReadyState(10_000);

  // Q05_COUNTDOWN is rejected only by a manifest that disables countdownSyncEnabled
  assert.equal(DEFAULT_NOVA_MANIFEST.countdownSyncEnabled, true);
  const disabled = setAssetsAndAudioReady(state, {
    assetsReady: true, manifest: { ...DEFAULT_NOVA_MANIFEST, countdownSyncEnabled: false }, nowMs: 10_000,
  }).state;
  assert.equal(requestCue(disabled, { cueId: "Q05_COUNTDOWN", cause: "MANUAL", nowMs: 10_000 }).accepted, false);
  assert.equal(requestCue(state, { cueId: "Q05_COUNTDOWN", cause: "MANUAL", nowMs: 10_000 }).accepted, true);

  // Common clock tracking for Q05_EFFECT
  const snapWave = buildFixtureSnapshot({
    presetId: "STOP_WAVE_ACTIVE_NOW",
    sessionId: "s-test-01",
    connectionEpoch: "ep-1",
    receivedSeq: 1,
    stateVersion: 20,
    nowMs: 50_000,
  });
  const syncActive = evaluateStopWaveSync(
    snapWave,
    DEFAULT_NOVA_MANIFEST,
    50_000
  );
  assert.equal(syncActive.phase, "ACTIVE");
  assert.equal(syncActive.seekOffsetSec, 2); // started 2000ms ago

  // Q05_SUCCESS must NOT become ELIGIBLE when stopWaveEffect ends if gameClearedAt is still null
  state = applyServerSnapshot(state, snapWave, { nowMs: 50_000 }).state;
  assert.equal(state.evaluations.Q05_SUCCESS.condition, "FALSE");
  assert.equal(state.evaluations.Q05_SUCCESS.candidateStatus, "BLOCKED");

  // gameClearedAt が確定すれば、会場の確認チェックなしで再生できる
  const snapCleared = buildFixtureSnapshot({
    presetId: "GAME_CLEARED_FINISHED",
    sessionId: "s-test-01",
    connectionEpoch: "ep-1",
    receivedSeq: 2,
    stateVersion: 21,
    nowMs: 70_000,
  });
  state = applyServerSnapshot(state, snapCleared, { nowMs: 70_000 }).state;
  assert.equal(state.evaluations.Q05_SUCCESS.condition, "TRUE");
  assert.equal(state.evaluations.Q05_SUCCESS.requiresLocalGate, null);
  assert.equal(state.evaluations.Q05_SUCCESS.localGateSatisfied, true);

  const validPlay = requestCue(state, {
    cueId: "Q05_SUCCESS",
    cause: "MANUAL",
    nowMs: 70_300,
  });
  assert.equal(validPlay.accepted, true);
});

test("T16: 素材プリフライト検査 — 必須ファイル欠落・重複ファイル・個人PCの絶対パス混入を検出する", async () => {
  // Rejects manifest containing personal absolute paths
  const badManifest = validateManifestJson({
    manifestVersion: "bad-1",
    isProductionAsset: false,
    cues: [
      {
        cueId: "Q01_INTRO",
        filename: "C:\\Users\\someone\\Desktop\\Q01_INTRO.mp4",
      },
    ],
    idles: [{ idleId: "IDLE_NORMAL", filename: "IDLE_NORMAL.mp4" }],
  });
  assert.equal(badManifest.ok, false);

  // Detects missing required files when empty file array is passed
  const emptyInspection = await inspectSelectedAssets(
    DEFAULT_NOVA_MANIFEST,
    [],
    async () => ({ decodable: true, durationSec: 10 })
  );
  assert.equal(emptyInspection.report.ready, false);
  assert.ok(emptyInspection.report.errors.length > 0);
});

test("T18 & T19: localStorage 保存失敗時や WebSocket 認証エラー受信時もプレイヤーはクラッシュせず保留理由を記録して手動進行を維持する", () => {
  const failingStorage = new MemoryStorage();
  failingStorage.failOnSet = true;

  const run = createNewNovaRun({
    sessionId: "s-storage-err",
    manifestVersion: DEFAULT_NOVA_MANIFEST.manifestVersion,
  });
  const saveRes = saveNovaRun(run, failingStorage);
  assert.equal(saveRes.ok, false);

  let state = createReadyState();
  state = updateHoldReason(state, "STORAGE_ERROR", true, 1000);
  state = updateHoldReason(state, "AUTH_EXPIRED", true, 1100);
  assert.equal(state.masterAutoArmed, false);
  assert.equal(state.autoHoldReasons.includes("STORAGE_ERROR"), true);
  assert.equal(state.autoHoldReasons.includes("AUTH_EXPIRED"), true);

  // Manual playback still works even while STORAGE_ERROR and AUTH_EXPIRED holds are active!
  const manualPlay = requestCue(state, {
    cueId: "Q01_INTRO",
    cause: "MANUAL",
    nowMs: 1200,
  });
  assert.equal(manualPlay.accepted, true);

  // Verify UNAUTHENTICATED frame classification
  const parsedAuthErr = parseIncomingStaffFrame(
    JSON.stringify({
      protocolVersion: "0.1",
      type: "ERROR",
      sessionId: "s-1",
      teamId: null,
      timestamp: "2026-10-30T00:00:00.000Z",
      payload: {
        code: "UNAUTHENTICATED",
        message: "Staff session expired",
        retryable: false,
      },
    })
  );
  assert.equal(parsedAuthErr.kind, "AUTH_ERROR");
});

test("T21: NOVA自動進行拡張 — Q03_WARNING自動開始（実機確認gate不要）→ Q03_REPAIR 自動連鎖（MEDIA_ENDED のみで継続）", () => {
  let state = createReadyState(10_000);
  // Skip Q01 and Q02 to reach INTERFERENCE prerequisite
  for (const q of [
    "Q01_INTRO",
    "Q01_FILTER",
    "Q01_POSITION",
    "Q01_REPORT",
    "Q02_ANALYSIS",
  ] as const) {
    state = handleCommandEnvelope(
      state,
      {
        commandId: `skip-${q}`,
        expectedRevision: state.run.revision,
        intent: { kind: "SKIP", cueId: q },
      },
      11_000
    ).state;
  }

  // Arm Master AUTO (all target cues have cueAutoEnabled=true by default)
  state = handleCommandEnvelope(
    state,
    {
      commandId: "arm-master",
      expectedRevision: state.run.revision,
      intent: { kind: "SET_MASTER_AUTO", armed: true },
    },
    12_000
  ).state;
  assert.equal(state.masterAutoArmed, true);

  // Incoming INTERFERENCE snapshot automatically triggers Q03_WARNING without requiring local confirmation gate
  const snapInterference = buildFixtureSnapshot({
    presetId: "INTERFERENCE_STARTED",
    sessionId: "s-test-01",
    connectionEpoch: "ep-1",
    receivedSeq: 1,
    stateVersion: 10,
  });
  const resWarning = applyServerSnapshot(state, snapInterference, {
    nowMs: 13_000,
  });
  state = resWarning.state;

  assert.equal(state.activeCueId, "Q03_WARNING");
  assert.equal(state.mediaState, "PREPARING");
  const warningPbId = state.activePlaybackId!;

  // Transition to PLAYING
  state = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_PLAYING",
    playerEpoch: state.playerEpoch,
    playbackId: warningPbId,
    durationSec: 42.0,
    nowMs: 13_100,
  }).state;

  // MEDIA_ENDED of Q03_WARNING triggers Q03_REPAIR automatically without network events
  const resEnded = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_ENDED",
    playerEpoch: state.playerEpoch,
    playbackId: warningPbId,
    nowMs: 55_100,
  });
  state = resEnded.state;

  assert.equal(
    state.activeCueId,
    "Q03_REPAIR",
    "Q03_REPAIR must chain automatically on Q03_WARNING MEDIA_ENDED"
  );
  assert.equal(state.mediaState, "PREPARING");
  const duplicateEnd = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_ENDED", playerEpoch: state.playerEpoch,
    playbackId: warningPbId, nowMs: 55_200,
  });
  assert.equal(duplicateEnd.accepted, false);
  state = applyServerSnapshot(duplicateEnd.state, snapInterference, {
    nowMs: 55_300,
  }).state;
  assert.equal(state.run.entries.filter(e => e.cueId === "Q03_REPAIR").length, 1);
});

test("T22: NOVA自動進行拡張 — Q05_SEND_GUIDE、停止波の予約で Q05_COUNTDOWN、停止波の終了（gameClearedAt）から Q05_SUCCESS → Q06_ENDING の自動連鎖", () => {
  let state = createReadyState(10_000);
  for (const q of [
    "Q01_INTRO",
    "Q01_FILTER",
    "Q01_POSITION",
    "Q01_REPORT",
    "Q02_ANALYSIS",
    "Q03_WARNING",
    "Q03_REPAIR",
    "Q04_TRACE",
    "Q05_SOURCE",
  ] as const) {
    state = handleCommandEnvelope(
      state,
      {
        commandId: `skip-${q}`,
        expectedRevision: state.run.revision,
        intent: { kind: "SKIP", cueId: q },
      },
      11_000
    ).state;
  }

  // Arm Master AUTO
  state = handleCommandEnvelope(
    state,
    {
      commandId: "arm-master",
      expectedRevision: state.run.revision,
      intent: { kind: "SET_MASTER_AUTO", armed: true },
    },
    12_000
  ).state;

  // 1. Snapshot with phase=FINAL_TRANSMISSION arrives -> Q05_SEND_GUIDE auto-starts
  //    (staff already controls the timing via the 停止波ボタン表示 operation)
  const snapFinal = buildFixtureSnapshot({
    presetId: "FINAL_TRANSMISSION_READY",
    sessionId: "s-test-01",
    connectionEpoch: "ep-1",
    receivedSeq: 1,
    stateVersion: 15,
  });
  state = applyServerSnapshot(state, snapFinal, {
    nowMs: 13_000,
  }).state;
  assert.equal(state.activeCueId, "Q05_SEND_GUIDE");
  assert.equal(state.mediaState, "PREPARING");

  // Finish Q05_SEND_GUIDE
  const sendGuidePb = state.activePlaybackId!;
  state = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_PLAYING",
    playerEpoch: state.playerEpoch,
    playbackId: sendGuidePb,
    durationSec: 16.5,
    nowMs: 14_100,
  }).state;
  state = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_ENDED",
    playerEpoch: state.playerEpoch,
    playbackId: sendGuidePb,
    nowMs: 30_600,
  }).state;

  // 送信案内（前半）は「送信ボタンを押してください。」で止まり、進行の「停止波演出」を待つ
  assert.equal(state.activeCueId, null);
  assert.equal(state.nextCandidateCueId, "Q05_COUNTDOWN");
  assert.equal(state.evaluations.Q05_COUNTDOWN.condition, "FALSE");

  // 2. 停止波を予約すると（開始は7秒後）、カウントダウン（後半）が始まる
  const snapReserved = {
    ...snapFinal, receivedSeq: 2, stateVersion: 16, stopWaveEffectStarted: true,
    stopWaveEffectStartedAt: new Date(38_000).toISOString(), stopWaveEffectEndsAt: new Date(53_000).toISOString(),
  };
  state = applyServerSnapshot(state, snapReserved, { nowMs: 31_000 }).state;
  assert.equal(state.activeCueId, "Q05_COUNTDOWN");
  const countdownPb = state.activePlaybackId!;
  state = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_PLAYING", playerEpoch: state.playerEpoch, playbackId: countdownPb, durationSec: 7.7, nowMs: 31_100,
  }).state;
  state = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_ENDED", playerEpoch: state.playerEpoch, playbackId: countdownPb, nowMs: 39_000,
  }).state;
  assert.equal(state.activeCueId, null, "the effect itself runs on the Server-time lane, not as a spoken cue");

  // 3. 停止波の演出が終わり、Server が gameClearedAt を確定 -> スタッフの確認なしで Q05_SUCCESS が始まる
  const snapCleared = buildFixtureSnapshot({
    presetId: "GAME_CLEARED_FINISHED",
    sessionId: "s-test-01",
    connectionEpoch: "ep-1",
    receivedSeq: 3,
    stateVersion: 17,
    nowMs: 58_000,
  });
  state = applyServerSnapshot(state, snapCleared, {
    nowMs: 58_500,
  }).state;
  assert.equal(state.activeCueId, "Q05_SUCCESS");

  // Finish Q05_SUCCESS -> Q06_ENDING auto-starts on MEDIA_ENDED!
  const successPb = state.activePlaybackId!;
  state = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_PLAYING",
    playerEpoch: state.playerEpoch,
    playbackId: successPb,
    durationSec: 16.0,
    nowMs: 58_600,
  }).state;

  const endingRes = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_ENDED",
    playerEpoch: state.playerEpoch,
    playbackId: successPb,
    nowMs: 74_600,
  });
  state = endingRes.state;
  assert.equal(
    state.activeCueId,
    "Q06_ENDING",
    "Q06_ENDING must chain automatically after Q05_SUCCESS finishes"
  );
});

test("T23: Q01の観測案内3つと Q05_EFFECT は通常AUTOキューから除外され、Q05_COUNTDOWN は停止波の予約まで流れない", () => {
  let state = createReadyState(10_000);
  assert(NOVA_AUTO_CUE_IDS.every(id => state.cueAutoEnabled[id]));
  state = handleCommandEnvelope(state, {
    commandId: "arm-q1-wait", expectedRevision: state.run.revision,
    intent: { kind: "SET_MASTER_AUTO", armed: true },
  }, 10_100).state;
  assert.equal(state.masterAutoArmed, true);
  assert.equal(state.activeCueId, null, "Q1 waits for the game start even with automatic progression enabled");
  assert.equal(state.evaluations.Q01_INTRO.canAutoPlay, false, "Q01_INTRO waits for the Server's game start");
  for (const q of ["Q01_FILTER", "Q01_POSITION", "Q01_REPORT"] as const) {
    assert.equal(
      state.evaluations[q].canAutoPlay,
      false,
      `${q} must never be eligible for auto-play`
    );
  }
  assert.equal(state.evaluations.Q05_COUNTDOWN.canAutoPlay, false);
  assert.equal(state.evaluations.Q05_EFFECT.canAutoPlay, false);
  for (const cueId of ["Q05_COUNTDOWN", "Q05_EFFECT"] as const) {
    assert.equal(requestCue(state, { cueId, cause: "AUTO", nowMs: 10_200 }).accepted, false);
  }
});

test("Q01_INTRO は進行の「ゲーム開始」で自動再生し、続く観測案内はスタッフの手動のまま", () => {
  let state = createReadyState(10_000);
  state = handleCommandEnvelope(state, {
    commandId: "arm-q1", expectedRevision: state.run.revision,
    intent: { kind: "SET_MASTER_AUTO", armed: true },
  }, 10_100).state;

  // 開始前（WAITING）は流さない
  const observation = buildFixtureSnapshot({
    presetId: "OBSERVATION_INITIAL", sessionId: "s-test-01",
    connectionEpoch: "ep-1", receivedSeq: 1, stateVersion: 0,
  });
  state = applyServerSnapshot(state, { ...observation, sessionStatus: "WAITING" }, { nowMs: 11_000 }).state;
  assert.equal(state.activeCueId, null);
  assert.equal(state.evaluations.Q01_INTRO.condition, "FALSE");

  // ゲーム開始（ACTIVE）を受け取ると導入を流す
  state = applyServerSnapshot(state, { ...observation, receivedSeq: 2, stateVersion: 1 }, { nowMs: 12_000 }).state;
  assert.equal(state.activeCueId, "Q01_INTRO");

  const introPb = state.activePlaybackId!;
  state = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_PLAYING", playerEpoch: state.playerEpoch, playbackId: introPb, durationSec: 47.9, nowMs: 12_100,
  }).state;
  state = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_ENDED", playerEpoch: state.playerEpoch, playbackId: introPb, nowMs: 60_000,
  }).state;

  // 導入のあとは参加者の操作を見てスタッフが進める
  assert.equal(state.activeCueId, null);
  assert.equal(state.nextCandidateCueId, "Q01_FILTER");
  assert.equal(state.evaluations.Q01_FILTER.canAutoPlay, false);
});

test("T24: STOP/ESC では AUTO を解除（masterAutoArmed: false）し、中断キューを勝手に再演しない", () => {
  let state = createReadyState(10_000);
  for (const q of ["Q01_INTRO", "Q01_FILTER", "Q01_POSITION", "Q01_REPORT"] as const) {
    state = handleCommandEnvelope(
      state,
      {
        commandId: `skip-${q}`,
        expectedRevision: state.run.revision,
        intent: { kind: "SKIP", cueId: q },
      },
      11_000
    ).state;
  }

  // Arm Master AUTO and trigger Q02_ANALYSIS via snapshot
  state = handleCommandEnvelope(
    state,
    {
      commandId: "arm-master",
      expectedRevision: state.run.revision,
      intent: { kind: "SET_MASTER_AUTO", armed: true },
    },
    12_000
  ).state;

  const snapAll4 = buildFixtureSnapshot({
    presetId: "OBSERVATION_ALL_4_CORRECT",
    sessionId: "s-test-01",
    connectionEpoch: "ep-1",
    receivedSeq: 1,
    stateVersion: 2,
  });
  state = applyServerSnapshot(state, snapAll4, {
    nowMs: 13_000,
  }).state;

  assert.equal(state.activeCueId, "Q02_ANALYSIS");
  assert.equal(state.mediaState, "PREPARING");

  // Staff hits STOP_TO_IDLE while playing
  state = handleCommandEnvelope(
    state,
    {
      commandId: "stop-cmd",
      expectedRevision: state.run.revision,
      intent: { kind: "STOP_TO_IDLE" },
    },
    14_000
  ).state;

  assert.equal(state.mediaState, "IDLE");
  assert.equal(state.activeCueId, null);
  assert.equal(state.masterAutoArmed, false, "STOP must disarm Master AUTO");

  // Re-arming master must NOT auto-replay the interrupted Q02_ANALYSIS!
  state = handleCommandEnvelope(
    state,
    {
      commandId: "re-arm",
      expectedRevision: state.run.revision,
      intent: { kind: "SET_MASTER_AUTO", armed: true },
    },
    15_000
  ).state;

  assert.equal(
    state.activeCueId,
    null,
    "Must not automatically re-play interrupted cue without explicit staff replay action"
  );
  assert.equal(state.evaluations.Q02_ANALYSIS.canAutoPlay, false);
});

test("T25: 手動SKIP後もAUTO判定が実行され、不要に過去のキューへ戻らない", () => {
  let state = createReadyState(10_000);
  // Q01_INTRO はゲーム開始で自動再生される。ここでは観測案内の SKIP だけを見るので先に済ませておく
  state = handleCommandEnvelope(
    state,
    {
      commandId: "skip-Q01_INTRO",
      expectedRevision: state.run.revision,
      intent: { kind: "SKIP", cueId: "Q01_INTRO" },
    },
    10_500
  ).state;
  // Arm Master AUTO
  state = handleCommandEnvelope(
    state,
    {
      commandId: "arm-master",
      expectedRevision: state.run.revision,
      intent: { kind: "SET_MASTER_AUTO", armed: true },
    },
    11_000
  ).state;

  // Provide OBSERVATION_ALL_4_CORRECT snapshot
  const snapAll4 = buildFixtureSnapshot({
    presetId: "OBSERVATION_ALL_4_CORRECT",
    sessionId: "s-test-01",
    connectionEpoch: "ep-1",
    receivedSeq: 1,
    stateVersion: 2,
  });
  state = applyServerSnapshot(state, snapAll4, {
    nowMs: 12_000,
  }).state;

  // Q02 is blocked because Q01 is not finished yet
  assert.equal(state.activeCueId, null);

  // Skip Q01_FILTER, Q01_POSITION
  for (const q of ["Q01_FILTER", "Q01_POSITION"] as const) {
    state = handleCommandEnvelope(
      state,
      {
        commandId: `skip-${q}`,
        expectedRevision: state.run.revision,
        intent: { kind: "SKIP", cueId: q },
      },
      13_000
    ).state;
  }
  assert.equal(state.activeCueId, null);

  // Skipping the last prerequisite Q01_REPORT immediately auto-triggers Q02_ANALYSIS!
  const skipReportRes = handleCommandEnvelope(
    state,
    {
      commandId: "skip-Q01_REPORT",
      expectedRevision: state.run.revision,
      intent: { kind: "SKIP", cueId: "Q01_REPORT" },
    },
    14_000
  );
  state = skipReportRes.state;

  assert.equal(
    state.activeCueId,
    "Q02_ANALYSIS",
    "Skipping Q01_REPORT must immediately evaluate and auto-trigger Q02_ANALYSIS"
  );
});

test("参加チームだけで小謎の正解を判定する。参加していないチームを待って自動進行が止まらない", () => {
  // A・Bだけが入場し、両方正解。C・Dは未入力のまま。
  const base = {
    sessionId: "s-part-01",
    connectionEpoch: "ep-1",
    receivedSeq: 1,
    stateVersion: 1,
    receivedAt: 0,
    sessionStatus: "ACTIVE" as const,
    phase: "OBSERVATION" as const,
    stopWaveEffectStarted: false,
    stopWaveEffectStartedAt: null,
    stopWaveEffectEndsAt: null,
    gameClearedAt: null,
    teams: (["A", "B", "C", "D"] as const).map((teamId) => ({
      teamId,
      observationStatus: (teamId === "A" || teamId === "B" ? "CORRECT" : "UNSUBMITTED") as
        | "UNKNOWN" | "UNSUBMITTED" | "INCORRECT" | "CORRECT",
      interferenceCleared: false,
      finalPuzzleUnlocked: false,
      coordinatesRevealed: false,
      ready: false,
      result: null,
    })),
  };

  const participating = summarizeObservations({ ...base, participatingTeamIds: ["A", "B"] });
  assert.equal(participating.state, "ALL_CORRECT", "参加している2チームが正解なら成立する");
  assert.equal(participating.correctCount, 2);

  const allFour = summarizeObservations({ ...base, participatingTeamIds: ["A", "B", "C", "D"] });
  assert.equal(allFour.state, "INCOMPLETE", "4チーム参加ならC・Dの入力を待つ");

  // Server が参加チームを送らない場合は従来どおり4チームで見る
  const legacy = summarizeObservations({ ...base, participatingTeamIds: null });
  assert.equal(legacy.state, "INCOMPLETE");

  // 誰も記録されていない場合も4チーム基準（スタッフ主導のセッション）
  const none = summarizeObservations({ ...base, participatingTeamIds: [] });
  assert.equal(none.state, "INCOMPLETE");

  // 正規でない値しか来なかった場合も4チーム基準へ戻す。
  // 判定対象が空のまま every/=== で比べると「全員正解」と誤って成立する。
  const broken = summarizeObservations({
    ...base,
    participatingTeamIds: ["teamA", "x"] as unknown as ("A" | "B" | "C" | "D")[],
  });
  assert.equal(broken.state, "INCOMPLETE", "壊れた値で自動再生を走らせない");

  // 更新前のビルドで開いたままの出力画面は、フィールド自体を持たない snapshot を送ってくる
  const stale = summarizeObservations(base as unknown as Parameters<typeof summarizeObservations>[0]);
  assert.equal(stale.state, "INCOMPLETE", "フィールドが無くても落ちずに4チーム基準で見る");
});

test("停止波がすでに始まっていたら、カウントダウンは遅れて自動では流さず、終了後は完了台詞へ進む", () => {
  let state = createReadyState(10_000);
  for (const q of NOVA_CUE_IDS.slice(0, NOVA_CUE_IDS.indexOf("Q05_SEND_GUIDE") + 1)) {
    state = handleCommandEnvelope(state, {
      commandId: `skip-${q}`, expectedRevision: state.run.revision, intent: { kind: "SKIP", cueId: q },
    }, 11_000).state;
  }
  state = handleCommandEnvelope(state, {
    commandId: "arm-late", expectedRevision: state.run.revision, intent: { kind: "SET_MASTER_AUTO", armed: true },
  }, 12_000).state;

  // 通信が戻ったときには停止波がもう流れている
  const playing = buildFixtureSnapshot({
    presetId: "STOP_WAVE_ACTIVE_NOW", sessionId: "s-test-01", connectionEpoch: "ep-late",
    receivedSeq: 1, stateVersion: 16, nowMs: 50_000,
  });
  state = applyServerSnapshot(state, playing, { nowMs: 50_000 }).state;
  assert.equal(state.activeCueId, null);
  assert.equal(state.evaluations.Q05_COUNTDOWN.condition, "FALSE");
  assert.equal(state.evaluations.Q05_COUNTDOWN.canAutoPlay, false);

  // 同じ予約でも、開始前に届けば流す
  const early = applyServerSnapshot(state, { ...playing, receivedSeq: 2, stateVersion: 17 }, { nowMs: 47_000 }).state;
  assert.equal(early.activeCueId, "Q05_COUNTDOWN");

  const cleared = buildFixtureSnapshot({
    presetId: "GAME_CLEARED_FINISHED", sessionId: "s-test-01", connectionEpoch: "ep-late",
    receivedSeq: 3, stateVersion: 18, nowMs: 70_000,
  });
  state = applyServerSnapshot(state, cleared, { nowMs: 70_000 }).state;
  assert.equal(state.evaluations.Q05_COUNTDOWN.candidateStatus, "EXPIRED");
  assert.equal(state.activeCueId, "Q05_SUCCESS");
});

test("進行で「解析開始」を押したら、全チーム正解や観測案内の完了を待たずに Q02 を流す", () => {
  let state = createReadyState(10_000);
  state = handleCommandEnvelope(state, {
    commandId: "arm-analysis", expectedRevision: state.run.revision, intent: { kind: "SET_MASTER_AUTO", armed: true },
  }, 10_100).state;
  const partial = buildFixtureSnapshot({
    presetId: "OBSERVATION_PARTIAL_2_OF_4", sessionId: "s-test-01",
    connectionEpoch: "ep-1", receivedSeq: 1, stateVersion: 3,
  });
  // 観測中・2/4正解のあいだは Q02 を流さない（Q01 導入はゲーム開始で流れる）
  state = applyServerSnapshot(state, partial, { nowMs: 11_000 }).state;
  assert.equal(state.activeCueId, "Q01_INTRO");
  const introPb = state.activePlaybackId!;
  state = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_PLAYING", playerEpoch: state.playerEpoch, playbackId: introPb, durationSec: 47.9, nowMs: 11_100,
  }).state;
  state = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_ENDED", playerEpoch: state.playerEpoch, playbackId: introPb, nowMs: 11_500,
  }).state;
  assert.equal(state.activeCueId, null);
  assert.equal(state.evaluations.Q02_ANALYSIS.condition, "FALSE");

  const analysis = { ...partial, phase: "ANALYSIS" as const, receivedSeq: 2, stateVersion: 4 };
  state = applyServerSnapshot(state, analysis, { nowMs: 12_000 }).state;
  assert.equal(state.evaluations.Q02_ANALYSIS.condition, "TRUE");
  assert.equal(state.activeCueId, "Q02_ANALYSIS", "the remaining Q01 guides do not hold Q02 back once analysis started");
});

function playToEnd(state: ReturnType<typeof createReadyState>, nowMs: number, durationSec = 10) {
  const playbackId = state.activePlaybackId!;
  state = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_PLAYING", playerEpoch: state.playerEpoch, playbackId, durationSec, nowMs,
  }).state;
  return handleMediaLifecycleEvent(state, {
    kind: "MEDIA_ENDED", playerEpoch: state.playerEpoch, playbackId, nowMs: nowMs + 100,
  }).state;
}

function skipCues(state: ReturnType<typeof createReadyState>, cueIds: readonly (typeof NOVA_CUE_IDS)[number][], nowMs: number) {
  for (const cueId of cueIds) {
    state = handleCommandEnvelope(state, {
      commandId: `skip-${cueId}-${nowMs}`, expectedRevision: state.run.revision, intent: { kind: "SKIP", cueId },
    }, nowMs).state;
  }
  return state;
}

test("解析開始を取り消すと、流れている Q02 を止めて未再生に戻し、全チーム正解のままでも自動では流さない", () => {
  let state = skipCues(createReadyState(10_000), ["Q01_INTRO", "Q01_FILTER", "Q01_POSITION", "Q01_REPORT"], 10_000);
  state = armAuto(state);
  const allCorrect = buildFixtureSnapshot({
    presetId: "OBSERVATION_ALL_4_CORRECT", sessionId: "s-test-01",
    connectionEpoch: "ep-1", receivedSeq: 1, stateVersion: 5,
  });
  state = applyServerSnapshot(state, allCorrect, { nowMs: 11_000 }).state;
  assert.equal(state.activeCueId, "Q02_ANALYSIS");
  const q02 = state.activePlaybackId!;
  state = handleMediaLifecycleEvent(state, {
    kind: "MEDIA_PLAYING", playerEpoch: state.playerEpoch, playbackId: q02, durationSec: 17, nowMs: 11_100,
  }).state;
  const analysis = { ...allCorrect, phase: "ANALYSIS" as const, receivedSeq: 2, stateVersion: 6 };
  state = applyServerSnapshot(state, analysis, { nowMs: 12_000 }).state;
  assert.equal(state.run.lastServerPhase, "ANALYSIS");
  const revision = state.run.revision;

  // Staff が「観測へ戻す」を押した
  const rewound = applyServerSnapshot(state, { ...allCorrect, receivedSeq: 3, stateVersion: 7 }, { nowMs: 13_000 });
  state = rewound.state;
  assert.equal(state.activeCueId, null, "the analysis line stops at once");
  assert.equal(state.mediaState, "IDLE");
  assert.equal(state.masterAutoArmed, true, "the rest of the show stays automatic");
  assert.ok(rewound.effects.some((e) => e.kind === "STOP_AND_SHOW_IDLE"));
  assert.ok(rewound.effects.some((e) => e.kind === "PERSIST_RUN"));
  assert.equal(state.run.revision, revision + 1);
  const entry = state.run.entries.find((e) => e.playbackId === q02)!;
  assert.equal(entry.status, "REWOUND");
  assert.match(entry.note ?? "", /ANALYSIS から OBSERVATION/);
  assert.deepEqual(state.run.serverRewinds, [{ fromPhase: "ANALYSIS", toPhase: "OBSERVATION", at: 13_000 }]);
  assert.equal(state.evaluations.Q02_ANALYSIS.candidateStatus === "CONSUMED", false);
  assert.equal(state.evaluations.Q02_ANALYSIS.condition, "FALSE", "all teams are still correct, but Staff decides now");
  assert.equal(state.nextCandidateCueId, "Q02_ANALYSIS");
  const summary = {
    masterAutoArmed: state.masterAutoArmed, autoHoldReasons: state.autoHoldReasons,
    cueAutoEnabled: state.cueAutoEnabled, run: state.run, snapshot: state.snapshot,
  };
  assert.equal(pendingAutoServerAction(summary, "s-test-01"), null, "the stopped Q02 does not send the analysis start again");

  // A repeated snapshot does not rewind twice.
  const repeat = applyServerSnapshot(state, { ...allCorrect, receivedSeq: 4, stateVersion: 7 }, { nowMs: 13_500 });
  assert.equal(repeat.state.run.revision, state.run.revision);
  assert.equal(repeat.state.run.serverRewinds?.length, 1);
  assert.equal(repeat.state.activeCueId, null);

  // The record survives a reload of the output window.
  const storage = new MemoryStorage();
  assert.equal(saveNovaRun(state.run, storage).ok, true);
  const restored = loadNovaRunForSession("s-test-01", storage)!;
  assert.equal(restored.lastServerPhase, "OBSERVATION");
  assert.deepEqual(restored.serverRewinds, state.run.serverRewinds);
  assert.equal(restored.entries.find((e) => e.playbackId === q02)?.status, "REWOUND");

  // Staff presses 解析開始 again: Q02 plays from the top.
  state = applyServerSnapshot(state, { ...analysis, receivedSeq: 5, stateVersion: 8 }, { nowMs: 20_000 }).state;
  assert.equal(state.activeCueId, "Q02_ANALYSIS");
  assert.notEqual(state.activePlaybackId, q02);
});

test("停止波ボタン表示を取り消すと送信案内を未再生に戻し、もう一度最終送信になったら流し直す", () => {
  let state = skipCues(createReadyState(10_000), ["Q01_INTRO", "Q01_FILTER", "Q01_POSITION", "Q01_REPORT",
    "Q02_ANALYSIS", "Q03_WARNING", "Q03_REPAIR", "Q04_TRACE", "Q05_SOURCE"], 10_000);
  state = armAuto(state);
  const interference = buildFixtureSnapshot({
    presetId: "INTERFERENCE_Q05_ALL_4_REVEALED", sessionId: "s-test-01",
    connectionEpoch: "ep-1", receivedSeq: 1, stateVersion: 10,
  });
  state = applyServerSnapshot(state, interference, { nowMs: 11_000 }).state;
  assert.equal(state.run.lastServerPhase, "INTERFERENCE");
  const final = buildFixtureSnapshot({
    presetId: "FINAL_TRANSMISSION_READY", sessionId: "s-test-01",
    connectionEpoch: "ep-1", receivedSeq: 2, stateVersion: 11,
  });
  state = applyServerSnapshot(state, final, { nowMs: 12_000 }).state;
  assert.equal(state.activeCueId, "Q05_SEND_GUIDE");
  const firstGuide = state.activePlaybackId!;
  state = playToEnd(state, 12_100, 7.4);
  assert.equal(state.evaluations.Q05_SEND_GUIDE.candidateStatus, "CONSUMED");

  // Staff が「干渉中へ戻す」を押した。送信案内は流し終えているので止めるものはない
  const rewound = applyServerSnapshot(state, { ...interference, receivedSeq: 3, stateVersion: 12 }, { nowMs: 20_000 });
  state = rewound.state;
  assert.equal(rewound.effects.some((e) => e.kind === "STOP_AND_SHOW_IDLE"), false);
  assert.equal(state.run.entries.find((e) => e.playbackId === firstGuide)?.status, "REWOUND");
  assert.notEqual(state.evaluations.Q05_SEND_GUIDE.candidateStatus, "CONSUMED");
  assert.equal(state.evaluations.Q05_SOURCE.candidateStatus, "CONSUMED", "lines of the earlier phase stay played");
  assert.equal(state.activeCueId, null);

  state = applyServerSnapshot(state, { ...final, receivedSeq: 4, stateVersion: 13 }, { nowMs: 30_000 }).state;
  assert.equal(state.activeCueId, "Q05_SEND_GUIDE", "the send guide plays again for the second transmission");
  assert.notEqual(state.activePlaybackId, firstGuide);
});
