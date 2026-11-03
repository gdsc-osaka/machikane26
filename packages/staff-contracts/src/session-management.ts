// Staff HTTP API contracts. WebSocket contracts remain in packages/protocol.
export interface NextSessionPreparation {
  requestId: string;
  sessionId: string | null;
  status: "CREATING" | "PREPARED";
  createdAt: string;
  preparedAt: string | null;
}

export interface DeviceSwitchDeviceView {
  clientId: string;
  teamId: "A" | "B" | "C" | "D";
  assignmentVersion: number;
  // JOINED: a participant joined with the latest QR, so the AR no longer shows it.
  status: "PENDING" | "CONNECTED" | "READY" | "JOINED" | "FAILED";
  assigned: boolean;
  managementOnline: boolean;
  gameConnected: boolean;
  connectionVerified: boolean;
  qrIssueAllowed: boolean;
  latestIssue: { issueRequestId: string; expiresAt: string; expired: boolean } | null;
  readyIssueRequestId: string | null;
  failure: { errorCode: string; retryable: boolean; issueRequestId: string | null; at: string } | null;
}

export interface StaffDeviceSwitchView {
  switchId: string;
  requestId: string;
  targetSessionId: string;
  createdAt: string;
  current: boolean;
  replacedAt: string | null;
  completedAt: string | null;
  readyCount: number;
  // Number of registered AR devices captured when this switch began (0-4).
  deviceCount: number;
  devices: readonly DeviceSwitchDeviceView[];
}

export interface StaffSessionManagement {
  currentSession: { sessionId: string; status: "WAITING" | "ACTIVE" | "FINISHED"; phase: string } | null;
  nextSession: NextSessionPreparation | null;
  deviceSwitch: StaffDeviceSwitchView | null;
  // Multiple old assignments must not be presented as one safe game-operation target.
  assignmentConflict: boolean;
}
