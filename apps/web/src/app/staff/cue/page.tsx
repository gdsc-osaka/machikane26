"use client";

import { useGameState } from "@/features/staff/hooks/useGameState";
import { CueScreen } from "@/features/staff/components/cue/CueScreen";
import { WaitingForState } from "@/features/staff/components/WaitingForState";
import { useStaffSession } from "@/features/staff/session-management/StaffSessionProvider";
import { isMock } from "@/lib/api";

export default function StaffCuePage() {
  const { session, stale } = useGameState();
  const { management, fresh, busy } = useStaffSession();

  if (!session) return <WaitingForState />;

  return <CueScreen key={session.global.sessionId} session={session} stale={stale || (!isMock && (!fresh || busy || management?.currentSession?.status !== "ACTIVE" || management.currentSession.phase === "FINISHED"))} />;
}
