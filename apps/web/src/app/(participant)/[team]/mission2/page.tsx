import type { Metadata } from "next";
import { AlertStrip } from "@/app/(participant)/_components/blocks";
import { TargetIcon } from "@/app/(participant)/_components/icons";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import { NoiseOverlay } from "@/app/(participant)/_components/noise-overlay";
import {
  ActionArea,
  Card,
  PrimaryButton,
  SunkenPanel,
} from "@/app/(participant)/_components/ui";
import { AlertEmblem } from "@/app/(participant)/_components/alert-emblem";
import { parseTeamSegment, teamRoutes } from "@/content/participant/routes";

function buildScreen(teamId: string) {
  return {
    alert: {
      label: "EXTERNAL SIGNAL INTERFERENCE",
      sub: "未知信号による干渉が発生中",
    },
    eyebrow: "WARNING",
    title: "EXTERNAL SIGNAL",
    titleAccent: "DETECTED",
    target: {
      label: "再観測対象",
      point: teamId,
      message: "信号の来た方向を特定するため、観測設定を変えてから再観測しよう。",
    },
    action: "観測設定を開く",
  } as const;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ team: string }>;
}): Promise<Metadata> {
  const { team } = await params;
  const screen = buildScreen(parseTeamSegment(team) ?? "A");
  return {
    title: "EXTERNAL SIGNAL",
    description: `観測孔 ${screen.target.point}：${screen.target.message}`,
  };
}

export default async function SignalReceivedPage({
  params,
}: {
  params: Promise<{ team: string }>;
}) {
  const { team } = await params;
  const teamId = parseTeamSegment(team) ?? "A";
  const screen = buildScreen(teamId);
  const routes = teamRoutes(team);

  return (
    <div className="stack-page flex flex-1 flex-col">
      <AlertStrip label={screen.alert.label} sub={screen.alert.sub} />

      <div className="flex flex-col items-center gap-1 text-center">
        <AlertEmblem className="w-[min(26%,104px)]" />
        <p className="text-caption font-bold tracking-[0.25em] text-danger">
          {screen.eyebrow}
        </p>
        <h1 className="animate-noise-flicker text-header font-extrabold tracking-[0.04em] text-text-strong">
          {screen.title}
          <br />
          <span className="text-danger-soft">{screen.titleAccent}</span>
        </h1>
      </div>

      <Card className="relative flex flex-col gap-3 overflow-hidden border-danger/40 px-4 py-3.5">
        <NoiseOverlay />

        <SunkenPanel className="relative flex items-center gap-4 border-danger/40 px-3.5 py-2.5">
          <span className="flex h-[64px] w-[64px] shrink-0 items-center justify-center rounded-chip border-2 border-danger/60 bg-danger/15 text-display font-extrabold text-white">
            {screen.target.point}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-caption font-bold tracking-[0.1em] text-danger-soft">
              {screen.target.label}
            </p>
            <p className="mt-0.5 text-header font-extrabold text-text-strong">
              観測孔 {screen.target.point}
            </p>
            <p className="mt-1 text-pretty text-caption font-medium text-text">
              {screen.target.message}
            </p>
          </div>
        </SunkenPanel>
      </Card>

      <ActionArea>
        <PrimaryButton
          href={routes.mission2Settings}
          icon={<TargetIcon className="h-[26px] w-[26px]" />}
          compact
        >
          {screen.action}
        </PrimaryButton>
      </ActionArea>

      <div className="stack-bottom flex flex-col">
        <MissionTimer />
      </div>
    </div>
  );
}
