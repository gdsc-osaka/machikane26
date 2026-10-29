import Foundation

let suite = "production-coordinate-test-\(UUID().uuidString)"
guard let defaults = UserDefaults(suiteName: suite) else { fatalError("Test defaults unavailable") }
defer { defaults.removePersistentDomain(forName: suite) }

assert(ProductionCoordinateStore.load(defaults: defaults) == nil)
let confirmed = CelestialCoordinates(ra: 217, dec: -62)!
ProductionCoordinateStore.save(confirmed, defaults: defaults)
assert(ProductionCoordinateStore.load(defaults: defaults) == confirmed)

// A malformed or out-of-range stored value must never be shown as an operator answer.
defaults.set(Data("{\"ra\":360,\"dec\":-62}".utf8), forKey: "production.coordinates.degrees.v1")
assert(ProductionCoordinateStore.load(defaults: defaults) == nil)
print("PASS: operator coordinates persist and invalid saved values are rejected")
