import type { ReactNode, SVGProps } from "react";
import { BookIcon } from "@/app/(participant)/_components/icons";
import { nova } from "@/content/participant/after-story";

/**
 * 後日談の部品。design/web_redesign_svg/svg/23_after_story_*.svg に合わせている。
 *
 * tone で前後半を分ける。
 *   story 物語の続き（フィクション）。紫
 *   real  実際の天体・研究の解説。緑
 */
export type StoryTone = "story" | "real";

const tones = {
  story: {
    text: "text-story",
    line: "border-story-line",
    surface: "bg-story-surface",
    bar: "bg-story",
    stripBg: "bg-story/12 border-story/45",
    dot: "bg-story",
    rule: "bg-story-line",
  },
  real: {
    text: "text-real",
    line: "border-real-line",
    surface: "bg-real-surface",
    bar: "bg-real",
    stripBg: "bg-real/12 border-real/45",
    dot: "bg-real",
    rule: "bg-real-line",
  },
} as const;

type IconProps = SVGProps<SVGSVGElement>;

/** 望遠鏡（23_after_story_2.svg の帯・ボタン） */
export function TelescopeIcon({ className, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 21" fill="none" className={className} aria-hidden {...props}>
      <g stroke="currentColor" strokeWidth="1.25">
        <path d="M1 7.16 L11.56 1 L13.76 4.7 L3.2 10.86 Z" strokeLinejoin="round" />
        <path d="M11.56 18.6 L7.6 10.68 L3.64 18.6 M7.6 10.68 V18.6" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/** 電波（23_after_story_2.svg の「実際に調べられた信号へ」） */
export function SignalIcon({ className, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 16 13" fill="none" className={className} aria-hidden {...props}>
      <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        <path d="M4.25 6.69 C5.2 5.62 6.6 5 8 5 C9.4 5 10.8 5.62 11.75 6.69" />
        <path d="M1.25 4.05 C2.95 2.12 5.4 1 8 1 C10.6 1 13.05 2.12 14.75 4.05" />
      </g>
      <circle cx="8" cy="9.99" r="1.8" fill="currentColor" />
    </svg>
  );
}

/** 資料（23_after_story_3.svg の「解説の出典」） */
export function DocumentIcon({ className, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 15 18" fill="none" className={className} aria-hidden {...props}>
      <path d="M1 1 H10 L13.5 4.5 V17 H1 Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M3.8 7 H10.6 M3.8 10.4 H10.6 M3.8 13.8 H10.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

/** NOVA の印（二重丸） */
function NovaMark({ tone }: { tone: StoryTone }) {
  const color = tone === "story" ? "#B79BFF" : "#4FE3B0";
  const surface = tone === "story" ? "#1A1440" : "#0F2A24";
  return (
    <svg viewBox="0 0 20 20" className="h-5 w-5 shrink-0" aria-hidden>
      <circle cx="10" cy="10" r="9" fill={surface} stroke={color} strokeWidth="1.2" />
      <circle cx="10" cy="10" r="5.6" fill="none" stroke={color} strokeOpacity="0.6" strokeWidth="0.8" />
      <circle cx="10" cy="10" r="3" fill={color} />
    </svg>
  );
}

/**
 * ヘッダーのすぐ下の帯。いま読んでいるのが物語か、本当の宇宙の解説かを示す。
 * 余白の打ち消しは mission2 の AlertStrip と同じ。
 */
export function StoryStrip({ tone, label, note }: { tone: StoryTone; label: string; note: string }) {
  const t = tones[tone];
  return (
    <div className={`-mx-4 -mt-4 mb-1 flex items-center justify-between gap-3 border-b px-4 py-1.5 ${t.stripBg}`}>
      <span className={`flex items-center gap-2 text-label font-bold tracking-[0.08em] ${t.text}`}>
        {tone === "story" ? (
          <BookIcon className="h-[14px] w-[16px] shrink-0" />
        ) : (
          <TelescopeIcon className="h-[16px] w-[13px] shrink-0" />
        )}
        {label}
      </span>
      <span className={`text-label tracking-[0.04em] ${t.text}`}>{note}</span>
    </div>
  );
}

/** 見出しの上のタグ（ui.tsx の Tag と同じ形で、色だけ tone に合わせる） */
export function StoryTag({ tone, children }: { tone: StoryTone; children: ReactNode }) {
  const t = tones[tone];
  return (
    <div className="flex items-center">
      <span
        className={`rounded-full border px-2.5 py-0.5 text-caption font-bold tracking-[0.06em] ${t.line} ${t.surface} ${t.text}`}
      >
        {children}
      </span>
      <span className={`h-px w-14 ${t.rule}`} />
      <span className={`h-[3.8px] w-[3.8px] rounded-full ${t.dot}`} />
    </div>
  );
}

export function StoryHeading({
  tone,
  tag,
  title,
  sub,
}: {
  tone: StoryTone;
  tag: string;
  title: string;
  sub: string;
}) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      <StoryTag tone={tone}>{tag}</StoryTag>
      <h1 className="text-[1.5rem] leading-tight font-extrabold tracking-[0.03em] text-text-strong">
        {title}
      </h1>
      <p className="text-caption tracking-[0.04em] text-text-muted">{sub}</p>
    </div>
  );
}

/** NOVA の発言1つ。paragraphs の要素ごとに改行する */
export function NovaCard({ tone, paragraphs }: { tone: StoryTone; paragraphs: readonly string[] }) {
  const t = tones[tone];
  return (
    <figure className={`relative rounded-card border bg-surface/90 py-3.5 pl-[18px] pr-4 ${t.line}`}>
      <span aria-hidden className={`absolute left-0 top-3.5 bottom-3.5 w-[3px] rounded-full ${t.bar}`} />
      <figcaption className="mb-2 flex items-center gap-2.5">
        <NovaMark tone={tone} />
        <span className={`text-sub font-bold tracking-[0.06em] ${t.text}`}>{nova.name}</span>
        <span className="text-label text-text-muted">{nova.role}</span>
      </figcaption>
      <div className="text-pretty text-body leading-[1.85] tracking-[0.03em] text-text">
        {paragraphs.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    </figure>
  );
}

/** 3ページのうち、いまどこか。押して移る操作は下のボタンに任せ、ここは表示だけ */
export function Pager({ current, total = 3 }: { current: number; total?: number }) {
  return (
    <div className="flex flex-col items-center gap-1.5" aria-label={`${total}ページ中${current}ページ目`}>
      <div className="flex items-center gap-2" aria-hidden>
        {Array.from({ length: total }, (_, index) =>
          index + 1 === current ? (
            <span key={index} className="h-[5px] w-[14px] rounded-full bg-accent" />
          ) : (
            <span key={index} className="h-[5px] w-[5px] rounded-full bg-line-strong" />
          ),
        )}
      </div>
      <span className="text-label font-bold tracking-[0.1em] text-text-muted">
        {current} / {total}
      </span>
    </div>
  );
}
