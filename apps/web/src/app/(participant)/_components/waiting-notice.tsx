"use client";

import { useEffect, useState } from "react";
import { Spinner } from "./indicators";

/** 待機表示の既定の説明。参加者が操作しなくてよいことを、どの画面でも同じ言葉で伝える */
export const autoAdvanceText = "画面は自動で切り替わります。このままお待ちください。";

/**
 * 色味は半透明の重ねで付けるが、下地は不透明（bg-surface）にする。
 * 地の背景（星）の上にそのまま置いても、星が透けて文字に重ならないように。
 */
const tones = {
  accent: {
    box: "border-accent/40 bg-surface bg-gradient-to-r from-accent/8 to-accent/8",
    icon: "text-accent",
    sweep: "via-accent/70",
  },
  success: {
    box: "border-success/45 bg-surface bg-gradient-to-r from-success/10 to-success/10",
    icon: "text-success",
    sweep: "via-success/70",
  },
} as const;

/**
 * 参加者が何もしなくてよい「待ち」の表示。
 *
 * 回るインジケーター・下辺を流れる光・経過時間の3つで、画面が止まっていないことを示す。
 * 待っている相手（研究室・スタッフ）と、次に何が起きるかを書く。
 * 操作すれば進む状態（入力の不足など）には使わない。
 */
export function WaitingNotice({
  title,
  detail = autoAdvanceText,
  tone = "accent",
  className = "",
}: {
  /** 何を待っているか（例: 「研究室の合図を待っています」） */
  title: string;
  detail?: string;
  /** success: 正解・完了のあと、次の画面へ切り替わるのを待つとき */
  tone?: keyof typeof tones;
  className?: string;
}) {
  const elapsed = useElapsedSeconds();
  const style = tones[tone];

  return (
    <div
      role="status"
      className={`relative w-full overflow-hidden rounded-chip border px-3.5 py-3 ${style.box} ${className}`}
    >
      <div className="flex items-center gap-3">
        <Spinner className={`h-7 w-7 shrink-0 ${style.icon}`} />
        <div className="min-w-0 flex-1">
          <p className="text-pretty text-body font-bold tracking-[0.03em] text-white">{title}</p>
          {detail ? (
            <p className="mt-0.5 text-pretty text-caption font-medium text-text-muted">{detail}</p>
          ) : null}
        </div>
        <span
          className="shrink-0 self-start text-label font-medium tabular-nums text-text-faint"
          aria-hidden
        >
          {formatElapsed(elapsed)}
        </span>
      </div>
      <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden">
        <span
          className={`absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent ${style.sweep} to-transparent animate-sweep`}
        />
      </span>
    </div>
  );
}

/** 表示し始めてからの経過秒数。画面が固まっていないことを数字でも見せる */
function useElapsedSeconds() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const startedAt = Date.now();
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  return seconds;
}

function formatElapsed(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
