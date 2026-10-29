import CoreGraphics
import Foundation

/// General classification for AR marker tracking behavior.
enum MarkerKind: String, Codable, CaseIterable {
    /// Floor observation point (spawns or locks subterranean observation portal)
    case floor
    /// Physical optical filter card (triggers filter selection / combination dialog)
    case filter
    /// Window poster / puzzle target (triggers section observation & signal decoding)
    case poster
}

/// Generic, declarative definition of an AR reference image target.
struct MarkerDefinition: Hashable, Identifiable {
    let id: String
    let kind: MarkerKind
    let resourceName: String
    /// Physical width in meters, as required by ARReferenceImage.
    let physicalWidth: CGFloat
    /// Logical sub-identifier or payload (e.g. "A-1" for floor, "blue" for filter, "A" for team poster).
    let payloadId: String?

    var identifier: String { id }

    init(id: String, kind: MarkerKind, resourceName: String, physicalWidth: CGFloat, payloadId: String? = nil) {
        self.id = id
        self.kind = kind
        self.resourceName = resourceName
        self.physicalWidth = physicalWidth
        self.payloadId = payloadId
    }

    /// Master catalog of all known AR markers across the game.
    /// To add a new marker to the game, declare it here and place the corresponding PNG in Resources.
    static let catalog: [MarkerDefinition] = [
        // --- Floor Observation Portals (Standard physical size: 20cm x 20cm) ---
        MarkerDefinition(id: "FLOOR_A1", kind: .floor, resourceName: "floor_a1", physicalWidth: 0.20, payloadId: "A-1"),
        MarkerDefinition(id: "FLOOR_A2", kind: .floor, resourceName: "floor_a2", physicalWidth: 0.20, payloadId: "A-2"),
        MarkerDefinition(id: "FLOOR_A3", kind: .floor, resourceName: "floor_a3", physicalWidth: 0.20, payloadId: "A-3"),
        MarkerDefinition(id: "FLOOR_A4", kind: .floor, resourceName: "floor_a4", physicalWidth: 0.20, payloadId: "A-4"),

        // --- Filter Cards (Standard physical size: 10cm x 10cm) ---
        MarkerDefinition(id: "FILTER_BLUE", kind: .filter, resourceName: "filter_blue", physicalWidth: 0.10, payloadId: "blue"),
        MarkerDefinition(id: "FILTER_RED", kind: .filter, resourceName: "filter_red", physicalWidth: 0.10, payloadId: "red"),
        MarkerDefinition(id: "FILTER_GREEN", kind: .filter, resourceName: "filter_green", physicalWidth: 0.10, payloadId: "green"),
        MarkerDefinition(id: "FILTER_YELLOW", kind: .filter, resourceName: "filter_yellow", physicalWidth: 0.10, payloadId: "yellow"),

        // --- Window Posters (Standard physical size: ~30cm to 60cm) ---
        MarkerDefinition(id: "POSTER_A", kind: .poster, resourceName: "poster_a", physicalWidth: 0.30, payloadId: "A"),
        MarkerDefinition(id: "POSTER_B", kind: .poster, resourceName: "poster_b", physicalWidth: 0.30, payloadId: "B"),
        MarkerDefinition(id: "POSTER_C", kind: .poster, resourceName: "poster_c", physicalWidth: 0.30, payloadId: "C"),
        MarkerDefinition(id: "POSTER_D", kind: .poster, resourceName: "poster_d", physicalWidth: 0.30, payloadId: "D")
    ]

    static func productionFloor(_ config: ProductionFloorConfiguration?) -> [MarkerDefinition] {
        guard let config, config.isReady, let width = config.widthMeters, let point = config.pointId else { return [] }
        return [MarkerDefinition(id: "FLOOR_" + point.replacingOccurrences(of: "-", with: ""),
            kind: .floor, resourceName: "floor_production", physicalWidth: CGFloat(width), payloadId: point)]
    }

    static func find(byId id: String) -> MarkerDefinition? {
        catalog.first(where: { $0.id == id })
    }
}
