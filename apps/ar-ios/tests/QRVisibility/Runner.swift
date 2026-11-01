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
        control.qrRendered(issue: issue, succeeded: true)
        guard count("READY") == 2 else { fatalError("Returning from settings must report READY again") }
        control.stop(clearGame: true); game.fixtureSend = nil; control.fixtureControlSend = nil
        print("PASS: delayed CONNECTED, QR visibility and same-issue redisplay")
    }
}
