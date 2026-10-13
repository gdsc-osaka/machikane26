"use client";

import { emptySetup, storageKeys, type SetupInput } from "@/content/participant/answers";
import { TeamIcon } from "./icons";
import { useSessionState } from "./session-state";

/**
 * ヘッダーのチームバッジ。参加登録で選んだチームを表示する。
 * 未登録のうちは出さない（QRコード直後の登録画面など）。
 */
export function TeamBadge() {
  const [setup] = useSessionState<SetupInput>(storageKeys.setup, emptySetup);

  if (!setup.teamId) return null;

  return (
    <span className="ml-auto flex shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-surface-chip px-2.5 py-1 text-label font-medium text-text-on-chip">
      <TeamIcon className="h-[9px] w-3.5" />
      チーム {setup.teamId}
    </span>
  );
}
