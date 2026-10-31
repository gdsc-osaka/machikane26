import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const load = createRequire(import.meta.url);
const { isQrPreparation, reconcileQrIssueAttempt } = load("../src/features/staff/session-management/qr-issuance.ts");

const failedAttempt = {
  switchId: "switch-1", assignmentVersion: 1, requestId: "request-1",
  previousIssueRequestId: null, status: "failed", message: "RESULT timed out",
};
const device = (issueRequestId, status = "CONNECTED") => ({
  assignmentVersion: 1, status,
  latestIssue: issueRequestId === null ? null : { issueRequestId, expiresAt: "2099-01-01T00:00:00Z", expired: false },
});

test("a Server-confirmed QR removes a lost RESULT error, before and after READY", () => {
  for (const status of ["CONNECTED", "READY"]) {
    const attempt = reconcileQrIssueAttempt(failedAttempt, "switch-1", device("request-1", status));
    assert.equal(attempt.status, "accepted");
    assert.equal(attempt.message, undefined);
  }
  assert.equal(failedAttempt.status, "failed", "the local history is not mutated");
});

test("another Staff tab's initial issue or reissue also supersedes a local failure", () => {
  assert.equal(reconcileQrIssueAttempt(failedAttempt, "switch-1", device("other-tab")).status, "accepted");
  const reissue = { ...failedAttempt, previousIssueRequestId: "old-issue" };
  assert.equal(reconcileQrIssueAttempt(reissue, "switch-1", device("other-tab")).status, "accepted");
  assert.equal(reconcileQrIssueAttempt(reissue, "switch-1", device("old-issue")).status, "failed");
});

test("missing QR and obsolete switch or assignment cannot falsely confirm an issue", () => {
  assert.equal(reconcileQrIssueAttempt(failedAttempt, "switch-1", device(null)).status, "failed");
  assert.equal(reconcileQrIssueAttempt(failedAttempt, "switch-2", device("request-1")), undefined);
  assert.equal(reconcileQrIssueAttempt(failedAttempt, "switch-1", { ...device("request-1"), assignmentVersion: 2 }), undefined);
});

test("QR actions stop after game start or when the switch is no longer current", () => {
  const waiting = {
    currentSession: { sessionId: "session-1", status: "WAITING" }, assignmentConflict: false,
    deviceSwitch: { current: true, replacedAt: null, targetSessionId: "session-1" },
  };
  assert.equal(isQrPreparation(waiting), true);
  for (const status of ["ACTIVE", "FINISHED"]) {
    assert.equal(isQrPreparation({ ...waiting, currentSession: { ...waiting.currentSession, status } }), false);
  }
  for (const patch of [{ current: false }, { replacedAt: "now" }, { targetSessionId: "other" }]) {
    assert.equal(isQrPreparation({ ...waiting, deviceSwitch: { ...waiting.deviceSwitch, ...patch } }), false);
  }
  assert.equal(isQrPreparation({ ...waiting, assignmentConflict: true }), false);
  assert.equal(isQrPreparation(null), false);
});
