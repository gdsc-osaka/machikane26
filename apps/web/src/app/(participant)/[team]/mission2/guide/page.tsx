import type { Metadata } from "next";
import { teamRoutes } from "@/content/participant/routes";
import { AlertStrip, NoteBox, StepList } from "@/app/(participant)/_components/blocks";
import { TargetIcon } from "@/app/(participant)/_components/icons";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import { ActionArea, Card, PageHeading, SubButton } from "@/app/(participant)/_components/ui";

const screen = {
  alert: {
    label: "EXTERNAL SIGNAL INTERFERENCE",
    sub: "未知信号による干渉が発生中",
  },
  tag: "EMERGENCY GUIDE",
  title: "緊急時 観測装置使用ガイド",
  description: ["干渉を受けている間の観測方法です。"],
  sections: [
    {
      jp: "観測波長",
      text: "観測に使う光の波長。信号と同じ波長に合わせると、干渉の影響を抑えられる。",
    },
    {
      jp: "同期タイミング",
      text: "観測を行うタイミングを、信号の周期に合わせる設定。4つの候補から選ぶ。",
    },
  ],
  howTo: { jp: "操作方法" },
  steps: [
    { text: "設定画面で、観測波長を選ぶ。" },
    { text: "同じ画面で、同期タイミングを選ぶ。" },
    { text: "指定された観測孔を、AR端末でもう一度観測する。" },
  ],
  hint: "正しい値はここには表示されません。研究資料から導き出そう。",
} as const;

export const metadata: Metadata = {
  title: screen.title,
  description: screen.description.join(""),
};

export default async function GuideEmergencyPage({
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

      <Card className="stack-card pad-card flex flex-col px-4">
        {screen.sections.map((section) => (
          <div key={section.jp}>
            <h2 className="text-header font-bold text-text-strong">
              {section.jp}
            </h2>
            <p className="mt-2 text-pretty text-body font-medium tracking-[0.03em] text-text">
              {section.text}
            </p>
          </div>
        ))}

        <div className="border-t border-line-soft pt-4">
          <h2 className="mb-3 text-header font-bold text-text-strong">
            {screen.howTo.jp}
          </h2>
          <StepList steps={screen.steps} tone="warning" />
        </div>

        <NoteBox tone="warning">{screen.hint}</NoteBox>
      </Card>

      <ActionArea>
        <SubButton
          href={routes.mission2Settings}
          icon={<TargetIcon className="h-[17px] w-[17px]" />}
        >
          観測設定にもどる
        </SubButton>
      </ActionArea>

      <div className="stack-bottom flex flex-col">
        <MissionTimer />
      </div>
    </div>
  );
}
