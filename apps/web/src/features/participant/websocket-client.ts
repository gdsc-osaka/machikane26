import type { Coordinates, ObservationSubmittedPayload } from "@machikane26/ts-contracts";
import {
  GameServerConnection,
  createRequest,
  expectResult,
  type ConnectionStatus,
} from "@/lib/game-server";
import { NotSyncedError, type InterferenceValues, type ParticipantGameClient } from "./client";
import { checkParticipantRegistration, rememberJoinedTeam } from "./join";
import { participantSocketUrl } from "./server-url";
import {
  applyServerMessage,
  initialParticipantState,
  withCoordinatesResult,
  withObservationResult,
  type ParticipantGameState,
} from "./state";

/**
 * 本物の Game Server へ WebSocket でつなぐクライアント。
 *
 * 認証は参加者セッション Cookie で行う（QR の join code を HTTP で交換して得る）。
 * そのため WebSocket の URL は Cookie が届く同じサイト配下にする必要がある。
 */
export class WebSocketParticipantClient implements ParticipantGameClient {
  readonly mode = "server" as const;

  private state: ParticipantGameState = initialParticipantState;
  private readonly listeners = new Set<() => void>();
  private readonly connection: GameServerConnection;

  constructor(url: string) {
    this.connection = new GameServerConnection({
      // 相対指定（/ws）はページの URL から決めるので、ブラウザで接続するときに解決する
      url: () => participantSocketUrl(url),
      onMessage: (message) => {
        // Cookie から Server が決めたチームを覚えておく（QR 以外から開き直したときの案内用）
        if (message.type === "STATE_SYNC" && message.payload.role === "PARTICIPANT_WEB") {
          rememberJoinedTeam(message.payload.teamId);
        }
        this.update(applyServerMessage(this.state, message));
        // 制限時間の締切は INTERFERENCE_STARTED に入っていないので、STATE_SYNC で取り直す
        if (message.type === "INTERFERENCE_STARTED" && this.state.snapshot) {
          this.connection.send(createRequest("STATE_SYNC_REQUESTED", {}, this.target()));
        }
      },
      onStatusChange: (connection: ConnectionStatus) => this.changeStatus(connection),
      onInvalidMessage: (reason, raw) => {
        // Schema に合わない message は使わない。Server 側の不一致に気づけるよう記録だけ残す
        console.warn("[game-server] Schema に合わない message を無視しました:", reason, raw);
      },
    });
  }

  start() {
    this.connection.connect();
  }

  /** つながらないとき、参加登録が無い・失効しているのかを確かめた結果。開けたら忘れる */
  private registrationMissing = false;
  private checkingRegistration = false;

  private changeStatus(connection: ConnectionStatus) {
    if (connection === "open") this.registrationMissing = false;
    if (connection === "unreachable") void this.checkRegistration();
    this.update({ ...this.state, connection: this.registrationMissing && connection !== "open" ? "unregistered" : connection });
  }

  private async checkRegistration() {
    if (this.checkingRegistration) return;
    this.checkingRegistration = true;
    try {
      this.registrationMissing = (await checkParticipantRegistration()) === "unregistered";
      // 再接続は続ける（Server の一時停止なら、そのまま戻れる）。画面の案内だけ切り替える
      if (this.registrationMissing && this.state.connection !== "open") {
        this.update({ ...this.state, connection: "unregistered" });
      }
    } finally {
      this.checkingRegistration = false;
    }
  }

  stop() {
    this.connection.close();
  }

  resume() {
    this.connection.resume();
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState() {
    return this.state;
  }

  async submitObservation(observation: ObservationSubmittedPayload) {
    const response = await this.connection.request(
      createRequest("OBSERVATION_SUBMITTED", observation, this.target()),
    );
    const result = expectResult(response, "OBSERVATION_SUBMITTED_RESULT").payload;
    this.update(withObservationResult(this.state, { yaw: observation.yaw, correct: result.correct }));
    return result;
  }

  async submitCoordinates(coordinates: Coordinates) {
    const response = await this.connection.request(
      createRequest("COORDINATES_SUBMITTED", { coordinates }, this.target()),
    );
    const result = expectResult(response, "COORDINATES_SUBMITTED_RESULT");
    const { raCorrect, decCorrect } = result.payload;
    this.update(withCoordinatesResult(this.state, { coordinates, raCorrect, decCorrect }));
    return result.payload;
  }

  async updateInterference(values: InterferenceValues) {
    const response = await this.connection.request(
      createRequest("INTERFERENCE_SETTINGS_SUBMITTED", values, this.target()),
    );
    // 結果（保存した値・干渉を解除したか）は onMessage から state.ts で状態に反映される
    expectResult(response, "INTERFERENCE_SETTINGS_SUBMITTED_RESULT");
  }

  private target() {
    const { sessionId, snapshot } = this.state;
    if (!sessionId || !snapshot) throw new NotSyncedError();
    return { sessionId, teamId: snapshot.teamId };
  }

  private update(next: ParticipantGameState) {
    if (next === this.state) return;
    this.state = next;
    this.listeners.forEach((listener) => listener());
  }
}
