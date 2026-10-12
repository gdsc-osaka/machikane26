import Foundation

/// Abstraction layer for Game Server communications.
/// Keeps networking strictly decoupled from AR tracking and RealityKit rendering.
public protocol GameServerClient: AnyObject {
    var eventHandler: ((ServerEventEnvelope) -> Void)? { get set }
    var outboundLog: [ClientEventRecord] { get }

    func start(sessionId: String, teamId: String)
    func stop()
    func send(_ event: ClientEvent)
}

/// In-memory Mock implementation of GameServerClient for standalone Vertical Slice testing.
/// Simulates server responses according to protocol specifications.
public final class MockGameServerClient: GameServerClient {
    public var eventHandler: ((ServerEventEnvelope) -> Void)?
    public private(set) var outboundLog: [ClientEventRecord] = []

    public private(set) var currentSessionId: String = ""
    public private(set) var currentTeamId: String = ""

    private var isStarted: Bool = false
    private var stopWaveTimerToken: UUID?
    public var autoRespond: Bool = true
    public var defaultMockCoordinates: CelestialCoordinates = CelestialCoordinates(ra: 12, dec: 35)!

    public init() {}

    deinit {
        stop()
    }

    public func start(sessionId: String, teamId: String) {
        self.currentSessionId = sessionId
        self.currentTeamId = teamId
        self.isStarted = true
    }

    public func stop() {
        self.isStarted = false
        self.stopWaveTimerToken = nil
    }

    public func clearLog() {
        outboundLog.removeAll()
        self.stopWaveTimerToken = nil
    }

    public func send(_ event: ClientEvent) {
        let record = ClientEventRecord(
            type: event.messageType,
            payloadSummary: "{}"
        )
        outboundLog.insert(record, at: 0)

        guard isStarted, autoRespond else { return }

        switch event {
        case .stateSyncRequested:
            // Non-goal for standalone vertical slice; no behavior
            break

        case .interferenceRemovalPresented:
            // Server acknowledges removal presentation and unlocks final puzzle
            let response = ServerEvent.interferenceRemovalPresentedResult(
                ok: true,
                finalPuzzleUnlocked: true
            )
            emit(response)

        case .finalPuzzleCompleted:
            // Server accepts final puzzle completion and returns coordinates
            let response = ServerEvent.finalPuzzleCompletedResult(
                accepted: true,
                coordinates: defaultMockCoordinates
            )
            emit(response)
        }
    }

    private func emit(_ event: ServerEvent) {
        guard isStarted else { return }
        let envelope = ServerEventEnvelope(
            sessionId: currentSessionId,
            teamId: currentTeamId,
            event: event
        )
        eventHandler?(envelope)
    }

    // MARK: - Simulation Triggers (Used by Debug Menu & Testing)

    public func triggerInterferenceStarted() {
        emit(.interferenceStarted(phase: .interference))
    }

    public func triggerInterferenceCleared() {
        emit(.interferenceCleared(cleared: true))
    }

    public func triggerFinalPuzzleStepSet(step: Int, overrideRequestId: String = UUID().uuidString) {
        let coords = (step == 3) ? defaultMockCoordinates : nil
        emit(.finalPuzzleStepSet(
            overrideRequestId: overrideRequestId,
            step: step,
            coordinates: coords
        ))
    }

    public func triggerStopWaveEffectStarted(durationSeconds: TimeInterval = 15.0) {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let now = Date()
        let end = now.addingTimeInterval(durationSeconds)
        let token = UUID()
        self.stopWaveTimerToken = token
        let capturedSession = currentSessionId
        let capturedTeam = currentTeamId

        emit(.stopWaveEffectStarted(
            started: true,
            startedAt: formatter.string(from: now),
            endsAt: formatter.string(from: end)
        ))

        // Schedule GAME_CLEARED at endsAt with token, session, and team invalidation
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0, durationSeconds)) { [weak self] in
            guard let self else { return }
            guard self.isStarted,
                  self.stopWaveTimerToken == token,
                  self.currentSessionId == capturedSession,
                  self.currentTeamId == capturedTeam else {
                return
            }
            self.triggerGameCleared()
        }
    }

    public func triggerGameCleared() {
        let formatter = ISO8601DateFormatter()
        emit(.gameCleared(clearedAt: formatter.string(from: Date())))
    }
}
