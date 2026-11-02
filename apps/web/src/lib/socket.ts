// WebSocket の接続・再接続と STATE_SYNC の受信。
//
// 形が違うので変換が要る。protocol は通信のための形、GameSession は画面が
// 読みやすい形。とくに次の3つは STATE_SYNC に含まれないので、こちらで補う。
//
//   puzzle       謎の正解。参加者へ漏らさないため別経路で取る（取り方は未決）
//   connections  接続一覧。protocol に定義が無い
//   events       イベントログ。サーバーがD1へ記録し、画面には配信されない

import { stateSyncRequested } from "./commands";
import { staffSocketUrl } from "./staff-connection";
export { staffSocketUrl } from "./staff-connection";
import { ProtocolRejection } from "./GameApi";
import type { StaffStateSyncPayload, StaffTeamState } from "@machikane26/ts-contracts";
import type {
  ConnectionStatus,
  GameSession,
  PuzzleConfig,
  Sensitivity,
  Team,
  Wavelength,
} from "@machikane/core";
import { SENSITIVITIES, WAVELENGTHS } from "@machikane/core";

/**
 * protocol の measurementValue は string | number | null（型が未確定のため）。
 * こちらは4択で確定しているので、選択肢に無い値は null として扱う。
 */
function toWavelength(v: string | number | null): Wavelength | null {
  const n = typeof v === "string" ? Number(v) : v;
  return WAVELENGTHS.includes(n as Wavelength) ? (n as Wavelength) : null;
}

/**
 * 感度を protocol の綴り（Low / Mid / High / Max）に揃える。
 *
 * 大文字化してはいけない。`SENSITIVITIES` は先頭だけ大文字なので、`HIGH` にすると
 * どれにも一致せず常に null になる。綴りの違いだけは拾えるように、小文字へ寄せて
 * 突き合わせてから定義済みの値を返す。
 */
function toSensitivity(v: string | number | null): Sensitivity | null {
  if (typeof v !== "string") return null;
  const lower = v.trim().toLowerCase();
  return SENSITIVITIES.find((s) => s.toLowerCase() === lower) ?? null;
}

function toTeam(t: StaffTeamState, updatedAt: string): Team {
  return {
    teamId: t.teamId,
    // protocol はチーム名を持たない。画面の見出し用にIDから作る
    teamName: `チーム${t.teamId}`,
    interferenceCleared: t.interferenceCleared,
    finalPuzzleUnlocked: t.finalPuzzleUnlocked,
    coordinatesRevealed: t.coordinatesRevealed,
    ready: t.ready,
    result: t.result,
    wavelength: toWavelength(t.wavelength),
    sensitivity: toSensitivity(t.sensitivity),
    // 参加者が最後に送った座標。未送信は null のまま
    ra: t.coordinatesSubmission?.coordinates.ra ?? null,
    dec: t.coordinatesSubmission?.coordinates.dec ?? null,
    updatedAt,
  };
}

/**
 * STATE_SYNC から GameSession を組み立てる。
 *
 * puzzle と connections は別経路のものなので、呼び出し側が渡す。
 * 届いていなければ前回の値を使い回す。
 */
export function toGameSession(
  payload: StaffStateSyncPayload,
  extras: {
    sessionId: string;
    puzzle: PuzzleConfig;
    connections: ConnectionStatus[];
    receivedAt?: string;
  }
): GameSession {
  const updatedAt = extras.receivedAt ?? new Date().toISOString();
  // チームごとの最後の観測を、地点ごとの一覧へ組み直す（1チーム1地点）。
  // 地点とチームの対応は protocol が持たないので、画面側の設定から引く。
  const pointOfTeam = new Map(extras.puzzle.points.map((p) => [p.teamId, p.pointId]));
  const observations = payload.teams.flatMap((t) => {
    const pointId = pointOfTeam.get(t.teamId);
    if (t.observation == null || pointId === undefined) return [];
    return [{
      // 観測そのもののIDは STATE_SYNC に無い。画面では使わないので地点で代用する
      observationId: `${t.teamId}-${pointId}`,
      teamId: t.teamId,
      pointId,
      // 小謎の時点では波長・感度はまだ登場しない
      wavelength: null,
      sensitivity: null,
      // 反応色はAR端末が持っていて、こちらへは届かない
      filter: null,
      yaw: t.observation.yaw,
      correct: t.observation.correct,
      observedAt: updatedAt,
    }];
  });
  return {
    global: {
      sessionStatus: payload.sessionStatus,
      phase: payload.phase,
      sessionId: extras.sessionId,
      // 各チームの最後の観測から組み立てる。誰も入力していなければ空配列で、
      // これは「分からない」ではなく「0件」。STATE_SYNC が毎回全チームぶん
      // 届くので、ここで「分からない（null）」になることはもう無い
      sharedObservations: observations,
      // 旧Serverは送らない。分からないときは null で、残り時間を出さない
      interferenceStartedAt: payload.interferenceStartedAt ?? null,
      interferenceEndsAt: payload.interferenceEndsAt ?? null,
      stopWaveEffectStartedAt: payload.stopWaveEffectStartedAt ?? null,
    },
    teams: payload.teams.map((t) => toTeam(t, updatedAt)),
    events: [],
    connections: extras.connections,
    puzzle: extras.puzzle,
  };
}


// ---------- 接続と再接続 ----------

/** 接続の状態。画面は stale を見てボタンを止める */
export type SocketStatus = "connecting" | "open" | "closed";

export interface SocketHandlers {
  onStateSync: (payload: StaffStateSyncPayload, stateVersion: number) => void;
  onStatusChange: (status: SocketStatus) => void;
}

/** サーバーが返すエラー。ERROR メッセージの payload（protocol の errorPayload） */
export interface ProtocolError {
  code: string;
  message: string;
  /** もう一度送れば通る見込みがあるか。protocol では必須 */
  retryable: boolean;
}

/**
 * スタッフ画面の WebSocket。
 *
 * 切れたら自動で張り直す。間隔は 1秒から始めて倍々で最大30秒まで伸ばす。
 * 繋がらないサーバーへ毎秒叩き続けないようにするため。
 *
 * 取り逃したイベントを推測して再生しない（protocol-design 4節）。
 * 再接続したら STATE_SYNC が丸ごと届くので、それで現在の状態に戻る。
 */
/**
 * 接続先に `role=STAFF_WEB` と `sessionId` を付ける。
 *
 * サーバーはこの2つでWeb接続を受け付ける（game-server の worker.ts）。付けずに `/ws` を
 * 開くと、ブラウザは必ず Origin を送るため「Web role が必要」として 400 で拒否され、
 * 画面が状態待ちのまま止まる。
 *
 * 設定値にすでにクエリが入っていても壊れないように、URLとして組み立て直す。role は
 * 管理APIが選んだsessionIdを必ず使う。URLに残った旧sessionIdは上書きする。
 */
export function connect(url: string, sessionId: string, handlers: SocketHandlers) {
  let ws: WebSocket | null = null;
  let retryMs = 1000;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closedByUs = false;
  // 古い STATE_SYNC で画面を巻き戻さないための番号
  let lastVersion = -1;
  // イベントが続けて届いたとき、取り直しを1回にまとめる
  let resyncTimer: ReturnType<typeof setTimeout> | null = null;
  // 送った要求の requestId と、返事を待っている人の対応表
  const pending = new Map<
    string,
    { resolve: (payload: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }
  >();

  function settle(requestId: string, fn: (p: (typeof pending) extends Map<string, infer V> ? V : never) => void) {
    const waiter = pending.get(requestId);
    if (!waiter) return;
    clearTimeout(waiter.timer);
    pending.delete(requestId);
    fn(waiter);
  }

  function open() {
    handlers.onStatusChange("connecting");
    ws = new WebSocket(staffSocketUrl(url, sessionId));

    ws.onopen = () => {
      retryMs = 1000;
      handlers.onStatusChange("open");
    };

    ws.onmessage = (e) => {
      let msg: { type?: string; sessionId?: string; stateVersion?: number; payload?: unknown };
      try {
        msg = JSON.parse(e.data as string);
      } catch {
        // 壊れた JSON は捨てる。画面を落とさない
        return;
      }
      if (msg.type === "STATE_SYNC") {
        if (msg.sessionId !== sessionId || (msg.payload as StaffStateSyncPayload)?.role !== "STAFF_WEB") return;
        const version = msg.stateVersion ?? 0;
        if (version < lastVersion) return; // 古い状態なので無視
        lastVersion = version;
        handlers.onStateSync(msg.payload as StaffStateSyncPayload, version);
        return;
      }

      const requestId = (msg as { requestId?: string }).requestId;

      // ERROR は元の要求を特定できないことがある（protocol 2.2）。その場合は
      // 誰にも返せないので捨てる。取り直しはしない
      if (msg.type === "ERROR" && !requestId) return;

      if (!requestId) {
        // requestId が無い残りは配信イベント（INTERFERENCE_STARTED など）。
        // 中身は解釈せず、状態を丸ごと取り直す（差分は扱わない方針）
        resync();
        return;
      }

      if (msg.type === "ERROR") {
        const err = msg.payload as Partial<ProtocolError> | undefined;
        settle(requestId, (w) =>
          w.reject(
            new ProtocolRejection(
              // 空文字も「無い」として次へ送る（schema は minLength 1）
              err?.message || err?.code || "サーバーが要求を拒否しました",
              // protocol では必須だが、欠けていたり boolean でなければ null。
              // 届かなかったものを false と言い換えない
              typeof err?.retryable === "boolean" ? err.retryable : null
            )
          )
        );
        return;
      }

      // _RESULT で終わる型はすべて要求への返事
      if (typeof msg.type === "string" && msg.type.endsWith("_RESULT")) {
        settle(requestId, (w) => w.resolve(msg.payload));
      }
    };

    ws.onclose = () => {
      handlers.onStatusChange("closed");
      if (closedByUs) return;
      timer = setTimeout(open, retryMs);
      retryMs = Math.min(retryMs * 2, 30_000);
    };

    // onerror のあとは必ず onclose が来るので、再接続はそちらに任せる
    ws.onerror = () => ws?.close();
  }

  /**
   * 状態を取り直す。
   *
   * イベントが立て続けに届くことがあるので、少しまとめてから1回だけ送る。
   * 返事は STATE_SYNC として届き、上の分岐が拾う。ここでは待たない。
   */
  function resync() {
    if (resyncTimer !== null) return;
    resyncTimer = setTimeout(() => {
      resyncTimer = null;
      if (ws?.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify(stateSyncRequested(sessionId)));
    }, 150);
  }

  open();

  return {
    /**
     * 要求を送って返事を待つ。
     *
     * 返事が来ないまま時間が過ぎたら落とす。押しっぱなしで止まるより、
     * 届かなかったと分かるほうが当日は動ける。
     */
    request(message: { requestId?: string }, timeoutMs = 10_000): Promise<unknown> {
      if (ws?.readyState !== WebSocket.OPEN) {
        return Promise.reject(new Error("接続が切れています。"));
      }
      const requestId = message.requestId;
      if (!requestId) {
        return Promise.reject(new Error("requestId のない要求は送れません。"));
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(requestId);
          reject(new Error("サーバーから返事がありません。"));
        }, timeoutMs);
        pending.set(requestId, { resolve, reject, timer });
        ws!.send(JSON.stringify(message));
      });
    },
    close() {
      if (resyncTimer !== null) clearTimeout(resyncTimer);
      closedByUs = true;
      if (timer) clearTimeout(timer);
      pending.forEach((w) => {
        clearTimeout(w.timer);
        w.reject(new Error("接続を閉じました。"));
      });
      pending.clear();
      ws?.close();
    },
  };
}
