import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyServerSnapshot,
  createInitialEngineState,
  handleCommandEnvelope,
  setAssetsAndAudioReady,
  updateHoldReason,
} from "../src/features/nova/engine.ts";
import { buildFixtureSnapshot } from "../src/features/nova/fixtures.ts";
import {
  resolveNovaTargetSession,
  type NovaTargetSessionInput,
} from "../src/features/nova/target-session.ts";

const base: NovaTargetSessionInput = {
  signedIn: true,
  confirmed: true,
  currentSessionId: "s-1",
  lastConfirmedSessionId: "s-1",
  graceExpired: false,
};

test("対象セッション: 確認できている間は Server の現在セッションに従う", () => {
  assert.deepEqual(resolveNovaTargetSession(base), { sessionId: "s-1", holding: false });
  assert.deepEqual(
    resolveNovaTargetSession({ ...base, currentSessionId: "s-2" }),
    { sessionId: "s-2", holding: false },
    "別セッションへの切替は猶予を待たずに反映する",
  );
  assert.deepEqual(
    resolveNovaTargetSession({ ...base, currentSessionId: null }),
    { sessionId: null, holding: false },
    "Server が対象なしと返したらすぐ外す",
  );
});

test("対象セッション: 一時的に確認できないときは直前の対象を保つ", () => {
  assert.deepEqual(
    resolveNovaTargetSession({ ...base, confirmed: false }),
    { sessionId: "s-1", holding: true },
  );
});

test("対象セッション: 猶予切れ・ログアウト・未確認のままでは対象なし", () => {
  assert.deepEqual(
    resolveNovaTargetSession({ ...base, confirmed: false, graceExpired: true }),
    { sessionId: null, holding: false },
  );
  assert.deepEqual(
    resolveNovaTargetSession({ ...base, signedIn: false, confirmed: false }),
    { sessionId: null, holding: false },
  );
  assert.deepEqual(
    resolveNovaTargetSession({ ...base, confirmed: false, lastConfirmedSessionId: null }),
    { sessionId: null, holding: false },
  );
});

test("session-management の取得失敗では AUTOマスターを解除せず、猶予切れの間だけ自動発話を止める", () => {
  const sessionId = "s-1";
  let state = createInitialEngineState({ sessionId, nowMs: 1_000 });
  state = setAssetsAndAudioReady(state, { assetsReady: true, nowMs: 1_000 }).state;
  state = applyServerSnapshot(
    state,
    buildFixtureSnapshot({
      presetId: "OBSERVATION_INITIAL",
      sessionId,
      connectionEpoch: "e",
      receivedSeq: 1,
      stateVersion: 1,
    }),
    { nowMs: 1_000 },
  ).state;
  state = handleCommandEnvelope(
    state,
    { commandId: "arm", expectedRevision: state.run.revision, intent: { kind: "SET_MASTER_AUTO", armed: true } },
    2_000,
  ).state;
  assert.equal(state.masterAutoArmed, true);

  // 上映画面の effect と同じ判定: 対象が無い・Run と違うときだけ SESSION_SWITCH_PENDING を付ける。
  const applyTarget = (input: NovaTargetSessionInput, nowMs: number) => {
    const target = resolveNovaTargetSession(input);
    state = updateHoldReason(
      state,
      "SESSION_SWITCH_PENDING",
      !target.sessionId || state.run.sessionId !== target.sessionId,
      nowMs,
    );
  };

  applyTarget({ ...base, confirmed: false }, 3_000); // 2秒ごとの取得が1回失敗
  applyTarget(base, 5_000); // 次の取得で回復
  assert.equal(state.masterAutoArmed, true);
  assert.equal(state.autoHoldReasons.length, 0);

  // 確認できない状態が猶予を超えて続いたら、対象を外して自動発話を止める。マスターはOFFにしない。
  applyTarget({ ...base, confirmed: false, graceExpired: true }, 40_000);
  assert.equal(state.masterAutoArmed, true);
  assert.ok(state.autoHoldReasons.includes("SESSION_SWITCH_PENDING"));

  // 同じ回を再び確認できたら保留が外れる。
  applyTarget(base, 42_000);
  assert.equal(state.masterAutoArmed, true);
  assert.equal(state.autoHoldReasons.length, 0);
});
