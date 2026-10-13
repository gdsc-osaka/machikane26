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
  SunkenPanel,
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
    { text: `AR端末を観測孔 ${teamId} に向けて、未知物質の反応色を確認する。` },
    { text: "反応色に対応する観測FILTERのカードをAR端末でスキャンする。" },
    { text: "同じ観測孔をもう一度観測すると、表面の模様が見えるようになる。" },
    {
      text: "端末の角度を変えると、模様の濃さが変わる。一番はっきり見える角度を探そう。",
      highlight: true,
    },
  ],
  example: {
    label: "例",
    pairs: [
      { key: "COLOR", value: "BLUE" },
      { key: "FILTER", value: "BLUE" },
      { key: "ANGLE", value: "—" },
      { key: "PATTERN", value: "—" },
    ],
  },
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

        <SunkenPanel className="mt-2 px-3 py-1.5">
          <p className="text-caption font-bold tracking-[0.1em] text-accent">
            {screen.example.label}
          </p>
          <dl className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1">
            {screen.example.pairs.map((pair) => (
              <div key={pair.key} className="flex items-baseline justify-between">
                <dt className="text-label font-bold tracking-[0.1em] text-text-muted">
                  {pair.key}
                </dt>
                <dd className="text-sub font-bold text-text-strong">
                  {pair.value}
                </dd>
              </div>
            ))}
          </dl>
        </SunkenPanel>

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
