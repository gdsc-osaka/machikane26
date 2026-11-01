import {
  parseMessage,
  type Envelope,
  type ErrorPayload,
  type Message,
  type MessageType,
} from "@machikane26/ts-contracts";
import { ClockSync, serverClock, type ServerClock } from "./server-clock.ts";

/**
 * Game Server との WebSocket 接続。参加者 Web とスタッフ Web で共用する。
 *
 * protocol-design.md の「接続と再接続」に沿って、次をここで引き受ける。
 * - 受信した message を websocket-message.schema.json で検証し、合わないものは捨てる
 * - stateVersion が手元より古い message は捨てる（古い通知で画面を巻き戻さない）
 * - 切断したら指数バックオフで再接続する
 * - 返事を受け取る前に切れた request は、再接続後に同じ requestId のまま送り直す
 *   （Server は processed_requests で二重処理しない）
 * - つながっている間、TIME_SYNC で Server との時計差を測る（server-clock.ts）
 *
 * Web は Cookie で認証するので CLIENT_HELLO は送らない。接続すると Server が STATE_SYNC を返す。
 */

/**
 * - unreachable: 何度つなぎ直しても開けない、または Server に認証で切られた。
 *   ブラウザからは「Server が落ちている」と「Cookie が無い・失効した（401/403）」を区別できないので、
 *   画面ではどちらでも分かる案内を出す。再接続は続ける。
 * - replaced: 同じ参加登録（Cookie）で別のタブ・端末がつないだので、Server がこちらを閉じた（close 4000）。
 *   自動では再接続しない（互いに閉じ合うため）。参加者が resume() を選んだときだけつなぎ直す。
 * - revoked: QR からチームの参加登録がし直され、この端末の Cookie が失効した（close 4001）。
 *   つなぎ直しても通らないので再接続しない。QR をもう一度読み取ってもらう。
 */
export type ConnectionStatus =
  | "idle"
  | "connecting"
  | "open"
  | "reconnecting"
  | "unreachable"
  | "replaced"
  | "revoked"
  | "closed";

export class RequestFailedError extends Error {
  // node --test の型の除去でも読めるよう、constructor の引数で field を宣言しない
  readonly payload: ErrorPayload | null;

  constructor(payload: ErrorPayload | null, message: string) {
    super(message);
    this.name = "RequestFailedError";
    this.payload = payload;
  }
}

type Pending = {
  envelope: Envelope & { requestId: string };
  resolve: (message: Message) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  retries: number;
};

export type ConnectionOptions = {
  /** 関数なら接続のたびに呼ぶ（ページの URL から決める相対指定を、ブラウザで開いてから解決するため） */
  url: string | (() => string);
  onMessage: (message: Message) => void;
  onStatusChange?: (status: ConnectionStatus) => void;
  /** Schema に合わない message を受け取ったとき（開発中の確認用） */
  onInvalidMessage?: (reason: string, raw: unknown) => void;
  /** テストで差し替えるため */
  createSocket?: (url: string) => WebSocket;
  /** 測定した Server との時計差を入れる先。既定はページで共有する serverClock */
  clock?: ServerClock;
};

// ping 間隔・切断判定・backoff 上限は protocol でも未決（open-decisions 5）。実機試験までの仮の値。
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 15_000;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RETRIES = 3;
/** 一度も開けないまま、この回数続けて切れたら unreachable にする */
const UNREACHABLE_AFTER = 3;
/** Server が認証・HELLO 期限で切るときの close code（apps/game-server の safeClose） */
const POLICY_VIOLATION = 1008;
/**
 * 同じ Cookie の新しい接続に置き換えられたときの close code（protocol-design 3.2）。
 * 自動で再接続すると今度は新しい接続を閉じてしまい、互いに閉じ合うので、参加者が選んだときだけつなぎ直す。
 */
export const REPLACED_BY_NEWER_CONNECTION = 4000;
/** QR の再登録でこの Cookie が失効したときの close code。つなぎ直しても 401 になる */
export const ACCESS_REISSUED = 4001;

export class GameServerConnection {
  private socket: WebSocket | null = null;
  private status: ConnectionStatus = "idle";
  private attempt = 0;
  /** 一度も開けずに切れた回数。開けたら 0 に戻す */
  private failedBeforeOpen = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private readonly pending = new Map<string, Pending>();
  private latestStateVersion = -1;
  private latestSessionId: string | null = null;
  private clockSync: ClockSync | null = null;

  private readonly options: ConnectionOptions;
  private readonly clock: ServerClock;

  constructor(options: ConnectionOptions) {
    this.options = options;
    this.clock = options.clock ?? serverClock;
  }

  getStatus(): ConnectionStatus {
    return this.status;
  }

  connect() {
    this.stopped = false;
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.reconnectNow);
      document.addEventListener("visibilitychange", this.handleVisibility);
    }
    this.open();
  }

  close() {
    this.stopped = true;
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.reconnectNow);
      document.removeEventListener("visibilitychange", this.handleVisibility);
    }
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.stopClockSync();
    this.socket?.close();
    this.socket = null;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error("接続を閉じました"));
    }
    this.pending.clear();
    this.setStatus("closed");
  }

  /**
   * request を送り、同じ requestId の RESULT（または ERROR）を待つ。
   * 接続が切れていても待ち行列に積み、つながった時点で送る。
   */
  request(envelope: Envelope & { requestId: string }): Promise<Message> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(envelope.requestId);
        reject(new RequestFailedError(null, "研究室サーバーから応答がありません"));
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(envelope.requestId, { envelope, resolve, reject, timer, retries: 0 });
      this.sendRaw(envelope);
    });
  }

  /**
   * 返事を待たない request を送る（STATE_SYNC_REQUESTED など。返事は STATE_SYNC として onMessage に届く）。
   * つながっていなければ送らない。つなぎ直すと Server が STATE_SYNC を送り直すので、取りこぼしにならない。
   */
  send(envelope: Envelope) {
    this.sendRaw(envelope);
  }

  private open() {
    if (this.stopped) return;
    this.setStatus(
      this.attempt === 0
        ? "connecting"
        : this.failedBeforeOpen >= UNREACHABLE_AFTER
          ? "unreachable"
          : "reconnecting",
    );

    let socket: WebSocket;
    try {
      const url = typeof this.options.url === "function" ? this.options.url() : this.options.url;
      socket = this.options.createSocket?.(url) ?? new WebSocket(url);
    } catch {
      this.failedBeforeOpen += 1;
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    let opened = false;

    socket.addEventListener("open", () => {
      if (this.socket !== socket) return;
      opened = true;
      this.attempt = 0;
      this.failedBeforeOpen = 0;
      this.setStatus("open");
      // 返事を受け取る前に切れた request を、同じ requestId で送り直す
      for (const pending of this.pending.values()) this.sendRaw(pending.envelope);
      this.clockSync = new ClockSync(this.clock, (envelope) => this.sendRaw(envelope));
      this.clockSync.start();
    });
    socket.addEventListener("message", (event) => {
      if (this.socket !== socket) return;
      // 時計差の測定に使うので、検証より前に受信時刻を取る
      this.receive(event.data, this.clock.monotonic());
    });
    socket.addEventListener("close", (event) => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.stopClockSync();
      // どちらも自動の再接続はしない（理由と戻り方は画面で案内する）
      if (event.code === REPLACED_BY_NEWER_CONNECTION) {
        this.setStatus("replaced");
        return;
      }
      if (event.code === ACCESS_REISSUED) {
        this.setStatus("revoked");
        return;
      }
      if (!opened) this.failedBeforeOpen += 1;
      // 認証切れで切られたら、何度つなぎ直しても同じなので待たずに案内を出す
      if (event.code === POLICY_VIOLATION) this.failedBeforeOpen = UNREACHABLE_AFTER;
      this.scheduleReconnect();
    });
    // error の後には必ず close が来るので、再接続は close 側だけで行う
  }

  private receive(raw: unknown, receivedAt: number) {
    if (typeof raw !== "string") {
      this.options.onInvalidMessage?.("文字列以外を受信", raw);
      return;
    }
    const parsed = parseMessage(raw);
    if (!parsed.ok) {
      this.options.onInvalidMessage?.(parsed.reason, raw);
      return;
    }
    const message = parsed.message;
    // 時計差の測定の返事は画面の状態に関係しない。接続を張り直した後に届いた古い返事も捨てる
    if (this.clockSync?.handle(message, receivedAt) || message.type === "TIME_SYNC_RESULT") return;

    // session が切り替わったら stateVersion は数え直しになる
    if (message.type === "STATE_SYNC" && message.sessionId !== this.latestSessionId) {
      this.latestSessionId = message.sessionId;
      this.latestStateVersion = -1;
    }
    // 送った request の返事は、stateVersion が古くても呼び出し元へ返す。再接続後の再送に Server が
    // 保存済みの RESULT を返すと、その間に届いた新しい STATE_SYNC より古い version になるため
    this.settle(message);

    // 画面の状態へは、手元より古い version を反映しない（古い通知で画面を巻き戻さない）
    if (message.stateVersion !== undefined) {
      if (message.stateVersion < this.latestStateVersion) return;
      this.latestStateVersion = message.stateVersion;
    }
    this.options.onMessage(message);
  }

  /** 待っている request の返事なら解決する。返事だったら true */
  private settle(message: Message): boolean {
    const pending = message.requestId ? this.pending.get(message.requestId) : undefined;
    if (!pending) return false;

    if (message.type === "ERROR") {
      const error = message.payload;
      if (error.retryable && pending.retries < MAX_RETRIES) {
        pending.retries += 1;
        const wait = error.details?.retryAfterMs ?? RECONNECT_BASE_MS;
        setTimeout(() => this.sendRaw(pending.envelope), wait);
        return true;
      }
      clearTimeout(pending.timer);
      this.pending.delete(pending.envelope.requestId);
      pending.reject(new RequestFailedError(error, error.message));
      return true;
    }

    clearTimeout(pending.timer);
    this.pending.delete(pending.envelope.requestId);
    pending.resolve(message);
    return true;
  }

  private sendRaw(envelope: Envelope) {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(envelope));
    }
  }

  private scheduleReconnect() {
    if (this.stopped) return;
    this.attempt += 1;
    this.setStatus(this.failedBeforeOpen >= UNREACHABLE_AFTER ? "unreachable" : "reconnecting");
    const backoff = Math.min(RECONNECT_BASE_MS * 2 ** (this.attempt - 1), RECONNECT_MAX_MS);
    // 全端末が同時に再接続しないよう少しずらす
    const jitter = Math.random() * 0.3 * backoff;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.open(), backoff + jitter);
  }

  /**
   * 別の画面に置き換えられた接続を、参加者が選んでこの画面に取り戻す。
   * もう一方の画面は Server に閉じられる（その画面にも同じ案内が出る）。
   */
  resume() {
    if (this.stopped || this.status !== "replaced") return;
    this.attempt = 0;
    this.failedBeforeOpen = 0;
    this.open();
  }

  /** 電波が戻った・画面が前面に戻ったときは待たずにつなぎ直す */
  private reconnectNow = () => {
    if (this.stopped || this.status === "open" || this.status === "connecting") return;
    if (this.socket) return; // つなぎ直しの途中
    // 置き換えられた・失効した接続は自動では取り返さない（互いに閉じ合う・通らない）
    if (this.status === "replaced" || this.status === "revoked") return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.open();
  };

  private handleVisibility = () => {
    if (document.visibilityState !== "visible") return;
    // 裏にあった間は単調な時計が止まっていることがある（スリープ）ので測り直す
    this.clockSync?.resync();
    this.reconnectNow();
  };

  private stopClockSync() {
    this.clockSync?.stop();
    this.clockSync = null;
  }

  private setStatus(status: ConnectionStatus) {
    if (this.status === status) return;
    this.status = status;
    this.options.onStatusChange?.(status);
  }
}

/** type を指定して RESULT を取り出す。違う type が返ってきたら例外 */
export function expectResult<T extends MessageType>(message: Message, type: T): Envelope<T> {
  if (message.type !== type) {
    throw new RequestFailedError(null, `想定外の応答: ${message.type}`);
  }
  return message as Envelope<T>;
}
