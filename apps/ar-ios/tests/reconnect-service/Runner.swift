import Foundation

// This fixture drives ServerConnectionService itself and its real state machines.
// RECONNECT_FIXTURE replaces only the network send/receive boundary. It does not
// test URLSession, SwiftUI scenePhase delivery, or a physical iPad.
@MainActor
final class ServiceFixture {
    let service: ServerConnectionService
    var sent: [[String: Any]] = []
    private let session = "fixture-session"
    private let team = "A"
    private let client: String
    private let timestamp = "2026-10-30T05:44:13.000Z"

    init(client: String = "fixture-ipad", service: ServerConnectionService? = nil) {
        self.client = client
        self.service = service ?? ServerConnectionService()
        self.service.fixtureSend = { [weak self] data in
            guard let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                fatalError("Fixture received invalid outgoing JSON")
            }
            self?.sent.append(object)
        }
    }

    func count(_ type: String) -> Int { sent.filter { $0["type"] as? String == type }.count }
    func last(_ type: String) -> [String: Any] {
        guard let result = sent.last(where: { $0["type"] as? String == type }) else {
            fatalError("Missing outgoing \(type)")
        }
        return result
    }
    func receive(_ object: [String: Any]) {
        service.fixtureReceive(try! JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]))
    }
    func connect(anonymous: Bool = false) {
        service.connect(urlString: "wss://127.0.0.1:1/ws?sessionId=fixture-session&teamId=A",
                        clientId: client, clientVersion: "fixture", deviceToken: anonymous ? "" : "fixture-token",
                        allowAnonymousDevice: anonymous)
    }
    func helloAccepted() {
        guard let request = last("CLIENT_HELLO")["requestId"] as? String else { fatalError("HELLO requestId missing") }
        receive(["protocolVersion": "0.1", "type": "CLIENT_HELLO_RESULT", "requestId": request,
                 "sessionId": session, "teamId": team, "timestamp": timestamp,
                 "payload": ["accepted": true, "role": "AR", "clientId": client,
                             "assignedSessionId": session, "assignedTeamId": team]])
    }
    func snapshot(version: Int = 1, phase: String = "INTERFERENCE", cleared: Bool = true,
                  unlocked: Bool = false, coordinates: Bool = false, stopWave: Bool = false) {
        let start = "2026-10-30T05:44:13.354Z"
        let end = "2026-10-30T05:44:28.354Z"
        let startValue: Any = stopWave ? (start as Any) : NSNull()
        let endValue: Any = stopWave ? (end as Any) : NSNull()
        receive(["protocolVersion": "0.1", "type": "STATE_SYNC", "sessionId": session,
                 "teamId": team, "timestamp": timestamp, "stateVersion": version,
                 "payload": ["role": "AR", "assigned": true, "phase": phase,
                    "interferenceCleared": cleared, "finalPuzzleUnlocked": unlocked,
                    "coordinatesRevealed": coordinates, "stopWaveEffectStarted": stopWave,
                    "stopWaveEffectStartedAt": startValue,
                    "stopWaveEffectEndsAt": endValue,
                    "gameClearedAt": NSNull()]])
    }
    func synced() { helloAccepted(); snapshot() }
    func cleanup() { service.disconnect(reason: .userInitiated); service.fixtureSend = nil }
}

@main
struct ReconnectServiceTests {
    @MainActor static func main() async {
        var checks = 0
        var failures = 0
        func check(_ condition: @autoclosure () -> Bool, _ name: String) {
            checks += 1
            if condition() { print("PASS \(name)") }
            else { failures += 1; print("FAIL \(name)") }
        }

        // Real ProductionSession + real transport with only socket I/O replaced. The iPad can
        // be put down with no floor pose; a visible foreground removal still finishes after 4 s.
        do {
            let session = ProductionSession()
            let f = ServiceFixture(service: session.connection)
            session.setPresentationVisible(true)
            f.connect(); f.synced()
            check(!session.tracking.isTrackingNormal && !session.tracking.isObservationPoseValid,
                  "removal fixture has no tracked floor or observation pose")
            let start = Date()
            session.tick(start)
            guard let token = session.removalToken else { fatalError("Expected removal presentation token") }
            session.tick(start.addingTimeInterval(3.99))
            session.noiseRemovalRendered(token)
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 0,
                  "real session does not report removal before four seconds")
            session.tick(start.addingTimeInterval(4.01))
            session.noiseRemovalRendered(token)
            session.noiseRemovalRendered(token)
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 1,
                  "real session reports removal once after four seconds without tracking")
            f.cleanup()
        }
        // A stale presentation token remains invalid after the view is hidden.
        do {
            let session = ProductionSession()
            let f = ServiceFixture(service: session.connection)
            session.setPresentationVisible(true)
            f.connect(); f.synced()
            let start = Date()
            session.tick(start)
            guard let token = session.removalToken else { fatalError("Expected stale-test token") }
            session.setPresentationVisible(false)
            session.tick(start.addingTimeInterval(5))
            session.noiseRemovalRendered(token)
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 0,
                  "hidden session cannot report a stale removal presentation")
            f.cleanup()
        }

        // A TEAM_RESET invalidates the old generation even if the old animation finishes later.
        do {
            let session = ProductionSession()
            let f = ServiceFixture(service: session.connection)
            session.setPresentationVisible(true)
            f.connect(); f.synced()
            let start = Date()
            session.tick(start)
            guard let token = session.removalToken else { fatalError("Expected reset-test token") }
            f.receive(["protocolVersion": "0.1", "type": "TEAM_RESET", "sessionId": "fixture-session",
                       "teamId": NSNull(), "timestamp": "2026-10-30T05:44:14.000Z", "stateVersion": 2,
                       "payload": ["teamId": "A"]])
            session.tick(start.addingTimeInterval(5))
            session.noiseRemovalRendered(token)
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 0,
                  "team reset prevents old removal from notifying current server state")
            f.cleanup()
        }

        // The same local model is used by the actual debug menu and never owns a socket.
        do {
            var local = PrizmDebugPlayback()
            let now = Date(timeIntervalSince1970: 1_800_000_000)
            local.select(.interference, now: now)
            check(local.state.noiseVisible && !local.state.finalPuzzleUnlocked, "preview interference snapshot")
            local.select(.removal, now: now)
            check(local.state.interferenceCleared && !local.state.finalPuzzleUnlocked, "preview removal snapshot")
            local.finishNoisePresentation(now: now)
            check(local.state.finalPuzzleUnlocked, "preview removal acknowledges locally")
            local.select(.step3, now: now)
            check(local.state.completedSteps == 2, "preview step three begins at 65 percent")
            local.select(.step1, now: now)
            check(local.state.completedSteps == 0, "preview can move backward")
            local.select(.identified, now: now)
            check(local.state.coordinatesRevealed && local.state.completedSteps == 3, "preview identification snapshot")
            local.select(.stopWave, now: now)
            let start = local.state.stopWaveStartedAt.flatMap { ProtocolDateFormatter.date(from: $0) }
            let end = local.state.stopWaveEndsAt.flatMap { ProtocolDateFormatter.date(from: $0) }
            check(start != nil && end != nil && abs(end!.timeIntervalSince(start!) - 15) < 0.01, "preview stop wave has 15-second window")
        }

        // Local preview must never send or recreate a real gameplay notice.
        do {
            let f = ServiceFixture(); f.connect(); f.synced()
            f.service.setDebugNoticeSuspended(true)
            f.service.finishNoisePresentation()
            f.service.commitValidatedScan(step: 3)
            f.service.performDebugAction(.removalPresented)
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 0, "preview blocks real notice actions")
            check(f.service.progress.pendingNotices.isEmpty, "preview does not mutate live pending notices")
            f.service.setDebugNoticeSuspended(false)
            f.service.finishNoisePresentation()
            f.service.performDebugAction(.removalPresented)
            check(f.service.isDebugNoticeSuspended && f.count("INTERFERENCE_REMOVAL_PRESENTED") == 0, "exit remains blocked until fresh sync")
            f.snapshot(version: 2)
            check(!f.service.isDebugNoticeSuspended, "fresh sync re-enables normal notice actions")
            f.service.finishNoisePresentation()
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 1, "normal live notice works after preview")
            f.cleanup()
        }
        do {
            let f = ServiceFixture(); f.connect(); f.synced()
            f.service.finishNoisePresentation()
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 1, "live notice is pending before preview")
            f.service.setDebugNoticeSuspended(true)
            f.service.handleBackgroundTransition(); f.service.handleForegroundTransition()
            f.helloAccepted(); f.snapshot(version: 2)
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 1, "reconnect cannot retry notice in preview")
            f.service.setDebugNoticeSuspended(false)
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 1, "pending notice awaits exit snapshot")
            f.snapshot(version: 3)
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 2, "current pending notice retried after snapshot")
            f.cleanup()
        }

        do {
            let f = ServiceFixture(); f.connect(); f.synced()
            f.service.finishNoisePresentation()
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 1, "initial notice sent once")
            f.service.setDebugNoticeSuspended(true)
            // Server advanced independently while the preview was on screen.
            f.snapshot(version: 2, phase: "FINAL_TRANSMISSION", cleared: true, unlocked: true,
                       coordinates: true, stopWave: true)
            f.service.setDebugNoticeSuspended(false)
            f.snapshot(version: 3, phase: "FINAL_TRANSMISSION", cleared: true, unlocked: true,
                       coordinates: true, stopWave: true)
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 1, "obsolete pending notice not replayed after server advances")
            check(f.service.progress.coordinatesRevealed, "live progress continues updating during preview")
            f.cleanup()
        }

        // Anonymous game connections use an empty token and the same background recovery.
        do {
            let f = ServiceFixture(client: "anon_12345678-1234-4234-8234-123456789abc")
            f.connect(anonymous: true); f.synced()
            f.service.handleBackgroundTransition(); f.service.handleBackgroundTransition()
            f.service.handleForegroundTransition(); f.service.handleForegroundTransition()
            check(f.count("CLIENT_HELLO") == 2, "anonymous inactive-background-active reconnects exactly once")
            f.helloAccepted(); f.snapshot()
            check(f.service.status == .synced, "anonymous reconnect redoes HELLO and STATE_SYNC")
            f.cleanup()
        }

        // Home/sleep: first inactive disconnects, second background is a no-op.
        do {
            let f = ServiceFixture(); f.connect(); f.synced()
            check(f.service.status == .synced, "initial HELLO and STATE_SYNC")
            f.service.handleBackgroundTransition(); f.service.handleBackgroundTransition()
            check(!f.service.status.isConnectedOrConnecting, "inactive and background disconnect")
            f.service.handleForegroundTransition(); f.service.handleForegroundTransition()
            check(f.count("CLIENT_HELLO") == 2, "inactive-background-active starts exactly one new HELLO")
            f.helloAccepted()
            f.snapshot(version: 2, phase: "FINAL_TRANSMISSION", cleared: true, unlocked: true,
                       coordinates: true, stopWave: true)
            check(f.service.status == .synced, "reconnect reaches synced")
            check(f.service.progress.assignedSessionId == "fixture-session" && f.service.progress.assignedTeamId == "A", "session and team restored")
            check(f.service.progress.interferenceCleared && f.service.progress.finalPuzzleUnlocked && f.service.progress.coordinatesRevealed, "three flags restored")
            check(f.service.progress.stopWaveStartedAt == "2026-10-30T05:44:13.354Z" &&
                  f.service.progress.stopWaveEndsAt == "2026-10-30T05:44:28.354Z", "stop-wave window restored")
            f.service.handleBackgroundTransition(); f.service.handleForegroundTransition()
            check(f.count("CLIENT_HELLO") == 3, "second background/foreground cycle starts one HELLO")
            f.helloAccepted(); f.snapshot(version: 3, phase: "FINAL_TRANSMISSION", cleared: true,
                                          unlocked: true, coordinates: true, stopWave: true)
            check(f.service.status == .synced, "second cycle reaches synced")
            f.cleanup()
        }

        // Foreground after a transient inactive and while the first HELLO is pending.
        do {
            let f = ServiceFixture(); f.connect()
            check(f.service.status == .awaitingHelloResult, "initial connection in progress")
            f.service.handleBackgroundTransition(); f.service.handleForegroundTransition()
            check(f.count("CLIENT_HELLO") == 2, "inactive-active reconnects a pending HELLO")
            f.cleanup()
        }

        // A pending backoff must survive duplicate background transitions as intent.
        do {
            let f = ServiceFixture(); f.connect(); f.synced()
            f.service.disconnect(reason: .transportClosed(code: nil))
            check(f.service.reconnectAttempt == 1, "network close scheduled backoff")
            f.service.handleBackgroundTransition(); f.service.handleBackgroundTransition()
            f.service.handleForegroundTransition()
            check(f.count("CLIENT_HELLO") == 2, "backoff resumes exactly once after background")
            f.cleanup()
        }

        do {
            let f = ServiceFixture()
            f.service.handleBackgroundTransition(); f.service.handleBackgroundTransition(); f.service.handleForegroundTransition()
            check(f.count("CLIENT_HELLO") == 0, "initial disconnected does not auto-connect")
            f.cleanup()
        }
        do {
            let f = ServiceFixture(); f.connect(); f.synced(); f.service.disconnect(reason: .userInitiated)
            f.service.handleBackgroundTransition(); f.service.handleForegroundTransition()
            check(f.count("CLIENT_HELLO") == 1, "user disconnect does not auto-reconnect")
            f.cleanup()
        }
        do {
            let f = ServiceFixture(); f.connect(); f.synced(); f.service.handleBackgroundTransition()
            f.service.disconnect(reason: .userInitiated); f.service.handleForegroundTransition()
            check(f.count("CLIENT_HELLO") == 1, "user disconnect during background cancels reconnect")
            f.cleanup()
        }
        do {
            let f = ServiceFixture(); f.connect(); f.synced(); f.service.automaticReconnectEnabled = false
            f.service.handleBackgroundTransition(); f.service.handleForegroundTransition()
            check(f.count("CLIENT_HELLO") == 1, "disabled automatic reconnect stays disabled")
            f.cleanup()
        }
        do {
            let f = ServiceFixture(); f.connect()
            let id = f.last("CLIENT_HELLO")["requestId"] as! String
            f.receive(["protocolVersion": "0.1", "type": "ERROR", "requestId": id,
                       "sessionId": NSNull(), "teamId": NSNull(), "timestamp": "2026-10-30T05:44:13.000Z",
                       "payload": ["code": "UNAUTHENTICATED", "message": "Fixture denial", "retryable": false]])
            check(f.service.status == .error(code: "UNAUTHENTICATED", retryable: false), "authentication rejection processed")
            f.service.handleBackgroundTransition(); f.service.handleBackgroundTransition(); f.service.handleForegroundTransition()
            check(f.count("CLIENT_HELLO") == 1, "authentication rejection suppresses reconnect")
            f.cleanup()
        }

        // One in-flight notice per requestId; a reconnect resends the SAME requestId.
        do {
            let f = ServiceFixture(); f.connect(); f.synced(); f.service.finishNoisePresentation()
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 1, "notice sent once")
            let noticeId = f.last("INTERFERENCE_REMOVAL_PRESENTED")["requestId"] as! String
            f.snapshot()
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 1, "duplicate snapshot does not duplicate in-flight notice")
            f.service.handleBackgroundTransition(); f.service.handleBackgroundTransition(); f.service.handleForegroundTransition()
            f.helloAccepted(); f.snapshot()
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 2, "pending notice retried once after reconnect")
            check(f.last("INTERFERENCE_REMOVAL_PRESENTED")["requestId"] as? String == noticeId, "retry preserves requestId for server deduplication")
            f.snapshot()
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 2, "additional snapshot does not duplicate retry")
            let result: [String: Any] = ["protocolVersion": "0.1", "type": "INTERFERENCE_REMOVAL_PRESENTED_RESULT",
                "requestId": noticeId, "sessionId": "fixture-session", "teamId": "A",
                "timestamp": "2026-10-30T05:44:13.000Z", "stateVersion": 2,
                "payload": ["ok": true, "finalPuzzleUnlocked": true]]
            f.receive(result); f.receive(result)
            check(f.service.progress.pendingNotices.isEmpty && f.service.progress.finalPuzzleUnlocked, "duplicate result leaves one completed progression")
            f.cleanup()
        }

        // A retryable result explicitly permits the same pending ID to be retried.
        do {
            let f = ServiceFixture(); f.connect(); f.synced(); f.service.finishNoisePresentation()
            let noticeId = f.last("INTERFERENCE_REMOVAL_PRESENTED")["requestId"] as! String
            f.receive(["protocolVersion": "0.1", "type": "ERROR", "requestId": noticeId,
                       "sessionId": "fixture-session", "teamId": "A", "timestamp": "2026-10-30T05:44:13.000Z",
                       "payload": ["code": "INTERNAL_ERROR", "message": "Fixture retry", "retryable": true]])
            check(f.service.progress.pendingNotices.count == 1, "retryable error keeps pending notice")
            f.service.performDebugAction(.retryPendingNotices)
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 2, "explicit retryable error permits resend")
            check(f.last("INTERFERENCE_REMOVAL_PRESENTED")["requestId"] as? String == noticeId, "explicit retry retains requestId")
            f.snapshot()
            check(f.count("INTERFERENCE_REMOVAL_PRESENTED") == 2, "snapshot does not duplicate explicit retry")
            f.cleanup()
        }

        // A retryable error without manual retry retains the result timeout, so the
        // connection eventually closes and backoff can recover an unacknowledged ID.
        do {
            let f = ServiceFixture(); f.connect(); f.synced(); f.service.finishNoisePresentation()
            let noticeId = f.last("INTERFERENCE_REMOVAL_PRESENTED")["requestId"] as! String
            f.receive(["protocolVersion": "0.1", "type": "ERROR", "requestId": noticeId,
                       "sessionId": "fixture-session", "teamId": "A", "timestamp": "2026-10-30T05:44:13.000Z",
                       "payload": ["code": "INTERNAL_ERROR", "message": "Fixture retry", "retryable": true]])
            for _ in 0..<65 {
                if f.service.reconnectAttempt > 0 { break }
                try? await Task.sleep(nanoseconds: 200_000_000)
            }
            check(f.service.reconnectAttempt > 0, "retryable error preserves timeout and recovery")
            check(f.service.progress.pendingNotices.contains(where: { $0.requestId == noticeId }), "timeout preserves pending request")
            f.cleanup()
        }

        print("Reconnect service fixture: \(checks - failures)/\(checks) checks passed")
        if failures != 0 { exit(1) }
    }
}
