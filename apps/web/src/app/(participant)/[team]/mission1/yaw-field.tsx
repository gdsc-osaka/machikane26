"use client";

import { useId } from "react";
import { SunkenPanel } from "@/app/(participant)/_components/ui";

/** 小謎で入力できる角度（Yaw）の範囲 */
export const YAW_MIN = 0;
export const YAW_MAX = 360;

/** 整数で、0〜360 の範囲に入っているか */
export function isYawValid(value: string) {
  return /^\d+$/.test(value) && Number(value) >= YAW_MIN && Number(value) <= YAW_MAX;
}

/**
 * 物質がいちばん強く輝く水平の角度（Yaw）の入力欄。
 * 値は文字列で持つ（手打ちの途中の空欄も保持できるように）。
 */
export function YawField({
  value,
  onChange,
  disabled = false,
  invalid = false,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  /** 範囲内でも、照合して違っていたときなどに赤く示す */
  invalid?: boolean;
}) {
  const inputId = useId();
  const outOfRange = value !== "" && !isYawValid(value);
  const wrong = outOfRange || invalid;

  return (
    <>
      <SunkenPanel
        className={`flex items-center gap-2 px-3 py-2 ${wrong ? "border-danger/50" : ""}`}
      >
        <label htmlFor={inputId} className="flex w-[5.2em] shrink-0 items-baseline gap-1">
          <span className="text-label font-bold tracking-[0.12em] text-accent">YAW</span>
          <span className="text-label text-text-muted">水平角</span>
        </label>

        {/* 右に列を置かないぶん、ラベルと同じ幅を右に空けて入力を中央に置く */}
        <div className="flex flex-1 flex-col items-center pr-[5.2em]">
          <div className="flex items-baseline gap-1">
            <input
              id={inputId}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={3}
              autoComplete="off"
              placeholder="0"
              value={value}
              readOnly={disabled}
              aria-invalid={wrong ? true : undefined}
              aria-describedby={`${inputId}-help`}
              onChange={(event) =>
                // 数字以外（全角数字・記号など）は入れない
                onChange(event.target.value.replace(/\D/g, ""))
              }
              className={`min-h-[44px] w-[4.2em] rounded-chip border-2 bg-surface-raised px-1 text-center text-header font-extrabold tabular-nums outline-none transition-colors placeholder:text-text-faint focus-visible:border-accent ${
                wrong ? "border-danger text-danger-soft" : "border-line-chip text-white"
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
        観測装置に表示される YAW の値（{YAW_MIN}〜{YAW_MAX}）を入力してください。
      </p>
    </>
  );
}
