import type { Coordinates, ObservationSubmittedPayload } from "@machikane26/ts-contracts";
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

  /** COORDINATES_SUBMITTED。正解なら続いて TEAM_READY が届く */
  submitCoordinates(coordinates: Coordinates): Promise<{ correct: boolean }>;

  /**
   * 中謎の wavelength・sync を Server へ送る。
   *
   * protocol では request の形がまだ決まっていない（open-decisions 2.3）。
   * 決まるまではモックでだけ動き、本物の Server では UnsupportedOperationError になる。
   */
  updateInterference(values: InterferenceValues): Promise<void>;
}

export type InterferenceValues = {
  wavelength: string;
  sync: string;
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
