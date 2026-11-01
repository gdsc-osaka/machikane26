import type { StaffSessionManagement } from "@machikane/ts-contracts";

/** Check only management facts known to the UI; the server checks live team connections. */
export function gameStartWaiting(sessionId: string, management: StaffSessionManagement | null, fresh: boolean, mock: boolean): string {
  if (mock) return "";
  if (!fresh) return "最新の状態を確認しています";
  if (management?.assignmentConflict) return "AR端末の割り当てが競合しています";
  if (management?.currentSession?.sessionId !== sessionId) return "別のセッションが選ばれています";
  if (management.currentSession.status !== "WAITING") return "このセッションは開始待ちではありません";
  if (management.currentSession.phase !== "OBSERVATION") return "観測フェーズではありません";
  const deviceSwitch = management.deviceSwitch;
  if (!deviceSwitch || !deviceSwitch.current || deviceSwitch.replacedAt !== null ||
      deviceSwitch.targetSessionId !== sessionId || deviceSwitch.devices.some((device) => !device.assigned)) {
    return "AR端末の切替が終わっていません";
  }
  return "";
}
