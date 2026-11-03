// packages/protocol/schemas/connection.schema.json の STATE_SYNC に対応する型。

import type {
  ClientRole,
  Coordinates,
  MeasurementValue,
  Phase,
  SessionStatus,
  TeamId,
  TeamResult,
  Timestamp,
} from "./common";

/** connection.schema.json#/$defs/staffTeamState */
export interface StaffTeamState {
  teamId: TeamId;
  wavelength: MeasurementValue;
  sensitivity: MeasurementValue;
  interferenceCleared: boolean;
  finalPuzzleUnlocked: boolean;
  coordinatesRevealed: boolean;
  /** 干渉開始から逆探知完了のServer受理まで。旧Serverや時刻不明は未送信またはnull。 */
  reverseTraceElapsedMs?: number | null;
  ready: boolean;
  result: TeamResult;
  /** 参加者が最後に送った小謎の観測と正誤。未送信は null */
  observation: { yaw: number; correct: boolean } | null;
  /** 参加者が最後に送った座標と、RA・DECそれぞれの正誤。未送信は null */
  coordinatesSubmission: {
    coordinates: { ra: number; dec: number };
    raCorrect: boolean;
    decCorrect: boolean;
  } | null;
}

/**
 * connection.schema.json#/$defs/staffStateSyncPayload
 *
 * スタッフ画面が受け取る状態の全体。差分は無く、毎回これが丸ごと届く。
 * 謎の正解と接続一覧は含まれない（別経路で取る必要がある）。
 */
export interface StaffStateSyncPayload {
  role: "STAFF_WEB";
  sessionStatus: SessionStatus;
  phase: Phase;
  teams: StaffTeamState[];
  stopWaveEffectStarted: boolean;
  stopWaveEffectStartedAt: Timestamp | null;
  stopWaveEffectEndsAt: Timestamp | null;
  gameClearedAt: Timestamp | null;
  /** QRから入場したチーム。完了判定や演出の自動進行を参加チームだけで見るために使う。 */
  participatingTeamIds: TeamId[];
  /** 最終送信への遷移理由。未遷移・旧保存データは null。旧Serverは省略する。 */
  finalTransmissionReason?: "STAFF" | "TIMEOUT" | null;
}

/** connection.schema.json#/$defs/participantStateSyncPayload */
export interface ParticipantStateSyncPayload {
  role: "PARTICIPANT_WEB";
  sessionStatus: SessionStatus;
  phase: Phase;
  teamId: TeamId;
  wavelength: MeasurementValue;
  sync: MeasurementValue;
  interferenceCleared: boolean;
  finalPuzzleUnlocked: boolean;
  coordinatesRevealed: boolean;
  ready: boolean;
  stopWaveEffectStarted: boolean;
  stopWaveEffectStartedAt: Timestamp | null;
  stopWaveEffectEndsAt: Timestamp | null;
  gameClearedAt: Timestamp | null;
  result: TeamResult;
  afterStoryAvailableUntil: Timestamp;
}

/**
 * 全WebSocketメッセージの封筒。
 *
 * websocket-message.schema.json が入口で、type ごとに payload の形が決まる。
 * requestId は要求のときだけ、stateVersion は STATE_SYNC のときだけ付く。
 */
export interface WsEnvelope<T = unknown> {
  protocolVersion: "0.1";
  type: string;
  requestId?: string;
  sessionId: string | null;
  teamId: TeamId | null;
  timestamp: Timestamp;
  stateVersion?: number;
  payload: T;
}

export type StaffStateSync = WsEnvelope<StaffStateSyncPayload> & {
  type: "STATE_SYNC";
  stateVersion: number;
};

export type { ClientRole, Coordinates };

// ---------- スタッフ画面がサーバーへ送るメッセージ ----------
//
// 名前と payload は packages/protocol/schemas の messageType / payload に対応する。
// 送るのは要求（_REQUESTED）だけで、_RESULT と配信（_STARTED など）は受け取る側。

/** interference.schema.json — 未知信号を発生させる。payload は空 */
export type InterferenceStartRequested = "INTERFERENCE_START_REQUESTED";

/** final-transmission.schema.json — 参加者の画面を停止波ボタンへ切り替える */
export type FinalTransmissionRequested = "FINAL_TRANSMISSION_REQUESTED";

/** final-transmission.schema.json — 停止波の全体演出を始める */
export type StopWaveEffectRequested = "STOP_WAVE_EFFECT_REQUESTED";

/**
 * final-puzzle.schema.json#/$defs/finalPuzzleStepOverridePayload
 *
 * targetStep は完了済みStep数。1＝35%、2＝65%、3＝100%。
 * 接続中の対象ARへ一度だけ適用される。ARが未接続ならサーバーが INVALID_STATE を返す。
 */
export interface FinalPuzzleStepOverridePayload {
  teamId: TeamId;
  targetStep: 1 | 2 | 3;
}

/** スタッフ画面が送るメッセージの型 */
export type StaffOutgoing =
  | { type: InterferenceStartRequested; payload: Record<string, never> }
  | { type: FinalTransmissionRequested; payload: Record<string, never> }
  | { type: StopWaveEffectRequested; payload: Record<string, never> }
  | {
      type: "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED";
      payload: FinalPuzzleStepOverridePayload;
    };
