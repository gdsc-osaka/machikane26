import Foundation

/// The operator's configured answer display survives app restarts on this iPad.
enum ProductionCoordinateStore {
    private static let key = "production.coordinates.degrees.v1"

    static func load(defaults: UserDefaults = .standard) -> CelestialCoordinates? {
        guard let data = defaults.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(CelestialCoordinates.self, from: data)
    }

    static func save(_ coordinates: CelestialCoordinates, defaults: UserDefaults = .standard) {
        guard let data = try? JSONEncoder().encode(coordinates) else { return }
        defaults.set(data, forKey: key)
    }
}
