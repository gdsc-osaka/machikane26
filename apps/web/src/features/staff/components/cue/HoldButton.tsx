"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const HOLD_MS = 1000;

type Result = { label: string; ok: boolean; reason?: string } | null;

/**
 * 長押しで発火するボタン。
 *
 * 確認ダイアログを置かないのは、2回目のタップで必ず画面を見ることになるから。
 * 長押しなら視線を落とさずに押せて、ポケットの中や持ち替えた拍子には発動しない。
 *
 * 通信が絡むので3つ守っている。
 *  - 送信結果が返ってから成功表示を出す。押しただけで成功と言わない
 *  - 長押しを始めた時点の役割を送る。押している間に次の合図へ入れ替わっても
 *    指を離した瞬間に別のものが飛ばない
 *  - 失敗したら赤で出す。振動も成功時だけ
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
  onFire: () => Promise<void>;
}) {
  const [progress, setProgress] = useState(0);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const startedAt = useRef<number | null>(null);
  const frame = useRef<number | null>(null);
  // 押し始めた時点の役割を握る。途中で label が変わっても送る相手は変えない
  const held = useRef<{ label: string; fire: () => Promise<void> } | null>(null);

  const cancel = useCallback(() => {
    startedAt.current = null;
    held.current = null;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setProgress(0);
  }, []);

  const start = useCallback(() => {
    if (disabled || sending) return;
    held.current = { label, fire: onFire };
    startedAt.current = performance.now();

    // 進み具合の更新。押している間だけ回り、離すと cancel が止める
    const step = () => {
      if (startedAt.current === null) return;
      const p = Math.min((performance.now() - startedAt.current) / HOLD_MS, 1);
      setProgress(p);
      if (p < 1) {
        frame.current = requestAnimationFrame(step);
        return;
      }
      const fired = held.current;
      cancel();
      if (!fired) return;

      setSending(true);
      fired
        .fire()
        .then(() => {
          try {
            navigator.vibrate?.([40, 60, 120]);
          } catch {
            // 非対応端末では何もしない
          }
          setResult({ label: fired.label, ok: true });
        })
        .catch((e: unknown) =>
          setResult({
            label: fired.label,
            ok: false,
            reason: e instanceof Error ? e.message : undefined,
          })
        )
        .finally(() => setSending(false));
    };

    frame.current = requestAnimationFrame(step);
  }, [disabled, sending, label, onFire, cancel]);

  // 結果の表示は短く消す。押した痕跡を画面に残さない
  useEffect(() => {
    if (!result) return;
    const t = setTimeout(() => setResult(null), result.ok ? 2200 : 5000);
    return () => clearTimeout(t);
  }, [result]);

  useEffect(() => cancel, [cancel]);

  /*
    通常表示では、押せるボタンを背景から明確に浮かせる。暗い塗りのままだと
    どこを押すのか分からない、という指摘があった。こっそり押す必要がある
    場面は暗転モードが受け持つので、通常表示を暗くしておく理由はない。
  */
  const base = stealth
    ? "border-[#3a0d0a] bg-black text-[#7a1f18]"
    : disabled
      ? "border-base-line bg-base-panel2 text-white/55"
      : "border-signal-cyan bg-signal-cyan text-base-bg shadow-lg shadow-signal-cyan/20";
  const tone = result && !result.ok && !stealth ? "border-signal-red/60 bg-signal-red/10 text-signal-red" : base;

  return (
    <button
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      disabled={disabled || sending}
      className={`relative w-full touch-none select-none overflow-hidden rounded-2xl border px-6 py-14 text-center transition disabled:opacity-40 ${tone}`}
    >
      {/* 長押しの進み具合。下から塗り上がる */}
      <span
        aria-hidden
        style={{ transform: `scaleY(${progress})` }}
        className={`absolute inset-0 origin-bottom ${
          stealth ? "bg-[#7a1f18]/20" : disabled ? "bg-signal-cyan/20" : "bg-base-bg/25"
        }`}
      />
      <span className="relative block text-xl font-semibold tracking-tight">
        {sending ? "送信中" : result ? result.label : label}
      </span>
      <span className="relative mt-2 block text-xs opacity-85">
        {sending
          ? "応答を待っています"
          : result
            ? result.ok
              ? "送信しました"
              : // 暗転中は参加者に見えるので理由を出さない
                !stealth && result.reason
                ? result.reason
                : "送信できませんでした。もう一度試してください"
            : disabled
              ? detail
              : `長押しで実行 — ${detail}`}
      </span>
    </button>
  );
}
