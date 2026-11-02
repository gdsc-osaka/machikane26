// GameApi を本物の Game Server で実装する。
//
// 受信は socket.ts、メッセージの組み立ては commands.ts。ここはその2つを
// GameApi の形にまとめる場所。
//
// 接続済みの操作は既存protocolでServerへ送る。未対応の操作は明示的に
// 拒否し、押したのに直らない理由が分かるようにする。

import { ProtocolRejection, type GameApi } from "./GameApi";
import type { GameSession, PuzzleConfig, ConnectionStatus, TeamId } from "@machikane/core";
import type { ParticipantJoinQrRequestedResultPayload } from "@machikane26/ts-contracts";
import { commands } from "./commands";
import { connect, toGameSession, type SocketStatus } from "./socket";

/**
 * 実Serverに未接続の操作。呼ばれたら理由を添えて落とす。
 *
 * retryable は false。サーバーの拒否ではないが、スタッフから見れば同じで、
 * 送り先が無い以上は何度押しても通らない。押し続けさせないために明示する。
 */
function notConnected(name: string): never {
  throw new ProtocolRejection(
    `${name} は実Serverへの接続が未実装です。`,
    false
  );
}

export type WsGameApi = GameApi & {
  status: () => SocketStatus;
  ready: () => boolean;
  dispose: () => void;
  requestParticipantJoinQr: (teamId: TeamId, requestId: string) => Promise<ParticipantJoinQrRequestedResultPayload>;
};

export function createWsGameApi(opts: {
  url: string;
  sessionId: string;
  /** STATE_SYNC に含まれないので外から渡す */
  puzzle: PuzzleConfig;
  connections: ConnectionStatus[];
}): WsGameApi {
  let session: GameSession | null = null;
  let status: SocketStatus = "connecting";
  let synced = false;
  const listeners = new Set<() => void>();

  const notify = () => listeners.forEach((l) => l());

  const socket = connect(opts.url, opts.sessionId, {
    onStateSync: (payload) => {
      session = toGameSession(payload, {
        sessionId: opts.sessionId,
        puzzle: opts.puzzle,
        connections: opts.connections,
      });
      synced = true;
      notify();
    },
    onStatusChange: (s) => {
      status = s;
      if (s !== "open") synced = false;
      notify();
    },
  });

  /**
   * 要求を送って、サーバーの返事を待つ。
   *
   * 拒否（ERROR）されたら例外になる。ARが未接続のときの INVALID_STATE も
   * ここに来る。送れたことと受理されたことは別なので、返事まで待つ。
   *
   * ただし返事の ok はサーバーが受理したという意味で、ARの表示が終わった
   * 保証ではない（protocol 5.3）。スタッフは画面を見て確かめる。
   */
  async function request<T = unknown>(message: { requestId?: string }, name: string): Promise<T> {
    let result: unknown;
    try {
      result = await socket.request(message);
    } catch (e) {
      // 操作名を足しつつ、retryable は落とさない
      if (e instanceof ProtocolRejection) {
        throw new ProtocolRejection(`${name}：${e.message}`, e.retryable);
      }
      throw new Error(`${name}：${e instanceof Error ? e.message : "失敗しました"}`);
    }
    return result as T;
  }

  return {
    async requestParticipantJoinQr(teamId: TeamId, requestId: string) {
      const result = await request<ParticipantJoinQrRequestedResultPayload>(
        commands.requestParticipantJoinQr(opts.sessionId, teamId, requestId),
        `チーム${teamId}の参加QR発行`
      );
      if (result?.ok !== true || result.teamId !== teamId) {
        throw new Error(`チーム${teamId}のQR発行結果を確認できませんでした。`);
      }
      return result;
    },

    async getSnapshot() {
      if (!session) throw new Error("まだ STATE_SYNC を受け取っていません。");
      return session;
    },

    subscribe(listener) {
      listeners.add(listener);
      // 購読した直後に1回配る（GameApi の約束）。まだ STATE_SYNC が来て
      // いなければ getSnapshot が失敗するので、画面は「切れている」と出す
      listener();
      return () => listeners.delete(listener);
    },

    // ---- protocol に送り先があるもの ----
    async startGame() {
      await request(commands.startGame(opts.sessionId), "ゲームスタート");
    },
    async startAnalysis() {
      await request(commands.startAnalysis(opts.sessionId), "解析開始");
    },
    async startInterference() {
      await request(commands.startInterference(opts.sessionId), "未知信号の発生");
    },
    async adjustInterferenceDeadline(deltaSec) {
      const label = deltaSec > 0 ? `制限時間の延長（+${deltaSec}秒）` : `制限時間の短縮（${deltaSec}秒）`;
      await request(commands.adjustInterferenceDeadline(opts.sessionId, { deltaSec }), label);
    },
    async requestFinalTransmission() {
      await request(commands.requestFinalTransmission(opts.sessionId), "停止波ボタンの表示");
    },
    async startStopWaveEffect() {
      await request(commands.startStopWaveEffect(opts.sessionId), "停止波演出の開始");
    },
    async rewindPhase(fromPhase) {
      const label = fromPhase === "ANALYSIS" ? "観測へ戻す" : "干渉中へ戻す";
      await request(commands.rewindPhase(opts.sessionId, { fromPhase }), label);
    },
    async setFinalPuzzleStep(teamId, step) {
      await request(
        commands.overrideFinalPuzzleStep(opts.sessionId, { teamId, targetStep: step }),
        "大謎のStep指定"
      );
    },
    async forceClearInterference(teamId) {
      await request(commands.forceClearInterference(opts.sessionId, { teamId }), "中謎の強制突破");
    },
    async markTeamReady(teamId) {
      await request(commands.markTeamReady(opts.sessionId, { teamId }), "READYの強制指定");
    },

    // ---- 実Serverへの接続が未実装のもの ----
    async joinTeam() {
      notConnected("参加の代理操作");
    },
    async submitObservation() {
      notConnected("小謎の代理登録");
    },
    async updateSettings() {
      notConnected("中謎・大謎の代理入力");
    },
    async resetTeam() {
      notConnected("チームのリセット");
    },
    async resetSession() {
      notConnected("この回のやり直し");
    },

    status: () => status,
    ready: () => status === "open" && synced,
    dispose: () => socket.close(),
  };
}
