"use client";

import { useEffect, useState } from "react";
import { serverNow, useParticipantState } from "@/features/participant";
import { ClockIcon } from "./icons";

/**
 * 制限時間（秒）。未知信号の警告（Mission2 の EXTERNAL SIGNAL DETECTED）から18分。
 * 締切は Server が干渉開始時に確定し、STATE_SYNC の interferenceEndsAt で届く。
 * それより前（Mission1）は残り時間を出さない。
 */
export const MISSION_TOTAL_SECONDS = 18 * 60;

const DEADLINE_KEY = "machikane26:mission-deadline";
/** 停止波の送信時点で止めた残り時間（秒） */
const STOPPED_KEY = "machikane26:mission-stopped-remaining";

function remainingFromDeadline() {
  const deadline = Number(sessionStorage.getItem(DEADLINE_KEY));
  if (!deadline || Number.isNaN(deadline)) return null;
  return Math.max((deadline - serverNow()) / 1000, 0);
}

/** 停止波を送信したときに呼ぶ。以降 `stopped` のタイマーはこの時点の残り時間で止まる。 */
export function stopMissionTimer() {
  try {
    const remaining = remainingFromDeadline();
    if (remaining !== null) {
      sessionStorage.setItem(STOPPED_KEY, String(remaining));
    }
  } catch {
    // 書けない環境では止めた値を残せないだけで、送信自体は続ける
  }
}

/**
 * 未知信号の警告から、停止波を送信するまでにかかった時間（秒）。クリアタイムに使う。
 * 送信前なら今までの経過時間。残り時間の記録がなければ null。
 */
export function missionElapsedSeconds(total = MISSION_TOTAL_SECONDS): number | null {
  try {
    const stopped = sessionStorage.getItem(STOPPED_KEY);
    const remaining =
      stopped !== null && !Number.isNaN(Number(stopped)) ? Number(stopped) : remainingFromDeadline();
    return remaining === null ? null : Math.max(total - remaining, 0);
  } catch {
    return null;
  }
}

/** 参加登録のやり直しなどで、締切と止めた残り時間を消して、次の警告から数え直す */
export function resetMissionTimer() {
  try {
    sessionStorage.removeItem(DEADLINE_KEY);
    sessionStorage.removeItem(STOPPED_KEY);
  } catch {
    // 書けない環境では何もしない
  }
}

export function formatMinutes(totalSeconds: number) {
  const safe = Math.max(Math.floor(totalSeconds), 0);
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * 残り時間カード。
 *
 * 未知信号の警告以降の画面にだけ置く。締切は Server の interferenceEndsAt を使うので、遅れて参加しても
 * 再読み込みしても、どの端末でも同じ残り時間になる。締切がまだ届いていないとき（受信直後の一瞬など）だけ、
 * この端末で最初に表示した時点から数える。時間切れのあとも 00:00 のまま数え直さない。
 * 0 秒になっても画面は進めない。停止波送信画面へは Server が締切で送る FINAL_TRANSMISSION_STARTED で移る。
 * 締切は sessionStorage にも写し、停止波を送るまでにかかった時間（クリアタイム）の計算に使う。
 * `stopped` のときは停止波を送信した時点の残り時間を表示したまま動かさない。
 */
export function MissionTimer({
  label = "残り時間",
  total = MISSION_TOTAL_SECONDS,
  stopped = false,
}: {
  label?: string;
  total?: number;
  stopped?: boolean;
}) {
  // SSRと初回クライアント描画を一致させるため、満タンから始める
  const [seconds, setSeconds] = useState(total);
  const serverEndsAt = useParticipantState().snapshot?.interferenceEndsAt ?? null;

  useEffect(() => {
    if (stopped) {
      let frozen = Number(sessionStorage.getItem(STOPPED_KEY));
      if (sessionStorage.getItem(STOPPED_KEY) === null || Number.isNaN(frozen)) {
        frozen = remainingFromDeadline() ?? total;
        sessionStorage.setItem(STOPPED_KEY, String(frozen));
      }
      // 外部ストレージの値を描画に反映するための同期
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSeconds(frozen);
      return;
    }

    let deadline = serverEndsAt ? Date.parse(serverEndsAt) : Number(sessionStorage.getItem(DEADLINE_KEY));
    if (!deadline || Number.isNaN(deadline)) deadline = serverNow() + total * 1000;
    if (String(deadline) !== sessionStorage.getItem(DEADLINE_KEY)) {
      // 新しい締切（新しい回、または Server から届いた締切）。前回止めた値は捨てる
      sessionStorage.setItem(DEADLINE_KEY, String(deadline));
      sessionStorage.removeItem(STOPPED_KEY);
    }

    const update = () => {
      setSeconds(Math.max((deadline - serverNow()) / 1000, 0));
    };

    update();
    const id = setInterval(update, 250);
    return () => clearInterval(id);
  }, [stopped, total, serverEndsAt]);

  const ratio = total > 0 ? Math.min(Math.max(seconds / total, 0), 1) : 0;
  const urgent = !stopped && seconds <= 60;

  return (
    <div className="flex items-center gap-4 rounded-card border border-line-raised bg-surface-raised/92 px-4 py-2.5 shadow-raised">
      <ClockIcon
        className={`h-6 w-6 shrink-0 ${urgent ? "text-danger-soft" : "text-accent"}`}
      />
      <div className="shrink-0">
        <p className="text-label font-bold tracking-[0.04em] text-text-muted">
          {label}
          {stopped ? <span className="ml-1.5 text-success">停止中</span> : null}
        </p>
        <p
          role="timer"
          aria-live="off"
          className={`text-header font-bold tabular-nums transition-colors ${
            urgent ? "text-danger-soft" : "text-white"
          }`}
        >
          {formatMinutes(seconds)}
        </p>
      </div>
      <div
        className="h-2 flex-1 overflow-hidden rounded-full bg-surface-chip-alt"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={Math.floor(seconds)}
        aria-label={label}
      >
        <div
          className={`h-full rounded-full ${
            urgent
              ? "bg-gradient-to-r from-danger to-danger-soft"
              : "bg-gradient-to-r from-accent to-accent-purple"
          }`}
          style={{ width: `${ratio * 100}%` }}
        />
      </div>
    </div>
  );
}
