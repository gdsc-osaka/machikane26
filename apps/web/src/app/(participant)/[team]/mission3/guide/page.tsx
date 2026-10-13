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
  SunkenPanel,
} from "@/app/(participant)/_components/ui";
import { parseTeamSegment, teamRoutes } from "@/content/participant/routes";

/** 解析状態。AR端末と同期する想定の仮の値。 */
const ANALYSIS_PERCENT = 35;

function buildScreen(teamId: string) {
  return {
    tag: "GUIDE · 逆探知の手順",
    title: "観測装置の使い方",
    description: ["干渉のなかで信号を捕まえ続ける方法です。"],
    heading: "使い方",
    steps: [
      { text: `AR端末を観測孔 ${teamId} に向けて、未知物質の反応色を確認する。` },
      { text: "反応色に対応する観測FILTERのカードをAR端末でスキャンする。" },
      { text: "同じ観測孔をもう一度観測すると、星の模様が見えるようになる。" },
      {
        text: "模様が鮮明なまま保てていると解析が進む。ぼやけると進みが止まる。",
        highlight: true,
      },
    ],
    roles: [
      { jp: "管制（机）", text: "研究資料から観測方向とFILTERを割り出す" },
      { jp: "観測（AR担当）", text: "指示された方向から未知物質を観測する" },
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

        <SunkenPanel className="mt-2 grid grid-cols-2 gap-2 px-3 py-1.5">
          {screen.roles.map((role) => (
            <div key={role.jp}>
              <p className="text-label font-bold text-accent">{role.jp}</p>
              <p className="mt-0.5 text-pretty text-label text-text">
                {role.text}
              </p>
            </div>
          ))}
        </SunkenPanel>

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
