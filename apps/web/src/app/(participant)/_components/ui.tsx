import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRightIcon, CheckIcon } from "./icons";
import { Spinner } from "./indicators";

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

const primarySize = "min-h-[52px] px-6 py-3 text-button tracking-[0.05em]";

/** Primary の置き場所。単独で置くときは画面幅の約75%（最大300px）で中央に置く。 */
const primaryWidth = "mx-auto w-full max-w-[300px]";

export const primaryButtonClass = `${buttonBase} ${primarySize} border border-[#b9c6ff]/70 bg-gradient-to-r from-accent-blue to-accent-purple text-white shadow-[0_6px_18px_-6px_rgba(94,116,255,0.75)] hover:brightness-115 hover:shadow-[0_8px_22px_-6px_rgba(94,116,255,0.9)] active:scale-[0.97] active:brightness-95`;

/** 後日談の「本当の宇宙」へ進むボタン（23_after_story_*.svg の #1FA88A → #2F6BFF） */
const primaryRealClass = `${buttonBase} ${primarySize} border border-[#a9b8ff]/55 bg-gradient-to-r from-[#1fa88a] to-[#2f6bff] text-white shadow-[0_2px_24px_-6px_rgba(40,180,160,0.7)] hover:brightness-115 hover:shadow-[0_4px_26px_-6px_rgba(40,180,160,0.9)] active:scale-[0.97] active:brightness-95`;

export const subButtonClass = `${buttonBase} min-h-[44px] px-5 py-2.5 text-sub tracking-[0.02em] border border-accent/45 bg-accent/12 text-text-on-sub shadow-[0_3px_12px_-6px_rgba(98,211,255,0.8)] hover:border-accent/75 hover:bg-accent/22 active:scale-[0.97] active:bg-accent/28`;

/** 保存完了など、押した結果を一瞬見せる状態。色が衝突するので primary とは置き換えて使う。 */
export const buttonSavedClass = `${buttonBase} ${primarySize} border border-success/70 bg-success/20 text-success shadow-none`;

/**
 * 押せない状態（入力が揃っていないときなど）。primary とは重ねず、置き換えて使う。
 * 点線の枠と矢印なしで「まだ押せない」と分かるようにし、ラベルには次にすることを書く。
 */
export const buttonDisabledClass = `${buttonBase} ${primarySize} cursor-not-allowed border border-dashed border-line-chip bg-surface-raised text-text-muted shadow-none`;

/** 送信中。押せたことは伝えつつ、二度押しされないよう色を落とす */
const buttonBusyClass = `${buttonBase} ${primarySize} cursor-progress border border-[#b9c6ff]/35 bg-gradient-to-r from-accent-blue/55 to-accent-purple/55 text-white/90 shadow-none`;

/**
 * 画面の主操作（送信・決定）のボタン。リンクで移るだけなら PrimaryButton を使う。
 *
 * 状態ごとに見た目と中身を変え、いま押せるのか・押したあと何が起きているのかを示す。
 *   ready    押せる。矢印つき
 *   disabled 押せない。点線の枠で、ラベルに次にすることを書く（例: 「〜を選んでください」）
 *   busy     送信中。くるくる回る
 *   done     送り終えた。チェックつきの緑
 */
export type ActionButtonState = "ready" | "disabled" | "busy" | "done";

export function ActionButton({
  state,
  onClick,
  icon,
  children,
}: {
  state: ActionButtonState;
  onClick: () => void;
  icon?: ReactNode;
  children: ReactNode;
}) {
  const className = {
    ready: primaryButtonClass,
    disabled: buttonDisabledClass,
    busy: buttonBusyClass,
    done: buttonSavedClass,
  }[state];

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={state !== "ready"}
      aria-busy={state === "busy"}
      className={`${className} ${primaryWidth}`}
    >
      {state === "busy" ? (
        <Spinner className="h-[18px] w-[18px] shrink-0" />
      ) : state === "done" ? (
        <CheckIcon className="h-4 w-4 shrink-0 animate-select-pop" />
      ) : state === "ready" && icon ? (
        <>
          <span className="shrink-0 text-white">{icon}</span>
          <span className="h-[21px] w-px shrink-0 bg-white/45" />
        </>
      ) : null}
      <span className="flex-1 text-center" aria-live="polite">
        {children}
      </span>
      {state === "ready" ? <ArrowRightIcon className="h-[10px] w-3 shrink-0" /> : null}
    </button>
  );
}

export function PrimaryButton({
  href,
  icon,
  children,
  compact = false,
  tone = "default",
}: {
  href: string;
  icon?: ReactNode;
  children: ReactNode;
  /** 幅を内容に合わせて詰める（画面中央に小さく置きたいとき） */
  compact?: boolean;
  /** real: 後日談で本当の宇宙の解説へ進むときの緑〜青 */
  tone?: "default" | "real";
}) {
  return (
    <Link
      href={href}
      className={`${tone === "real" ? primaryRealClass : primaryButtonClass} ${compact ? "w-fit max-w-full px-5" : primaryWidth}`}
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

/**
 * 補助の操作（ガイドを開く・戻る・やめる）。
 *
 * 進む操作は右向きの矢印を後ろに、戻る操作（back）は左向きの矢印を前に置き、
 * 押した先がどちらかを向きで分かるようにする。href がなければボタンとして動く。
 */
export function SubButton({
  href,
  external = false,
  onClick,
  icon,
  children,
  back = false,
  grow = false,
}: {
  icon?: ReactNode;
  children: ReactNode;
  /** 前の画面・前の状態へ戻る操作 */
  back?: boolean;
  /** 横に2つ並べるときだけ true。単独なら内容幅のまま中央に置く。 */
  grow?: boolean;
} & (
  | {
      href: string;
      /** サイト外（地図など）を新しいタブで開く。予約や進行中の画面を閉じさせない。 */
      external?: boolean;
      onClick?: never;
    }
  | { href?: never; external?: never; onClick: () => void }
)) {
  const className = `${subButtonClass} whitespace-nowrap ${
    grow ? "flex-1" : "mx-auto w-fit max-w-full"
  }`;
  const content = (
    <>
      {back ? (
        <ArrowRightIcon className="h-[10px] w-3 shrink-0 rotate-180 text-accent" />
      ) : icon ? (
        <span className="shrink-0 text-accent">{icon}</span>
      ) : null}
      <span className={grow ? "flex-1 text-center" : ""}>{children}</span>
      {back ? null : <ArrowRightIcon className="h-[10px] w-3 shrink-0 text-accent" />}
    </>
  );

  return href !== undefined ? (
    external ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
        {content}
      </a>
    ) : (
      <Link href={href} className={className}>
        {content}
      </Link>
    )
  ) : (
    <button type="button" onClick={onClick} className={className}>
      {content}
    </button>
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

/**
 * 本文が少なく、画面の上に固まってしまう画面の本文エリア。
 *
 * 余った縦の空間を ActionArea と同じ 0.85 : 1.15 で上下に分け、本文を中央よりわずかに上に置く。
 * ブロックの間は .stack-section で通常の画面より広く空け、詰まって見えないようにする。
 * 残り時間ブロック（.stack-bottom）はこの外に置き、画面下に残す。余白がない画面では従来どおり上から詰む。
 */
export function BalancedContent({
  children,
  position = "center",
  className = "",
}: {
  children: ReactNode;
  /** upper: 上の見出しのすぐ下寄りに置く（余白を 0.4 : 1.6 で分ける） */
  position?: "center" | "upper";
  className?: string;
}) {
  const [top, bottom] =
    position === "upper" ? ["grow-[0.4]", "grow-[1.6]"] : ["grow-[0.85]", "grow-[1.15]"];

  return (
    <div className="flex flex-1 flex-col">
      <span className={`shrink basis-0 ${top}`} aria-hidden />
      <div className={`stack-section flex flex-col ${className}`}>{children}</div>
      <span className={`shrink basis-0 ${bottom}`} aria-hidden />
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
