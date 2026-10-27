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

/**
 * - unreachable: 何度つなぎ直しても開けない、または Server に認証で切られた。
 *   ブラウザからは「Server が落ちている」と「Cookie が無い・失効した（401/403）」を区別できないので、
 *   画面ではどちらでも分かる案内を出す。再接続は続ける。
 */
export type ConnectionStatus = "idle" | "connecting" | "open" | "reconnecting" | "unreachable" | "closed";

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
  /** 関数なら接続のたびに呼ぶ（ページの URL から決める相対指定を、ブラウザで開いてから解決するため） */
  url: string | (() => string);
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
/** 一度も開けないまま、この回数続けて切れたら unreachable にする */
const UNREACHABLE_AFTER = 3;
/** Server が認証・HELLO 期限で切るときの close code（apps/game-server の safeClose） */
const POLICY_VIOLATION = 1008;
/**
 * 同じ Cookie の新しい接続に置き換えられたときの close code（protocol-design 3.2）。
 * 自動で再接続すると今度は新しい接続を閉じてしまい、互いに閉じ合うので、
 * この画面が前面に戻ったとき（参加者がこちらを使い始めたとき）だけ接続し直す。
 */
export const REPLACED_BY_NEWER_CONNECTION = 4000;

export class GameServerConnection {
  private socket: WebSocket | null = null;
  private status: ConnectionStatus = "idle";
  private attempt = 0;
  /** 別のタブ・画面の接続に置き換えられて、自動の再接続を止めている */
  private replaced = false;
  /** 一度も開けずに切れた回数。開けたら 0 に戻す */
  private failedBeforeOpen = 0;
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
      this.replaced = false;
      this.attempt = 0;
      this.failedBeforeOpen = 0;
      this.setStatus("open");
      // 返事を受け取る前に切れた request を、同じ requestId で送り直す
      for (const pending of this.pending.values()) this.sendRaw(pending.envelope);
    });
    socket.addEventListener("message", (event) => {
      if (this.socket !== socket) return;
      this.receive(event.data);
    });
    socket.addEventListener("close", (event) => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (event.code === REPLACED_BY_NEWER_CONNECTION) {
        this.replaced = true;
        this.setStatus("closed");
        return;
      }
      if (!opened) this.failedBeforeOpen += 1;
      // 認証切れで切られたら、何度つなぎ直しても同じなので待たずに案内を出す
      if (event.code === POLICY_VIOLATION) this.failedBeforeOpen = UNREACHABLE_AFTER;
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
    this.setStatus(this.failedBeforeOpen >= UNREACHABLE_AFTER ? "unreachable" : "reconnecting");
    const backoff = Math.min(RECONNECT_BASE_MS * 2 ** (this.attempt - 1), RECONNECT_MAX_MS);
    // 全端末が同時に再接続しないよう少しずらす
    const jitter = Math.random() * 0.3 * backoff;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.open(), backoff + jitter);
  }

  /** 電波が戻った・画面が前面に戻ったときは待たずにつなぎ直す */
  private reconnectNow = () => {
    if (this.stopped || this.status === "open" || this.status === "connecting") return;
    if (this.socket) return; // つなぎ直しの途中
    // 置き換えられた画面は、前面に戻るまで接続し直さない（電波の復帰だけでは取り返さない）
    if (this.replaced && document.visibilityState !== "visible") return;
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
