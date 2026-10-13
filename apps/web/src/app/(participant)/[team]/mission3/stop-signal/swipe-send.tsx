"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRightIcon } from "@/app/(participant)/_components/icons";

/** スワイプ完了とみなす縦の移動量 */
const TRAVEL = 150;

/**
 * 下から上へスワイプすると停止波を送信する操作。
 * 途中で離すと戻り、最後まで引き上げると完了して次の画面へ進む。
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
  const startY = useRef<number | null>(null);

  const finish = useCallback(() => {
    setSent(true);
    setProgress(1);
    const id = setTimeout(() => router.push(nextHref), 900);
    return () => clearTimeout(id);
  }, [nextHref, router]);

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
    if (!sent) setProgress(0);
  };

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        role="button"
        tabIndex={sent ? -1 : 0}
        aria-label={`${label}（下から上へスワイプ）`}
        onPointerDown={(event) => {
          if (sent) return;
          startY.current = event.clientY;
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
        className={`relative flex h-[168px] w-[180px] select-none flex-col items-center justify-start overflow-hidden rounded-[2rem] border-2 pt-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-danger ${
          sent
            ? "border-success bg-success/15"
            : "border-danger-soft bg-gradient-to-b from-[#2a0f1c] to-[#180a12]"
        }`}
        style={{ touchAction: "none" }}
      >
        <span
          aria-hidden
          className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-danger to-danger-soft/70 transition-[height] duration-150"
          style={{ height: `${progress * 100}%` }}
        />

        <span className="relative px-3 text-center">
          <span className="block whitespace-nowrap text-header font-extrabold text-white">
            {sent ? doneLabel : label}
          </span>
          <span className="mt-0.5 block whitespace-nowrap text-caption font-bold text-[#ffe0e6]">
            {sent ? "送信完了" : hint}
          </span>
        </span>

        <span
          aria-hidden
          className="absolute left-1/2 -translate-x-1/2 transition-all duration-150"
          style={{
            bottom: `${14 + progress * 72}px`,
            // 引き上げるほど矢印を薄くして、送信に近づいていることを示す
            opacity: sent ? 0 : Math.max(1 - progress, 0.08),
          }}
        >
          <span
            className={`flex h-9 w-9 rotate-[-90deg] items-center justify-center rounded-full border-2 bg-black/30 text-white ${
              sent ? "border-success" : "border-white/70"
            }`}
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
          className={`h-full rounded-full transition-[width] duration-150 ${
            sent ? "bg-success" : "bg-gradient-to-r from-danger to-danger-soft"
          }`}
          style={{ width: `${progress * 100}%` }}
        />
      </div>
    </div>
  );
}
