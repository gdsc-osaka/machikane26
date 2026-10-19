import type { Metadata } from "next";
import { sensitivityOptions, wavelengthOptions } from "@/content/participant/answers";
import { parseTeamSegment, teamRoutes } from "@/content/participant/routes";
import { AlertStrip } from "@/app/(participant)/_components/blocks";
import { BookIcon } from "@/app/(participant)/_components/icons";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import {
  ActionArea,
  PageHeading,
  SubButton,
  SunkenPanel,
} from "@/app/(participant)/_components/ui";
import { SettingsForm } from "./settings-form";

const screen = {
  alert: {
    label: "EXTERNAL SIGNAL INTERFERENCE",
    sub: "未知信号による干渉が発生中",
  },
  tag: "Mission 2 · 観測設定",
  title: "観測波長と感度を設定",
  wavelength: {
    heading: "観測波長",
    marks: wavelengthOptions.map(String),
  },
  sensitivity: {
    heading: "感度",
    options: sensitivityOptions.map((label) => ({ label })),
  },
  targetLabel: "再観測対象",
  waitTitle: "研究室システムで照合しました",
} as const;

export const metadata: Metadata = {
  title: screen.title,
  description: "観測波長と感度を選び、未知信号の干渉を解除する。",
};

export default async function Mission2SettingsPage({
  params,
}: {
  params: Promise<{ team: string }>;
}) {
  const { team } = await params;
  const routes = teamRoutes(team);
  const point = parseTeamSegment(team) ?? "A";

  return (
    <div className="stack-page flex flex-1 flex-col">
      <AlertStrip label={screen.alert.label} sub={screen.alert.sub} />

      <PageHeading
        tag={screen.tag}
        title={screen.title}
      />

      <SunkenPanel className="flex items-center gap-3 border-danger/40 px-3 py-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-chip border-2 border-danger/50 bg-danger/10 text-header font-extrabold text-white">
          {point}
        </span>
        <div className="min-w-0">
          <p className="text-label font-bold tracking-[0.1em] text-danger-soft">
            {screen.targetLabel}
          </p>
          <p className="text-body font-bold text-text-strong">
            観測孔 {point} を観測しながら設定しよう
          </p>
        </div>
      </SunkenPanel>

      <SettingsForm
        wavelength={screen.wavelength}
        sensitivity={screen.sensitivity}
        waitTitle={screen.waitTitle}
      />

      <ActionArea>
        <SubButton
          href={routes.mission2Guide}
          icon={<BookIcon className="h-[15px] w-[17px]" />}
        >
          観測装置使用ガイド
        </SubButton>
      </ActionArea>

      <div className="stack-bottom flex flex-col">
        <MissionTimer />
      </div>
    </div>
  );
}
