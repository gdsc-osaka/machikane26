"use client";

import { StatusStrip } from "@/app/(participant)/_components/blocks";
import { useSessionState } from "@/app/(participant)/_components/session-state";
import { useTeamSegment } from "@/app/(participant)/_components/use-team";
import { initialTarget, teamStorageKey, type TargetInput } from "@/content/participant/answers";

/** このチームが入力して確定した座標 */
export function TargetStrip() {
  const team = useTeamSegment();
  const [target] = useSessionState<TargetInput>(teamStorageKey(team, "target"), initialTarget);
  return (
    <StatusStrip
      items={[
        { key: "TARGET", value: "PROXIMA b", tone: "success" },
        { key: "RA", value: target.ra ? `${target.ra}h` : "—" },
        { key: "DEC", value: target.dec ? `${target.dec}°` : "—" },
      ]}
    />
  );
}
