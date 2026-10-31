// 参加者の状態反映（state.ts）・段階の判定（stage.ts）・接続先 URL（server-url.ts）のテスト。
//   npm test --workspace @machikane26/web
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Message, ParticipantStateSyncPayload } from "@machikane26/ts-contracts";
import {
  applyServerMessage,
  initialParticipantState,
  withCoordinatesResult,
  withObservationResult,
} from "../src/features/participant/state.ts";
import { participantSocketUrl } from "../src/features/participant/server-url.ts";
import { displayedInterference } from "../src/content/participant/inputs.ts";
import { allowedRoutes, completionKind, resolveStage } from "../src/features/participant/stage.ts";

const base: ParticipantStateSyncPayload = {
  role: "PARTICIPANT_WEB",
  sessionStatus: "ACTIVE",
  phase: "OBSERVATION",
  teamId: "A",
  wavelength: null,
  sensitivity: null,
  interferenceCleared: false,
  finalPuzzleUnlocked: false,
  coordinatesRevealed: false,
  ready: false,
  stopWaveEffectStarted: false,
  stopWaveEffectStartedAt: null,
  stopWaveEffectEndsAt: null,
  gameClearedAt: null,
  result: null,
  afterStoryAvailableUntil: "2027-01-01T00:00:00+09:00",
  interferenceEndsAt: null,
  observation: null,
  coordinatesSubmission: null,
};

let version = 0;
function message(type: string, payload: object, extra: object = {}): Message {
  version += 1;
  return {
    protocolVersion: "0.1",
    type,
    sessionId: "s1",
    teamId: "A",
    timestamp: "2026-10-16T00:00:00.000Z",
    stateVersion: version,
    payload,
    ...extra,
  } as Message;
}

const synced = (snapshot: Partial<ParticipantStateSyncPayload> = {}) =>
  applyServerMessage(initialParticipantState, message("STATE_SYNC", { ...base, ...snapshot }));

test("STATE_SYNC 前のイベントでは進行を確定しない", () => {
  const state = applyServerMessage(initialParticipantState, message("INTERFERENCE_STARTED", { phase: "INTERFERENCE" }));
  assert.equal(state.snapshot, null);
  assert.equal(resolveStage(state.snapshot), "connecting");
});

test("STATE_SYNC で snapshot と sessionId を受け取る", () => {
  const state = synced({ phase: "ANALYSIS" });
  assert.equal(state.sessionId, "s1");
  assert.equal(resolveStage(state.snapshot), "analysis");
});

test("未知信号 → 大謎解放 → 大謎完了 → 座標正解 の順に段階が進む", () => {
  let state = synced({ phase: "ANALYSIS" });
  state = applyServerMessage(state, message("INTERFERENCE_STARTED", { phase: "INTERFERENCE" }, { teamId: null }));
  assert.equal(resolveStage(state.snapshot), "mission2");
  state = applyServerMessage(state, message("FINAL_PUZZLE_UNLOCKED", { unlocked: true }));
  assert.equal(resolveStage(state.snapshot), "mission3");
  assert.equal(state.snapshot?.interferenceCleared, true);
  state = applyServerMessage(state, message("FINAL_PUZZLE_COMPLETION_CONFIRMED", { coordinatesRevealed: true }));
  assert.equal(resolveStage(state.snapshot), "target");
  state = applyServerMessage(state, message("TEAM_READY", { ready: true }));
  assert.equal(state.snapshot?.ready, true);
});

test("停止波の予約時は送信画面に留まり、GAME_CLEARED でクリアへ進む", () => {
  let state = synced({ phase: "INTERFERENCE", finalPuzzleUnlocked: true, coordinatesRevealed: true });
  state = applyServerMessage(state, message("FINAL_TRANSMISSION_STARTED", { phase: "FINAL_TRANSMISSION" }, { teamId: null }));
  assert.equal(resolveStage(state.snapshot), "transmission");
  assert.deepEqual(allowedRoutes("transmission"), ["mission3StopSignal"]);

  state = applyServerMessage(state, message("STOP_WAVE_EFFECT_STARTED", {
    started: true,
    startedAt: "2026-10-16T00:00:03.000Z",
    endsAt: "2026-10-16T00:00:18.000Z",
  }, { teamId: null }));
  assert.deepEqual(allowedRoutes("transmission"), ["mission3StopSignal"]);

  state = applyServerMessage(state, message("GAME_CLEARED", { clearedAt: "2026-10-16T00:00:18.000Z" }, { teamId: null }));
  assert.equal(resolveStage(state.snapshot), "clear");
});

test("予約・演出中・終了時刻後も、Serverのクリア確定までは成功表示に進まない", () => {
  const scheduled = {
    ...base, phase: "FINAL_TRANSMISSION" as const, stopWaveEffectStarted: true,
    stopWaveEffectStartedAt: "2026-10-16T00:00:05.000Z",
    stopWaveEffectEndsAt: "2026-10-16T00:00:20.000Z", gameClearedAt: null,
  };
  assert.equal(resolveStage(scheduled), "transmission");
  assert.equal(completionKind(scheduled), "pending");
  assert.deepEqual(allowedRoutes(resolveStage(scheduled)), ["mission3StopSignal"]);
  const afterReconnect = applyServerMessage(initialParticipantState, message("STATE_SYNC", scheduled));
  assert.equal(resolveStage(afterReconnect.snapshot), "transmission");
  assert.equal(completionKind(afterReconnect.snapshot), "pending");
  assert.equal(completionKind({ ...scheduled, gameClearedAt: "2026-10-16T00:00:20.000Z" }), "clear");
});

test("制限時間切れの FINAL_TRANSMISSION_STARTED / STATE_SYNC で、未クリアのチームも停止波送信画面へ移る", () => {
  // 中謎の途中（大謎は未解放・未 ready）で締切を迎える
  let state = synced({ phase: "INTERFERENCE", interferenceEndsAt: "2026-10-16T00:18:00.000Z" });
  assert.equal(resolveStage(state.snapshot), "mission2");
  state = applyServerMessage(state, message("FINAL_TRANSMISSION_STARTED", { phase: "FINAL_TRANSMISSION" }, { teamId: null }));
  assert.equal(resolveStage(state.snapshot), "transmission");
  assert.equal(state.snapshot?.ready, false);
  assert.equal(allowedRoutes("transmission")[0], "mission3StopSignal");

  // 画面を閉じていた端末は、再接続時の STATE_SYNC だけで同じ画面へ戻る
  const reconnected = synced({ phase: "FINAL_TRANSMISSION", interferenceEndsAt: "2026-10-16T00:18:00.000Z" });
  assert.equal(resolveStage(reconnected.snapshot), "transmission");
});

test("中謎の送信結果で、保存された値と干渉の解除を反映する（大謎へは FINAL_PUZZLE_UNLOCKED で進む）", () => {
  const result = (wavelength: number, sensitivity: string, interferenceCleared: boolean) =>
    message(
      "INTERFERENCE_SETTINGS_SUBMITTED_RESULT",
      { ok: true, wavelength, sensitivity, interferenceCleared },
      { requestId: "0192f000-0000-7000-8000-000000000000" },
    );
  let state = synced({ phase: "INTERFERENCE" });
  state = applyServerMessage(state, result(450, "High", false));
  assert.equal(state.snapshot?.wavelength, 450);
  assert.equal(state.snapshot?.interferenceCleared, false);
  state = applyServerMessage(state, result(590, "High", true));
  assert.equal(state.snapshot?.interferenceCleared, true);
  assert.equal(resolveStage(state.snapshot), "mission2");
  state = applyServerMessage(state, message("FINAL_PUZZLE_UNLOCKED", { unlocked: true }));
  assert.equal(resolveStage(state.snapshot), "mission3");
});

test("別 session の STATE_SYNC が来たら、前の回の手元情報を捨てる", () => {
  let state = synced();
  state = { ...state, submittedCoordinates: { ra: 1, dec: 2 } };
  state = applyServerMessage(state, message("STATE_SYNC", base, { sessionId: "s2" }));
  assert.equal(state.sessionId, "s2");
  assert.equal(state.submittedCoordinates, null);
  const lateClear = applyServerMessage(state, message("GAME_CLEARED", { clearedAt: "2026-10-16T00:00:18.000Z" }, { sessionId: "s1", teamId: null }));
  assert.equal(lateClear, state);
  assert.equal(completionKind(lateClear.snapshot), "pending");
});

test("待機中・終了後の段階", () => {
  assert.equal(resolveStage({ ...base, sessionStatus: "WAITING" }), "standby");
  assert.equal(resolveStage({ ...base, sessionStatus: "FINISHED" }), "ended");
  assert.equal(resolveStage({
    ...base, sessionStatus: "FINISHED", phase: "FINAL_TRANSMISSION", stopWaveEffectStarted: true,
  }), "ended");
  assert.deepEqual(allowedRoutes("ended"), ["complete"]);
  assert.equal(resolveStage({ ...base, gameClearedAt: "2026-10-30T01:00:00Z" }), "clear");
  assert.equal(resolveStage({ ...base, phase: "FINISHED" }), "ended");
  assert.equal(completionKind({ ...base, phase: "FINISHED" }), "ended");
});

test("接続先 URL に role=PARTICIPANT_WEB を付け、session・team は付けない", () => {
  assert.equal(participantSocketUrl("ws://localhost:8787/ws"), "ws://localhost:8787/ws?role=PARTICIPANT_WEB");
  assert.equal(
    participantSocketUrl("wss://machi26.gdgoc-osaka.jp/ws?role=STAFF_WEB"),
    "wss://machi26.gdgoc-osaka.jp/ws?role=PARTICIPANT_WEB",
  );
});

test("相対指定の接続先は、開いているページと同じホストの ws / wss にする", () => {
  assert.equal(
    participantSocketUrl("/ws", "https://machi26.gdgoc-osaka.jp/teamA/standby"),
    "wss://machi26.gdgoc-osaka.jp/ws?role=PARTICIPANT_WEB",
  );
  assert.equal(
    participantSocketUrl("/ws", "http://localhost:8787/teamB/mission1"),
    "ws://localhost:8787/ws?role=PARTICIPANT_WEB",
  );
});

test("再読み込みしても、Server が覚えている最後の送信（観測・座標）と締切を STATE_SYNC から戻す", () => {
  const state = synced({
    phase: "INTERFERENCE",
    interferenceEndsAt: "2026-10-27T10:20:00.000Z",
    observation: { yaw: 210, correct: true },
    coordinatesSubmission: { coordinates: { ra: 200, dec: -25 }, raCorrect: true, decCorrect: false },
  });
  assert.deepEqual(state.submittedCoordinates, { ra: 200, dec: -25 });
  assert.equal(state.snapshot?.interferenceEndsAt, "2026-10-27T10:20:00.000Z");
  assert.deepEqual(state.snapshot?.observation, { yaw: 210, correct: true });
});

test("送信の結果は、次の STATE_SYNC を待たずに snapshot へ反映する", () => {
  let state = synced();
  state = withObservationResult(state, { yaw: 90, correct: false });
  assert.deepEqual(state.snapshot?.observation, { yaw: 90, correct: false });
  state = withCoordinatesResult(state, { coordinates: { ra: 12, dec: -3 }, raCorrect: false, decCorrect: true });
  assert.deepEqual(state.submittedCoordinates, { ra: 12, dec: -3 });
  assert.equal(state.snapshot?.coordinatesSubmission?.decCorrect, true);
});

test("中謎の表示: 下書きのない端末では Server の保存値、編集中は下書き、片方だけの途中も下書き", () => {
  const empty = { wavelength: "", sensitivity: "" };
  // 下書きのない端末（再読み込み・別タブ）では、Server が保存した選択を戻す
  assert.deepEqual(displayedInterference(empty, { wavelength: 590, sensitivity: "High" }, false),
    { wavelength: "590", sensitivity: "High" });
  // 選び直して送信中は、遅い応答や STATE_SYNC が来ても手元の選択を出す（巻き戻さない）
  assert.deepEqual(displayedInterference({ wavelength: "640", sensitivity: "Low" }, { wavelength: 590, sensitivity: "High" }, true),
    { wavelength: "640", sensitivity: "Low" });
  // Server にまだ何もなければ、片方だけ選んだ途中の下書き
  assert.deepEqual(displayedInterference({ wavelength: "450", sensitivity: "" }, { wavelength: null, sensitivity: null }, false),
    { wavelength: "450", sensitivity: "" });
});
