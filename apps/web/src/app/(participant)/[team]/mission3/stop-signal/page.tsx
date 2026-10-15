import type { Metadata } from "next";
import { StatusStrip } from "@/app/(participant)/_components/blocks";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import { Card, PageHeading } from "@/app/(participant)/_components/ui";
import { answers } from "@/content/participant/answers";
import { teamRoutes } from "@/content/participant/routes";
import { SwipeSend } from "./swipe-send";

const screen = {
  eyebrow: "FINAL TRANSMISSION",
  title: "停止波を送信せよ",
  description: ["逆探知した座標へ、停止波を撃ち込もう。"],
  button: {
    label: "停止波を送信",
    hint: "下から上へスワイプ",
    done: "STOP SIGNAL",
  },
  note: "研究室の合図で、全チームいっせいに送信します。",
  energy: { label: "STOP SIGNAL ENERGY  全チーム合計", percent: 42 },
} as const;

export const metadata: Metadata = {
  title: screen.title,
  description: screen.description.join(""),
};

export default async function StopSignalPage({
  params,
}: {
  params: Promise<{ team: string }>;
}) {
  const { team } = await params;
  const routes = teamRoutes(team);

  return (
    <div className="stack-page flex flex-1 flex-col">
      <PageHeading
        eyebrow={screen.eyebrow}
        title={screen.title}
        description={[...screen.description]}
      />

      <StatusStrip
        items={[
          { key: "TARGET", value: "PROXIMA b", tone: "success" as const },
          { key: "AZ", value: `${answers.target.az}°` },
          { key: "EL", value: `${answers.target.el}°` },
        ]}
      />

      <Card className="pad-card px-4">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-label font-bold tracking-[0.1em] text-text-muted">
            {screen.energy.label}
          </p>
          <p className="text-body font-bold tabular-nums text-warning">
            {screen.energy.percent}%
          </p>
        </div>
        <div
          className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-chip-alt"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={screen.energy.percent}
          aria-label={screen.energy.label}
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-warning to-danger"
            style={{ width: `${screen.energy.percent}%` }}
          />
        </div>
      </Card>

      <Card className="flex flex-col items-center gap-2 border-danger/40 px-4 py-3">
        <SwipeSend
          label={screen.button.label}
          hint={screen.button.hint}
          doneLabel={screen.button.done}
          nextHref={routes.mission3StopSignalWaiting}
        />
        <p className="text-center text-caption text-text-muted">{screen.note}</p>
      </Card>

      <div className="stack-bottom mt-auto flex flex-col">
        <MissionTimer />
      </div>
    </div>
  );
}
