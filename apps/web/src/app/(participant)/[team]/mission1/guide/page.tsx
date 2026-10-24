import type { Metadata } from "next";
import {
  parseTeamSegment,
  teamRoutes,
} from "@/content/participant/routes";
import { SectionHeading, StepList } from "@/app/(participant)/_components/blocks";
import { BookIcon } from "@/app/(participant)/_components/icons";
import {
  BalancedContent,
  Card,
  PageHeading,
  SubButton,
} from "@/app/(participant)/_components/ui";

function buildScreen(teamId: string) {
  return {
  tag: "GUIDE · 観測装置の使い方",
  title: "未知物質を観測しよう",
  description: [
    "通常の観測では分からない反応を、",
    "観測FILTERで調べることができます。",
  ],
  heading: "使い方",
  steps: [
    { text: `観測端末を観測孔 ${teamId} に向けて、未知物質の反応色を確認する。` },
    { text: "反応色に対応する観測FILTERのカードを観測端末でスキャンする。" },
    { text: "同じ観測孔をもう一度観測すると、物質が光って見えるようになる。" },
    {
      text: "端末の角度を変えると、光の強さが変わる。いちばん強く輝く角度を探そう。",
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

      {/* 手順カードと戻るボタンをひとまとまりにして、余った空間の中ほどに置く（ボタンだけが離れて浮かないように） */}
      <BalancedContent>
        <Card className="pad-card px-4">
          <SectionHeading icon={<BookIcon className="h-[17px] w-[19px]" />}>
            {screen.heading}
          </SectionHeading>

          <div className="mt-2">
            <StepList steps={screen.steps} />
          </div>
        </Card>

        <SubButton href={routes.mission1} back>
          説明にもどる
        </SubButton>
      </BalancedContent>
    </div>
  );
}
