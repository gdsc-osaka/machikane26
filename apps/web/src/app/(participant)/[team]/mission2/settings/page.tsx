import type { Metadata } from "next";
import { teamRoutes } from "@/content/participant/routes";
import { AlertStrip } from "@/app/(participant)/_components/blocks";
import { BookIcon } from "@/app/(participant)/_components/icons";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import { ActionArea, PageHeading, SubButton } from "@/app/(participant)/_components/ui";
import { SettingsForm } from "./settings-form";

const screen = {
  alert: {
    label: "EXTERNAL SIGNAL INTERFERENCE",
    sub: "未知信号による干渉が発生中",
  },
  tag: "Mission 2 · 観測設定",
  title: "観測波長と感度を設定",
  description: ["研究資料から導いた値を選んでください。"],
  wavelength: {
    heading: "観測波長",
    marks: ["400", "470", "530", "620"],
    note: "選ぶとすぐに研究室システムへ反映されます",
  },
  // 選択肢は仮。企画側のドキュメント更新後に差し替える
  sensitivity: {
    heading: "感度",
    options: [
      { label: "感度 1" },
      { label: "感度 2" },
      { label: "感度 3" },
      { label: "感度 4" },
    ],
  },
  waitTitle: "信号との一致を確認中",
  waitText: "波長と感度が信号と一致すると、干渉が解除されます。",
} as const;

export const metadata: Metadata = {
  title: screen.title,
  description: screen.description.join(""),
};

export default async function Mission2SettingsPage({
  params,
}: {
  params: Promise<{ team: string }>;
}) {
  const { team } = await params;
  const routes = teamRoutes(team);

  return (
    <div className="stack-page flex flex-1 flex-col">
      <AlertStrip label={screen.alert.label} sub={screen.alert.sub} />

      <PageHeading
        tag={screen.tag}
        title={screen.title}
        description={[...screen.description]}
      />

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
