import {
  parseMessage,
  type Envelope,
  type ErrorPayload,
  type Message,
  type MessageType,
} from "@machikane26/ts-contracts";

/**
 * Game Server との WebSocket 接続。参加者 Web とスタッフ Web で共用する。
 *
 * protocol-design.md の「接続と再接続」に沿って、次をここで引き受ける。
 * - 受信した message を websocket-message.schema.json で検証し、合わないものは捨てる
 * - stateVersion が手元より古い message は捨てる（古い通知で画面を巻き戻さない）
 * - 切断したら指数バックオフで再接続する
 * - 返事を受け取る前に切れた request は、再接続後に同じ requestId のまま送り直す
 *   （Server は processed_requests で二重処理しない）
 *
 * Web は Cookie で認証するので CLIENT_HELLO は送らない。接続すると Server が STATE_SYNC を返す。
 */

export type ConnectionStatus = "idle" | "connecting" | "open" | "reconnecting" | "closed";

export class RequestFailedError extends Error {
  constructor(
    readonly payload: ErrorPayload | null,
    message: string,
  ) {
    super(message);
    this.name = "RequestFailedError";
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
  url: string;
  onMessage: (message: Message) => void;
  onStatusChange?: (status: ConnectionStatus) => void;
  /** Schema に合わない message を受け取ったとき（開発中の確認用） */
  onInvalidMessage?: (reason: string, raw: unknown) => void;
  /** テストで差し替えるため */
  createSocket?: (url: string) => WebSocket;
};

// ping 間隔・切断判定・backoff 上限は protocol でも未決（open-decisions 5）。実機試験までの仮の値。
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 15_000;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RETRIES = 3;

export class GameServerConnection {
  private socket: WebSocket | null = null;
  private status: ConnectionStatus = "idle";
  private attempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private readonly pending = new Map<string, Pending>();
  private latestStateVersion = -1;
  private latestSessionId: string | null = null;

  constructor(private readonly options: ConnectionOptions) {}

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

  private open() {
    if (this.stopped) return;
    this.setStatus(this.attempt === 0 ? "connecting" : "reconnecting");

    let socket: WebSocket;
    try {
      socket = this.options.createSocket?.(this.options.url) ?? new WebSocket(this.options.url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;

    socket.addEventListener("open", () => {
      if (this.socket !== socket) return;
      this.attempt = 0;
      this.setStatus("open");
      // 返事を受け取る前に切れた request を、同じ requestId で送り直す
      for (const pending of this.pending.values()) this.sendRaw(pending.envelope);
    });
    socket.addEventListener("message", (event) => {
      if (this.socket !== socket) return;
      this.receive(event.data);
    });
    socket.addEventListener("close", () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.scheduleReconnect();
    });
    // error の後には必ず close が来るので、再接続は close 側だけで行う
  }

  private receive(raw: unknown) {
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

    // session が切り替わったら stateVersion は数え直しになる
    if (message.type === "STATE_SYNC" && message.sessionId !== this.latestSessionId) {
      this.latestSessionId = message.sessionId;
      this.latestStateVersion = -1;
    }
    if (message.stateVersion !== undefined) {
      if (message.stateVersion < this.latestStateVersion) return;
      this.latestStateVersion = message.stateVersion;
    }

    // RESULT は呼び出し元へ返したうえで、状態の反映にも回す
    this.settle(message);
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
    this.setStatus("reconnecting");
    const backoff = Math.min(RECONNECT_BASE_MS * 2 ** (this.attempt - 1), RECONNECT_MAX_MS);
    // 全端末が同時に再接続しないよう少しずらす
    const jitter = Math.random() * 0.3 * backoff;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.open(), backoff + jitter);
  }

  /** 電波が戻った・画面が前面に戻ったときは待たずにつなぎ直す */
  private reconnectNow = () => {
    if (this.stopped || this.status === "open" || this.status === "connecting") return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.open();
  };

  private handleVisibility = () => {
    if (document.visibilityState === "visible") this.reconnectNow();
  };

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
