import { useEffect, useState } from "react";
import { useStaffSession } from "@/features/staff/session-management/StaffSessionProvider";
import {
  NOVA_TARGET_SESSION_GRACE_MS,
  resolveNovaTargetSession,
  type NovaTargetSession,
} from "./target-session.ts";

/**
 * 操作画面・上映画面が従う対象セッション。判定の方針は target-session.ts を参照。
 * session-management の取得が一時的に失敗しても、直前に確認した対象を保つ。
 */
export function useNovaTargetSession(): NovaTargetSession {
  const { management, fresh, busy } = useStaffSession();
  const signedIn = management !== null;
  const confirmed = signedIn && fresh && !busy;
  const currentSessionId = management?.currentSession?.sessionId ?? null;

  const [lastConfirmedSessionId, setLastConfirmedSessionId] = useState<string | null>(null);
  const [graceExpired, setGraceExpired] = useState(false);

  // 前回までの確認結果は render 中に取り込む
  // （https://react.dev/reference/react/useState#storing-information-from-previous-renders）。
  const nextLastConfirmed = confirmed ? currentSessionId : signedIn ? lastConfirmedSessionId : null;
  if (nextLastConfirmed !== lastConfirmedSessionId) setLastConfirmedSessionId(nextLastConfirmed);
  if (confirmed && graceExpired) setGraceExpired(false);

  // 猶予は「確認できなくなった時点」から数える。途中で再び確認できたら取り消す。
  useEffect(() => {
    if (confirmed || !signedIn) return;
    const timer = window.setTimeout(() => setGraceExpired(true), NOVA_TARGET_SESSION_GRACE_MS);
    return () => window.clearTimeout(timer);
  }, [confirmed, signedIn]);

  return resolveNovaTargetSession({
    signedIn,
    confirmed,
    currentSessionId,
    lastConfirmedSessionId: nextLastConfirmed,
    graceExpired: graceExpired && !confirmed,
  });
}
