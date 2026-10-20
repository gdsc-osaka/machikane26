"use client";

import { useGameState } from "@/features/staff/hooks/useGameState";
import { CueScreen } from "@/features/staff/components/cue/CueScreen";
import { WaitingForState } from "@/features/staff/components/WaitingForState";

export default function StaffCuePage() {
  const { session, stale } = useGameState();

  if (!session) return <WaitingForState />;

  return <CueScreen session={session} stale={stale} />;
}
