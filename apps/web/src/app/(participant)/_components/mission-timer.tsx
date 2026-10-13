"use client";

import { useEffect, useState } from "react";
import { ClockIcon } from "./icons";

/** 1枠の持ち時間（秒）。企画書の「1枠：約25分」に合わせている。 */
export const MISSION_TOTAL_SECONDS = 25 * 60;

const DEADLINE_KEY = "machikane26:mission-deadline";

function format(totalSeconds: number) {
  const safe = Math.max(Math.floor(totalSeconds), 0);
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * 残り時間カード。
 *
 * 締切時刻を sessionStorage に持たせているので、画面を移動しても
 * カウントが継続する。本番でサーバーから締切を受け取る形にするときは、
 * この初期化部分だけ差し替えればよい。
 */
export function MissionTimer({
  label = "残り時間",
  total = MISSION_TOTAL_SECONDS,
  running = true,
}: {
  label?: string;
  total?: number;
  running?: boolean;
}) {
  // SSRと初回クライアント描画を一致させるため、満タンから始める
  const [seconds, setSeconds] = useState(total);

  useEffect(() => {
    if (!running) return;

    let deadline = Number(sessionStorage.getItem(DEADLINE_KEY));
    if (!deadline || Number.isNaN(deadline) || deadline < Date.now()) {
      deadline = Date.now() + total * 1000;
      sessionStorage.setItem(DEADLINE_KEY, String(deadline));
    }

    const update = () => {
      setSeconds(Math.max((deadline - Date.now()) / 1000, 0));
    };

    update();
    const id = setInterval(update, 250);
    return () => clearInterval(id);
  }, [running, total]);

  const ratio = total > 0 ? Math.min(Math.max(seconds / total, 0), 1) : 0;
  const urgent = seconds <= 60;

  return (
    <div className="flex items-center gap-4 rounded-card border border-line-raised bg-surface-raised/92 px-4 py-2.5 shadow-raised">
      <ClockIcon
        className={`h-6 w-6 shrink-0 ${urgent ? "text-danger-soft" : "text-accent"}`}
      />
      <div className="shrink-0">
        <p className="text-label font-bold tracking-[0.04em] text-text-muted">
          {label}
        </p>
        <p
          role="timer"
          aria-live="off"
          className={`text-header font-bold tabular-nums transition-colors ${
            urgent ? "text-danger-soft" : "text-white"
          }`}
        >
          {format(seconds)}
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
