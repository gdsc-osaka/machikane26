import type {
  Coordinates,
  CoordinatesResultPayload,
  ObservationSubmittedPayload,
  SensitivityValue,
  WavelengthValue,
} from "@machikane26/ts-contracts";
import { RequestFailedError } from "@/lib/game-server";
import type { ParticipantGameState } from "./state";

/**
 * 参加者 Web から Game Server への唯一の出口。
 *
 * 画面はこの interface だけを使い、裏が本物の Server かモックかを意識しない
 * （スタッフ画面の GameApi と同じ考え方）。
 */
export interface ParticipantGameClient {
  /** "server": 本物の Game Server / "mock": 開発用の擬似 Server */
  readonly mode: "server" | "mock";

  start(): void;
  stop(): void;
  subscribe(listener: () => void): () => void;
  getState(): ParticipantGameState;

  /** OBSERVATION_SUBMITTED。Server は記録して全チームへ共有する（正誤は判定しない） */
  submitObservation(observation: ObservationSubmittedPayload): Promise<void>;

  /**
   * COORDINATES_SUBMITTED。正解なら続いて TEAM_READY が届く。
   * RA・DEC それぞれの正誤も返る（合っている側を確定表示するため。正解の値は返らない）
   */
  submitCoordinates(coordinates: Coordinates): Promise<CoordinatesResultPayload>;

  /**
   * 中謎の wavelength・sensitivity（感度）を Server へ送る。
   *
   * protocol では request の形がまだ決まっていない（open-decisions 2.3）。
   * 決まるまではモックでだけ動き、本物の Server では UnsupportedOperationError になる。
   */
  updateInterference(values: InterferenceValues): Promise<void>;
}

/** 送るのは両方そろったときだけなので、未選択（null）は含めない */
export type InterferenceValues = {
  wavelength: NonNullable<WavelengthValue>;
  sensitivity: NonNullable<SensitivityValue>;
};

/** protocol で未定義の操作を、本物の Server に対して呼んだとき */
export class UnsupportedOperationError extends Error {
  constructor(operation: string) {
    super(`${operation} は通信仕様（packages/protocol）にまだ定義されていません`);
    this.name = "UnsupportedOperationError";
  }
}

/** まだ STATE_SYNC を受け取っておらず、送り先が決まっていないとき */
export class NotSyncedError extends Error {
  constructor() {
    super("研究室サーバーとの同期を待っています");
    this.name = "NotSyncedError";
  }
}

/**
 * 送信に失敗したときに画面へ出す文。
 * Server の ERROR.message は開発者向けの英語なので、code から参加者向けの文を選ぶ。
 */
export function describeRequestError(error: unknown): string {
  if (error instanceof RequestFailedError && error.payload) {
    switch (error.payload.code) {
      case "INVALID_STATE":
        return "研究室サーバーが、いまはこの送信を受け付けていません。画面の案内に沿って進めてください。";
      case "UNAUTHENTICATED":
      case "FORBIDDEN":
      case "SESSION_NOT_FOUND":
      case "TEAM_NOT_FOUND":
        return "参加登録を確認できませんでした。近くのスタッフに声をかけてください。";
      case "CONFLICT":
        return "ほかの操作と重なりました。少し待ってから、もう一度送ってください。";
      case "INTERNAL_ERROR":
        return "研究室サーバーで問題が起きました。少し待ってから、もう一度送ってください。";
      default:
        return "研究室サーバーが送信内容を受け付けませんでした。近くのスタッフに声をかけてください。";
    }
  }
  // 応答なし（RequestFailedError で payload なし）・同期待ちなどは、もとの文が参加者向け
  return error instanceof Error ? error.message : "送信できませんでした";
}
