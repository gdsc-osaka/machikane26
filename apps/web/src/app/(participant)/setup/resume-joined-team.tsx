"use client";

import { useSyncExternalStore } from "react";
import { PrimaryButton } from "@/app/(participant)/_components/ui";
import { readJoinedTeam } from "@/features/participant";
import { teamRoutes, teamSegment } from "@/content/participant/routes";

const noSubscribe = () => () => {};

/**
 * この端末で参加登録済みなら、そのチームの画面へ戻るボタンを出す。
 * 開いた画面が違うチームでも、接続後は Cookie から Server が決めたチームの画面へ移る（StageGuard）。
 */
export function ResumeJoinedTeam({ label }: { label: string }) {
  const teamId = useSyncExternalStore(noSubscribe, readJoinedTeam, () => null);
  if (!teamId) return null;

  return (
    <PrimaryButton href={teamRoutes(teamSegment(teamId)).standby}>
      {label.replace("{team}", teamId)}
    </PrimaryButton>
  );
}
