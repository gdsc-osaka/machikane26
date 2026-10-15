"use client";

import { useEffect, useState } from "react";
import { WaitingDots } from "@/app/(participant)/_components/indicators";
import { Card, PageHeading } from "@/app/(participant)/_components/ui";
import { useParticipantState } from "@/features/participant";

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
    description: "このままお待ちください。",
  },
};

/** 端末の時計で、Server が決めた開始・終了時刻を見張る */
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
 * 停止波を送ってから、クリアまでの表示。
 *
 * 参加者のボタン操作は Server に送られない（Web 内だけの演出）。全体演出は、スタッフの操作で
 * Server が決めた共通の開始時刻 startedAt に全端末がいっせいに始め、終了時刻 endsAt に
 * Server が GAME_CLEARED を送る。途中で開いた・再接続した場合も、時刻から今の位置に合流する。
 */
export function StopWaveStatus() {
  const { snapshot } = useParticipantState();
  const startedAt = snapshot?.stopWaveEffectStartedAt
    ? Date.parse(snapshot.stopWaveEffectStartedAt)
    : null;
  const endsAt = snapshot?.stopWaveEffectEndsAt ? Date.parse(snapshot.stopWaveEffectEndsAt) : null;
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
        description={[screen.description]}
        align="center"
      />

      <Card
        className={`flex flex-col items-center gap-3 px-4 py-5 ${
          timeline === "firing" || timeline === "confirming" ? "border-success/40" : ""
        }`}
      >
        {timeline === "countdown" && startedAt !== null ? (
          <p className="text-display font-extrabold tabular-nums text-white" aria-live="polite">
            {Math.max(Math.ceil((startedAt - now) / 1000), 0)}
          </p>
        ) : timeline === "firing" ? (
          <div
            className="h-2.5 w-full overflow-hidden rounded-full bg-surface-chip-alt"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            aria-label={screen.title}
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-danger via-warning to-success"
              style={{ width: `${progress * 100}%` }}
            />
          </div>
        ) : (
          <WaitingDots label={screen.title} />
        )}
        <p className="text-center text-body font-medium text-text">{screen.description}</p>
      </Card>
    </>
  );
}
