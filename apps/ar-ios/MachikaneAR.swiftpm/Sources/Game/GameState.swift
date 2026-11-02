import Foundation
import Combine
import simd

/// Visual interference presentation state
public enum InterferencePresentationState: String, Codable, CaseIterable {
    case none = "NORMAL"
    case glitchWarning = "GLITCH_WARNING"
    case recovering = "REMOVING_NOISE"
    case cleared = "CLEARED"
}

/// Central state model for Machikane AR application.
/// Strictly decoupled: ARCoordinator only publishes raw tracking facts and camera transforms.
/// Game Server client (or Mock) drives server-level transitions.
public final class GameState: ObservableObject {
    public var offlineSmallPuzzleEnabled=false
    private var offlineGlow:Float=0
    private var offlineGlowDate:Date?
    public func updateOfflineGlow(target:Float,at date:Date)->Float {
        let dt=date.timeIntervalSince(offlineGlowDate ?? date.addingTimeInterval(-1.0/30));offlineGlowDate=date
        offlineGlow=OfflineVisualTimeline.smoothedGlow(current:offlineGlow,target:target,delta:dt)
        return offlineGlow
    }
    @Published public private(set) var offlineObservationHeightCM=OfflineObservationReference.defaultHeightCM
    public var offlineRenderDistanceMeters:Float=1.1
    public func setOfflineObservationHeightCM(_ value:Double) {
        let height=OfflineObservationReference.normalizedHeightCM(value)
        guard height != offlineObservationHeightCM else { return }
        offlineObservationHeightCM=height
        invalidateObservationPose();offlineLastMaterialDate=nil
        OfflineObservationReference.saveHeightCM(height)
    }
    public var offlineLastMaterialDate: Date?
    @Published public var offlineVisual = OfflineVisualSample()
    @Published public var offlineProjectionJSON = "{}"
    @Published public var offlinePeelColor = 0
    @Published public var productionOpeningSeconds: Double = 0
    public private(set) var productionOpeningReplayGeneration = 0
    /// Presentation-only replay; keep the world anchor and server progress intact.
    public func replayProductionOpening() {
        guard productionModeEnabled else { return }
        productionOpeningReplayGeneration &+= 1
        productionOpeningSeconds = 0
        setProductionOpeningComplete(false)
    }
    @Published public private(set) var productionModeEnabled = false
    @Published public private(set) var productionFloorConfiguration: ProductionFloorConfiguration?
    @Published public private(set) var productionPeelingStep: Int?
    @Published public private(set) var productionPeel: Float = 0
    @Published public private(set) var productionScreenCentre: SIMD2<Float>?
    @Published public private(set) var productionOpeningComplete = false
    @Published public private(set) var productionFilterPass: OpticalFilterPass?
    public func setProductionFilterPass(_ value: OpticalFilterPass?) {
        if productionFilterPass != value { productionFilterPass = value }
    }
    public func setProductionScreenCentre(_ value: SIMD2<Float>?) { productionScreenCentre = value }
    public func setProductionOpeningComplete(_ value: Bool) { if productionOpeningComplete != value { productionOpeningComplete = value } }

    public func enableProductionMode() { productionModeEnabled = true }
    /// Rescan only the AR placement. Transport, filter and puzzle progression are preserved.
    public func rescanProductionFloor() {
        guard productionModeEnabled else { return }
        productionOpeningComplete = false
        productionOpeningSeconds = 0
        productionScreenCentre = nil
        activeFloorPortalId = nil
        setTrackingNormal(false)
        resetGeneration += 1
    }
    public func configureProductionFloor(_ config: ProductionFloorConfiguration) {
        guard config.isReady else { return }
        productionFloorConfiguration = config
        productionOpeningComplete = false
        productionOpeningSeconds = 0
        resetGeneration += 1
        invalidateObservationPose()
    }
    public func setProductionVisuals(step: Int, peelingStep: Int?, peel: Float) {
        finalPuzzleStep = step; productionPeelingStep = peelingStep; productionPeel = peel
    }

    // --- Session & Team Context ---
    @Published public private(set) var teamId: String = "A"
    @Published public private(set) var sessionId: String = UUID().uuidString
    @Published public private(set) var protocolPhase: ProtocolPhase = .observation
    @Published public private(set) var connectionStatus: String = "MOCK_MODE"

    /// Reset generation counter to notify coordinator and views of session resets
    @Published public private(set) var resetGeneration: Int = 0

    // --- Networking Abstraction ---
    public let serverClient: GameServerClient

    // --- Interference Sequence State (中謎) ---
    @Published public private(set) var interferencePresentation: InterferencePresentationState = .none
    @Published public private(set) var interferenceCleared: Bool = false
    private var interferenceRemovalToken: UUID?
    private var isInterferenceRemovalSent: Bool = false

    // --- Final Puzzle State Machine (大謎 3-Step) ---
    public let finalPuzzle: FinalPuzzleStateMachine
    @Published public private(set) var finalPuzzleStep: Int = 0
    @Published public private(set) var isFinalPuzzleUnlocked: Bool = false
    @Published public private(set) var finalPuzzleProgress: Int = 0
    @Published public private(set) var revealedCoordinates: CelestialCoordinates?
    @Published public private(set) var lastScanResult: ScanResult?

    // --- Real-time Relative Observation Angle (大謎 Angle HUD) ---
    @Published public private(set) var relativeYawDegrees: Float = 0.0
    @Published public private(set) var relativeElevationDegrees: Float = 0.0
    @Published public private(set) var relativeDistanceMeters: Float = 0.0
    @Published public private(set) var isObservationPoseValid: Bool = false
    @Published public private(set) var lastObservationReceivedAt: Date?
    private var lastPoseTimestamp: TimeInterval = 0

    // --- Final Transmission & Cleared Sequence (フィナーレ) ---
    @Published public private(set) var stopWaveEffectActive: Bool = false
    @Published public private(set) var stopWaveStartedAt: String?
    @Published public private(set) var stopWaveEndsAt: String?
    @Published public private(set) var gameClearedAt: String?
    @Published public private(set) var isGameCleared: Bool = false
    private var stopWaveToken: UUID?

    // --- Visual Filter State ---
    @Published public private(set) var currentFilter: MarkerFilter = .none
    @Published public private(set) var pendingFilter: MarkerFilter?
    @Published public private(set) var filterPromptKind: FilterPromptKind?

    // --- AR Tracking & Diagnostics ---
    @Published public private(set) var detectedMarker: String?
    @Published public private(set) var activeFloorPortalId: String?
    @Published public private(set) var debugStatus: String = "TRACKING STARTING"
    @Published public private(set) var isTrackingNormal: Bool = false
    @Published public private(set) var errorMessage: String?
    @Published public var floorReferenceVisible = false
    @Published public var floorCorrectionEnabled = true
    @Published public private(set) var floorDiagnostics = FloorTrackingDiagnostics()
    public func setFloorDiagnostics(_ value: FloorTrackingDiagnostics) {
        if floorDiagnostics != value { floorDiagnostics = value }
    }

    // --- UI Controls ---
    @Published public var isDebugMenuPresented: Bool = false

    public var isFilterChoicePresented: Bool {
        pendingFilter != nil && filterPromptKind != nil
    }

    // MARK: - Initializer & Deinitializer

    public init(
        serverClient: GameServerClient = MockGameServerClient(),
        finalPuzzleConfig: FinalPuzzleConfig = FinalPuzzleConfig()
    ) {
        self.serverClient = serverClient
        self.finalPuzzle = FinalPuzzleStateMachine(config: finalPuzzleConfig)

        serverClient.eventHandler = { [weak self] envelope in
            guard let self else { return }
            let capturedGen = self.resetGeneration
            DispatchQueue.main.async { [weak self] in
                guard let self, self.resetGeneration == capturedGen else { return }
                self.handleServerEnvelope(envelope)
            }
        }
        serverClient.start(sessionId: sessionId, teamId: teamId)
    }

    deinit {
        interferenceRemovalToken = nil
        stopWaveToken = nil
        serverClient.eventHandler = nil
        serverClient.stop()
    }

    // MARK: - Server Event Envelope Handling

    public func handleServerEnvelope(_ envelope: ServerEventEnvelope) {
        // Enforce session & team context match before mutating any local state
        guard envelope.sessionId == self.sessionId, envelope.teamId == self.teamId else {
            // Stale or foreign context event: ignore mismatch
            return
        }
        handleServerEvent(envelope.event)
    }

    public func handleServerEvent(_ event: ServerEvent) {
        switch event {
        case .stateSync:
            // Non-goal for vertical slice milestone; type preserved without behavior
            break

        case let .interferenceStarted(phase):
            // Ignore interference start once puzzle is unlocked, in finale/transmission, or completed
            guard interferencePresentation == .none && !isFinalPuzzleUnlocked && protocolPhase != .finalTransmission && protocolPhase != .finished && !isGameCleared else {
                return
            }

            // Locked filter actions and clear current filter upon interference
            self.protocolPhase = phase
            self.interferencePresentation = .glitchWarning
            self.interferenceCleared = false
            self.currentFilter = .none
            self.clearPendingFilterPrompt()
            self.interferenceRemovalToken = nil
            self.isInterferenceRemovalSent = false
            self.debugStatus = "INTERFERENCE DETECTED"

            if !finalPuzzle.isUnlocked {
                finalPuzzle.lockPuzzle()
                syncFinalPuzzleState()
            }

        case let .interferenceCleared(cleared):
            // Process ONLY when in glitchWarning; ignore clears while recovering or already cleared
            guard cleared, interferencePresentation == .glitchWarning else { return }

            self.interferenceCleared = true
            self.interferencePresentation = .recovering
            self.debugStatus = "INTERFERENCE CLEARING..."

            let token = UUID()
            self.interferenceRemovalToken = token
            let targetGeneration = self.resetGeneration
            let targetSession = self.sessionId
            let targetTeam = self.teamId

            // One-send latched timer with generation, session, team, and token validation
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in
                guard let self else { return }
                guard self.resetGeneration == targetGeneration,
                      self.sessionId == targetSession,
                      self.teamId == targetTeam,
                      self.interferenceRemovalToken == token,
                      !self.isInterferenceRemovalSent else {
                    return
                }
                self.completeInterferenceRemovalPresentation()
            }

        case let .interferenceRemovalPresentedResult(ok, finalPuzzleUnlocked):
            // Guard result on isInterferenceRemovalSent and recovering state
            guard isInterferenceRemovalSent && interferencePresentation == .recovering else { return }

            if ok && finalPuzzleUnlocked {
                self.interferencePresentation = .cleared
                self.finalPuzzle.unlockPuzzle()
                self.debugStatus = "FINAL PUZZLE UNLOCKED"
                syncFinalPuzzleState()
            }

        case let .finalPuzzleCompletedResult(accepted, coordinates):
            // Guard completion result on currentStep == 3 and completion sent latch
            guard finalPuzzle.currentStep == 3 && finalPuzzle.hasSentCompletion else { return }

            if accepted {
                self.finalPuzzle.setCoordinates(coordinates)
                self.debugStatus = "SIGNAL SOURCE IDENTIFIED"
                syncFinalPuzzleState()
            }

        case let .finalPuzzleStepSet(overrideRequestId, step, coordinates):
            let result = finalPuzzle.applyStepOverride(
                overrideRequestId: overrideRequestId,
                targetStep: step,
                coordinates: coordinates,
                sessionId: sessionId,
                teamId: teamId
            )
            switch result {
            case let .applied(newStep):
                self.debugStatus = "OVERRIDE APPLIED: STEP \(newStep)"
                syncFinalPuzzleState()
            case .duplicateIgnored:
                self.debugStatus = "OVERRIDE DUPLICATE IGNORED"
            case let .staleStepIgnored(current, req):
                self.debugStatus = "OVERRIDE STALE (CURRENT \(current) >= REQ \(req))"
            case .invalidPayloadRejection:
                self.debugStatus = "OVERRIDE REJECTED (INVALID PAYLOAD)"
            }

        case let .stopWaveEffectStarted(started, startedAt, endsAt):
            // Ignore repeated event if game is already cleared
            guard !isGameCleared else { return }

            if started {
                // Parse RFC3339 timestamps supporting fractional seconds, rejecting invalid values without fallback
                let endDate: Date?
                let isoFormatter = ISO8601DateFormatter()
                isoFormatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
                if let date = isoFormatter.date(from: endsAt) {
                    endDate = date
                } else {
                    isoFormatter.formatOptions = [.withInternetDateTime]
                    endDate = isoFormatter.date(from: endsAt)
                }

                guard let parsedEnd = endDate else {
                    // Invalid timestamp: reject event (do not fabricate fallback duration)
                    self.errorMessage = "INVALID STOP_WAVE endsAt TIMESTAMP: \(endsAt)"
                    return
                }

                self.stopWaveEffectActive = true
                self.stopWaveStartedAt = startedAt
                self.stopWaveEndsAt = endsAt
                self.protocolPhase = .finalTransmission
                self.debugStatus = "STOP WAVE TRANSMITTING"

                // Past end clamped to 0s, not fabricated 15s
                let remaining = parsedEnd.timeIntervalSinceNow
                let duration: TimeInterval = max(0, remaining)

                // Compute presentation completion timer synchronized to endsAt
                let token = UUID()
                self.stopWaveToken = token
                let targetGeneration = self.resetGeneration
                let targetSession = self.sessionId
                let targetTeam = self.teamId

                DispatchQueue.main.asyncAfter(deadline: .now() + duration) { [weak self] in
                    guard let self else { return }
                    guard self.resetGeneration == targetGeneration,
                          self.sessionId == targetSession,
                          self.teamId == targetTeam,
                          self.stopWaveToken == token else {
                        return
                    }
                    self.stopWaveEffectActive = false
                    if !self.isGameCleared {
                        self.debugStatus = "STOP WAVE TRANSMISSION ENDED"
                    }
                }
            }

        case let .gameCleared(clearedAt):
            self.stopWaveEffectActive = false
            self.isGameCleared = true
            self.gameClearedAt = clearedAt
            self.protocolPhase = .finished
            self.debugStatus = "MISSION COMPLETE"

        case let .error(code, message):
            self.errorMessage = "SERVER ERROR [\(code)]: \(message)"
        }
    }

    // MARK: - Medium Riddle (Interference Removal Flow)

    public func completeInterferenceRemovalPresentation() {
        guard interferencePresentation == .recovering else { return }
        guard !isInterferenceRemovalSent else { return }
        isInterferenceRemovalSent = true
        serverClient.send(.interferenceRemovalPresented)
    }

    // MARK: - Large Riddle (SCAN Button & Angle Observation)

    /// Called by ARSessionCoordinator to update real-time relative observation angle
    public func updateObservationPose(pose: AngleCalculator.ObservationPose, timestamp: TimeInterval, observedAt: Date = Date()) {
        let dt: Float
        if lastPoseTimestamp > 0 && timestamp > lastPoseTimestamp {
            dt = Float(min(0.1, timestamp - lastPoseTimestamp))
        } else {
            dt = 1.0 / 60.0
        }
        lastPoseTimestamp = timestamp
        lastObservationReceivedAt = observedAt

        self.relativeYawDegrees = pose.yawDegrees
        self.relativeElevationDegrees = pose.elevationDegrees
        self.relativeDistanceMeters = pose.distanceMeters
        self.isObservationPoseValid = true

        // Update slip animation presentation in state machine based on actual elapsed time dt
        finalPuzzle.updateSlip(deltaTime: dt)
        finalPuzzleProgress = finalPuzzle.progressPercentage
    }

    public func invalidateObservationPose() {
        self.isObservationPoseValid = false
        offlineProjectionJSON = "{}"
        self.lastPoseTimestamp = 0
        self.lastObservationReceivedAt = nil
    }

    /// User pressed the physical SCAN button on the HUD.
    /// Strictly edge-triggered: angle and filter checks occur ONLY upon this user action.
    public func pressScanButton() {
        // Block scanning while finale / stop wave or game clear is active
        guard !stopWaveEffectActive && !isGameCleared else { return }
        // Guard protocolPhase not finalTransmission or finished
        guard protocolPhase != .finalTransmission && protocolPhase != .finished else { return }
        // Guard no glitch or recovering state
        guard interferencePresentation != .glitchWarning && interferencePresentation != .recovering else { return }

        // Require fresh observation pose (age <= 0.5s)
        let isPoseFresh: Bool
        if let lastReceived = lastObservationReceivedAt {
            isPoseFresh = Date().timeIntervalSince(lastReceived) <= 0.5
        } else {
            isPoseFresh = false
        }

        let result = finalPuzzle.evaluateScan(
            filter: currentFilter,
            currentYaw: relativeYawDegrees,
            currentElevation: relativeElevationDegrees,
            isTrackingNormal: isTrackingNormal && isObservationPoseValid && isPoseFresh && activeFloorPortalId != nil
        )
        self.lastScanResult = result

        switch result {
        case let .success(newStep):
            self.debugStatus = "SCAN SUCCESS: STEP \(newStep)"
            syncFinalPuzzleState()

            // If Step 3 complete, send completion event once
            if finalPuzzle.shouldSendCompletion() {
                finalPuzzle.markCompletionSent()
                serverClient.send(.finalPuzzleCompleted)
            }

        case let .wrongFilter(expected, _):
            self.debugStatus = "SCAN FAILED: NEED \(expected.rawValue)"

        case let .wrongAngle(yawDiff, elevDiff):
            self.debugStatus = String(format: "SCAN MISALIGNED (ΔYaw: %.1f°, ΔElev: %.1f°)", yawDiff, elevDiff)

        case .trackingNotReady:
            self.debugStatus = "SCAN ERROR: TARGET NOT TRACKED"

        case .puzzleNotUnlocked:
            self.debugStatus = "SCAN ERROR: PUZZLE LOCKED"

        case .alreadyCompleted:
            self.debugStatus = "SCAN: TRACE COMPLETED"
        }
    }

    private func syncFinalPuzzleState() {
        self.finalPuzzleStep = finalPuzzle.currentStep
        self.isFinalPuzzleUnlocked = finalPuzzle.isUnlocked
        self.finalPuzzleProgress = finalPuzzle.progressPercentage
        self.revealedCoordinates = finalPuzzle.revealedCoordinates
    }

    // MARK: - State Setters & Helpers

    public func setTeamId(_ id: String) {
        guard id != teamId else { return }
        teamId = id
        resetGameSession(newSessionId: sessionId, keepAppliedOverrides: true)
    }

    public func setSessionId(_ id: String) {
        guard id != sessionId else { return }
        resetGameSession(newSessionId: id, keepAppliedOverrides: true)
    }

    public func setProtocolPhase(_ phase: ProtocolPhase) { protocolPhase = phase }

    public func setDetectedMarker(_ marker: String?) { detectedMarker = marker }
    public func setActiveFloorPortalId(_ portalId: String?) { activeFloorPortalId = portalId }
    public func setFilter(_ filter: MarkerFilter) { currentFilter = filter }

    public func setDebugStatus(_ status: String) {
        debugStatus = status
    }

    /// Explicit camera tracking state update (completely separated from debugStatus strings)
    public func setTrackingNormal(_ isNormal: Bool) {
        isTrackingNormal = isNormal
        if !isNormal {
            invalidateObservationPose()
        }
    }

    public func setError(_ message: String?) { errorMessage = message }

    /// Full session reset
    public func resetGameSession(newSessionId: String = UUID().uuidString, keepAppliedOverrides: Bool = false) {
        resetGeneration += 1
        sessionId = newSessionId
        protocolPhase = .observation
        interferencePresentation = .none
        interferenceCleared = false
        interferenceRemovalToken = nil
        isInterferenceRemovalSent = false

        stopWaveEffectActive = false
        stopWaveStartedAt = nil
        stopWaveEndsAt = nil
        stopWaveToken = nil
        gameClearedAt = nil
        isGameCleared = false

        currentFilter = .none
        pendingFilter = nil
        filterPromptKind = nil
        detectedMarker = nil
        activeFloorPortalId = nil
        errorMessage = nil
        lastScanResult = nil
        invalidateObservationPose()

        finalPuzzle.reset(keepAppliedOverrides: keepAppliedOverrides)
        syncFinalPuzzleState()

        if let mock = serverClient as? MockGameServerClient {
            mock.clearLog()
        }
        serverClient.start(sessionId: sessionId, teamId: teamId)
        debugStatus = "SESSION RESET"
    }

    // MARK: - Filter Detection Dialog Flow

    public func detectFilter(_ filter: MarkerFilter) {
        guard !productionModeEnabled else { return }
        // Lock filter actions while interference is active or recovering
        guard interferencePresentation == .none || interferencePresentation == .cleared else { return }
        guard filter == .red || filter == .blue || filter == .green || filter == .yellow else { return }
        guard pendingFilter == nil else { return }

        switch currentFilter {
        case .none:
            pendingFilter = filter
            filterPromptKind = .apply

        case .blue where filter == .red,
             .red where filter == .blue:
            pendingFilter = filter
            filterPromptKind = .replace

        default:
            if currentFilter != filter {
                pendingFilter = filter
                filterPromptKind = .replace
            }
        }
    }

    public func acceptPendingFilter() {
        guard !productionModeEnabled else { return }
        guard let pendingFilter, filterPromptKind != nil else { return }
        currentFilter = pendingFilter
        clearPendingFilterPrompt()
    }

    public func declinePendingFilter() {
        guard let filterPromptKind, let pending = pendingFilter else { return }

        switch filterPromptKind {
        case .apply:
            break
        case .replace:
            if (currentFilter == .blue && pending == .red) || (currentFilter == .red && pending == .blue) {
                currentFilter = .purple
            }
        }

        clearPendingFilterPrompt()
    }

    private func clearPendingFilterPrompt() {
        pendingFilter = nil
        filterPromptKind = nil
    }
}
