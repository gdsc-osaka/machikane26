"use client";

import { useEffect, useState } from "react";
import { serverNow, useParticipantState } from "@/features/participant";
import { ClockIcon } from "./icons";

/**
 * 制限時間（秒）。未知信号の警告（Mission2 の EXTERNAL SIGNAL DETECTED）から18分。
 * 締切は Server が干渉開始時に確定し、STATE_SYNC の interferenceEndsAt で届く。
 * スタッフが延長・短縮すると interferenceEndsAt だけが動き、数え始め（interferenceStartedAt）は
 * 動かない。それより前（Mission1）は残り時間を出さない。
 */
export const MISSION_TOTAL_SECONDS = 18 * 60;

const DEADLINE_KEY = "machikane26:mission-deadline";
/** 制限時間の数え始め（epoch ms）。延長・短縮されても動かない */
const START_KEY = "machikane26:mission-start";
/** 停止波の送信時点で止めた残り時間（秒） */
const STOPPED_KEY = "machikane26:mission-stopped-remaining";

function storedTime(key: string): number | null {
  const value = Number(sessionStorage.getItem(key));
  return !value || Number.isNaN(value) ? null : value;
}

function remainingFromDeadline() {
  const deadline = storedTime(DEADLINE_KEY);
  if (deadline === null) return null;
  return Math.max((deadline - serverNow()) / 1000, 0);
}

/**
 * 数え始めから締切までの長さ（秒）。延長・短縮のあとは 18 分ではなくなる。
 * 数え始めが分からない（旧Server）ときは `fallback` のまま。
 */
function totalFromStorage(fallback: number) {
  const deadline = storedTime(DEADLINE_KEY);
  const start = storedTime(START_KEY);
  if (deadline === null || start === null || deadline <= start) return fallback;
  return (deadline - start) / 1000;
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
 * 延長・短縮されていても、数え始めから実際にかかった時間になる（締切 − 数え始め − 残り）。
 */
export function missionElapsedSeconds(total = MISSION_TOTAL_SECONDS): number | null {
  try {
    const stopped = sessionStorage.getItem(STOPPED_KEY);
    const remaining =
      stopped !== null && !Number.isNaN(Number(stopped)) ? Number(stopped) : remainingFromDeadline();
    return remaining === null ? null : Math.max(totalFromStorage(total) - remaining, 0);
  } catch {
    return null;
  }
}

/** 参加登録のやり直しなどで、締切と止めた残り時間を消して、次の警告から数え直す */
export function resetMissionTimer() {
  try {
    sessionStorage.removeItem(DEADLINE_KEY);
    sessionStorage.removeItem(START_KEY);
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
 * スタッフが延長・短縮すると Server が STATE_SYNC を送り直すので、新しい締切でそのまま数え直す。
 * バーの長さは数え始め（interferenceStartedAt）から締切までを満タンとする。
 * 0 秒になっても画面は進めない。停止波送信画面へは、スタッフの「停止波ボタン表示」で Server が送る
 * FINAL_TRANSMISSION_STARTED で移る（締切では自動で進まない）。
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
  // 延長・短縮のあとはバーの満タンが 18 分ではなくなる。SSRと揃えるため初期値は total
  const [fullSeconds, setFullSeconds] = useState(total);
  const snapshot = useParticipantState().snapshot;
  const serverEndsAt = snapshot?.interferenceEndsAt ?? null;
  const serverStartedAt = snapshot?.interferenceStartedAt ?? null;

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
      setFullSeconds(totalFromStorage(total));
      return;
    }

    let deadline = serverEndsAt ? Date.parse(serverEndsAt) : Number(sessionStorage.getItem(DEADLINE_KEY));
    if (!deadline || Number.isNaN(deadline)) deadline = serverNow() + total * 1000;
    const deadlineChanged = String(deadline) !== sessionStorage.getItem(DEADLINE_KEY);
    if (deadlineChanged) {
      // 新しい締切（新しい回、Server から届いた締切、またはスタッフの延長・短縮）。
      // 止めた値が残るのは送信後だけで、延長・短縮は送信前にしか起きないので捨ててよい
      sessionStorage.setItem(DEADLINE_KEY, String(deadline));
      sessionStorage.removeItem(STOPPED_KEY);
    }
    // 数え始め。Server が送らない（旧Server）ときは締切から 18 分戻した時刻とみなす
    const started = serverStartedAt ? Date.parse(serverStartedAt) : NaN;
    if (Number.isFinite(started) && started < deadline) {
      sessionStorage.setItem(START_KEY, String(started));
    } else if (deadlineChanged || storedTime(START_KEY) === null) {
      sessionStorage.setItem(START_KEY, String(deadline - total * 1000));
    }
    setFullSeconds(totalFromStorage(total));

    const update = () => {
      setSeconds(Math.max((deadline - serverNow()) / 1000, 0));
    };

    update();
    const id = setInterval(update, 250);
    return () => clearInterval(id);
  }, [stopped, total, serverEndsAt, serverStartedAt]);

  const ratio = fullSeconds > 0 ? Math.min(Math.max(seconds / fullSeconds, 0), 1) : 0;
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
        aria-valuemax={Math.round(fullSeconds)}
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
