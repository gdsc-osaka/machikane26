"use client";

import { useParams } from "next/navigation";
import { teamRoutes } from "@/content/participant/routes";

/** 現在のURLからチームセグメント（teamA 〜 teamD）を取り出す */
export function useTeamSegment(): string {
  const params = useParams<{ team?: string }>();
  return params.team ?? "";
}

/** 現在のチームに紐づくURL一覧 */
export function useTeamRoutes() {
  return teamRoutes(useTeamSegment());
}
