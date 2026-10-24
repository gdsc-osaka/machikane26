"use client";

import { emptySetup, storageKeys, type SetupInput } from "@/content/participant/answers";
import { parseTeamSegment } from "@/content/participant/routes";
import { TeamIcon } from "./icons";
import { useSessionState } from "./session-state";
import { useTeamSegment } from "./use-team";

/**
 * ヘッダー右上のチームバッジ。どのチームの端末かを常に見せる。
 *
 * チームの画面（/teamA/... など）では URL のチームを出す。URL を直接開いたときや別の端末でも、
 * 参加登録の記録に頼らず表示できる。参加登録の画面では、選んだチームがあればそれを出す。
 */
export function TeamBadge() {
  const [setup] = useSessionState<SetupInput>(storageKeys.setup, emptySetup);
  const teamId = parseTeamSegment(useTeamSegment()) ?? (setup.teamId || null);

  if (!teamId) return null;

  return (
    <span
      className="ml-auto flex shrink-0 items-center gap-1.5 rounded-full border border-accent/55 bg-surface-chip px-3 py-1 text-text-on-chip shadow-[0_0_12px_-4px_var(--color-accent)]"
      aria-label={`チーム ${teamId}`}
    >
      <TeamIcon className="h-[9px] w-3.5 text-accent" aria-hidden />
      <span className="flex items-baseline gap-1.5" aria-hidden>
        <span className="text-label font-bold tracking-[0.12em] text-accent">TEAM</span>
        <span className="text-caption font-bold text-accent">{teamId}</span>
      </span>
    </span>
  );
}
