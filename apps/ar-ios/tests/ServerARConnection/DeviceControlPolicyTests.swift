import Foundation

func runDeviceControlPolicyTests() {
    let a = DeviceAssignment(switchId: "switch-1", version: 1, sessionId: "game-1", teamId: "A")
    let newer = DeviceAssignment(switchId: "switch-2", version: 2, sessionId: "game-2", teamId: "A")
    let stale = DeviceAssignment(switchId: "old", version: 1, sessionId: "game-0", teamId: "B")
    let conflict = DeviceAssignment(switchId: "other", version: 2, sessionId: "game-2", teamId: "A")
    let foreign = DeviceAssignment(switchId: "switch-3", version: 3, sessionId: "game-3", teamId: "B")
    assertEqual(DeviceControlPolicy.assignment(current: nil, incoming: a, slot: "A"), .apply, "First assignment accepted")
    assertEqual(DeviceControlPolicy.assignment(current: a, incoming: a, slot: "A"), .duplicate, "Duplicate assignment does not reset game")
    assertEqual(DeviceControlPolicy.assignment(current: a, incoming: newer, slot: "A"), .apply, "New assignment advances")
    assertEqual(DeviceControlPolicy.assignment(current: newer, incoming: stale, slot: "A"), .stale, "Stale wrong-team message cannot replace current game")
    assertEqual(DeviceControlPolicy.assignment(current: newer, incoming: conflict, slot: "A"), .conflict, "Conflicting equal version rejected")
    assertEqual(DeviceControlPolicy.assignment(current: newer, incoming: foreign, slot: "A"), .wrongSlot, "New assignment for wrong team fails")
    let now = Date(timeIntervalSince1970: 100)
    func ready(_ issue: String = "new", _ current: String? = "new", _ expirySeconds: Double = 1,
               _ management: Bool = true, _ synced: Bool = true, _ connected: Bool = true) -> Bool {
        DeviceControlPolicy.canReportReady(issue: issue, currentIssue: current, expires: now.addingTimeInterval(expirySeconds), now: now,
            managementOnline: management, gameSynced: synced, connectedReported: connected)
    }
    assertTest(ready(), "Visible live QR can report READY")
    assertTest(!ready("old"), "Old image callback cannot report READY")
    assertTest(!ready("new", "new", 0), "QR expires at deadline")
    assertTest(!ready("new", nil), "Missing QR cannot report READY")
    assertTest(!ready("new", "new", 1, false), "Disconnected management cannot report READY")
    assertTest(!ready("new", "new", 1, true, false), "Disconnected game cannot report READY")
    assertTest(!ready("new", "new", 1, true, true, false), "READY requires CONNECTED")
    assertTest(DeviceControlPolicy.shouldInvalidateQR(visibleIssue: "old", incomingIssue: nil,
        currentGeneration: 3, incomingGeneration: 4), "TEAM_RESET hides old QR")
    assertTest(DeviceControlPolicy.shouldInvalidateQR(visibleIssue: "old", incomingIssue: nil,
        currentGeneration: 3, incomingGeneration: 3), "QR removal hides current QR")
    assertTest(DeviceControlPolicy.shouldInvalidateQR(visibleIssue: "old", incomingIssue: "new",
        currentGeneration: 3, incomingGeneration: 3), "QR reissue replaces previous QR at same generation")
    assertTest(!DeviceControlPolicy.shouldInvalidateQR(visibleIssue: "new", incomingIssue: "new",
        currentGeneration: 3, incomingGeneration: 3), "Unchanged issue does not hide QR")
    assertTest(!ReconnectPolicy.isRetryable(reason: .transportClosed(code: 4000)), "Replaced connection does not fight new device")
    assertTest(!ReconnectPolicy.isRetryable(reason: .transportClosed(code: 4001)), "Reassigned game does not reconnect old session")
    let requestId = "11111111-1111-4111-8111-111111111111"
    let timestamp = "2026-10-27T00:00:00.000Z"
    let data = try! DeviceControlPolicy.reportData(assignment: a, status: "CONNECTED", issue: nil,
        requestId: requestId, timestamp: timestamp)
    let wire = try! JSONSerialization.jsonObject(with: data) as! [String: Any]
    let payload = wire["payload"] as! [String: Any]
    assertTest(wire["sessionId"] is NSNull && wire["teamId"] is NSNull && wire["stateVersion"] == nil, "Management envelope is session independent")
    assertTest(payload["issueRequestId"] is NSNull && payload["status"] as? String == "CONNECTED", "CONNECTED has explicit null issue")
    assertEqual(wire["requestId"] as? String, requestId, "Status report retains requestId for retry")
    let failed = try! DeviceControlPolicy.reportData(assignment: a, status: "FAILED", issue: "issue", error: "QR_EXPIRED", retryable: true,
        requestId: requestId, timestamp: timestamp)
    let failedPayload = (try! JSONSerialization.jsonObject(with: failed) as! [String: Any])["payload"] as! [String: Any]
    assertTest(failedPayload["errorCode"] as? String == "QR_EXPIRED" && failedPayload["retryable"] as? Bool == true, "QR failure preserves issue and retryability")
}
