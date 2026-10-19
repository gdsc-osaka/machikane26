"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type CSSProperties } from "react";
import { PageHeading } from "@/app/(participant)/_components/ui";
import { WaitingNotice } from "@/app/(participant)/_components/waiting-notice";

type Timeline = "waiting" | "countdown" | "firing" | "confirming";

const screens: Record<Timeline, { eyebrow: string; title: string; description: string }> = {
  waiting: {
    eyebrow: "TRANSMISSION SENT",
    title: "停止波を送信しました",
    description: "研究室の合図を待っています。",
  },
  countdown: {
    eyebrow: "FINAL TRANSMISSION",
    title: "まもなく発射",
    description: "全チームの停止波がいっせいに発射されます。",
  },
  firing: {
    eyebrow: "STOP SIGNAL FIRING",
    title: "停止波 発射中",
    description: "未知信号の発信源へ、停止波が届こうとしています。",
  },
  confirming: {
    eyebrow: "STOP SIGNAL DELIVERED",
    title: "未知信号の停止を確認中",
    description: "研究室が停止を確かめています。",
  },
};

/** 端末の時計で、Server が決めた開始・終了時刻を見張る（段階の切り替えとカウントダウン用） */
function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

/**
 * 発射中の進行バー。
 *
 * JS で幅を少しずつ書き換えると、端末が忙しいときに段差が出る。表示した時点の位置から終了時刻まで
 * CSS アニメーション（animate-beam-fill）で伸ばし、描画はブラウザに任せてなめらかにする。
 * 開始位置と残り時間は表示したときに一度だけ決める（再描画のたびにアニメーションをやり直さない）。
 */
function FiringBar({
  startedAt,
  endsAt,
  progress,
  label,
}: {
  startedAt: number;
  endsAt: number;
  /** 読み上げ用の進み具合（0〜1） */
  progress: number;
  label: string;
}) {
  const [motion] = useState(() => {
    const now = Date.now();
    const total = Math.max(endsAt - startedAt, 1);
    return {
      from: Math.min(Math.max((now - startedAt) / total, 0), 1),
      duration: Math.max(endsAt - now, 0),
    };
  });

  return (
    <div
      className="h-2.5 w-full overflow-hidden rounded-full bg-surface-chip-alt ring-1 ring-beam-ring/45"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      aria-label={label}
    >
      <div
        className="animate-beam-fill h-full rounded-full bg-gradient-to-r from-beam-violet via-beam to-white shadow-[0_0_12px_var(--color-beam)]"
        style={
          {
            "--beam-from": `${motion.from * 100}%`,
            animationDuration: `${motion.duration}ms`,
          } as CSSProperties
        }
      />
    </div>
  );
}

/**
 * 停止波を送ってから、クリアまでの表示。
 *
 * 全体演出は研究室の合図で全端末がいっせいに始める。開始時刻 startedAt と終了時刻 endsAt（ミリ秒）が
 * 決まるまでは「合図を待っています」を出し、決まったらカウントダウン → 発射中 → 停止の確認と進める。
 * 途中で開いた場合も、時刻から今の位置に合流する。
 */
function StopWaveView({
  startedAt,
  endsAt,
}: {
  startedAt: number | null;
  endsAt: number | null;
}) {
  const now = useNow(startedAt !== null);

  const timeline: Timeline =
    startedAt === null || endsAt === null
      ? "waiting"
      : now < startedAt
        ? "countdown"
        : now < endsAt
          ? "firing"
          : "confirming";
  const screen = screens[timeline];

  const progress =
    startedAt !== null && endsAt !== null && endsAt > startedAt
      ? Math.min(Math.max((now - startedAt) / (endsAt - startedAt), 0), 1)
      : 0;

  return (
    <>
      <PageHeading
        eyebrow={screen.eyebrow}
        title={screen.title}
        align="center"
      />

      {timeline === "waiting" || timeline === "confirming" ? (
        <WaitingNotice
          tone={timeline === "confirming" ? "success" : "accent"}
          title={screen.description}
          detail="画面は自動で切り替わります。"
        />
      ) : (
        // 停止波の演出（design/stop-signal1.png, stop-signal2.png）に合わせ、マゼンタのビームとシアンのリングで描く
        // Card の枠色・影は上書きできないので、同じ形の枠をここで組む
        <div className="flex flex-col items-center gap-3 rounded-card border border-beam/50 bg-surface/90 px-4 py-5 shadow-[0_0_28px_-8px_var(--color-beam)]">
          {timeline === "countdown" && startedAt !== null ? (
            <p
              className="text-display font-extrabold tabular-nums text-white [text-shadow:0_0_14px_var(--color-beam),0_0_30px_var(--color-beam-violet)]"
              aria-live="polite"
            >
              {Math.max(Math.ceil((startedAt - now) / 1000), 0)}
            </p>
          ) : (
            <FiringBar
              startedAt={startedAt ?? 0}
              endsAt={endsAt ?? 0}
              progress={progress}
              label={screen.title}
            />
          )}
          <p className="text-center text-body font-medium text-text">{screen.description}</p>
        </div>
      )}
    </>
  );
}

/*
 * 開始・終了時刻は研究室システム（Game Server）から届く。このブランチにはまだ通信がないので、
 * デザインの確認用に「再生」で、3秒後に発射・8秒で到達する時刻を作って演出を流せるようにしている。
 * URL に ?preview=fire を付けて開いたときも、開いた時点から流す。
 * 通信層（#26）では、このファイルは Server の状態から時刻を読む版に置き換わる。
 */
const PREVIEW_COUNTDOWN_MS = 3000;
const PREVIEW_FIRING_MS = 8000;

function previewTimes() {
  const startedAt = Date.now() + PREVIEW_COUNTDOWN_MS;
  return { startedAt, endsAt: startedAt + PREVIEW_FIRING_MS };
}

function PreviewStopWave() {
  const autoplay = useSearchParams().get("preview") === "fire";
  const [times, setTimes] = useState<{ startedAt: number; endsAt: number } | null>(null);

  useEffect(() => {
    // 時刻は端末の時計で決めるので、表示が始まってから作る
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (autoplay) setTimes(previewTimes());
  }, [autoplay]);

  return (
    <>
      <StopWaveView startedAt={times?.startedAt ?? null} endsAt={times?.endsAt ?? null} />
      <button
        type="button"
        onClick={() => setTimes(previewTimes())}
        className="mx-auto text-label font-medium text-text-faint underline underline-offset-4"
      >
        （デザイン確認用）発射の演出を再生する
      </button>
    </>
  );
}

/** 停止波を送ってから、クリアまでの表示 */
export function StopWaveStatus() {
  return (
    <Suspense fallback={<StopWaveView startedAt={null} endsAt={null} />}>
      <PreviewStopWave />
    </Suspense>
  );
}
