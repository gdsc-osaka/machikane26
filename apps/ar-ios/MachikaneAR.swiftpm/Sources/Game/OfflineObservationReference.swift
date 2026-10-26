import Foundation

/// Accepted floor origin; the model itself remains underground. Nonzero values are diagnostic only.
public enum OfflineObservationReference {
    public static let defaultHeightCM: Double = 0
    public static let heightRange: ClosedRange<Double> = -100...150
    private static let preferenceKey = "offline.observationReferenceHeightCM.floor.v2"

    public static func normalizedHeightCM(_ value: Double) -> Double {
        guard value.isFinite else { return defaultHeightCM }
        return max(heightRange.lowerBound,min(heightRange.upperBound,value.rounded()))
    }
    public static func loadHeightCM(defaults:UserDefaults = .standard) -> Double {
        guard let number=defaults.object(forKey: preferenceKey) as? NSNumber else { return defaultHeightCM }
        return normalizedHeightCM(number.doubleValue)
    }
    public static func saveHeightCM(_ value: Double,defaults:UserDefaults = .standard) {
        defaults.set(normalizedHeightCM(value),forKey: preferenceKey)
    }
    public static func origin(placementOffset: SIMD3<Float>,heightCM: Double) -> SIMD3<Float> {
        placementOffset+SIMD3(0,Float(normalizedHeightCM(heightCM)/100),0)
    }
    public static func pose(cameraPosition: SIMD3<Float>,placementOffset: SIMD3<Float>,heightCM: Double) -> AngleCalculator.ObservationPose {
        AngleCalculator.computePose(substanceCenter: origin(placementOffset: placementOffset,heightCM: heightCM),cameraPosition: cameraPosition)
    }
}
