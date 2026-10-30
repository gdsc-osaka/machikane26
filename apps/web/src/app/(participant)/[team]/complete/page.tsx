import type { Metadata } from "next";
import { parseTeamSegment } from "@/content/participant/routes";
import { AfterStoryLink } from "./after-story-link";
import { ClearTime } from "./clear-time";
import { CompletionState } from "./completion-state";
import { BalancedContent, Card, PageHeading, SunkenPanel } from "@/app/(participant)/_components/ui";

function buildScreen(teamId: string) {
  return {
  eyebrow: "MISSION COMPLETE",
  title: "未知信号の停止に成功！",
  description: ["研究室は正常な状態に戻りました。"],
  rows: [
    { label: "STOP SIGNAL DELIVERED", value: "PROXIMA b" },
    { label: "UNKNOWN SIGNAL TERMINATED", value: "OK" },
    { label: "SYSTEM STABILIZED", value: "OK" },
  ],
  clearTimeLabel: `クリアタイム（チーム ${teamId}）`,
  thanks: ["ご協力ありがとうございました、", "臨時研究員のみなさん。"],
  } as const;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ team: string }>;
}): Promise<Metadata> {
  const { team } = await params;
  return {
  title: "セッション結果 | PROXIMA b",
  description: `チーム ${parseTeamSegment(team) ?? "A"} のセッション結果を表示します。`,
  };
}

export default async function MissionCompletePage({
  params,
}: {
  params: Promise<{ team: string }>;
}) {
  const { team } = await params;
  const teamId = parseTeamSegment(team) ?? "A";
  const screen = buildScreen(teamId);

  return (
    <div className="flex flex-1 flex-col">
      <CompletionState>
       <BalancedContent>
        <PageHeading
          eyebrow={screen.eyebrow}
          title={screen.title}
          description={[...screen.description]}
          align="center"
        />

        <Card className="flex flex-col gap-3 border-success/40 px-4 py-3">
          {screen.rows.map((row) => (
            <div
              key={row.label}
              className="flex items-baseline justify-between gap-3 border-b border-line-soft pb-3 last:border-0 last:pb-0"
            >
              <span className="text-label font-bold tracking-[0.08em] text-white">
                {row.label}
              </span>
              <span className="text-sub font-bold text-success">{row.value}</span>
            </div>
          ))}

          <SunkenPanel className="flex items-center justify-between px-4 py-3">
            <span className="text-caption text-text-muted">
              {screen.clearTimeLabel}
            </span>
            <span className="text-header font-bold tabular-nums text-white">
              <ClearTime />
            </span>
          </SunkenPanel>
        </Card>

        <div className="flex flex-col items-center gap-1 text-center">
          {screen.thanks.map((line) => (
            <p key={line} className="text-body font-bold text-text-strong">
              {line}
            </p>
          ))}
        </div>

        <AfterStoryLink />
       </BalancedContent>
      </CompletionState>
    </div>
  );
}
