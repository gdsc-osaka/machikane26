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

import type { NovaShutdownTimerState, NovaSnapshot } from "./model.ts";

export const NOVA_SHUTDOWN_TIMER_SEC = 18 * 60;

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
