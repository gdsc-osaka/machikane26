const test = require("node:test");
const assert = require("node:assert/strict");
const {
  applyStatusReport, deriveDeviceStatus, planDeviceAssignments, qrIssueAllowed, readyCount,
  recordGameConnection, recordGameDisconnection, recordParticipantJoined, recordQrDeliveryFailure, recordQrIssue, qrIssueNeeded,
} = require("../src/domain/device-switch.ts");

const NOW = Date.parse("2026-10-26T10:00:00Z");
const registered = ["A", "B", "C", "D"].map((teamSlot, index) => ({ clientId: `ar-${teamSlot}`, teamSlot, assignmentVersion: index }));

function freshSwitch() {
  const plan = planDeviceAssignments(registered);
  assert.equal(plan.ok, true);
  return {
    switchId: "sw_1", requestId: "r", requestHash: "h", targetSessionId: "session-2", createdAt: "x",
    devices: plan.devices.map((device) => ({ ...device, assigned: true })), completedAt: null, replacedAt: null,
  };
}
const connection = (id = "c1", assignmentVersion = 1) => ({ connectionId: id, assignmentVersion, connectedAt: "x" });
const report = (status, extra = {}) => ({ status, switchId: "sw_1", assignmentVersion: 1, issueRequestId: null, ...extra });
const issue = (id, minutes = 25) => ({ issueRequestId: id, expiresAt: new Date(NOW + minutes * 60_000).toISOString(), issuedAt: "x" });

test("switches registered slots only; versions grow per device and duplicate slots are rejected", () => {
  const plan = planDeviceAssignments(registered);
  assert.deepEqual(plan.devices.map(({ teamId, previousVersion, assignmentVersion }) => [teamId, previousVersion, assignmentVersion]),
    [["A", 0, 1], ["B", 1, 2], ["C", 2, 3], ["D", 3, 4]]);
  const partial = planDeviceAssignments([registered[0], registered[2]]);
  assert.equal(partial.ok, true);
  assert.deepEqual(partial.devices.map(({ teamId, assignmentVersion }) => [teamId, assignmentVersion]), [["A", 1], ["C", 3]]);
  assert.deepEqual(planDeviceAssignments([]), { ok: true, devices: [] });
  assert.deepEqual(planDeviceAssignments([{ clientId: "legacy", teamSlot: null, assignmentVersion: 0 }]), { ok: true, devices: [] });
  assert.deepEqual(planDeviceAssignments([...registered, { clientId: "ar-A2", teamSlot: "A", assignmentVersion: 0 }]).missingTeams, ["A"]);
});

test("CONNECTED needs both the AR report and the Server's connection, in either order", () => {
  const deviceSwitch = freshSwitch();
  const device = deviceSwitch.devices[0];
  // AR report first, then the Server's notice.
  const reported = applyStatusReport(deviceSwitch, device, report("CONNECTED"), "q1", NOW);
  assert.equal(deriveDeviceStatus(reported.device, NOW), "PENDING");
  assert.equal(qrIssueAllowed(reported.device), false);
  const both = recordGameConnection(reported.device, connection());
  assert.equal(deriveDeviceStatus(both, NOW), "CONNECTED");
  assert.equal(qrIssueAllowed(both), true);
  // Server's notice first, then the report.
  const seen = recordGameConnection(device, connection());
  assert.equal(deriveDeviceStatus(applyStatusReport(deviceSwitch, seen, report("CONNECTED"), "q2", NOW).device, NOW), "CONNECTED");
  // A connection for another version does not count.
  assert.equal(recordGameConnection(device, connection("c9", 7)).gameConnection, null);
});

test("READY counts only for the newest unexpired issue on a verified connection", () => {
  const deviceSwitch = freshSwitch();
  let device = recordGameConnection(applyStatusReport(deviceSwitch, deviceSwitch.devices[0], report("CONNECTED"), "q", NOW).device, connection());
  device = recordQrIssue(device, issue("i1"));
  assert.equal(applyStatusReport(deviceSwitch, device, report("READY", { issueRequestId: "i0" }), "q", NOW).ok, false);
  const ready = applyStatusReport(deviceSwitch, device, report("READY", { issueRequestId: "i1" }), "q", NOW);
  assert.equal(deriveDeviceStatus(ready.device, NOW), "READY");
  // Expiry turns the same record back into CONNECTED; a new issue needs its own READY.
  assert.equal(deriveDeviceStatus(ready.device, NOW + 26 * 60_000), "CONNECTED");
  const reissued = recordQrIssue(ready.device, issue("i2"));
  assert.equal(deriveDeviceStatus(reissued, NOW), "CONNECTED");
  assert.equal(applyStatusReport(deviceSwitch, reissued, report("READY", { issueRequestId: "i1" }), "q", NOW).ok, false);
  const expired = recordQrIssue(ready.device, issue("i3", -1));
  assert.equal(applyStatusReport(deviceSwitch, expired, report("READY", { issueRequestId: "i3" }), "q", NOW).ok, false);
});

test("reports for another switch or version, and failures for an older QR, are refused", () => {
  const deviceSwitch = freshSwitch();
  const device = recordQrIssue(deviceSwitch.devices[0], issue("i2"));
  assert.equal(applyStatusReport(deviceSwitch, device, { ...report("CONNECTED"), switchId: "sw_0" }, "q", NOW).ok, false);
  assert.equal(applyStatusReport(deviceSwitch, device, { ...report("CONNECTED"), assignmentVersion: 2 }, "q", NOW).ok, false);
  assert.equal(applyStatusReport({ ...deviceSwitch, replacedAt: "x" }, device, report("CONNECTED"), "q", NOW).ok, false);
  const stale = report("FAILED", { issueRequestId: "i1", errorCode: "QR_RENDER_FAILED", retryable: true });
  assert.equal(applyStatusReport(deviceSwitch, device, stale, "q", NOW).ok, false);
  const failed = applyStatusReport(deviceSwitch, device, { ...stale, issueRequestId: "i2" }, "q", NOW);
  assert.equal(deriveDeviceStatus(failed.device, NOW), "FAILED");
});

test("a QR failure still allows a new issue; a connection failure does not", () => {
  const deviceSwitch = freshSwitch();
  const connected = recordGameConnection(applyStatusReport(deviceSwitch, deviceSwitch.devices[0], report("CONNECTED"), "q", NOW).device, connection());
  const qrFailed = applyStatusReport(deviceSwitch, recordQrIssue(connected, issue("i1")),
    report("FAILED", { issueRequestId: "i1", errorCode: "QR_RENDER_FAILED", retryable: true }), "q", NOW).device;
  assert.equal(qrIssueAllowed(qrFailed), true);
  assert.equal(deriveDeviceStatus(recordQrIssue(qrFailed, issue("i2")), NOW), "CONNECTED");
  const syncFailed = applyStatusReport(deviceSwitch, connected,
    report("FAILED", { errorCode: "STATE_SYNC_TIMEOUT", retryable: true }), "q", NOW).device;
  assert.equal(qrIssueAllowed(syncFailed), false);
});

test("a disconnect drops CONNECTED/READY; only the same socket's close counts", () => {
  const deviceSwitch = freshSwitch();
  let device = recordGameConnection(applyStatusReport(deviceSwitch, deviceSwitch.devices[0], report("CONNECTED"), "q", NOW).device, connection("c1"));
  device = applyStatusReport(deviceSwitch, recordQrIssue(device, issue("i1")), report("READY", { issueRequestId: "i1" }), "q", NOW).device;
  assert.equal(recordGameDisconnection(device, "c0"), device, "a late close of an older socket is ignored");
  const closed = recordGameDisconnection(device, "c1");
  assert.equal(deriveDeviceStatus(closed, NOW), "PENDING");
  assert.equal(closed.ready, null);
  // Replacing a live socket also needs fresh reports.
  const replaced = recordGameConnection(device, connection("c2"));
  assert.equal(deriveDeviceStatus(replaced, NOW), "PENDING");
});

test("a delivery failure survives reconnecting until the QR is replaced or displayed", () => {
  const deviceSwitch = freshSwitch();
  const connected = recordGameConnection(applyStatusReport(deviceSwitch, deviceSwitch.devices[0], report("CONNECTED"), "q", NOW).device, connection());
  const failed = recordQrDeliveryFailure(recordQrIssue(connected, issue("i1")), "i1", NOW);
  const reopened = recordGameConnection(recordGameDisconnection(failed, "c1"), connection("c2"));
  const reconnected = applyStatusReport(deviceSwitch, reopened, report("CONNECTED"), "q2", NOW).device;
  assert.equal(reconnected.failure.errorCode, "QR_UNAVAILABLE");
  assert.equal(qrIssueNeeded(reconnected, NOW), true);
  assert.equal(recordQrIssue(reconnected, issue("i2")).failure, null);
  const displayed = applyStatusReport(deviceSwitch, reconnected, report("READY", { issueRequestId: "i1" }), "q3", NOW).device;
  assert.equal(displayed.failure, null);
  assert.equal(deriveDeviceStatus(displayed, NOW), "READY");
});

test("a late delivery failure cannot invalidate a newer or already displayed QR", () => {
  const deviceSwitch = freshSwitch();
  const connected = recordGameConnection(applyStatusReport(deviceSwitch, deviceSwitch.devices[0], report("CONNECTED"), "q", NOW).device, connection());
  const latest = recordQrIssue(connected, issue("i2"));
  assert.equal(recordQrDeliveryFailure(latest, "i1", NOW), latest);
  const ready = applyStatusReport(deviceSwitch, latest, report("READY", { issueRequestId: "i2" }), "q2", NOW).device;
  assert.equal(recordQrDeliveryFailure(ready, "i2", NOW), ready);
});

test("the current count is per device, not per acknowledgement", () => {
  const deviceSwitch = freshSwitch();
  const readyDevices = deviceSwitch.devices.map((device) => {
    let next = recordGameConnection(applyStatusReport(deviceSwitch, device, { ...report("CONNECTED"), assignmentVersion: device.assignmentVersion }, "q", NOW).device,
      connection(`c-${device.teamId}`, device.assignmentVersion));
    next = recordQrIssue(next, issue(`i-${device.teamId}`));
    return applyStatusReport(deviceSwitch, next, { ...report("READY", { issueRequestId: `i-${device.teamId}` }), assignmentVersion: device.assignmentVersion }, "q", NOW).device;
  });
  assert.equal(readyCount({ ...deviceSwitch, devices: readyDevices }, NOW), 4);
  assert.equal(readyCount({ ...deviceSwitch, devices: [readyDevices[0], readyDevices[0], ...deviceSwitch.devices.slice(2)] }, NOW), 2);
});

test("a participant join shows JOINED, survives QR failures and reconnects, and a new QR starts over", () => {
  const deviceSwitch = freshSwitch();
  let device = recordGameConnection(deviceSwitch.devices[0], connection());
  device = applyStatusReport(deviceSwitch, device, report("CONNECTED"), "q1", NOW).device;
  device = recordQrIssue(device, issue("i1"));
  device = applyStatusReport(deviceSwitch, device, report("READY", { issueRequestId: "i1" }), "q2", NOW).device;
  // Records saved before the field existed have no join.
  assert.equal(deriveDeviceStatus(device, NOW), "READY");
  assert.equal(qrIssueNeeded(device, NOW), false);

  const joined = recordParticipantJoined(device, NOW);
  assert.equal(deriveDeviceStatus(joined, NOW), "JOINED");
  assert.equal(recordParticipantJoined(joined, NOW + 1000).participantJoinedAt, joined.participantJoinedAt);
  assert.equal(readyCount({ ...deviceSwitch, devices: [joined] }, NOW), 1);
  // The QR is used up: a reissue for another phone is allowed, and its expiry does not matter.
  assert.equal(qrIssueNeeded(joined, NOW), true);
  assert.equal(deriveDeviceStatus(joined, NOW + 30 * 60_000), "JOINED");

  // The AR hiding or losing the QR afterwards is not a failure of the joined team.
  const hidden = applyStatusReport(deviceSwitch, joined,
    report("FAILED", { issueRequestId: "i1", errorCode: "QR_UNAVAILABLE", retryable: true }), "q3", NOW).device;
  assert.equal(deriveDeviceStatus(hidden, NOW), "JOINED");
  assert.equal(qrIssueAllowed(hidden), true);
  // Other failures, and a lost game connection, still show.
  const broken = applyStatusReport(deviceSwitch, joined,
    report("FAILED", { issueRequestId: null, errorCode: "GAME_CONNECTION_FAILED", retryable: true }), "q4", NOW).device;
  assert.equal(deriveDeviceStatus(broken, NOW), "FAILED");
  const offline = recordGameDisconnection(joined, "c1");
  assert.equal(deriveDeviceStatus(offline, NOW), "PENDING");
  const back = applyStatusReport(deviceSwitch, recordGameConnection(offline, connection("c2")), report("CONNECTED"), "q5", NOW).device;
  assert.equal(deriveDeviceStatus(back, NOW), "JOINED");

  // A new QR for the next phone must be shown and joined again.
  const reissued = recordQrIssue(hidden, issue("i2"));
  assert.equal(reissued.participantJoinedAt, null);
  assert.equal(deriveDeviceStatus(reissued, NOW), "CONNECTED");
});
