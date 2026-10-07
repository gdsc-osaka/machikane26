"use client";

import { useGameState } from "@/features/staff/hooks/useGameState";
import { CueScreen } from "@/features/staff/components/cue/CueScreen";

export default function StaffCuePage() {
  const { session } = useGameState();

  if (!session) return null;

  return <CueScreen session={session} />;
}
