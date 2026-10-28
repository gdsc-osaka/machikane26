"use client";

import { useId, useState } from "react";

export type SelectOption = {
  label: string;
  sub?: string;
  /** 文字の左に出す色見本。CSSの色値をそのまま渡す。 */
  swatch?: string;
};

const columnClass = {
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
} as const;

/**
 * 選択肢グリッド。制御するなら value/onChange、放置するなら defaultValue だけ渡す。
 * 選択済みは塗り・太枠・チェックの3点で示し、押した瞬間は跳ねて反応を返す。
 */
export function SelectableGrid({
  options,
  columns = 3,
  defaultValue,
  value,
  onChange,
  label,
  allowDeselect = false,
  disabled = false,
}: {
  options: readonly SelectOption[];
  columns?: 2 | 3 | 4;
  defaultValue?: string;
  value?: string;
  onChange?: (next: string) => void;
  label?: string;
  /** 選択済みをもう一度押したとき、未選択に戻せるようにする */
  allowDeselect?: boolean;
  /** 選んだ値で確定したとき。選択の表示はそのまま、押しても変わらない */
  disabled?: boolean;
}) {
  const [internal, setInternal] = useState(defaultValue ?? "");
  const [popped, setPopped] = useState("");
  const selected = value ?? internal;
  const groupId = useId();

  const select = (next: string) => {
    if (disabled) return;
    const resolved = allowDeselect && next === selected ? "" : next;
    if (value === undefined) setInternal(resolved);
    onChange?.(resolved);
    setPopped(resolved);
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      className={`grid gap-2 ${columnClass[columns]}`}
    >
      {options.map((option) => {
        const isSelected = option.label === selected;
        return (
          <button
            key={option.label}
            type="button"
            role="radio"
            aria-checked={isSelected}
            id={`${groupId}-${option.label}`}
            onClick={() => select(option.label)}
            disabled={disabled}
            onAnimationEnd={() => setPopped("")}
            title={
              allowDeselect && isSelected && !disabled
                ? "もう一度押すと選択を解除します"
                : undefined
            }
            className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-chip border-2 px-2 py-2 text-center transition-[background-color,border-color,box-shadow] duration-150 ease-out active:scale-[0.92] disabled:cursor-default disabled:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              popped === option.label ? "animate-select-pop" : ""
            } ${
              isSelected
                ? "border-accent bg-accent/30 shadow-[0_0_0_4px_rgba(98,211,255,0.18),0_8px_22px_-8px_var(--color-accent)]"
                : disabled
                  ? "border-line-chip bg-surface-sunken opacity-60"
                  : "border-line-chip bg-surface-sunken hover:border-accent/60 hover:bg-surface-chip"
            }`}
          >
            <span
              aria-hidden
              className={`absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[0.625rem] font-bold text-[#06122b] shadow-[0_0_10px_var(--color-accent)] transition-all duration-150 ${
                isSelected ? "scale-100 opacity-100" : "scale-0 opacity-0"
              }`}
            >
              ✓
            </span>

            <span className="flex items-center gap-1.5">
              {option.swatch ? (
                <span
                  aria-hidden
                  className={`shrink-0 rounded-full border transition-all duration-150 ${
                    isSelected
                      ? "h-3 w-3 border-white/80"
                      : "h-2.5 w-2.5 border-white/25"
                  }`}
                  style={{
                    backgroundColor: option.swatch,
                    boxShadow: isSelected
                      ? `0 0 10px ${option.swatch}`
                      : undefined,
                  }}
                />
              ) : null}
              <span
                className={`text-sub font-bold tracking-[0.04em] transition-colors ${
                  isSelected ? "text-white" : "text-text"
                }`}
              >
                {option.label}
              </span>
            </span>

            {option.sub ? (
              <span
                className={`text-label transition-colors ${
                  isSelected ? "text-white/80" : "text-text-muted"
                }`}
              >
                {option.sub}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * チェックボックス。選択済みは枠・背景・チェックが同時に変わる。
 */
export function SelectableCheck({
  children,
  defaultChecked = false,
  checked: controlled,
  onChange,
}: {
  children: string;
  defaultChecked?: boolean;
  checked?: boolean;
  onChange?: (next: boolean) => void;
}) {
  const [internal, setInternal] = useState(defaultChecked);
  const [popped, setPopped] = useState(false);
  const checked = controlled ?? internal;

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => {
        const next = !checked;
        if (controlled === undefined) setInternal(next);
        onChange?.(next);
        setPopped(true);
      }}
      onAnimationEnd={() => setPopped(false)}
      className={`flex w-full items-center gap-3 rounded-chip border-2 px-4 py-2 text-left transition-[background-color,border-color,box-shadow] duration-150 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        popped ? "animate-select-pop" : ""
      } ${
        checked
          ? "border-accent bg-accent/25 shadow-[0_0_0_4px_rgba(98,211,255,0.15)]"
          : "border-line-chip bg-surface-sunken hover:border-accent/60"
      }`}
    >
      <span
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 text-caption font-bold transition-all duration-150 ${
          checked
            ? "border-accent bg-accent text-[#06122b] shadow-[0_0_10px_var(--color-accent)]"
            : "border-line-chip text-transparent"
        }`}
      >
        ✓
      </span>
      <span
        className={`text-sub font-bold transition-colors ${
          checked ? "text-white" : "text-text"
        }`}
      >
        {children}
      </span>
    </button>
  );
}
