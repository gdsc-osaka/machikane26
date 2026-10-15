import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRightIcon } from "./icons";

export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-card border border-line bg-surface/90 shadow-card ${className}`}
    >
      {children}
    </div>
  );
}

export function SunkenPanel({
  children,
  className = "",
  role,
}: {
  children: ReactNode;
  className?: string;
  role?: "status" | "alert";
}) {
  return (
    <div
      role={role}
      className={`rounded-chip border border-line-sunken bg-surface-sunken ${className}`}
    >
      {children}
    </div>
  );
}

export function Tag({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-0 pr-0">
      <span className="rounded-full border border-accent-blue-soft bg-surface-tag px-2.5 py-0.5 text-caption font-bold tracking-[0.08em] text-accent">
        {children}
      </span>
      <span className="ml-0 h-px w-14 bg-accent-blue-soft" />
      <span className="h-[3.8px] w-[3.8px] rounded-full bg-accent" />
    </div>
  );
}

export function StatusChip({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "success" | "warning" | "danger";
}) {
  const tones = {
    neutral: "border-line-chip bg-surface-chip-alt text-text-muted",
    success: "border-success/50 bg-success/10 text-success",
    warning: "border-warning/50 bg-warning/10 text-warning",
    danger: "border-danger/50 bg-danger/10 text-danger-soft",
  } as const;

  return (
    <span
      className={`shrink-0 rounded-chip border px-2 py-1 text-label font-bold tracking-[0.04em] ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

/**
 * ボタン共通スタイル。
 *
 * 参照デザイン（design/web_redesign_svg）のボタン比率に合わせている。
 *   Primary   292.7 x 42.3  (約 6.9:1)
 *   Secondary 160-203 x 30.8 (約 5.2-6.6:1)
 * 本実装は文字を参照より大きくしているため、高さを比例して増やしている。
 *
 * 縦につぶれるのを防ぐため、高さは固定せず min-height + 縦padding で確保する。
 * 幅いっぱいに引き伸ばさない（参照でも Primary は画面幅の約75%、Secondary は約45%）。
 */
export const buttonBase =
  "inline-flex items-center justify-center gap-2.5 rounded-full font-bold transition duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export const primaryButtonClass = `${buttonBase} min-h-[52px] px-6 py-3 text-button tracking-[0.05em] border border-[#b9c6ff]/70 bg-gradient-to-r from-accent-blue to-accent-purple text-white shadow-[0_6px_18px_-6px_rgba(94,116,255,0.75)] hover:brightness-115 hover:shadow-[0_8px_22px_-6px_rgba(94,116,255,0.9)] active:scale-[0.97] active:brightness-95`;

export const subButtonClass = `${buttonBase} min-h-[44px] px-5 py-2.5 text-sub tracking-[0.02em] border border-accent/45 bg-accent/12 text-text-on-sub shadow-[0_3px_12px_-6px_rgba(98,211,255,0.8)] hover:border-accent/75 hover:bg-accent/22 active:scale-[0.97] active:bg-accent/28`;

/** 保存完了など、押した結果を一瞬見せる状態。色が衝突するので primary とは置き換えて使う。 */
export const buttonSavedClass = `${buttonBase} min-h-[52px] px-6 py-3 text-button tracking-[0.05em] border border-success/70 bg-success/20 text-success shadow-none`;

/** 押せない状態（入力が揃っていないときなど） */
export const buttonDisabledClass =
  "cursor-not-allowed border-line-chip bg-surface-raised text-text-faint shadow-none hover:brightness-100 hover:shadow-none active:scale-100";

export function PrimaryButton({
  href,
  icon,
  children,
  compact = false,
}: {
  href: string;
  icon?: ReactNode;
  children: ReactNode;
  /** 幅を内容に合わせて詰める（画面中央に小さく置きたいとき） */
  compact?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`${primaryButtonClass} ${
        compact ? "w-fit max-w-full px-5" : "mx-auto w-full max-w-[300px]"
      }`}
    >
      {icon ? (
        <>
          <span className="shrink-0 text-white">{icon}</span>
          <span className="h-[21px] w-px shrink-0 bg-white/45" />
        </>
      ) : null}
      <span className={compact ? "" : "flex-1 text-center"}>{children}</span>
      <ArrowRightIcon className="h-[10px] w-3 shrink-0" />
    </Link>
  );
}

export function SubButton({
  href,
  icon,
  children,
  grow = false,
}: {
  href: string;
  icon?: ReactNode;
  children: ReactNode;
  /** 横に2つ並べるときだけ true。単独なら内容幅のまま中央に置く。 */
  grow?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`${subButtonClass} whitespace-nowrap ${
        grow ? "flex-1" : "mx-auto w-fit max-w-full"
      }`}
    >
      {icon ? <span className="shrink-0 text-accent">{icon}</span> : null}
      <span className={grow ? "flex-1 text-center" : ""}>{children}</span>
      <ArrowRightIcon className="h-[10px] w-3 shrink-0 text-accent" />
    </Link>
  );
}

/**
 * 画面下部の残り空間にボタンを置くエリア。
 *
 * 本文と残り時間ブロックの間にできる余白を 0.85 : 1.15 で分配し、
 * ボタンの上下余白がほぼ同じ（下がわずかに広い）位置になるようにする。
 * 余白がない画面ではスペーサーが 0 に潰れ、従来どおり下部に詰む。
 */
export function ActionArea({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      <span className="shrink basis-0 grow-[0.85]" aria-hidden />
      <div className="flex flex-col items-center gap-2.5">{children}</div>
      <span className="shrink basis-0 grow-[1.15]" aria-hidden />
    </div>
  );
}

export function PageHeading({
  tag,
  eyebrow,
  title,
  description,
  align = "start",
}: {
  tag?: ReactNode;
  eyebrow?: string;
  title: string;
  description?: string[];
  align?: "start" | "center";
}) {
  const alignment = align === "center" ? "items-center text-center" : "items-start";

  return (
    <div className={`flex flex-col gap-1 ${alignment}`}>
      {tag ? <Tag>{tag}</Tag> : null}
      {eyebrow ? (
        <p className="text-caption font-bold tracking-[0.25em] text-accent">
          {eyebrow}
        </p>
      ) : null}
      <h1 className="text-h1-lg font-extrabold tracking-[0.03em] text-text-strong">
        {title}
      </h1>
      {description?.length ? (
        <div className="text-body font-normal tracking-[0.04em] text-text-muted">
          {description.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
