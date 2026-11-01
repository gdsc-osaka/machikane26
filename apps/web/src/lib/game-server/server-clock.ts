import { PROTOCOL_VERSION, type Envelope, type Message } from "@machikane26/ts-contracts";
import { uuidV7 } from "./uuid-v7.ts";

/**
 * Server の時計に合わせた時刻（message-catalog 2.7 の TIME_SYNC）。
 *
 * 停止波の startedAt などは Server の時計で決まる。端末の OS の時計は数百 ms ずれていることがあるので、
 * NTP と同じ式で測った Server との差を足して判断する。測定が返るまでは OS の時計をそのまま使う。
 */

/** 1回の測定。offset は「Server の時刻 − 単調な時計」、delay は往復時間（Server 内の処理時間を除く） */
type Sample = { offset: number; delay: number; at: number };

/** 往復がこれより長い測定は使わない */
const MAX_DELAY_MS = 3_000;
/** delay が最小の測定を、この期間の中から選ぶ。端末の水晶のずれが積もらない長さにする */
const WINDOW_MS = 120_000;
/** 2つの測定の誤差の範囲がこれ以上離れたら、端末の時計が止まった（スリープ）か飛んだとみなす */
const JUMP_MARGIN_MS = 20;

const FIRST_BURST = 8;
const RESYNC_BURST = 3;
const SPACING_MS = 100;
const RESYNC_INTERVAL_MS = 30_000;

export class ServerClock {
  private samples: Sample[] = [];
  // node --test の型の除去でも読めるよう、constructor の引数で field を宣言しない
  private readonly monotonicNow: () => number;
  private readonly wallNow: () => number;

  constructor(monotonicNow = () => performance.now(), wallNow = () => Date.now()) {
    this.monotonicNow = monotonicNow;
    this.wallNow = wallNow;
  }

  /** 送受信の時刻を測る時計。OS の時計が直されても飛ばない */
  monotonic(): number {
    return this.monotonicNow();
  }

  /** Server の時計に合わせた今の時刻（epoch ms） */
  now(): number {
    const best = this.best();
    return best ? this.monotonicNow() + best.offset : this.wallNow();
  }

  /** OS の時計が Server より何 ms 進んでいるかと、その誤差。測定前は null */
  estimate(): { deviceAheadMs: number; errorMs: number } | null {
    const best = this.best();
    return best ? { deviceAheadMs: this.wallNow() - (this.monotonicNow() + best.offset), errorMs: best.delay / 2 } : null;
  }

  /** t0・t3 は monotonic() で測った送信・受信時刻、receivedAt・sentAt は Server の時刻。使えない測定なら false */
  addSample(t0: number, receivedAt: number, sentAt: number, t3: number): boolean {
    const delay = t3 - t0 - (sentAt - receivedAt);
    if (!(delay >= 0 && delay <= MAX_DELAY_MS)) return false;
    const sample = { offset: (receivedAt - t0 + (sentAt - t3)) / 2, delay, at: t3 };
    const best = this.best();
    if (best && Math.abs(sample.offset - best.offset) > (sample.delay + best.delay) / 2 + JUMP_MARGIN_MS) {
      this.samples = [];
    }
    this.samples = [...this.samples.filter((kept) => t3 - kept.at <= WINDOW_MS), sample];
    return true;
  }

  private best(): Sample | undefined {
    let best: Sample | undefined;
    for (const sample of this.samples) if (!best || sample.delay < best.delay) best = sample;
    return best;
  }
}

/** ページで1つ。接続を張り直しても相手は同じ Server なので、測定を引き継ぐ */
export const serverClock = new ServerClock();

/**
 * 1本の接続で TIME_SYNC を送り、返事を ServerClock へ渡す。
 * つながった直後に 100ms おきに8回、その後は 30 秒ごとに3回送る。接続が閉じたら stop() する。
 */
export class ClockSync {
  private readonly clock: ServerClock;
  private readonly send: (envelope: Envelope<"TIME_SYNC_REQUEST">) => void;
  /** 返事を待っている request の送信時刻（monotonic） */
  private readonly sentAt = new Map<string, number>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private interval: ReturnType<typeof setInterval> | null = null;
  private stopped = false;

  constructor(clock: ServerClock, send: (envelope: Envelope<"TIME_SYNC_REQUEST">) => void) {
    this.clock = clock;
    this.send = send;
  }

  start() {
    this.resync();
    this.interval = setInterval(() => this.measure(RESYNC_BURST), RESYNC_INTERVAL_MS);
  }

  /** 画面が前面に戻ったときなど、端末が止まっていたかもしれないときに測り直す */
  resync() {
    this.measure(FIRST_BURST);
  }

  /** TIME_SYNC の返事なら受け取って true を返す。t3 は受信した時点の monotonic() */
  handle(message: Message, t3: number): boolean {
    const t0 = message.requestId === undefined ? undefined : this.sentAt.get(message.requestId);
    if (t0 !== undefined) this.sentAt.delete(message.requestId!);
    if (message.type === "TIME_SYNC_RESULT") {
      if (t0 !== undefined) {
        this.clock.addSample(t0, Date.parse(message.payload.receivedAt), Date.parse(message.payload.sentAt), t3);
      }
      return true;
    }
    if (message.type === "ERROR" && t0 !== undefined) {
      // TIME_SYNC を知らない古い Server。この接続では測らず、それまでの測定か OS の時計を使う
      this.stop();
      return true;
    }
    return false;
  }

  stop() {
    this.stopped = true;
    if (this.interval) clearInterval(this.interval);
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.sentAt.clear();
  }

  private measure(count: number) {
    for (let index = 0; index < count; index += 1) {
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        this.sendOne();
      }, index * SPACING_MS);
      this.timers.add(timer);
    }
  }

  private sendOne() {
    if (this.stopped) return;
    const now = this.clock.monotonic();
    // 返事の来ない request を溜めない。往復の上限を過ぎたものは使わないので忘れる
    for (const [requestId, sentAt] of this.sentAt) if (now - sentAt > MAX_DELAY_MS) this.sentAt.delete(requestId);
    const requestId = uuidV7();
    this.sentAt.set(requestId, now);
    this.send({
      protocolVersion: PROTOCOL_VERSION,
      type: "TIME_SYNC_REQUEST",
      requestId,
      sessionId: null,
      teamId: null,
      timestamp: new Date().toISOString(),
      payload: {},
    });
  }
}
