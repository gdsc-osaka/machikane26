// GameApi を本物の Game Server で実装する。
//
// 受信は socket.ts、メッセージの組み立ては commands.ts。ここはその2つを
// GameApi の形にまとめる場所。
//
// 画面から呼べる操作のうち、protocol に送り先があるのは4つだけ。残りは
// まだ仕様が無いので、呼ばれたら例外を投げる。黙って何もしないと、押した
// のに直らない理由が当日分からなくなる。

import { ProtocolRejection, type GameApi } from "./GameApi";
import type { GameSession, PuzzleConfig, ConnectionStatus } from "@machikane/core";
import { commands } from "./commands";
import { connect, toGameSession, type SocketStatus } from "./socket";

/**
 * 仕様が決まっていない操作。呼ばれたら理由を添えて落とす。
 *
 * retryable は false。サーバーの拒否ではないが、スタッフから見れば同じで、
 * 送り先が無い以上は何度押しても通らない。押し続けさせないために明示する。
 */
function notInProtocol(name: string): never {
  throw new ProtocolRejection(
    `${name} は protocol にメッセージが定義されていません。サーバー側の仕様が決まってから繋ぎます。`,
    false
  );
}

export function createWsGameApi(opts: {
  url: string;
  sessionId: string;
  /** STATE_SYNC に含まれないので外から渡す */
  puzzle: PuzzleConfig;
  connections: ConnectionStatus[];
}): GameApi & { status: () => SocketStatus; ready: () => boolean; dispose: () => void } {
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
  async function request(message: { requestId?: string }, name: string) {
    try {
      await socket.request(message);
    } catch (e) {
      // 操作名を足しつつ、retryable は落とさない
      if (e instanceof ProtocolRejection) {
        throw new ProtocolRejection(`${name}：${e.message}`, e.retryable);
      }
      throw new Error(`${name}：${e instanceof Error ? e.message : "失敗しました"}`);
    }
  }

  return {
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
    async startInterference() {
      await request(commands.startInterference(opts.sessionId), "未知信号の発生");
    },
    async requestFinalTransmission() {
      await request(commands.requestFinalTransmission(opts.sessionId), "停止波ボタンの表示");
    },
    async startStopWaveEffect() {
      await request(commands.startStopWaveEffect(opts.sessionId), "停止波演出の開始");
    },
    async setFinalPuzzleStep(teamId, step) {
      await request(
        commands.overrideFinalPuzzleStep(opts.sessionId, { teamId, targetStep: step }),
        "大謎のStep指定"
      );
    },

    // ---- protocol に送り先が無いもの ----
    async startAnalysis() {
      notInProtocol("Analysis の実行");
    },
    async joinTeam() {
      notInProtocol("参加の代理操作");
    },
    async submitObservation() {
      notInProtocol("小謎の代理登録");
    },
    async updateSettings() {
      notInProtocol("中謎・大謎の代理入力");
    },
    async sendArEventOnBehalf() {
      notInProtocol("中謎クリア扱い");
    },
    async acceptCoordinates() {
      notInProtocol("座標の正解扱い");
    },
    async resetTeam() {
      notInProtocol("チームのリセット");
    },
    async resetSession() {
      notInProtocol("この回のやり直し");
    },

    status: () => status,
    ready: () => status === "open" && synced,
    dispose: () => socket.close(),
  };
}
