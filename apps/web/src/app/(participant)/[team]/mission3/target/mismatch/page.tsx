import type { Metadata } from "next";
import { teamRoutes } from "@/content/participant/routes";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import { Card, PageHeading } from "@/app/(participant)/_components/ui";
import { AntennaControls } from "../antenna-controls";

const screen = {
  tag: "Mission 3 · 座標入力",
  title: "停止信号の送信先を入力",
  source: {
    key: "発信源（逆探知結果）",
    value: "PROXIMA CENTAURI b",
    state: "IDENTIFIED",
  },
  rejected: {
    en: "TARGET MISMATCH",
    jp: "発信源と一致しません。観測装置の座標をもう一度確かめよう",
  },
  action: "照準を固定する",
} as const;

export const metadata: Metadata = {
  title: `${screen.title}（不一致）`,
  description: screen.rejected.jp,
};

export default async function TargetMismatchPage({
  params,
}: {
  params: Promise<{ team: string }>;
}) {
  const { team } = await params;
  const routes = teamRoutes(team);

  return (
    <div className="stack-page flex flex-1 flex-col">
      <PageHeading
        tag={screen.tag}
        title={screen.title}
      />

      <Card className="flex flex-col gap-4 px-4 py-3">
        <AntennaControls
          mode="mismatch"
          action={screen.action}
          mismatchHref={routes.mission3TargetMismatch}
          rejected={screen.rejected}
        />
      </Card>

      <div className="stack-bottom mt-auto flex flex-col">
        <MissionTimer />
      </div>
    </div>
  );
}
