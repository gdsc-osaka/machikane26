import assert from "node:assert/strict";
import { test } from "node:test";
import type { StaffSessionManagement } from "../../../packages/staff-contracts/src/session-management.ts";
import { gameStartWaiting } from "../src/features/staff/session-management/game-start-readiness.ts";

const device = {
  clientId: "ar-a", teamId: "A" as const, assignmentVersion: 1, status: "CONNECTED" as const,
  assigned: true, managementOnline: true, gameConnected: true, connectionVerified: true,
  qrIssueAllowed: true, latestIssue: null, readyIssueRequestId: null, failure: null,
};
const management: StaffSessionManagement = {
  currentSession: { sessionId: "session-a", status: "WAITING", phase: "OBSERVATION" },
  nextSession: null, assignmentConflict: false,
  deviceSwitch: { switchId: "switch-a", requestId: "request-a", targetSessionId: "session-a",
    createdAt: "2026-11-01T00:00:00Z", current: true, replacedAt: null, completedAt: null,
    readyCount: 0, deviceCount: 1, devices: [device] },
};

test("ゲーム開始の画面判定は現在の切替と全対象の割当を待つが、全 READY を待たない", () => {
  assert.equal(gameStartWaiting("session-a", management, true, false), "");
  const sw = management.deviceSwitch!;
  for (const badSwitch of [null, { ...sw, current: false }, { ...sw, replacedAt: "2026-11-01T00:00:00Z" },
    { ...sw, targetSessionId: "session-b" }, { ...sw, devices: [{ ...device, assigned: false }] }]) {
    assert.notEqual(gameStartWaiting("session-a", { ...management, deviceSwitch: badSwitch }, true, false), "");
  }
  assert.notEqual(gameStartWaiting("session-a", management, false, false), "");
  assert.notEqual(gameStartWaiting("session-a", { ...management, assignmentConflict: true }, true, false), "");
  assert.notEqual(gameStartWaiting("session-b", management, true, false), "");
  assert.equal(gameStartWaiting("session-a", null, false, true), "");
});
