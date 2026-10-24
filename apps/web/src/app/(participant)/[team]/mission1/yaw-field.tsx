"use client";

import { useId } from "react";
import { SunkenPanel } from "@/app/(participant)/_components/ui";

/** 観測端末の Yaw は −180°〜180° で表示されるので、同じ範囲で受け付ける */
export const YAW_MIN = -180;
export const YAW_MAX = 180;

/** 整数で、−180〜180 の範囲に入っているか */
export function isYawValid(value: string) {
  return /^-?\d+$/.test(value) && Number(value) >= YAW_MIN && Number(value) <= YAW_MAX;
}

/**
 * 物質がいちばん強く輝く水平の角度（Yaw）の入力欄。
 *
 * 値は「-150」のような文字列で持つ（手打ちの途中の空欄も保持できるように）。
 * スマートフォンの数字キーボードには「−」がないので、符号はボタンで切り替える。
 */
export function YawField({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
}) {
  const inputId = useId();
  const negative = value.startsWith("-");
  const digits = value.replace("-", "");
  const outOfRange = digits !== "" && !isYawValid(value);

  const set = (nextNegative: boolean, nextDigits: string) => {
    onChange(`${nextNegative ? "-" : ""}${nextDigits}`);
  };

  return (
    <>
      <SunkenPanel
        className={`flex items-center gap-2 px-3 py-2 ${outOfRange ? "border-danger/50" : ""}`}
      >
        <label htmlFor={inputId} className="flex w-[5.2em] shrink-0 items-baseline gap-1">
          <span className="text-label font-bold tracking-[0.12em] text-accent">YAW</span>
          <span className="text-label text-text-muted">水平角</span>
        </label>

        {/* 右に列を置かないぶん、ラベルと同じ幅を右に空けて入力を中央に置く */}
        <div className="flex flex-1 flex-col items-center pr-[5.2em]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => set(!negative, digits)}
              disabled={disabled}
              aria-label={negative ? "マイナスをやめる" : "マイナスにする"}
              aria-pressed={negative}
              className={`flex min-h-[44px] w-[2.6em] items-center justify-center rounded-chip border-2 text-header font-extrabold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.96] ${
                negative
                  ? "border-accent bg-accent/15 text-white"
                  : "border-line-chip bg-surface-raised text-text-muted"
              }`}
            >
              {negative ? "−" : "＋"}
            </button>
            <input
              id={inputId}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={3}
              autoComplete="off"
              placeholder="0"
              value={digits}
              readOnly={disabled}
              aria-invalid={outOfRange ? true : undefined}
              aria-describedby={`${inputId}-help`}
              onChange={(event) =>
                // 数字以外（全角数字・記号など）は入れない
                set(negative, event.target.value.replace(/\D/g, ""))
              }
              className={`min-h-[44px] w-[4.2em] rounded-chip border-2 bg-surface-raised px-1 text-center text-header font-extrabold tabular-nums outline-none transition-colors placeholder:text-text-faint focus-visible:border-accent ${
                outOfRange ? "border-danger text-danger-soft" : "border-line-chip text-white"
              }`}
            />
            <span className="text-caption text-text-muted">°</span>
          </div>

          {outOfRange ? (
            <p role="alert" className="mt-1 whitespace-nowrap text-label font-bold text-danger-soft">
              {YAW_MIN} 〜 {YAW_MAX} の範囲で入力してください
            </p>
          ) : null}
        </div>
      </SunkenPanel>

      <p id={`${inputId}-help`} className="text-pretty text-caption text-text-muted">
        観測端末に表示される YAW の値（{YAW_MIN}〜{YAW_MAX}）を入力してください。マイナスの角度は「＋」を押して「−」に切り替えます。
      </p>
    </>
  );
}
