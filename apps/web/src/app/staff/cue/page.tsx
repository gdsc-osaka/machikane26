"use client";

import { useGameState } from "@/features/staff/hooks/useGameState";
import { CueScreen } from "@/features/staff/components/cue/CueScreen";
import { WaitingForState } from "@/features/staff/components/WaitingForState";
import { useStaffSession } from "@/features/staff/session-management/StaffSessionProvider";
import { cuesUnavailable } from "@/features/staff/progression";

export default function StaffCuePage() {
  const { session, stale } = useGameState();
  const { management, fresh, busy } = useStaffSession();

  if (!session) return <WaitingForState />;

  // 開始前に押せる合図を絞るのは serverCues（started）の役目
  const unavailable = cuesUnavailable({ stale, management, fresh, busy });
  return (
    <CueScreen
      key={session.global.sessionId}
      session={session}
      stale={unavailable}
      management={management ?? null}
      fresh={fresh}
    />
  );
}
