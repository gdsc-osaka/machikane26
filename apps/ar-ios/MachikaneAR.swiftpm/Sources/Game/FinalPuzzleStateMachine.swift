import Foundation

/// Result of evaluating a SCAN button trigger snapshot.
public enum ScanResult: Equatable {
    case success(newStep: Int)
    case wrongFilter(expected: MarkerFilter, actual: MarkerFilter)
    case wrongAngle(yawDiff: Float, elevationDiff: Float)
    case trackingNotReady
    case puzzleNotUnlocked
    case alreadyCompleted
}

/// Result of applying a staff override instruction (FINAL_PUZZLE_STEP_SET).
public enum OverrideResult: Equatable {
    case applied(newStep: Int)
    case duplicateIgnored
    case staleStepIgnored(currentStep: Int, requestedStep: Int)
    case invalidPayloadRejection
}

/// Pure in-memory state machine for the 3-step Final Puzzle (Signal Trace sequence).
/// Pure logic decoupled from ARKit/RealityKit rendering to ensure testability.
public final class FinalPuzzleStateMachine {
    public var config: FinalPuzzleConfig

    public private(set) var isUnlocked: Bool = false
    public private(set) var currentStep: Int = 0 // 0 = not started, 1 = step 1 done (35%), 2 = step 2 done (65%), 3 = 100%
    public private(set) var revealedCoordinates: CelestialCoordinates?
    public private(set) var hasSentCompletion: Bool = false

    /// Applied override IDs organized per "\(sessionId):\(teamId)" context to prevent duplicates.
    public private(set) var appliedOverrideRequestIds: [String: Set<String>] = [:]

    // Slip effect local state
    public private(set) var slipOffset: Float = 0.0

    public init(config: FinalPuzzleConfig = FinalPuzzleConfig()) {
        self.config = config
    }

    // MARK: - State Properties

    public var isCompleted: Bool {
        currentStep >= 3
    }

    public var progressPercentage: Int {
        switch currentStep {
        case 0: return 0
        case 1: return max(30, 35 - Int(slipOffset))
        case 2: return max(60, 65 - Int(slipOffset))
        case 3: return 100
        default: return 100
        }
    }

    /// Layer A is visible only until Step 1 is cleared.
    public var isLayerAVisible: Bool {
        currentStep < 1
    }

    /// Layer B is visible only until Step 2 is cleared.
    public var isLayerBVisible: Bool {
        currentStep < 2
    }

    /// Constellation pattern gets strong bloom/glow on Step 3.
    public var isConstellationBoosted: Bool {
        currentStep >= 3
    }

    // MARK: - Lifecycle & Flow

    public func unlockPuzzle() {
        isUnlocked = true
    }

    public func lockPuzzle() {
        isUnlocked = false
    }

    public func updateSlip(deltaTime: Float) {
        // Local presentation slip effect after Step 1 or 2
        if currentStep == 1 || currentStep == 2 {
            slipOffset = min(3.0, slipOffset + deltaTime * 0.5)
        } else {
            slipOffset = 0.0
        }
    }

    // MARK: - SCAN Evaluation (Edge-triggered snapshot check)

    /// Evaluates current filter and camera angle ONLY when the user presses the SCAN button.
    public func evaluateScan(
        filter: MarkerFilter,
        currentYaw: Float,
        currentElevation: Float,
        isTrackingNormal: Bool
    ) -> ScanResult {
        guard isUnlocked else {
            return .puzzleNotUnlocked
        }
        guard !isCompleted else {
            return .alreadyCompleted
        }
        guard isTrackingNormal else {
            return .trackingNotReady
        }

        let nextStepIndex = currentStep + 1
        guard let stepConfig = config.config(forStep: nextStepIndex) else {
            return .alreadyCompleted
        }

        // 1. Filter match check
        guard filter == stepConfig.requiredFilter else {
            return .wrongFilter(expected: stepConfig.requiredFilter, actual: filter)
        }

        // 2. Relative Angle check with wraparound tolerance
        let yawDiff = AngleCalculator.angleDifferenceDegrees(a: currentYaw, b: stepConfig.targetYawDegrees)
        let elevDiff = AngleCalculator.angleDifferenceDegrees(a: currentElevation, b: stepConfig.targetElevationDegrees)

        guard yawDiff <= stepConfig.yawToleranceDegrees && elevDiff <= stepConfig.elevationToleranceDegrees else {
            return .wrongAngle(yawDiff: yawDiff, elevationDiff: elevDiff)
        }

        // Success: Advance step
        currentStep = nextStepIndex
        slipOffset = 0.0

        return .success(newStep: currentStep)
    }

    /// Checks if a FINAL_PUZZLE_COMPLETED message should be sent to server.
    /// Returns true exactly once when step reaches 3.
    public func shouldSendCompletion() -> Bool {
        if isCompleted && !hasSentCompletion {
            return true
        }
        return false
    }

    public func markCompletionSent() {
        hasSentCompletion = true
    }

    public func setCoordinates(_ coordinates: CelestialCoordinates) {
        self.revealedCoordinates = coordinates
    }

    // MARK: - Staff Override Handling (FINAL_PUZZLE_STEP_SET)

    /// Applies a staff override instruction with strict atomic payload validation,
    /// deduplication, and monotonic progress preservation.
    public func applyStepOverride(
        overrideRequestId: String,
        targetStep: Int,
        coordinates: CelestialCoordinates?,
        sessionId: String,
        teamId: String
    ) -> OverrideResult {
        // 1. ATOMIC VALIDATION (executed before any deduplication recording or state mutation)
        // 1-a. Request ID must be a non-empty, valid UUID
        guard UUID(uuidString: overrideRequestId) != nil else {
            return .invalidPayloadRejection
        }

        // 1-b. Target step must be in 1...3
        guard (1...3).contains(targetStep) else {
            return .invalidPayloadRejection
        }

        // 1-c. Step 3 REQUIRES valid coordinates (ra 0...23, dec 0...90)
        // 1-d. Steps 1 and 2 REQUIRE coordinates to be nil
        if targetStep == 3 {
            guard let coords = coordinates,
                  (0...23).contains(coords.ra),
                  (0...90).contains(coords.dec) else {
                return .invalidPayloadRejection
            }
        } else {
            guard coordinates == nil else {
                return .invalidPayloadRejection
            }
        }

        let contextKey = "\(sessionId):\(teamId)"
        var appliedSet = appliedOverrideRequestIds[contextKey] ?? Set<String>()

        // 2. Deduplication check: ignore if this override ID was already processed in this context
        if appliedSet.contains(overrideRequestId) {
            return .duplicateIgnored
        }

        // Record the requestId in the context set
        appliedSet.insert(overrideRequestId)
        appliedOverrideRequestIds[contextKey] = appliedSet

        // 3. Monotonic protection & Special case:
        // If currentStep == 3 and targetStep == 3, but normal completion occurred and was awaiting
        // server coordinates response (revealedCoordinates is nil), accept the coordinates!
        if currentStep == 3 && targetStep == 3 {
            if self.revealedCoordinates == nil, let coordinates {
                self.revealedCoordinates = coordinates
                self.hasSentCompletion = true
                return .applied(newStep: 3)
            }
            return .staleStepIgnored(currentStep: currentStep, requestedStep: targetStep)
        }

        // Never rewind progress that player already advanced past
        if currentStep >= targetStep {
            return .staleStepIgnored(currentStep: currentStep, requestedStep: targetStep)
        }

        // 4. Apply override step
        isUnlocked = true
        currentStep = targetStep
        slipOffset = 0.0

        if targetStep == 3 {
            if let coordinates {
                self.revealedCoordinates = coordinates
            }
            hasSentCompletion = true
        }

        return .applied(newStep: targetStep)
    }

    // MARK: - Reset

    public func reset(keepAppliedOverrides: Bool = false) {
        isUnlocked = false
        currentStep = 0
        revealedCoordinates = nil
        hasSentCompletion = false
        slipOffset = 0.0
        if !keepAppliedOverrides {
            appliedOverrideRequestIds.removeAll()
        }
    }
}
