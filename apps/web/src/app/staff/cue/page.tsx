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

  // 開始前（WAITING）もこの画面で操作するので、ACTIVE でないことだけを理由に止めない。
  // ただし終了済みは止める。finishGameSession は status だけを FINISHED にして phase を
  // 変えないので、phase だけ見ていると終了後も合図が押せてしまう。
  // 開始前に押せる合図を絞るのは cueList（started）の役目。
  const finished = management?.currentSession?.status === "FINISHED"
    || management?.currentSession?.phase === "FINISHED";
  const unavailable = stale || (!isMock && (!fresh || busy || finished));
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
