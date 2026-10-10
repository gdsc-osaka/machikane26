"use client";

import { useGameState } from "@/features/staff/hooks/useGameState";
import { CueScreen } from "@/features/staff/components/cue/CueScreen";

export default function StaffCuePage() {
  const { session, stale } = useGameState();

  if (!session) return null;

  return <CueScreen session={session} stale={stale} />;
}
