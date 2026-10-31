import type { DeviceSwitchDeviceView, StaffSessionManagement } from "@machikane/ts-contracts";

/** QR actions belong to the current, unreplaced switch while its session is waiting. */
export function isQrPreparation(management: StaffSessionManagement | null): boolean {
  const current = management?.currentSession;
  const deviceSwitch = management?.deviceSwitch;
  return current?.status === "WAITING" && deviceSwitch !== null && deviceSwitch !== undefined
    && deviceSwitch.current && deviceSwitch.replacedAt === null
    && deviceSwitch.targetSessionId === current.sessionId && !management?.assignmentConflict;
}

export type QrIssueAttempt = {
  switchId: string;
  assignmentVersion: number;
  requestId: string;
  previousIssueRequestId: string | null;
  status: "sending" | "accepted" | "failed";
  message?: string;
};

/** A Server-confirmed issue supersedes a missing RESULT, including another Staff tab's success. */
export function reconcileQrIssueAttempt(
  attempt: QrIssueAttempt | undefined,
  switchId: string,
  device: DeviceSwitchDeviceView,
): QrIssueAttempt | undefined {
  if (!attempt || attempt.switchId !== switchId || attempt.assignmentVersion !== device.assignmentVersion) return undefined;
  const latest = device.latestIssue;
  if (latest && (latest.issueRequestId === attempt.requestId || latest.issueRequestId !== attempt.previousIssueRequestId)) {
    return { ...attempt, status: "accepted", message: undefined };
  }
  return attempt;
}
