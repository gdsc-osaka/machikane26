"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { retryHint } from "@/features/staff/labels";
import { useAction } from "@/features/staff/hooks/useAction";
import {
  TIME_LIMIT_ADJUSTMENTS,
  formatTimeLimit,
  timeLimitAdjustable,
  timeLimitAdjustmentLabel,
  timeLimitRemainingSec,
} from "@/features/staff/time-limit";

/** 表示の更新間隔。秒の切り替わりを取りこぼさない程度に細かく */
const TICK_MS = 250;

/**
 * 制限時間（未知信号の警告から18分）の残りと、延長・短縮のボタン。
 *
 * 締切は Server が1つだけ持ち、参加者のスマホ・NOVAの画面がすべて同じ値を読む。
 * ここで動かせば全部が同時に動く。一時停止は無い。0 になっても最終送信へは自動で進まず、
 * スタッフの「停止波ボタン表示」を待つ。
 * 干渉中（未知信号〜停止波ボタン表示の前）だけ出す。
 *
 * 残り時間はこの端末の時計で数える。数秒のずれはあり得るが、締切そのものは Server が決める。
 */
export function TimeLimitPanel({
  phase,
  endsAt,
  disabled,
}: {
  phase: string;
  endsAt: string | null;
  disabled: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  const { run, busy, error, retryable } = useAction();

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, []);

  if (phase !== "INTERFERENCE" || endsAt === null) return null;

  const remaining = timeLimitRemainingSec(endsAt, now);
  const adjustable = timeLimitAdjustable(phase, endsAt, now);
  const urgent = remaining !== null && remaining <= 60;
  const hint = error ? retryHint(retryable) : null;

  return (
    <section
      aria-label="制限時間"
      className="mx-5 mt-4 rounded-xl border border-base-line bg-base-panel px-4 py-3"
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-signal-dim">
          制限時間
        </p>
        <p
          role="timer"
          aria-live="off"
          className={`font-mono text-2xl font-bold tabular-nums ${urgent ? "text-signal-red" : "text-white"}`}
        >
          {remaining === null ? "--:--" : formatTimeLimit(remaining)}
        </p>
      </div>
      <div className="mt-2 grid grid-cols-4 gap-2">
        {TIME_LIMIT_ADJUSTMENTS.map((deltaSec) => (
          <button
            key={deltaSec}
            type="button"
            disabled={disabled || busy || !adjustable}
            onClick={() => run(() => api.adjustInterferenceDeadline(deltaSec))}
            className={`min-h-11 rounded-lg border px-2 py-2 font-mono text-sm font-semibold transition disabled:opacity-40 ${
              deltaSec > 0
                ? "border-signal-cyan/50 bg-signal-cyan/10 text-signal-cyan hover:bg-signal-cyan/20"
                : "border-base-line bg-base-panel2 text-white/80 hover:border-signal-amber/50"
            }`}
          >
            {timeLimitAdjustmentLabel(deltaSec)}
          </button>
        ))}
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-signal-dim">
        参加者のスマホとNOVAの表示が同時に動きます。0 になっても自動では進みません。停止波ボタン表示を押してください。
      </p>
      {error && (
        <p role="alert" className="mt-2 text-xs text-signal-red">
          {error}
          {hint ? `（${hint}）` : ""}
        </p>
      )}
    </section>
  );
}
