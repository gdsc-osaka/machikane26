import type { Metadata } from "next";
import { NoteBox, SectionHeading } from "@/app/(participant)/_components/blocks";
import { BookIcon, TargetIcon } from "@/app/(participant)/_components/icons";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import {
  ActionArea,
  Card,
  PageHeading,
  SubButton,
  SunkenPanel,
} from "@/app/(participant)/_components/ui";
import { parseTeamSegment, teamRoutes } from "@/content/participant/routes";

function buildScreen(teamId: string) {
  return {
    tag: "Mission 1 · 初回観測",
    title: "現在の調査状況",
    description: ["研究室システムからの指示を確認しよう。"],
    taskHeading: "いまやること",
    taskLines: [
      `担当の観測孔 ${teamId} をAR端末で観測し、未知物質の反応色を確かめよう。`,
      "反応色に対応する観測FILTERをスキャンすると、表面の模様が見えるようになる。",
      "端末の角度を変えながら、模様が一番はっきり見える条件を探そう。",
    ],
    point: { label: "担当観測孔", name: teamId },
    note: "観測結果はAR端末側に記録されます。このページで入力する必要はありません。",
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

function PointBracket({ name }: { name: string }) {
  return (
    <div className="relative flex h-[66px] w-[66px] items-center justify-center">
      <svg viewBox="0 0 66 66" className="absolute inset-0" aria-hidden>
        <g
          stroke="var(--color-accent)"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        >
          <path d="M1 10 L1 1 L10 1" />
          <path d="M1 56 L1 65 L10 65" />
          <path d="M65 10 L65 1 L56 1" />
          <path d="M65 56 L65 65 L56 65" />
        </g>
      </svg>
      <span className="text-display font-extrabold tracking-[0.03em] text-text-strong">
        {name}
      </span>
    </div>
  );
}

export default async function Mission1Page({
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

      <Card className="stack-card pad-card flex flex-col px-4">
        <SectionHeading icon={<TargetIcon className="h-[21px] w-[21px]" />}>
          {screen.taskHeading}
        </SectionHeading>

        <SunkenPanel className="flex items-center gap-4 px-3 py-2">
          <PointBracket name={screen.point.name} />
          <div>
            <p className="text-caption font-bold tracking-[0.1em] text-text-muted">
              {screen.point.label}
            </p>
            <p className="mt-0.5 text-body font-bold text-text-strong">
              観測孔 {screen.point.name}
            </p>
          </div>
        </SunkenPanel>

        <ol className="flex flex-col gap-1.5">
          {screen.taskLines.map((line, index) => (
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
      </Card>

      <NoteBox>{screen.note}</NoteBox>

      <ActionArea>
        <SubButton
          href={routes.mission1Guide}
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
