"use client";

import { StatusStrip } from "@/app/(participant)/_components/blocks";
import { useParticipantState } from "@/features/participant";

/** このチームが送って確定した座標。正解は Server だけが持つので、送った値を表示する */
export function TargetStrip() {
  const { submittedCoordinates } = useParticipantState();
  return (
    <StatusStrip
      items={[
        { key: "TARGET", value: "PROXIMA b", tone: "success" },
        { key: "RA", value: submittedCoordinates ? `${submittedCoordinates.ra}h` : "—" },
        { key: "DEC", value: submittedCoordinates ? `${submittedCoordinates.dec}°` : "—" },
      ]}
    />
  );
}
