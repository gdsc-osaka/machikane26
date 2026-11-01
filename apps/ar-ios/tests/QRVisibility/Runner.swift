import Foundation

// Exercises DeviceControlService's real Combine subscriptions and QR callbacks.
// Only the two socket boundaries and delivery timing of the status callback are controlled.
@main
struct QRVisibilityFixture {
    @MainActor static func main() async {
        let suite = "qr-visibility-fixture-" + UUID().uuidString
        guard let defaults = UserDefaults(suiteName: suite) else { fatalError("Unable to create fixture defaults") }
        defer { defaults.removePersistentDomain(forName: suite) }
        let game = ServerConnectionService()
        let control = DeviceControlService(game: game, defaults: defaults)
        var gameMessages: [[String: Any]] = []
        var reports: [[String: Any]] = []
        game.fixtureSend = { data in
            if let message = try? JSONSerialization.jsonObject(with: data) as? [String: Any] { gameMessages.append(message) }
        }
        control.fixtureControlSend = { text in
            if let data = text.data(using: .utf8),
               let message = try? JSONSerialization.jsonObject(with: data) as? [String: Any] { reports.append(message) }
        }
        control.fixtureHoldGameStatus = true
        let assignment = DeviceAssignment(switchId: "switch-fixture", version: 1,
                                          sessionId: "fixture-session", teamId: "A")
        control.fixtureAssign(assignment)
        guard let hello = gameMessages.last(where: { $0["type"] as? String == "CLIENT_HELLO" }),
              let helloID = hello["requestId"] as? String else { fatalError("Game HELLO missing") }
        func receive(_ object: [String: Any]) {
            game.fixtureReceive(try! JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]))
        }
        let stamp = ProtocolDateFormatter.string(from: Date())
        receive(["protocolVersion": "0.1", "type": "CLIENT_HELLO_RESULT", "requestId": helloID,
                 "sessionId": "fixture-session", "teamId": "A", "timestamp": stamp,
                 "payload": ["accepted": true, "role": "AR", "clientId": "fixture-ipad",
                             "assignedSessionId": "fixture-session", "assignedTeamId": "A"]])
        receive(["protocolVersion": "0.1", "type": "STATE_SYNC", "sessionId": "fixture-session",
                 "teamId": "A", "timestamp": stamp, "stateVersion": 1,
                 "payload": ["role": "AR", "assigned": true, "phase": "OBSERVATION",
                             "interferenceCleared": false, "finalPuzzleUnlocked": false,
                             "coordinatesRevealed": false, "stopWaveEffectStarted": false,
                             "stopWaveEffectStartedAt": NSNull(), "stopWaveEffectEndsAt": NSNull(),
                             "gameClearedAt": NSNull()]])
        let issue = UUID().uuidString
        receive(["protocolVersion": "0.1", "type": "PARTICIPANT_JOIN_QR_SET", "sessionId": "fixture-session",
                 "teamId": "A", "timestamp": stamp, "stateVersion": 2,
                 "payload": ["issueRequestId": issue, "joinUrl": "https://example.test/join",
                             "expiresAt": ProtocolDateFormatter.string(from: Date().addingTimeInterval(60))]])
        for _ in 0..<100 {
            if control.qrIssueId == issue { break }
            try? await Task.sleep(nanoseconds: 20_000_000)
        }
        guard control.qrIssueId == issue else { fatalError("QR did not propagate through Combine") }
        func count(_ status: String) -> Int {
            reports.filter { ($0["payload"] as? [String: Any])?["status"] as? String == status }.count
        }
        func countError(_ error: String) -> Int {
            reports.filter { ($0["payload"] as? [String: Any])?["errorCode"] as? String == error }.count
        }
        control.qrRendered(issue: issue, succeeded: true)
        guard count("READY") == 0 else { fatalError("READY precedes CONNECTED") }
        control.fixtureReleaseGameStatus()
        guard count("CONNECTED") == 1 && count("READY") == 1 else {
            fatalError("A QR rendered before CONNECTED must send READY once CONNECTED is reported")
        }
        control.qrHidden(issue: issue)
        guard count("FAILED") == 1 && control.qrIssueId == issue else {
            fatalError("Hiding settings must report unavailability without discarding the issued QR")
        }
        guard !control.fixturePendingStatuses(issue: issue).contains("READY") else {
            fatalError("A pending READY must not be retried while its QR is hidden")
        }
        control.qrRendered(issue: issue, succeeded: true)
        guard count("READY") == 2 else { fatalError("Returning from settings must report READY again") }
        guard !control.fixturePendingStatuses(issue: issue).contains("FAILED") else {
            fatalError("A pending hidden report must not be retried after this QR is visible again")
        }
        let replacement = UUID().uuidString
        receive(["protocolVersion": "0.1", "type": "PARTICIPANT_JOIN_QR_SET", "sessionId": "fixture-session",
                 "teamId": "A", "timestamp": stamp, "stateVersion": 3,
                 "payload": ["issueRequestId": replacement, "joinUrl": "https://example.test/join-new",
                             "expiresAt": ProtocolDateFormatter.string(from: Date().addingTimeInterval(60))]])
        for _ in 0..<100 {
            if control.qrIssueId == replacement { break }
            try? await Task.sleep(nanoseconds: 20_000_000)
        }
        guard control.qrIssueId == replacement else { fatalError("Replacement QR did not propagate") }
        control.qrHidden(issue: issue)
        control.qrRendered(issue: issue, succeeded: true)
        guard count("READY") == 2 && count("FAILED") == 1 else {
            fatalError("Callbacks for the old image must not change the replacement's status")
        }
        control.qrRendered(issue: replacement, succeeded: true)
        guard count("READY") == 3 else { fatalError("Replacement QR should report its own READY") }
        control.qrRendered(issue: replacement, succeeded: false)
        guard count("FAILED") == 2 && !control.fixturePendingStatuses(issue: replacement).contains("READY") else {
            fatalError("A rendering failure must supersede the replacement's pending READY")
        }
        // A QR reappearing supersedes a prior issue-unknown QR failure, but not a game failure.
        control.fixtureReportFailure(issue: nil, error: "QR_UNAVAILABLE")
        control.fixtureReportFailure(issue: nil, error: "STATE_SYNC_TIMEOUT")
        control.qrRendered(issue: replacement, succeeded: true)
        guard !control.fixtureHasPending(status: "FAILED", issue: nil, error: "QR_UNAVAILABLE"),
              control.fixtureHasPending(status: "FAILED", issue: nil, error: "STATE_SYNC_TIMEOUT"),
              control.fixtureHasPending(status: "CONNECTED", issue: nil, error: nil) else {
            fatalError("A visible QR must supersede only its prior QR-unavailable report")
        }

        // The image can fail before CONNECTED reaches the controller. Preserve that result,
        // then report it once the deferred real status callback is delivered.
        control.fixtureDeferGameStatus()
        let beforeConnectedFailure = countError("QR_RENDER_FAILED")
        control.qrRendered(issue: replacement, succeeded: false)
        guard countError("QR_RENDER_FAILED") == beforeConnectedFailure else {
            fatalError("A render failure cannot be reported before CONNECTED")
        }
        control.fixtureReleaseGameStatus()
        guard countError("QR_RENDER_FAILED") == beforeConnectedFailure + 1 else {
            fatalError("A render failure must be reported after CONNECTED")
        }
        control.fixtureReleaseGameStatus()
        guard countError("QR_RENDER_FAILED") == beforeConnectedFailure + 1 else {
            fatalError("A deferred render failure must be reported only once")
        }

        // The same outcome is deferred while the server clock sample is pending.
        control.qrRendered(issue: replacement, succeeded: true)
        game.fixtureSetTimeSyncPending(true)
        let beforeClockFailure = countError("QR_RENDER_FAILED")
        control.qrRendered(issue: replacement, succeeded: false)
        guard countError("QR_RENDER_FAILED") == beforeClockFailure else {
            fatalError("A render failure must wait for the pending server clock")
        }
        game.fixtureSetTimeSyncPending(false)
        for _ in 0..<100 {
            if countError("QR_RENDER_FAILED") == beforeClockFailure + 1 { break }
            try? await Task.sleep(nanoseconds: 20_000_000)
        }
        guard countError("QR_RENDER_FAILED") == beforeClockFailure + 1 else {
            fatalError("A render failure must be reported after the clock becomes available")
        }
        game.fixtureSetTimeSyncPending(true)
        control.qrRendered(issue: replacement, succeeded: false)
        control.qrHidden(issue: replacement)
        game.fixtureSetTimeSyncPending(false)
        try? await Task.sleep(nanoseconds: 100_000_000)
        guard countError("QR_RENDER_FAILED") == beforeClockFailure + 1 else {
            fatalError("A hidden image must not report a deferred render failure")
        }
        game.fixtureSetTimeSyncPending(true)
        control.qrRendered(issue: replacement, succeeded: false)
        let thirdIssue = UUID().uuidString
        receive(["protocolVersion": "0.1", "type": "PARTICIPANT_JOIN_QR_SET", "sessionId": "fixture-session",
                 "teamId": "A", "timestamp": stamp, "stateVersion": 4,
                 "payload": ["issueRequestId": thirdIssue, "joinUrl": "https://example.test/join-third",
                             "expiresAt": ProtocolDateFormatter.string(from: Date().addingTimeInterval(60))]])
        for _ in 0..<100 {
            if control.qrIssueId == nil { break }
            try? await Task.sleep(nanoseconds: 20_000_000)
        }
        guard control.qrIssueId == nil else { fatalError("Old QR was not cleared while awaiting the clock") }
        game.fixtureSetTimeSyncPending(false)
        for _ in 0..<100 {
            if control.qrIssueId == thirdIssue { break }
            try? await Task.sleep(nanoseconds: 20_000_000)
        }
        guard control.qrIssueId == thirdIssue, countError("QR_RENDER_FAILED") == beforeClockFailure + 1 else {
            fatalError("Reissue must discard a deferred render failure for the previous QR")
        }
        control.stop(clearGame: true); game.fixtureSend = nil; control.fixtureControlSend = nil
        print("PASS: delayed CONNECTED, QR visibility and same-issue redisplay")
    }
}
