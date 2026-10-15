import type { Metadata } from "next";
import { NoteBox } from "@/app/(participant)/_components/blocks";
import { WaitingDots } from "@/app/(participant)/_components/indicators";
import { MissionTimer } from "@/app/(participant)/_components/mission-timer";
import {
  Card,
  PageHeading,
  StatusChip,
  SunkenPanel,
} from "@/app/(participant)/_components/ui";
import { TEAM_IDS, parseTeamSegment } from "@/content/participant/routes";

const screen = {
  eyebrow: "TRANSMISSION SENT",
  title: "停止波を送信しました",
  description: ["ほかのチームの送信を待っています。"],
  teamsLabel: "各チームの送信状況",
  sent: "送信済み",
  pending: "送信待ち",
  waiting: "全チームがそろうと、停止波が発射されます",
  note: "このままお待ちください。画面は閉じないでください。",
  timerLabel: "残り時間",
} as const;

export const metadata: Metadata = {
  title: screen.title,
  description: screen.description.join(""),
};

export default async function StopSignalWaitingPage({
  params,
}: {
  params: Promise<{ team: string }>;
}) {
  const { team } = await params;
  const teamId = parseTeamSegment(team) ?? "A";
  // 他チームの状況は研究室システムと同期する想定。いまは自チームだけ送信済みにしている。
  const teams = TEAM_IDS.map((id) => ({ id, sent: id === teamId }));

  return (
    <div className="stack-page flex flex-1 flex-col">
      <PageHeading
        eyebrow={screen.eyebrow}
        title={screen.title}
        description={[...screen.description]}
        align="center"
      />

      <Card className="flex flex-col gap-2 border-success/40 px-4 py-3">
        <p className="text-caption font-bold tracking-[0.1em] text-accent">
          {screen.teamsLabel}
        </p>
        <ul className="grid grid-cols-2 gap-2">
          {teams.map((item) => (
            <li key={item.id}>
              <SunkenPanel
                className={`flex items-center justify-between gap-2 px-3 py-2 ${
                  item.sent ? "border-success/50" : ""
                }`}
              >
                <span className="text-body font-bold text-text-strong">
                  チーム {item.id}
                </span>
                {item.sent ? (
                  <StatusChip tone="success">{screen.sent}</StatusChip>
                ) : (
                  <span className="text-label font-bold text-text-faint">
                    {screen.pending}
                  </span>
                )}
              </SunkenPanel>
            </li>
          ))}
        </ul>
      </Card>

      <div className="flex flex-col items-center gap-3 text-center">
        <WaitingDots label={screen.waiting} />
        <p className="text-body font-medium text-text">{screen.waiting}</p>
      </div>

      <NoteBox>{screen.note}</NoteBox>

      <div className="stack-bottom mt-auto flex flex-col">
        <MissionTimer label={screen.timerLabel} stopped />
      </div>
    </div>
  );
}
