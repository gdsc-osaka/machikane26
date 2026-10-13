import type { Metadata } from "next";
import { WaitingDots } from "@/app/(participant)/_components/indicators";
import { MatterIllust } from "@/app/(participant)/_components/matter-illust";
import { NoteBox, SectionHeading } from "@/app/(participant)/_components/blocks";
import { TargetIcon } from "@/app/(participant)/_components/icons";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import { Card, PageHeading, StatusChip } from "@/app/(participant)/_components/ui";

const screen = {
  tag: "Mission 1 · まとめ",
  title: "観測データの解析結果",
  description: ["全4地点のデータから、", "未知物質の性質が判明しました。"],
  chip: "ANALYSIS COMPLETE",
  illustLabels: ["波長 A", "未知物質", "波長 B"] as [string, string, string],
  heading: "研究結果",
  results: [
    "未知物質の表面の模様は、観測する波長と角度によって見え方が変わることが確認された。",
    "外部からの信号に反応している可能性がある。",
  ],
  footnote: "※ 複数の波長を組み合わせた観測は未実施。",
  waiting: "研究室からの次の指示を待っています",
    note: "次の調査は研究室システムから指示されます。このままお待ちください。",
} as const;

export const metadata: Metadata = {
  title: screen.title,
  description: screen.description.join(""),
};

export default function AnalysisResultPage() {

  return (
    <div className="stack-page flex flex-1 flex-col">
      <PageHeading
        tag={screen.tag}
        title={screen.title}
        description={[...screen.description]}
      />

      <Card className="flex flex-col gap-3 px-4 py-3">
        <div className="flex justify-center">
          <StatusChip tone="success">{screen.chip}</StatusChip>
        </div>

        <MatterIllust labels={screen.illustLabels} className="w-full" />

        <SectionHeading icon={<TargetIcon className="h-[21px] w-[21px]" />}>
          {screen.heading}
        </SectionHeading>

        <div className="flex flex-col gap-2">
          {screen.results.map((line) => (
            <p
              key={line}
              className="text-pretty text-body font-medium tracking-[0.03em] text-text-strong"
            >
              {line}
            </p>
          ))}
        </div>

        <NoteBox>{screen.footnote}</NoteBox>
      </Card>

      <div className="flex flex-col items-center gap-3">
        <WaitingDots />
        <p className="text-body font-medium text-text">{screen.waiting}</p>
      </div>

      <NoteBox>{screen.note}</NoteBox>

      <div className="stack-bottom mt-auto flex flex-col">
        <MissionTimer />
      </div>
    </div>
  );
}
