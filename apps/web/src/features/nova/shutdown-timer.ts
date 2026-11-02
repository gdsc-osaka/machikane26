// NOVA の「18分 自動遮断」タイマー。
//
// 残り時間は Server の締切（Staff STATE_SYNC の interferenceEndsAt）と Server 時刻から出す。
// 参加者のスマホの残り時間、Server の時間切れ（最終送信への自動遷移）と同じ値を読むので、
// スタッフが延長・短縮すれば NOVA の表示も同時に動く。NOVA の中だけで数えたり、NOVA の中で
// 足し引きしたりはしない。
//
// NOVA が自分で決めるのは「映すかどうか」と「止めて見せるか」だけ。
//  - 映す: Q03_WARNING の「18分後…」の台詞で自動で出す。管理画面から表示・非表示を切り替えられる。
//  - 止める: Q05 の送信案内（Q05_SEND_GUIDE・Q05_COUNTDOWN）の「送信！」で、その時点の残り時間のまま止めて見せる。
//  - Q01・Q02 を流し直したら（新しい回）初期状態に戻す。
//
// Server の締切がまだ届いていない（未接続・リハーサル）ときだけ、映した時点から18分を数える。
//
// 締切は上映画面が自分の Staff 接続で受け取ったものを先に使う（novaTimerDeadline）。NOVA操作画面から
// 届く snapshot だけに頼ると、操作画面を閉じたり同じタブで「進行」へ移ったりした間の延長・短縮が
// 上映画面に届かない。

import type { NovaShutdownTimerState, NovaSnapshot } from "./model.ts";

export const NOVA_SHUTDOWN_TIMER_SEC = 18 * 60;

/** 上映画面が自分の Staff 接続で受け取った締切 */
export type NovaDirectDeadline = {
  sessionId: string;
  interferenceEndsAt: string | null;
};

/**
 * タイマーが読む締切を選ぶ。
 * 上映画面自身の Staff 接続がつながっていて、上映中の session の値を持っていればそれを使う。
 * そうでなければ NOVA操作画面から届いた snapshot の値を使う。
 */
export function novaTimerDeadline(
  direct: NovaDirectDeadline | null,
  directConnected: boolean,
  selectedSessionId: string | null,
  snapshot: Pick<NovaSnapshot, "interferenceEndsAt"> | null | undefined,
): Pick<NovaSnapshot, "interferenceEndsAt"> | null {
  if (directConnected && direct !== null && selectedSessionId !== null && direct.sessionId === selectedSessionId) {
    return { interferenceEndsAt: direct.interferenceEndsAt };
  }
  return snapshot ?? null;
}

export type NovaShutdownTimerLocal = {
  /** 画面に映しているか */
  active: boolean;
  autoTriggeredInQ03: boolean;
  autoStoppedInQ05: boolean;
  /** Q05 の「送信！」で止めた残り秒数。止めていなければ null */
  frozenRemainingSec: number | null;
  /** Server の締切が分からないときだけ使う、映した時点からの締切（Server 時刻 ms） */
  localEndsAtMs: number | null;
};

export function initialNovaShutdownTimer(): NovaShutdownTimerLocal {
  return {
    active: false,
    autoTriggeredInQ03: false,
    autoStoppedInQ05: false,
    frozenRemainingSec: null,
    localEndsAtMs: null,
  };
}

/** Server の締切（ms）。届いていない・壊れているときは null */
export function novaServerDeadlineMs(snapshot: Pick<NovaSnapshot, "interferenceEndsAt"> | null | undefined): number | null {
  const endsAt = snapshot?.interferenceEndsAt;
  if (!endsAt) return null;
  const ms = Date.parse(endsAt);
  return Number.isFinite(ms) ? ms : null;
}

/** 映し始める。Server の締切が無いときに備えて、ここから18分の仮の締切を置く */
export function showNovaShutdownTimer(timer: NovaShutdownTimerLocal, serverNowMs: number): NovaShutdownTimerLocal {
  return {
    ...timer,
    active: true,
    localEndsAtMs: timer.localEndsAtMs ?? serverNowMs + NOVA_SHUTDOWN_TIMER_SEC * 1000,
  };
}

/** 残り秒数。止めていればその値、Server の締切があればそれ、無ければ仮の締切から */
export function novaShutdownRemainingSec(
  timer: NovaShutdownTimerLocal,
  snapshot: Pick<NovaSnapshot, "interferenceEndsAt"> | null | undefined,
  serverNowMs: number,
): number {
  if (timer.frozenRemainingSec !== null) return timer.frozenRemainingSec;
  const deadline = novaServerDeadlineMs(snapshot) ?? timer.localEndsAtMs;
  if (deadline === null) return NOVA_SHUTDOWN_TIMER_SEC;
  return Math.max((deadline - serverNowMs) / 1000, 0);
}

/** 「送信！」の時点の残り時間で止める。2回目以降は最初の値のまま */
export function freezeNovaShutdownTimer(
  timer: NovaShutdownTimerLocal,
  snapshot: Pick<NovaSnapshot, "interferenceEndsAt"> | null | undefined,
  serverNowMs: number,
): NovaShutdownTimerLocal {
  if (timer.frozenRemainingSec !== null) return timer;
  return { ...timer, frozenRemainingSec: novaShutdownRemainingSec(timer, snapshot, serverNowMs) };
}

/**
 * 残り時間のお知らせ（TIME_LEFT_*）の判定に渡す残り秒数。表示（MM:SS）と同じく切り上げた整数。
 * 締切が分からないとき・「送信！」で止めたあとは null（お知らせしない）。映していなくても数える。
 */
export function novaRemainingSecForTimeLeft(
  timer: NovaShutdownTimerLocal,
  snapshot: Pick<NovaSnapshot, "interferenceEndsAt"> | null | undefined,
  serverNowMs: number,
): number | null {
  if (timer.frozenRemainingSec !== null) return null;
  if (novaServerDeadlineMs(snapshot) === null && timer.localEndsAtMs === null) return null;
  return Math.max(0, Math.ceil(novaShutdownRemainingSec(timer, snapshot, serverNowMs)));
}

/** MM:SS。端数は切り上げる（残り 0.4 秒は 00:01） */
export function formatNovaShutdownTimer(sec: number): string {
  const clamped = Math.max(0, Math.ceil(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** 上映画面・管理画面・HUD（window.liveTimerState）へ渡す形 */
export function toNovaShutdownTimerState(
  timer: NovaShutdownTimerLocal,
  snapshot: Pick<NovaSnapshot, "interferenceEndsAt"> | null | undefined,
  serverNowMs: number,
): NovaShutdownTimerState {
  const remainingSec = novaShutdownRemainingSec(timer, snapshot, serverNowMs);
  const serverSynced = novaServerDeadlineMs(snapshot) !== null;
  return {
    active: timer.active,
    running: timer.active && timer.frozenRemainingSec === null && remainingSec > 0
      && (serverSynced || timer.localEndsAtMs !== null),
    remainingSec,
    formatted: formatNovaShutdownTimer(remainingSec),
    serverSynced,
  };
}
