"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRightIcon } from "@/app/(participant)/_components/icons";
import { stopMissionTimer } from "@/app/(participant)/_components/mission-timer";

/** スワイプ完了とみなす縦の移動量 */
const TRAVEL = 150;

/** 引き上げた割合に応じて、赤（未送信）から橙・黄を経て緑（送信）へ色を移す。
 * oklch で混ぜると色相が回るので、中間がくすまない。 */
function signalColor(progress: number, alpha = 100) {
  const mixed = `color-mix(in oklch, var(--color-success) ${Math.round(progress * 100)}%, var(--color-danger))`;
  return alpha >= 100 ? mixed : `color-mix(in oklch, ${mixed} ${alpha}%, transparent)`;
}

/**
 * 下から上へスワイプすると停止波を送信する操作。
 * 途中で離すと戻り、最後まで引き上げると完了して次の画面へ進む。
 * 引き上げるほど赤から緑へ変わり、送信に近づいていることを色で伝える。
 */
export function SwipeSend({
  label,
  hint,
  doneLabel,
  nextHref,
}: {
  label: string;
  hint: string;
  doneLabel: string;
  nextHref: string;
}) {
  const router = useRouter();
  const [progress, setProgress] = useState(0);
  const [sent, setSent] = useState(false);
  // 引き上げている間は指にそのまま追従させ、離したとき・送信したときだけアニメーションさせる
  const [dragging, setDragging] = useState(false);
  const startY = useRef<number | null>(null);

  const finish = useCallback(() => {
    stopMissionTimer();
    setDragging(false);
    setSent(true);
    setProgress(1);
  }, []);

  useEffect(() => {
    if (!sent) return;
    const id = setTimeout(() => router.push(nextHref), 900);
    return () => clearTimeout(id);
  }, [sent, nextHref, router]);

  const move = (clientY: number) => {
    if (startY.current === null || sent) return;
    const moved = Math.max(startY.current - clientY, 0);
    const next = Math.min(moved / TRAVEL, 1);
    setProgress(next);
    if (next >= 1) {
      startY.current = null;
      finish();
    }
  };

  const release = () => {
    startY.current = null;
    setDragging(false);
    if (!sent) setProgress(0);
  };

  const motion = dragging ? "duration-0" : "duration-300 ease-out";

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        role="button"
        tabIndex={sent ? -1 : 0}
        aria-label={`${label}（下から上へスワイプ）`}
        onPointerDown={(event) => {
          if (sent) return;
          startY.current = event.clientY;
          setDragging(true);
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            // ポインタキャプチャ非対応でも操作自体は動かす
          }
        }}
        onPointerMove={(event) => move(event.clientY)}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onKeyDown={(event) => {
          // キーボードでは上キー／Enterで送信できるようにする
          if (sent) return;
          if (event.key === "ArrowUp" || event.key === "Enter") {
            event.preventDefault();
            finish();
          }
        }}
        className="relative flex h-[168px] w-[180px] select-none flex-col items-center justify-start overflow-hidden rounded-[2rem] border-2 pt-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4"
        style={{
          touchAction: "none",
          borderColor: signalColor(progress),
          outlineColor: signalColor(progress),
          backgroundImage: `linear-gradient(to bottom, ${signalColor(progress, 16)}, ${signalColor(progress, 6)}), linear-gradient(to bottom, #1d1018, #120b10)`,
        }}
      >
        <span
          aria-hidden
          className={`absolute inset-x-0 bottom-0 transition-[height] ${motion}`}
          style={{
            height: `${progress * 100}%`,
            backgroundImage: `linear-gradient(to top, ${signalColor(progress)}, ${signalColor(progress, 55)})`,
          }}
        />

        <span className="relative px-3 text-center">
          <span className="block whitespace-nowrap text-header font-extrabold text-white">
            {sent ? doneLabel : label}
          </span>
          <span className="mt-0.5 block whitespace-nowrap text-caption font-bold text-white/85">
            {sent ? "送信完了" : hint}
          </span>
        </span>

        <span
          aria-hidden
          className={`absolute left-1/2 -translate-x-1/2 transition-[bottom,opacity] ${motion}`}
          style={{
            bottom: `${14 + progress * 72}px`,
            // 引き上げるほど矢印を薄くして、送信に近づいていることを示す
            opacity: sent ? 0 : Math.max(1 - progress, 0.08),
          }}
        >
          <span
            className="flex h-9 w-9 rotate-[-90deg] items-center justify-center rounded-full border-2 border-white/70 bg-black/30 text-white"
          >
            <ArrowRightIcon className="h-3 w-4" />
          </span>
        </span>
      </div>

      <div
        className="h-1.5 w-[180px] overflow-hidden rounded-full bg-surface-chip-alt"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        aria-label={label}
      >
        <div
          className={`h-full rounded-full transition-[width] ${motion}`}
          style={{
            width: `${progress * 100}%`,
            backgroundColor: signalColor(progress),
          }}
        />
      </div>
    </div>
  );
}
