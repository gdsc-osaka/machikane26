import type { Metadata } from "next";
import { teamRoutes } from "@/content/participant/routes";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import { Card, PageHeading } from "@/app/(participant)/_components/ui";
import { AntennaControls } from "../antenna-controls";

const screen = {
  tag: "Mission 3 · 座標入力",
  title: "停止信号の送信先を入力",
  description: ["逆探知で得た座標へ、アンテナを向けよう。"],
  source: {
    key: "発信源（逆探知結果）",
    value: "PROXIMA CENTAURI b",
    state: "IDENTIFIED",
  },
  rejected: {
    en: "TARGET MISMATCH",
    jp: "発信源と一致しません。座標を確認しよう",
  },
  action: "照準を固定する",
  note: "緑の「確定」が付いた項目は合っています。赤い項目だけ調整してください。",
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
        description={[...screen.description]}
      />

      <Card className="flex flex-col gap-4 border-danger/40 px-4 py-3">
        <div
          role="alert"
          className="rounded-chip border border-danger/50 bg-danger/10 px-4 py-3 text-center"
        >
          <p className="text-caption font-bold tracking-[0.12em] text-danger">
            {screen.rejected.en}
          </p>
          <p className="text-pretty text-label font-bold text-danger-soft">
            {screen.rejected.jp}
          </p>
        </div>

        <AntennaControls
          mode="mismatch"
          action={screen.action}
          successHref={routes.mission3StopSignal}
          failureHref={routes.mission3TargetMismatch}
        />
      </Card>

      <div className="stack-bottom mt-auto flex flex-col">
        <MissionTimer />
      </div>
    </div>
  );
}
