import type {
  Coordinates,
  Message,
  ParticipantStateSyncPayload,
} from "@machikane26/ts-contracts";
import type { ConnectionStatus } from "@/lib/game-server";

/**
 * 参加者 Web が持つ「あるべき状態」。
 *
 * Server の STATE_SYNC（完全な snapshot）を土台に、その後のイベントで更新する。
 * 画面はこの状態だけを見て表示を決める（AR Android の game-state-design と同じ考え方）。
 * 再接続すると Server が STATE_SYNC を送り直すので、取り逃したイベントを推測して補わない。
 */
/**
 * unregistered: WebSocket が開けず、確かめたらこの端末の参加登録（Cookie）が無い・失効していた。
 * QR を読み取り直してもらう（websocket-client.ts）。
 */
export type ParticipantConnectionStatus = ConnectionStatus | "unregistered";

export type ParticipantGameState = {
  connection: ParticipantConnectionStatus;
  /** STATE_SYNC の Envelope にある sessionId。request の宛先に使う */
  sessionId: string | null;
  /** 最後に受け取った STATE_SYNC にイベントを反映したもの。STATE_SYNC 前は null */
  snapshot: ParticipantStateSyncPayload | null;
  /** このチームが送った座標。STATE_SYNC の coordinatesSubmission（Server が覚えている最後の送信）が正 */
  submittedCoordinates: Coordinates | null;
};

export const initialParticipantState: ParticipantGameState = {
  connection: "idle",
  sessionId: null,
  snapshot: null,
  submittedCoordinates: null,
};

/** Server から届いた message を状態へ反映する。関係のない message はそのまま返す */
export function applyServerMessage(
  state: ParticipantGameState,
  message: Message,
): ParticipantGameState {
  if (message.type === "STATE_SYNC") {
    const payload = message.payload;
    if (payload.role !== "PARTICIPANT_WEB") return state;
    const sessionChanged = state.sessionId !== null && state.sessionId !== message.sessionId;
    return {
      ...state,
      sessionId: message.sessionId,
      snapshot: payload,
      // Server が覚えている最後の送信を正にする（再読み込み・別タブでも戻る）。別 session なら前の回の値は捨てる
      submittedCoordinates:
        payload.coordinatesSubmission?.coordinates ?? (sessionChanged ? null : state.submittedCoordinates),
    };
  }

  const snapshot = state.snapshot;
  // STATE_SYNC を受け取るまでは進行を確定しない（protocol-design 4）
  if (!snapshot) return state;
  // A delayed event from the previous game must not clear or advance the new session.
  if (state.sessionId !== null && message.sessionId !== state.sessionId) return state;

  const patch = snapshotPatch(message);
  return patch ? { ...state, snapshot: { ...snapshot, ...patch } } : state;
}

function snapshotPatch(message: Message): Partial<ParticipantStateSyncPayload> | null {
  switch (message.type) {
    case "INTERFERENCE_STARTED":
      return { phase: "INTERFERENCE", sessionStatus: "ACTIVE" };
    case "INTERFERENCE_SETTINGS_SUBMITTED_RESULT":
      // Server が保存した値と、両方正解して干渉を解除したか（正解の値は届かない）
      return {
        wavelength: message.payload.wavelength,
        sensitivity: message.payload.sensitivity,
        interferenceCleared: message.payload.interferenceCleared,
      };
    case "FINAL_PUZZLE_UNLOCKED":
      // ノイズ除去の表示を AR が終えた後に届くので、干渉も解除済み
      return { interferenceCleared: true, finalPuzzleUnlocked: true };
    case "FINAL_PUZZLE_COMPLETION_CONFIRMED":
      return { coordinatesRevealed: true };
    case "TEAM_READY":
      return { ready: true };
    case "FINAL_TRANSMISSION_STARTED":
      return { phase: "FINAL_TRANSMISSION" };
    case "STOP_WAVE_EFFECT_STARTED":
      return {
        stopWaveEffectStarted: true,
        stopWaveEffectStartedAt: message.payload.startedAt,
        stopWaveEffectEndsAt: message.payload.endsAt,
      };
    case "GAME_CLEARED":
      return { gameClearedAt: message.payload.clearedAt };
    default:
      return null;
  }
}

/** 観測を送った結果を、次の STATE_SYNC を待たずに snapshot へ反映する（再読み込み後は STATE_SYNC から戻る） */
export function withObservationResult(
  state: ParticipantGameState,
  observation: NonNullable<ParticipantStateSyncPayload["observation"]>,
): ParticipantGameState {
  return state.snapshot ? { ...state, snapshot: { ...state.snapshot, observation } } : state;
}

/** 座標を送った結果を反映する。RA・DEC それぞれの正誤も残し、入れ直しのときに合っている側を固定する */
export function withCoordinatesResult(
  state: ParticipantGameState,
  coordinatesSubmission: NonNullable<ParticipantStateSyncPayload["coordinatesSubmission"]>,
): ParticipantGameState {
  return {
    ...state,
    submittedCoordinates: coordinatesSubmission.coordinates,
    snapshot: state.snapshot ? { ...state.snapshot, coordinatesSubmission } : state.snapshot,
  };
}
