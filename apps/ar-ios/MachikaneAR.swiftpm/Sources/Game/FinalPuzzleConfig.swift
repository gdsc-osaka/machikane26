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
    // It is explicitly separated from the provisional in-game riddle target angles below.
    public static let authoringInspectionReferenceElevation: Float = 45.0
    public static let authoringInspectionReferenceDistance: Float = 1.1

    public init(steps: [FinalPuzzleStepConfig] = FinalPuzzleConfig.defaultSteps) {
        self.steps = steps
    }

    /// 3-step gameplay configuration:
    /// - Physical filters: RED, BLUE, GREEN, YELLOW
    /// - Step 1: BLUE filter + 0° yaw + 35° elevation
    /// - Step 2: RED filter + 60° yaw + 40° elevation
    /// - Step 3: PURPLE filter (BLUE + RED) + -60° yaw + 50° elevation
    /// - All steps: Yaw ±15° / Elevation ±12°; both boundaries are accepted
    /// - Angles are measured in the marker-local frame, not geographic compass coordinates
    public static let defaultSteps: [FinalPuzzleStepConfig] = [
        FinalPuzzleStepConfig(
            step: 1,
            requiredFilter: .blue,
            targetYawDegrees: 0.0,
            targetElevationDegrees: 35.0,
            yawToleranceDegrees: 15.0,
            elevationToleranceDegrees: 12.0
        ),
        FinalPuzzleStepConfig(
            step: 2,
            requiredFilter: .red,
            targetYawDegrees: 60.0,
            targetElevationDegrees: 40.0,
            yawToleranceDegrees: 15.0,
            elevationToleranceDegrees: 12.0
        ),
        FinalPuzzleStepConfig(
            step: 3,
            requiredFilter: .purple,
            targetYawDegrees: -60.0,
            targetElevationDegrees: 50.0,
            yawToleranceDegrees: 15.0,
            elevationToleranceDegrees: 12.0
        )
    ]

    public func config(forStep step: Int) -> FinalPuzzleStepConfig? {
        steps.first(where: { $0.step == step })
    }
}
