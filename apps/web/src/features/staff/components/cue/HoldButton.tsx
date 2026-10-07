"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const HOLD_MS = 1000;

/**
 * 長押しで発火するボタン。
 *
 * 確認ダイアログを置かないのは、2回目のタップで必ず画面を見ることになるから。
 * 長押しなら視線を落とさずに押せて、ポケットの中や持ち替えた拍子には発動しない。
 * 発火したら端末を振動させるので、画面を見なくても出たことが分かる。
 */
export function HoldButton({
  label,
  detail,
  disabled,
  stealth,
  onFire,
}: {
  label: string;
  detail: string;
  disabled: boolean;
  stealth: boolean;
  onFire: () => void;
}) {
  const [progress, setProgress] = useState(0);
  const [fired, setFired] = useState(false);
  const startedAt = useRef<number | null>(null);
  const frame = useRef<number | null>(null);

  const cancel = useCallback(() => {
    startedAt.current = null;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setProgress(0);
  }, []);

  const tick = useCallback(() => {
    if (startedAt.current === null) return;
    const p = Math.min((performance.now() - startedAt.current) / HOLD_MS, 1);
    setProgress(p);
    if (p >= 1) {
      cancel();
      setFired(true);
      try {
        navigator.vibrate?.([40, 60, 120]);
      } catch {
        // 非対応端末では何もしない
      }
      onFire();
      return;
    }
    frame.current = requestAnimationFrame(tick);
  }, [cancel, onFire]);

  const start = useCallback(() => {
    if (disabled) return;
    startedAt.current = performance.now();
    frame.current = requestAnimationFrame(tick);
  }, [disabled, tick]);

  // 発火の表示は短く消す。押した痕跡を画面に残さない
  useEffect(() => {
    if (!fired) return;
    const t = setTimeout(() => setFired(false), 1600);
    return () => clearTimeout(t);
  }, [fired]);

  useEffect(() => cancel, [cancel]);

  const base = stealth
    ? "border-[#3a0d0a] bg-black text-[#7a1f18]"
    : disabled
      ? "border-base-line bg-base-panel text-signal-dim"
      : "border-signal-cyan/40 bg-signal-cyan/10 text-signal-cyan";

  return (
    <button
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      disabled={disabled}
      className={`relative w-full touch-none select-none overflow-hidden rounded-2xl border px-6 py-14 text-center transition disabled:opacity-40 ${base}`}
    >
      {/* 長押しの進み具合。下から塗り上がる */}
      <span
        aria-hidden
        style={{ transform: `scaleY(${progress})` }}
        className={`absolute inset-0 origin-bottom ${stealth ? "bg-[#7a1f18]/20" : "bg-signal-cyan/20"}`}
      />
      <span className="relative block text-xl font-semibold tracking-tight">
        {fired ? "送信しました" : label}
      </span>
      <span className="relative mt-2 block text-xs opacity-70">
        {fired ? "" : disabled ? detail : `長押しで実行 — ${detail}`}
      </span>
    </button>
  );
}
