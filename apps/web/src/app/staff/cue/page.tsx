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

  // 開始前（WAITING）もこの画面で操作するので、ACTIVE でないことを stale 扱いにしない。
  // 個々の合図を押せるかは cueList が判断する。
  const unavailable = stale || (!isMock && (!fresh || busy || management?.currentSession?.phase === "FINISHED"));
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
