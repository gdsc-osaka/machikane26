import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import {
  ConnectionOverlay,
  DevPanel,
  ParticipantGameProvider,
  StageGuard,
  StopWaveOverlay,
} from "@/features/participant";
import {
  TEAM_SEGMENTS,
  parseTeamSegment,
} from "@/content/participant/routes";

/** teamA 〜 teamD の4つだけを静的生成する */
export function generateStaticParams() {
  return TEAM_SEGMENTS.map((team) => ({ team }));
}

/**
 * チーム配下の画面の共通部分。Game Server との接続をここで1本だけ保ち、
 * Server の状態に合わない画面を開いていたら正しい画面へ移す。
 */
export default async function TeamLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ team: string }>;
}) {
  const { team } = await params;
  const teamId = parseTeamSegment(team);
  if (!teamId) notFound();

  return (
    <ParticipantGameProvider teamId={teamId}>
      <StageGuard segment={team} />
      <div id="participant-stage-content" className="contents">{children}</div>
      <StopWaveOverlay />
      <ConnectionOverlay />
      <DevPanel />
    </ParticipantGameProvider>
  );
}
