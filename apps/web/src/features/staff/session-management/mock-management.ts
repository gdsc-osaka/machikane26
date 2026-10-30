import type { StaffSessionManagement } from "@machikane/ts-contracts";

// Layout preview only. No session or device is created on the Server.
export const mockManagement: StaffSessionManagement = {
  currentSession: { sessionId: "sample-current-session", status: "ACTIVE", phase: "OBSERVATION" },
  nextSession: {
    requestId: "sample-preparation", sessionId: "sample-next-session", status: "PREPARED",
    createdAt: "2026-10-30T01:00:00+09:00", preparedAt: "2026-10-30T01:00:01+09:00",
  },
  assignmentConflict: false,
  deviceSwitch: {
    switchId: "sample-switch", requestId: "sample-switch-request", targetSessionId: "sample-current-session",
    createdAt: "2026-10-30T00:50:00+09:00", current: true, replacedAt: null, completedAt: null,
    readyCount: 0, deviceCount: 4,
    devices: (["A", "B", "C", "D"] as const).map((teamId) => ({
      clientId: `sample-ar-${teamId}`, teamId, assignmentVersion: 1, status: "CONNECTED",
      assigned: true, managementOnline: true, gameConnected: true, connectionVerified: true,
      qrIssueAllowed: true, latestIssue: null, readyIssueRequestId: null, failure: null,
    })),
  },
};
