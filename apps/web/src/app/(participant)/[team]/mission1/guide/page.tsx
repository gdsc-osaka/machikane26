import type { Metadata } from "next";
import {
  parseTeamSegment,
  teamRoutes,
} from "@/content/participant/routes";
import { NoteBox, SectionHeading, StepList } from "@/app/(participant)/_components/blocks";
import { BookIcon } from "@/app/(participant)/_components/icons";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import {
  ActionArea,
  Card,
  PageHeading,
  SubButton,
} from "@/app/(participant)/_components/ui";

function buildScreen(teamId: string) {
  return {
  tag: "GUIDE · 観測装置の使い方",
  title: "表面構造を観測しよう",
  description: [
    "通常の観測では見えない模様を、",
    "観測FILTERで調べることができます。",
  ],
  heading: "使い方",
  steps: [
    { text: `観測端末を観測孔 ${teamId} に向けて、未知物質の反応色を確認する。` },
    { text: "反応色に対応する観測FILTERのカードを観測端末でスキャンする。" },
    { text: "同じ観測孔をもう一度観測すると、表面の模様が見えるようになる。" },
    {
      text: "端末の角度を変えると、模様の濃さが変わる。一番はっきり見える角度を探そう。",
      highlight: true,
    },
  ],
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

export default async function GuideFilterPage({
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
      <PageHeading
        tag={screen.tag}
        title={screen.title}
        description={[...screen.description]}
      />

      <Card className="pad-card px-4">
        <SectionHeading icon={<BookIcon className="h-[17px] w-[19px]" />}>
          {screen.heading}
        </SectionHeading>

        <div className="mt-2">
          <StepList steps={screen.steps} />
        </div>

        <div className="mt-2">
          <NoteBox tone="warning">
            一番はっきり見える角度は新しい発見につながるかもしれません
          </NoteBox>
        </div>
      </Card>

      <ActionArea>
        <SubButton href={routes.mission1}>説明にもどる</SubButton>
      </ActionArea>

      <div className="stack-bottom flex flex-col">
        <MissionTimer />
      </div>
    </div>
  );
}
