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
    rows: [
      { key: "SOURCE", value: "UNKNOWN", jp: "信号源 不明" },
      { key: "OBSERVATION", value: "INTERFERENCE", jp: "観測に強い干渉" },
    ],
    target: {
      label: "再観測対象",
      point: teamId,
      status: "干渉で観測不可",
    },
    messages: [
      "信号到来方向を特定するため、",
      `観測孔 ${teamId} を再観測してください。`,
    ],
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
    description: screen.messages.join(""),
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
        <AlertEmblem className="w-[min(38%,150px)]" />
        <p className="text-caption font-bold tracking-[0.25em] text-danger">
          {screen.eyebrow}
        </p>
        <h1 className="animate-noise-flicker text-h1 font-extrabold tracking-[0.04em] text-text-strong">
          {screen.title}
          <br />
          <span className="text-danger-soft">{screen.titleAccent}</span>
        </h1>
      </div>

      <Card className="relative flex flex-col gap-3 overflow-hidden border-danger/40 px-4 py-3.5">
        <NoiseOverlay />

        <div className="relative flex flex-col gap-2.5">
          {screen.rows.map((row) => (
            <div
              key={row.key}
              className="flex items-baseline justify-between gap-3 border-b border-line-soft pb-2.5 last:border-0 last:pb-0"
            >
              <span className="shrink-0 text-caption font-bold tracking-[0.1em] text-text-muted">
                {row.key}
              </span>
              <span className="flex-1 text-right text-header font-extrabold tracking-[0.02em] text-white">
                {row.value}
              </span>
              <span className="shrink-0 text-caption font-bold text-danger-soft">
                {row.jp}
              </span>
            </div>
          ))}
        </div>

        <SunkenPanel className="relative flex items-center gap-4 border-danger/40 px-3.5 py-2.5">
          <span className="flex h-[58px] w-[58px] shrink-0 items-center justify-center rounded-chip border-2 border-danger/50 bg-danger/10 text-h1 font-extrabold text-white">
            {screen.target.point}
          </span>
          <div>
            <p className="text-caption font-bold tracking-[0.1em] text-danger-soft">
              {screen.target.label}
            </p>
            <p className="mt-0.5 text-body font-bold text-text-strong">
              観測孔 {screen.target.point}
            </p>
            <p className="text-label font-bold text-danger-soft">
              {screen.target.status}
            </p>
          </div>
        </SunkenPanel>
      </Card>

      <div className="flex flex-col items-center text-center">
        {screen.messages.map((line) => (
          <p key={line} className="text-body font-bold text-white">
            {line}
          </p>
        ))}
      </div>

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
