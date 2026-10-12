import Foundation

/// Computes relative observation angles between the underground unknown substance
/// and the AR camera device.
///
/// Sign and Axis Conventions (Marker-Local / World Basis, strictly non-geographic):
/// - World Space: Standard ARKit (+X = Right, +Y = Up, +Z = Backward / -Z = Forward).
/// - Substance Position: 3D coordinate of the unknown substance center (e.g. at [x, y - depth, z]).
/// - Camera Position: 3D coordinate of the AR camera (columns.3 of camera transform).
/// - Direction Vector: `diff = cameraPosition - substancePosition` (points from substance to camera).
/// - Yaw (Azimuth relative to marker frame):
///   - Rotation angle in the horizontal X-Z plane.
///   - Calculated as `atan2(diff.x, diff.z) * (180.0 / Float.pi)`.
///   - Range: [-180.0, 180.0] degrees. 0° = Along positive Z axis in the horizontal plane.
///   - Positive yaw (+): Camera is positioned towards the +X axis.
///   - Negative yaw (-): Camera is positioned towards the -X axis.
///   - Note: This is an internal marker-local/world coordinate axis angle; it makes NO geographic compass claim.
/// - Elevation (Pitch/Altitude):
///   - Angle between horizontal plane and the line of sight to the camera.
///   - Calculated as `atan2(diff.y, horizontalDistance) * (180.0 / Float.pi)`.
///   - Range: [-90.0, 90.0] degrees. Positive (+) when the camera observes the substance from above.
public enum AngleCalculator {

    /// Relative observation angles and distance from substance to camera.
    public struct ObservationPose: Equatable {
        public let yawDegrees: Float
        public let elevationDegrees: Float
        public let distanceMeters: Float
        public let horizontalDistanceMeters: Float

        public init(yawDegrees: Float, elevationDegrees: Float, distanceMeters: Float, horizontalDistanceMeters: Float) {
            self.yawDegrees = yawDegrees
            self.elevationDegrees = elevationDegrees
            self.distanceMeters = distanceMeters
            self.horizontalDistanceMeters = horizontalDistanceMeters
        }
    }

    /// Computes the relative observation pose from substance center to camera position.
    /// Uses native Swift SIMD3 and sqrt to remain Foundation-portable without requiring the Apple `simd` framework.
    public static func computePose(substanceCenter: SIMD3<Float>, cameraPosition: SIMD3<Float>) -> ObservationPose {
        let diff = cameraPosition - substanceCenter
        let horizontalDistSq = diff.x * diff.x + diff.z * diff.z
        let horizontalDist = sqrt(horizontalDistSq)
        let totalDist = sqrt(diff.x * diff.x + diff.y * diff.y + diff.z * diff.z)

        let yawRad = atan2(diff.x, diff.z)
        let yawDeg = yawRad * (180.0 / Float.pi)

        let elevRad = atan2(diff.y, max(0.0001, horizontalDist))
        let elevDeg = elevRad * (180.0 / Float.pi)

        return ObservationPose(
            yawDegrees: yawDeg,
            elevationDegrees: elevDeg,
            distanceMeters: totalDist,
            horizontalDistanceMeters: horizontalDist
        )
    }

    /// Computes the shortest angular difference in degrees accounting for [-180, 180] wraparound.
    public static func angleDifferenceDegrees(a: Float, b: Float) -> Float {
        var diff = (a - b).truncatingRemainder(dividingBy: 360.0)
        if diff > 180.0 {
            diff -= 360.0
        } else if diff < -180.0 {
            diff += 360.0
        }
        return abs(diff)
    }

    /// Determines whether the current angle is within the target angle ± tolerance.
    public static func isWithinTolerance(current: Float, target: Float, tolerance: Float) -> Bool {
        return angleDifferenceDegrees(a: current, b: target) <= tolerance
    }
}
