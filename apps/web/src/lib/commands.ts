// サーバーへコマンドを送る。
//
// 送る側の決まりは protocol-design.md と各スキーマにある。守るのは3つ。
//
//   封筒は全メッセージ共通（protocolVersion / type / sessionId / teamId /
//   timestamp / payload）。
//
//   要求には requestId を付ける。サーバーは同じIDの再送に保存済みの結果だけ
//   返し、指示を二度配信しない。失敗して送り直すときは新しいIDにする。
//
//   結果の ok はサーバーが受理したという意味で、ARの表示が終わった保証では
//   ない。スタッフは画面を見て確かめる。

import type {
  FinalPuzzleStepOverridePayload,
  WsEnvelope,
} from "@machikane/ts-contracts";
import type {
  FinalPuzzleTeamOverridePayload,
  InterferenceDeadlineAdjustPayload,
  InterferenceTeamOverridePayload,
  ParticipantJoinQrRequestedPayload,
  PhaseRewindPayload,
} from "@machikane26/ts-contracts";
import type { TeamId } from "@machikane/core";

/** 封筒を組み立てる。requestId は要求のときだけ付く */
export function buildEnvelope<T>(
  type: string,
  payload: T,
  opts: { sessionId: string | null; withRequestId?: boolean }
): WsEnvelope<T> {
  const envelope: WsEnvelope<T> = {
    protocolVersion: "0.1",
    type,
    sessionId: opts.sessionId,
    // スタッフ発のメッセージは封筒の teamId を必ず null にする。対象チームは
    // payload で指定する。入れるとサーバーが FORBIDDEN で弾くので、引数にしない
    teamId: null,
    timestamp: new Date().toISOString(),
    payload,
  };
  if (opts.withRequestId) envelope.requestId = crypto.randomUUID();
  return envelope;
}

/**
 * 現在の状態を送り直してもらう。
 *
 * サーバーは状態が変わったとき、STATE_SYNC ではなくイベント
 * （INTERFERENCE_STARTED など）を配る。こちらは差分を扱わない方針なので、
 * イベントが来たら中身を解釈せずこれを投げて全体を取り直す。
 */
export function stateSyncRequested(sessionId: string) {
  return buildEnvelope("STATE_SYNC_REQUESTED", {}, { sessionId, withRequestId: true });
}

/** スタッフ画面から既存protocolへ送る要求 */
export const commands = {
  /** ゲームを開始し、phase OBSERVATION のまま sessionStatus を ACTIVE にする */
  startGame: (sessionId: string) =>
    buildEnvelope("GAME_START_REQUESTED", {}, { sessionId, withRequestId: true }),

  /** ObservationからAnalysisへの遷移をスタッフの判断で開始する */
  startAnalysis: (sessionId: string) =>
    buildEnvelope("ANALYSIS_START_REQUESTED", {}, { sessionId, withRequestId: true }),

  /** 対象チームの参加QRを発行し、割当済みARへ送る */
  requestParticipantJoinQr: (sessionId: string, teamId: TeamId, requestId = crypto.randomUUID()) => ({
    ...buildEnvelope<ParticipantJoinQrRequestedPayload>(
      "PARTICIPANT_JOIN_QR_REQUESTED",
      { teamId },
      { sessionId }
    ),
    requestId,
  }),

  /** 未知信号を発生させる。フェーズが INTERFERENCE へ進む */
  startInterference: (sessionId: string) =>
    buildEnvelope("INTERFERENCE_START_REQUESTED", {}, { sessionId, withRequestId: true }),

  /**
   * 制限時間（interferenceEndsAt）を秒単位で延長（正）・短縮（負）する。
   * 1回で±600秒まで。同じ requestId の再送は二重に足し引きされない。
   */
  adjustInterferenceDeadline: (sessionId: string, payload: InterferenceDeadlineAdjustPayload) =>
    buildEnvelope("INTERFERENCE_DEADLINE_ADJUST_REQUESTED", payload, { sessionId, withRequestId: true }),

  /** 押し間違えた段階を1つ前へ戻す。Server の段階が fromPhase のときだけ戻る */
  rewindPhase: (sessionId: string, payload: PhaseRewindPayload) =>
    buildEnvelope("PHASE_REWIND_REQUESTED", payload, { sessionId, withRequestId: true }),

  /** 参加者の画面を停止波ボタンへ切り替える。音はまだ鳴らない */
  requestFinalTransmission: (sessionId: string) =>
    buildEnvelope("FINAL_TRANSMISSION_REQUESTED", {}, { sessionId, withRequestId: true }),

  /** 停止波の全体演出を始める。終了時刻にサーバーがクリアを確定する */
  startStopWaveEffect: (sessionId: string) =>
    buildEnvelope("STOP_WAVE_EFFECT_REQUESTED", {}, { sessionId, withRequestId: true }),

  /** ARの応答を待たず、中謎解除と大謎解放をServerで確定する */
  forceClearInterference: (sessionId: string, payload: InterferenceTeamOverridePayload) =>
    buildEnvelope("INTERFERENCE_CLEAR_OVERRIDE_REQUESTED", payload, { sessionId, withRequestId: true }),

  /** 座標表示済みの対象teamを、解答値を書き換えずREADYにする */
  markTeamReady: (sessionId: string, payload: FinalPuzzleTeamOverridePayload) =>
    buildEnvelope("TEAM_READY_OVERRIDE_REQUESTED", payload, { sessionId, withRequestId: true }),

  /**
   * 大謎の進捗を、完了済みStep数を指定してARへ戻す。
   *
   * ARが未接続ならサーバーが INVALID_STATE を返す。接続後に新しい requestId で
   * 送り直す。同じIDで再送しても配信されない。
   */
  overrideFinalPuzzleStep: (sessionId: string, payload: FinalPuzzleStepOverridePayload) =>
    buildEnvelope("FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED", payload, {
      sessionId,
      withRequestId: true,
    }),
} as const;
