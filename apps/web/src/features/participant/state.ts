import type {
  Coordinates,
  Message,
  ObservationRecordedPayload,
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
export type ParticipantGameState = {
  connection: ConnectionStatus;
  /** STATE_SYNC の Envelope にある sessionId。request の宛先に使う */
  sessionId: string | null;
  /** 最後に受け取った STATE_SYNC にイベントを反映したもの。STATE_SYNC 前は null */
  snapshot: ParticipantStateSyncPayload | null;
  /** OBSERVATION_RECORDED で共有された観測結果（全チーム分）。STATE_SYNC には含まれない */
  observations: ObservationRecordedPayload[];
  /** このチームが送った座標。Server は正解を返さないので、表示用に手元で覚えておく */
  submittedCoordinates: Coordinates | null;
};

export const initialParticipantState: ParticipantGameState = {
  connection: "idle",
  sessionId: null,
  snapshot: null,
  observations: [],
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
      // 別 session に切り替わったら、前の回の手元情報は捨てる
      observations: sessionChanged ? [] : state.observations,
      submittedCoordinates: sessionChanged ? null : state.submittedCoordinates,
    };
  }

  if (message.type === "OBSERVATION_RECORDED") {
    const already = state.observations.some(
      (item) => item.observationId === message.payload.observationId,
    );
    return already
      ? state
      : { ...state, observations: [...state.observations, message.payload] };
  }

  const snapshot = state.snapshot;
  // STATE_SYNC を受け取るまでは進行を確定しない（protocol-design 4）
  if (!snapshot) return state;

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
