import type { Metadata } from "next";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import { Card, PageHeading } from "@/app/(participant)/_components/ui";
import { teamRoutes } from "@/content/participant/routes";
import { SwipeSend } from "./swipe-send";
import { TargetStrip } from "./target-strip";

const screen = {
  eyebrow: "FINAL TRANSMISSION",
  title: "停止波を送信せよ",
  description: ["逆探知した座標へ、停止波を撃ち込もう。"],
  button: {
    label: "停止波を送信",
    hint: "下から上へスワイプ",
    done: "STOP SIGNAL",
  },
  note: "送信した停止波は、研究室の合図で全チームいっせいに発射されます。",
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

      <TargetStrip />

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
