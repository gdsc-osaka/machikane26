import Foundation

/// Target observation criteria for each of the 3 large riddle steps.
public struct FinalPuzzleStepConfig: Equatable {
    public let step: Int
    public let requiredFilter: MarkerFilter
    public let targetYawDegrees: Float
    public let targetElevationDegrees: Float
    public let yawToleranceDegrees: Float
    public let elevationToleranceDegrees: Float

    public init(
        step: Int,
        requiredFilter: MarkerFilter,
        targetYawDegrees: Float,
        targetElevationDegrees: Float,
        yawToleranceDegrees: Float = 15.0,
        elevationToleranceDegrees: Float = 12.0
    ) {
        self.step = step
        self.requiredFilter = requiredFilter
        self.targetYawDegrees = targetYawDegrees
        self.targetElevationDegrees = targetElevationDegrees
        self.yawToleranceDegrees = yawToleranceDegrees
        self.elevationToleranceDegrees = elevationToleranceDegrees
    }
}

/// Global configuration for the large riddle (Final Puzzle / Signal Trace sequence).
/// Values are externalized here to allow quick updates without touching game logic or tracking code.
public struct FinalPuzzleConfig: Equatable {
    public var steps: [FinalPuzzleStepConfig]

    // MARK: - 3D Asset Authoring Reference
    // NOTE: The Blender 3D modeling calibration reference is 45.0° elevation and 1.1m distance.
    // That reference is purely for DCC asset authoring and inspection alignment.
    // It is separate from gameplay targets even though both now use 45.0° elevation.
    public static let authoringInspectionReferenceElevation: Float = 45.0
    public static let authoringInspectionReferenceDistance: Float = 1.1

    public init(steps: [FinalPuzzleStepConfig] = FinalPuzzleConfig.defaultSteps) {
        self.steps = steps
    }

    /// 3-step gameplay configuration:
    /// - Physical filters: RED, BLUE, GREEN, YELLOW
    /// - Step 1: BLUE filter + 90° yaw + 45° elevation
    /// - Step 2: RED filter + 135° yaw + 45° elevation
    /// - Step 3: PURPLE filter (BLUE + RED) + 210° yaw + 45° elevation
    /// - All steps: Yaw ±15° / Elevation ±12°; both boundaries are accepted
    /// - Angles are measured in the marker-local frame, not geographic compass coordinates
    /// - Measured yaw -150° is equivalent to the Step 3 target 210° via wraparound
    public static let defaultSteps: [FinalPuzzleStepConfig] = [
        FinalPuzzleStepConfig(
            step: 1,
            requiredFilter: .blue,
            targetYawDegrees: 90.0,
            targetElevationDegrees: 45.0,
            yawToleranceDegrees: 15.0,
            elevationToleranceDegrees: 12.0
        ),
        FinalPuzzleStepConfig(
            step: 2,
            requiredFilter: .red,
            targetYawDegrees: 135.0,
            targetElevationDegrees: 45.0,
            yawToleranceDegrees: 15.0,
            elevationToleranceDegrees: 12.0
        ),
        FinalPuzzleStepConfig(
            step: 3,
            requiredFilter: .purple,
            targetYawDegrees: 210.0,
            targetElevationDegrees: 45.0,
            yawToleranceDegrees: 15.0,
            elevationToleranceDegrees: 12.0
        )
    ]

    public func config(forStep step: Int) -> FinalPuzzleStepConfig? {
        steps.first(where: { $0.step == step })
    }
}
