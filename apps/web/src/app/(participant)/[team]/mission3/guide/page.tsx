import type { Metadata } from "next";
import { AnalysisMeter } from "@/app/(participant)/_components/analysis-meter";
import {
  NoteBox,
  SectionHeading,
  StepList,
} from "@/app/(participant)/_components/blocks";
import { BookIcon } from "@/app/(participant)/_components/icons";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import {
  ActionArea,
  Card,
  PageHeading,
  SubButton,
} from "@/app/(participant)/_components/ui";
import { parseTeamSegment, teamRoutes } from "@/content/participant/routes";

/** 解析状態。観測端末と同期する想定の仮の値。 */
const ANALYSIS_PERCENT = 35;

function buildScreen(teamId: string) {
  return {
    tag: "GUIDE · 逆探知の手順",
    title: "観測装置の使い方",
    description: ["干渉のなかで信号を捕まえ続ける方法です。"],
    heading: "使い方",
    steps: [
      { text: `観測端末を観測孔 ${teamId} に向けて、未知物質の反応色を確認する。` },
      { text: "反応色に対応する観測FILTERのカードを観測端末でスキャンする。" },
      { text: "同じ観測孔をもう一度観測すると、星の模様が見えるようになる。" },
      {
        text: "模様が鮮明なまま保てていると解析が進む。ぼやけると進みが止まる。",
        highlight: true,
      },
    ],
    hint: "正しい方向やFILTERはここには表示されません。研究資料から導き出そう。",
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
    title: screen.title,
    description: screen.description.join(""),
  };
}

export default async function Mission3GuidePage({
  params,
}: {
  params: Promise<{ team: string }>;
}) {
  const { team } = await params;
  const screen = buildScreen(parseTeamSegment(team) ?? "A");
  const routes = teamRoutes(team);

  return (
    <div className="stack-page flex flex-1 flex-col">
      <PageHeading
        tag={screen.tag}
        title={screen.title}
        description={[...screen.description]}
      />

      <AnalysisMeter percent={ANALYSIS_PERCENT} />

      <Card className="pad-card px-4">
        <SectionHeading icon={<BookIcon className="h-[17px] w-[19px]" />}>
          {screen.heading}
        </SectionHeading>

        <div className="mt-2">
          <StepList steps={screen.steps} />
        </div>

        <div className="mt-2">
          <NoteBox tone="warning">{screen.hint}</NoteBox>
        </div>
      </Card>

      <ActionArea>
        <SubButton href={routes.mission3}>説明にもどる</SubButton>
      </ActionArea>

      <div className="stack-bottom flex flex-col">
        <MissionTimer />
      </div>
    </div>
  );
}
