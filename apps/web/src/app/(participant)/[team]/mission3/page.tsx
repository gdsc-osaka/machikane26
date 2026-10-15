import type { Metadata } from "next";
import { AnalysisMeter } from "@/app/(participant)/_components/analysis-meter";
import { NoteBox, SectionHeading } from "@/app/(participant)/_components/blocks";
import { BookIcon, TargetIcon } from "@/app/(participant)/_components/icons";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import { ActionArea, Card, PageHeading, SubButton } from "@/app/(participant)/_components/ui";
import { parseTeamSegment, teamRoutes } from "@/content/participant/routes";

/** 解析状態。観測端末と同期する想定の仮の値。 */
const ANALYSIS_PERCENT = 35;

function buildScreen(teamId: string) {
  return {
    tag: "Mission 3 · 逆探知",
    title: "信号の発信源を逆探知せよ",
    description: ["未知物質を検出器として使い、信号が来た方向を突き止めよう。"],
    heading: "いまやること",
    steps: [
      `研究資料から観測方向を割り出し、その方角・角度から観測孔 ${teamId} を観測する。`,
      "観測FILTERを変え、星の模様が一番鮮明になる条件を探す。",
    ],
    meterHint: "解析状態が 100% になると、発信源の座標を入力できます。",
    interference: "干渉を受けると解析状態が少しずつ下がる。下がり始めたら、FILTERや角度を変えて、模様が鮮明に見える条件を探し直そう。",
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

export default async function Mission3Page({
  params,
}: {
  params: Promise<{ team: string }>;
}) {
  const { team } = await params;
  const teamId = parseTeamSegment(team) ?? "A";
  const screen = buildScreen(teamId);
  const routes = teamRoutes(team);
  const unlocked = ANALYSIS_PERCENT >= 100;

  return (
    <div className="stack-page flex flex-1 flex-col">
      <PageHeading
        tag={screen.tag}
        title={screen.title}
        description={[...screen.description]}
      />

      <AnalysisMeter percent={ANALYSIS_PERCENT} hint={screen.meterHint} />

      <Card className="stack-card pad-card flex flex-col px-4">
        <SectionHeading icon={<TargetIcon className="h-[21px] w-[21px]" />}>
          {screen.heading}
        </SectionHeading>

        <ol className="flex flex-col gap-1.5">
          {screen.steps.map((line, index) => (
            <li key={line} className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-accent/40 bg-surface-sunken text-caption font-bold text-accent">
                {index + 1}
              </span>
              <p className="flex-1 text-pretty pt-0.5 text-body font-medium tracking-[0.03em] text-text">
                {line}
              </p>
            </li>
          ))}
        </ol>

        <NoteBox tone="warning">{screen.interference}</NoteBox>
      </Card>

      <ActionArea>
        <div className="flex justify-center gap-2.5">
          <SubButton
            href={routes.mission3Guide}
            icon={<BookIcon className="h-[15px] w-[17px]" />}
          >
            観測装置使用ガイド
          </SubButton>
          {unlocked ? (
            <SubButton href={routes.mission3Target}>
              座標を入力する
            </SubButton>
          ) : null}
        </div>
      </ActionArea>

      <div className="stack-bottom flex flex-col">
        <MissionTimer />
      </div>
    </div>
  );
}
