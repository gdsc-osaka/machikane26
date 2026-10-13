import type { Metadata } from "next";
import { NoteBox, StatusStrip } from "@/app/(participant)/_components/blocks";
import { WaitingDots } from "@/app/(participant)/_components/indicators";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import {
  Card,
  PageHeading,
  StatusChip,
  SunkenPanel,
} from "@/app/(participant)/_components/ui";
import { parseTeamSegment } from "@/content/participant/routes";

function buildScreen(teamId: string) {
  return {
    eyebrow: "INTERFERENCE CLEARED",
    title: "ノイズの除去に成功",
    description: [
      "観測波長と同期タイミングが信号と一致し、",
      "干渉が取り除かれました。",
    ],
    status: [
      { key: "観測波長", value: "470nm" },
      { key: "同期", value: "SYNC 3" },
      { key: "干渉", value: "解除", tone: "success" as const },
    ],
    pattern: {
      key: "星の模様 × 未知信号",
      value: "RESPONDING",
      lines: [
        `観測孔 ${teamId} の表面に、小謎で見えていたものと同じ星の模様が現れた。`,
        "その模様が、未知信号に強く反応している。",
      ],
    },
    waiting: "研究室からの次の指示を待っています",
    note: "次の調査は研究室システムから指示されます。このままお待ちください。",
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

export default async function Mission2CompletePage({
  params,
}: {
  params: Promise<{ team: string }>;
}) {
  const { team } = await params;
  const screen = buildScreen(parseTeamSegment(team) ?? "A");

  return (
    <div className="stack-page flex flex-1 flex-col">
      <PageHeading
        eyebrow={screen.eyebrow}
        title={screen.title}
        description={[...screen.description]}
      />

      <StatusStrip items={screen.status} />

      <Card className="flex flex-col gap-2 border-success/40 px-4 py-2.5">
        <SunkenPanel className="px-3 py-2">
          <div className="flex items-center justify-between gap-3">
            <p className="text-caption font-bold text-text-muted">
              {screen.pattern.key}
            </p>
            <StatusChip tone="success">{screen.pattern.value}</StatusChip>
          </div>
          <div className="mt-1.5 flex flex-col gap-1">
            {screen.pattern.lines.map((line) => (
              <p
                key={line}
                className="text-pretty text-body font-medium text-text"
              >
                {line}
              </p>
            ))}
          </div>
        </SunkenPanel>

        <div className="flex items-center justify-center gap-2.5 py-1">
          <WaitingDots />
          <p className="text-caption font-bold text-white">{screen.waiting}</p>
        </div>
      </Card>

      <NoteBox>{screen.note}</NoteBox>

      <div className="stack-bottom mt-auto flex flex-col">
        <MissionTimer />
      </div>
    </div>
  );
}
