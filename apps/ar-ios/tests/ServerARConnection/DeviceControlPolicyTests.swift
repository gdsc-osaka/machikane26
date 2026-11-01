import Foundation

func runDeviceControlPolicyTests() {
    let sensitive = [NSLocalizedDescriptionKey: "https://example.test/?token=secret"]
    assertEqual(DeviceControlPolicy.transportErrorDiagnostic(NSError(domain: NSURLErrorDomain, code: -1202, userInfo: sensitive)),
        "URLSession -1202", "URL error diagnostics expose only a known domain and numeric code")
    assertEqual(DeviceControlPolicy.transportErrorDiagnostic(NSError(domain: NSPOSIXErrorDomain, code: 61, userInfo: sensitive)),
        "POSIX 61", "POSIX failure diagnostics expose only the numeric code")
    assertEqual(DeviceControlPolicy.transportErrorDiagnostic(NSError(domain: "secret-domain", code: 99, userInfo: sensitive)),
        "その他の通信エラー", "Unknown domains and userInfo are never exposed")
    let epoch = UUID(), staleEpoch = UUID()
    assertTest(DeviceControlPolicy.shouldReconcileClaim(timeoutRequestId: "r1", pendingRequestId: "r1", timeoutEpoch: epoch, currentEpoch: epoch),
        "Only the current pending claim timeout starts reconciliation")
    assertTest(!DeviceControlPolicy.shouldReconcileClaim(timeoutRequestId: "r1", pendingRequestId: nil, timeoutEpoch: epoch, currentEpoch: epoch),
        "A timeout after the matching result is ignored")
    assertTest(!DeviceControlPolicy.shouldReconcileClaim(timeoutRequestId: "r1", pendingRequestId: "r2", timeoutEpoch: epoch, currentEpoch: epoch),
        "An old request timeout cannot cancel a newer claim")
    assertTest(!DeviceControlPolicy.shouldReconcileClaim(timeoutRequestId: "r1", pendingRequestId: "r1", timeoutEpoch: staleEpoch, currentEpoch: epoch),
        "A timeout from a replaced socket is ignored")
    let claimRequest = try! DeviceControlPolicy.claimData(team: "B", takeover: true, occupant: "anon_other", version: 0,
        requestId: "claim-test", timestamp: "2026-10-27T00:00:00.000Z")
    let claimObject = try! JSONSerialization.jsonObject(with: claimRequest) as! [String: Any]
    let claimPayload = claimObject["payload"] as! [String: Any]
    assertEqual(claimObject["type"] as? String, "AR_TEAM_CLAIM_REQUESTED", "Anonymous claim uses management protocol")
    assertTest(claimObject["sessionId"] is NSNull && claimObject["teamId"] is NSNull, "Claim envelope is session independent")
    assertTest(claimPayload["takeover"] as? Bool == true && claimPayload["teamId"] as? String == "B", "Explicit takeover targets requested team")
    assertTest(claimPayload["expectedOccupantId"] as? String == "anon_other" && claimPayload["expectedAssignmentVersion"] as? Int == 0,
        "Takeover retains the exact occupant and generation, including legacy generation zero")
    let initialClaim = try! DeviceControlPolicy.claimData(team: "A", takeover: false, occupant: nil, version: nil,
        requestId: "claim-test-2", timestamp: "2026-10-27T00:00:00.000Z")
    let initialPayload = (try! JSONSerialization.jsonObject(with: initialClaim) as! [String: Any])["payload"] as! [String: Any]
    assertTest(initialPayload["expectedOccupantId"] is NSNull && initialPayload["expectedAssignmentVersion"] is NSNull,
        "Initial claim has explicit null comparison fields")
    assertEqual(DeviceControlPolicy.anonymousManagementURL("https://example.test")?.absoluteString,
        "wss://example.test/ws/device-control", "HTTPS link converts to management socket")
    assertEqual(DeviceControlPolicy.anonymousManagementURL("wss://example.test/ws")?.absoluteString,
        "wss://example.test/ws/device-control", "Game socket URL converts to management socket")
    assertTest(DeviceControlPolicy.anonymousManagementURL("https://example.test/?token=secret") == nil,
        "Reject query parameters instead of accepting a secret in a URL")
    assertTest(DeviceControlPolicy.anonymousManagementURL("http://example.test") == nil,
        "Refuse an insecure HTTP link")
    assertEqual(DeviceControlPolicy.localDiagnosticURL("https://192.168.0.58:18443")?.absoluteString,
        "https://192.168.0.58:18443/", "The manual diagnostic uses the private HTTPS origin")
    assertEqual(DeviceControlPolicy.localDiagnosticURL("wss://10.0.0.5/ws/device-control")?.absoluteString,
        "https://10.0.0.5/", "The diagnostic does not send a management message")
    assertTest(DeviceControlPolicy.localDiagnosticURL("https://8.8.8.8") == nil,
        "The local diagnostic must not contact public addresses")
    assertTest(DeviceControlPolicy.localDiagnosticURL("https://172.31.0.2") != nil &&
        DeviceControlPolicy.localDiagnosticURL("https://172.32.0.2") == nil,
        "The 172.16/12 private-address boundary is enforced")
    assertTest(DeviceControlPolicy.localDiagnosticURL("https://example.test") == nil,
        "The local diagnostic must not resolve arbitrary hostnames")
    assertTest(DeviceControlPolicy.localDiagnosticURL("https://192.168.0.58/?token=secret") == nil,
        "The local diagnostic refuses credential-bearing URLs")
    assertTest(DeviceControlPolicy.localDiagnosticURL("https://192.168.00.58") == nil,
        "Reject ambiguous address notation")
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
    func supersedes(_ status: String, _ pendingIssue: String?, _ visible: Bool, _ issue: String = "qr-1") -> Bool {
        DeviceControlPolicy.supersedesQRReport(pendingStatus: status, pendingIssue: pendingIssue, pendingError: nil,
                                               pendingAssignment: a, currentAssignment: a, currentIssue: issue, visible: visible)
    }
    assertTest(supersedes("READY", "qr-1", false), "Opening settings cancels retries for the hidden QR's prior READY")
    assertTest(!supersedes("FAILED", "qr-1", false), "Opening settings retains the hidden QR's FAILED report")
    assertTest(supersedes("FAILED", "qr-1", true), "Showing the QR again cancels retries for its prior FAILED")
    assertTest(!supersedes("READY", "qr-1", true), "Showing the QR retains pending READY")
    assertTest(!supersedes("READY", "qr-2", false), "Visibility changes do not affect a different QR issue")
    assertTest(!DeviceControlPolicy.supersedesQRReport(pendingStatus: "READY", pendingIssue: "qr-1", pendingError: nil,
        pendingAssignment: foreign, currentAssignment: a, currentIssue: "qr-1", visible: false),
        "Visibility changes do not affect another team's assignment even if its issue ID is repeated")
    assertTest(!supersedes("FAILED", nil, true), "Visibility changes do not discard unrelated connection failures")
    assertTest(DeviceControlPolicy.supersedesQRReport(pendingStatus: "FAILED", pendingIssue: nil,
        pendingError: "QR_UNAVAILABLE", pendingAssignment: a, currentAssignment: a, currentIssue: "qr-1", visible: true),
        "A visible QR supersedes an earlier issue-unknown QR_UNAVAILABLE")
    assertTest(!DeviceControlPolicy.supersedesQRReport(pendingStatus: "FAILED", pendingIssue: nil,
        pendingError: "STATE_SYNC_TIMEOUT", pendingAssignment: a, currentAssignment: a, currentIssue: "qr-1", visible: true),
        "A visible QR does not discard an unrelated synchronization failure")
    assertTest(!DeviceControlPolicy.supersedesQRReport(pendingStatus: "FAILED", pendingIssue: nil,
        pendingError: "QR_UNAVAILABLE", pendingAssignment: foreign, currentAssignment: a, currentIssue: "qr-1", visible: true),
        "An issue-unknown failure on another assignment is never discarded")
    assertTest(!supersedes("CONNECTED", nil, false), "Visibility changes do not discard CONNECTED")
    let expiry = Date(timeIntervalSince1970: 1_030)
    // The device clock is ahead by a minute. Do not reject until the first
    // server sample arrives or the bounded fallback wait finishes.
    assertEqual(DeviceControlPolicy.qrExpiry(expires: expiry, now: Date(timeIntervalSince1970: 1_060), timeSyncPending: true),
        .waitingForClock, "Pending clock measurement defers a fast-device QR expiry")
    assertEqual(DeviceControlPolicy.qrExpiry(expires: expiry, now: Date(timeIntervalSince1970: 1_000), timeSyncPending: false),
        .valid(30), "A server-corrected clock preserves a valid QR")
    assertEqual(DeviceControlPolicy.qrExpiry(expires: expiry, now: Date(timeIntervalSince1970: 1_031), timeSyncPending: false),
        .expired, "A server-corrected clock expires a QR even when the device is slow")
    assertEqual(DeviceControlPolicy.qrExpiry(expires: expiry, now: Date(timeIntervalSince1970: 1_020), timeSyncPending: false),
        .valid(10), "A later offset sample changes the remaining timer interval")
    assertEqual(DeviceControlPolicy.qrExpiry(expires: expiry, now: Date(timeIntervalSince1970: 1_060), timeSyncPending: false),
        .expired, "An unsupported server or timed-out sample falls back to the device clock")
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
