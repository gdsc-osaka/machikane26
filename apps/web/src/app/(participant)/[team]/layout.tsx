import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import {
  TEAM_SEGMENTS,
  parseTeamSegment,
} from "@/content/participant/routes";

/** teamA 〜 teamD の4つだけを静的生成する */
export function generateStaticParams() {
  return TEAM_SEGMENTS.map((team) => ({ team }));
}

export default async function TeamLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ team: string }>;
}) {
  const { team } = await params;
  if (!parseTeamSegment(team)) notFound();

  return <>{children}</>;
}
