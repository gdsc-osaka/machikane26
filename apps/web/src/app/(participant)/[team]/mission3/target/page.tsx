import type { Metadata } from "next";
import { teamRoutes } from "@/content/participant/routes";
import { NoteBox } from "@/app/(participant)/_components/blocks";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import {
  Card,
  PageHeading,
  StatusChip,
  SunkenPanel,
} from "@/app/(participant)/_components/ui";
import { AntennaControls } from "./antenna-controls";

const screen = {
  tag: "Mission 3 · 座標入力",
  title: "停止信号の送信先を入力",
  description: ["逆探知で得た座標へ、アンテナを向けよう。"],
  source: {
    key: "発信源（逆探知結果）",
    value: "PROXIMA CENTAURI b",
    state: "IDENTIFIED",
  },
  action: "照準を固定する",
  note: "観測端末が読み上げた AZ（方位）と EL（仰角）を入力してください。両方が正しいと TARGET LOCKED になります。",
} as const;

export const metadata: Metadata = {
  title: screen.title,
  description: screen.description.join(""),
};

export default async function TargetInputPage({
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

      <Card className="stack-card pad-card flex flex-col px-4">
        <SunkenPanel className="flex items-center justify-between gap-3 px-3 py-1.5">
          <div>
            <p className="text-label font-bold tracking-[0.08em] text-text-muted">
              {screen.source.key}
            </p>
            <p className="mt-0.5 text-sub font-bold text-white">
              {screen.source.value}
            </p>
          </div>
          <StatusChip tone="success">{screen.source.state}</StatusChip>
        </SunkenPanel>

        <AntennaControls
          action={screen.action}
          successHref={routes.mission3StopSignal}
          failureHref={routes.mission3TargetMismatch}
        />
      </Card>

      <NoteBox>{screen.note}</NoteBox>

      <div className="stack-bottom mt-auto flex flex-col">
        <MissionTimer />
      </div>
    </div>
  );
}
