import Foundation

/// UI selection only. It never advances a puzzle or changes a server flag.
public enum OpticalChannel: String, CaseIterable, Identifiable, Codable {
    case red, blue, yellow, green
    public var id: String { rawValue }
}

/// Virtual broad-band colorants: layer transmittances multiply (subtractive), never add light.
/// These are design coefficients, not measured physical filter spectra.
public enum OpticalColorant {
    public static func transmission(_ channel: OpticalChannel) -> SIMD3<Double> {
        switch channel {
        case .red: return SIMD3(0.98, 0.10, 0.25)
        case .blue: return SIMD3(0.12, 0.16, 0.98)
        case .yellow: return SIMD3(0.95, 0.83, 0.12)
        case .green: return SIMD3(0.16, 0.78, 0.26)
        }
    }
    public static func transmission(_ channels: Set<OpticalChannel>) -> SIMD3<Double> {
        channels.reduce(SIMD3<Double>(repeating: 1)) { $0 * transmission($1) }
    }
    /// The illuminated assembly is a color cue, separate from camera absorption.
    /// No applied/previous color is accepted by this API.
    public static func displayColor(_ channels: Set<OpticalChannel>) -> SIMD3<Double> {
        if channels.count == 1, let c = channels.first {
            switch c {
            case .red: return SIMD3(1,0.22,0.18)
            case .blue: return SIMD3(0.15,0.58,1)
            case .yellow: return SIMD3(0.96,0.80,0.22)
            case .green: return SIMD3(0.24,0.79,0.50)
            }
        }
        guard !channels.isEmpty else { return SIMD3(repeating:1) }
        let t = transmission(channels), peak = max(t.x,max(t.y,t.z))
        return t * (0.82/max(peak,0.001))
    }
    public static func screenTransmission(_ channels: Set<OpticalChannel>) -> SIMD3<Double> {
        let t = transmission(channels)
        return SIMD3(pow(t.x,0.55),pow(t.y,0.55),pow(t.z,0.55))
    }
}

public enum OpticalFilmMotion {
    /// The first packet travels from the node before material begins building upward.
    public static let firstArrival: TimeInterval = 0.20
    public static func filledFraction(_ holdFraction: Double) -> Double {
        guard holdFraction.isFinite else { return 0 }
        return max(0,min(1,(holdFraction * 1.35-firstArrival)/(1.35-firstArrival)))
    }
    public static func scale(at age: TimeInterval) -> Double {
        let p = max(0, min(1, age / OpticalInjector.passDuration)), q = p*p*(3-2*p)
        return 1 / max(0.012, 1-q)
    }
}

/// Presentation only: the logical selection is committed after the plane finishes its pass.
public struct OpticalFilterPass: Equatable {
    public let target: MarkerFilter
    public let completedAt: Date?
    public let formedFraction: Double
    public init(target: MarkerFilter, completedAt: Date? = nil, formedFraction: Double = 1) {
        self.target = target; self.completedAt = completedAt; self.formedFraction = max(0,min(1,formedFraction))
    }
    public func halfExtent(at now: Date) -> Double? {
        let age = completedAt.map { now.timeIntervalSince($0) } ?? 0
        // Keep the visual target latched until the session commits it and clears this pass.
        // An AR frame can be newer than the UI tick; expiring here would flash the old color back.
        guard age >= 0 else { return nil }
        return min(1, 0.13 * OpticalFilmMotion.scale(at: age))
    }
    public func normalizedRegion(at now: Date) -> SIMD4<Double>? {
        guard formedFraction > 0, let extent = halfExtent(at: now) else { return nil }
        return SIMD4(0.5-extent,0.46+extent-2*extent*formedFraction,0.5+extent,0.46+extent)
    }
}

/// One fresh injection per gesture. Existing applied color is deliberately not an input.
public struct OpticalInjector {
    public private(set) var held: Set<OpticalChannel> = []
    public private(set) var formingChannels: Set<OpticalChannel> = []
    public private(set) var fraction: Double = 0
    public private(set) var completedAt: Date?
    private var startedAt: Date?
    private var releasedAt: Date?
    private var releasedFraction: Double = 0
    private var consumed = false
    private var pendingApplication: OpticalSelection?
    public static let passDuration: TimeInterval = 0.48
    public var isBusy: Bool { !held.isEmpty || pendingApplication != nil }
    public init() {}
    public mutating func setHeld(_ channels: Set<OpticalChannel>, at now: Date) {
        guard channels != held else { return }
        held = channels
        if pendingApplication != nil { return }
        if consumed {
            if channels.isEmpty { consumed = false; startedAt = nil; releasedAt = now; releasedFraction = fraction }
            return // Never start a second injection while a finger from the completed gesture remains down.
        }
        if channels.isEmpty {
            releasedAt = now; releasedFraction = fraction; startedAt = nil
        } else {
            startedAt = now; releasedAt = nil; fraction = 0; completedAt = nil; formingChannels = channels
        }
    }
    public mutating func tick(at now: Date) -> OpticalSelection? {
        if let start = startedAt, !held.isEmpty, !consumed {
            fraction = max(0, min(1, now.timeIntervalSince(start) / 1.35))
            if fraction >= 1 {
                consumed = true; completedAt = start.addingTimeInterval(1.35)
                var selected = OpticalSelection(); for channel in held { selected.toggle(channel) }
                pendingApplication = selected
            }
        } else if let release = releasedAt {
            fraction = releasedFraction * max(0, 1 - now.timeIntervalSince(release) / 0.3)
        }
        if let pending = pendingApplication, let completion = completedAt,
           now.timeIntervalSince(completion) >= Self.passDuration {
            pendingApplication = nil
            if held.isEmpty { consumed = false; startedAt = nil; fraction = 0 }
            return pending
        }
        return nil
    }
    public mutating func cancel() { self = OpticalInjector() }
}

public struct OpticalSelection: Equatable {
    public private(set) var channels: Set<OpticalChannel> = []
    public init() {}
    public mutating func toggle(_ channel: OpticalChannel) {
        if channels.contains(channel) { channels.remove(channel) } else { channels.insert(channel) }
    }
    public mutating func clear() { channels.removeAll() }
    /// nil means an unsupported mixture; it must never pass as a single color.
    public var filter: MarkerFilter? {
        if channels.isEmpty { return MarkerFilter.none }
        if channels == [.red, .blue] { return .purple }
        if channels.count == 1, let first = channels.first {
            switch first { case .red: return .red; case .blue: return .blue; case .green: return .green; case .yellow: return .yellow }
        }
        return nil
    }
}

public enum ProductionScanDecision: Equatable {
    case accepted(step: Int)
    case locked, offline, busy, staleTracking, invalidMixture, wrongFilter, wrongAngle, completed
}

/// Snapshot judgement shared by the participant UI and Foundation tests.
/// Distance is deliberately absent from this API.
public enum ProductionScanGate {
    public static func phaseAllowsScan(_ phase: String?) -> Bool {
        phase != "FINAL_TRANSMISSION" && phase != "FINISHED"
    }
    public static func evaluate(step: Int, selection: OpticalSelection, yaw: Float, elevation: Float,
                                observedAt: Date?, pressedAt: Date = Date(), tracking: Bool, floorAvailable: Bool,
                                online: Bool, unlocked: Bool, animating: Bool,
                                phase: String? = nil,
                                config: FinalPuzzleConfig = FinalPuzzleConfig()) -> ProductionScanDecision {
        guard online else { return .offline }
        guard unlocked, phaseAllowsScan(phase) else { return .locked }
        guard !animating else { return .busy }
        guard step < 3 else { return .completed }
        guard tracking, floorAvailable, yaw.isFinite, elevation.isFinite,
              let observedAt else { return .staleTracking }
        let age = pressedAt.timeIntervalSince(observedAt)
        guard age.isFinite, age >= 0, age <= 0.5 else { return .staleTracking }
        guard let filter = selection.filter else { return .invalidMixture }
        guard let target = config.config(forStep: step + 1) else { return .locked }
        guard filter == target.requiredFilter else { return .wrongFilter }
        guard AngleCalculator.isWithinTolerance(current: yaw, target: target.targetYawDegrees, tolerance: target.yawToleranceDegrees),
              abs(elevation - target.targetElevationDegrees) <= target.elevationToleranceDegrees else { return .wrongAngle }
        return .accepted(step: step + 1)
    }
    public static func canContinuePeel(_ ticket: ProductionPeelTicket, generation: Int,
                                       sessionId: String?, teamId: String?, completedStep: Int,
                                       online: Bool, unlocked: Bool, phase: String?,
                                       tracking: Bool = true, floorAvailable: Bool = true,
                                       observedAt: Date? = nil, now: Date? = nil) -> Bool {
        guard tracking, floorAvailable else { return false }
        if let now {
            guard let observedAt else { return false }
            let age = now.timeIntervalSince(observedAt)
            guard age.isFinite, age >= 0, age <= 0.5 else { return false }
        }
        return online && unlocked && phaseAllowsScan(phase)
            && ticket.isCurrent(generation: generation, sessionId: sessionId, teamId: teamId, completedStep: completedStep)
    }
}

public struct ProductionPeelTicket: Equatable {
    public let id: UUID
    public let generation: Int
    public let sessionId: String
    public let teamId: String
    public let step: Int
    public let startedAt: Date
    public let fromProgress: Double
    public init(generation: Int, sessionId: String, teamId: String, step: Int, startedAt: Date, fromProgress: Double) {
        self.id = UUID(); self.generation = generation; self.sessionId = sessionId; self.teamId = teamId
        self.step = step; self.startedAt = startedAt; self.fromProgress = fromProgress
    }
    public func isCurrent(generation: Int, sessionId: String?, teamId: String?, completedStep: Int) -> Bool {
        self.generation == generation && self.sessionId == sessionId && self.teamId == teamId && step == completedStep + 1
    }
    public func fraction(at now: Date) -> Double { max(0, min(1, (now.timeIntervalSince(startedAt) - 0.45) / 2.8)) }
    public func progress(at now: Date) -> Double {
        let target = step == 1 ? 35.0 : step == 2 ? 65.0 : 100.0
        return fromProgress + (target - fromProgress) * fraction(at: now)
    }
}

/// Completion identity for a view-owned effect; never valid across assignment/reset changes.
public struct ProductionPresentationToken: Equatable {
    public let generation: Int
    public let sessionId: String
    public let teamId: String
    public init(generation: Int, sessionId: String, teamId: String) {
        self.generation = generation; self.sessionId = sessionId; self.teamId = teamId
    }
    public func isCurrent(generation: Int, sessionId: String?, teamId: String?) -> Bool {
        self.generation == generation && self.sessionId == sessionId && self.teamId == teamId
    }
}

/// The confirmed printed marker width is 20 cm. The operator may change the floor point and orientation.
public struct ProductionFloorConfiguration: Equatable, Codable {
    public static let defaultWidthMeters: Double = 0.20
    public var widthMeters: Double?
    public var pointId: String?
    public var yawOffsetDegrees: Float
    public init(widthMeters: Double? = ProductionFloorConfiguration.defaultWidthMeters, pointId: String? = nil, yawOffsetDegrees: Float = 0) {
        self.widthMeters = widthMeters; self.pointId = pointId; self.yawOffsetDegrees = yawOffsetDegrees
    }
    public var isReady: Bool {
        guard let width = widthMeters, width.isFinite, width > 0, width <= 5,
              let point = pointId, ["A-1", "A-2", "A-3", "A-4"].contains(point), yawOffsetDegrees.isFinite else { return false }
        return true
    }
}

/// Only explicitly applied and valid physical setup is restored on subsequent launches.
enum ProductionFloorStore {
    static let key = "production.floorConfiguration.v1"

    /// Start a new installation with the setup screen's 20 cm / A-1 / 0° defaults.
    /// Explicitly saved settings always take precedence.
    static func loadOrDefault(defaults: UserDefaults = .standard) -> ProductionFloorConfiguration {
        load(defaults: defaults) ?? ProductionFloorConfiguration(
            widthMeters: ProductionFloorConfiguration.defaultWidthMeters, pointId: "A-1", yawOffsetDegrees: 0)
    }

    static func load(defaults: UserDefaults = .standard) -> ProductionFloorConfiguration? {
        guard let data = defaults.data(forKey: key),
              let configuration = try? JSONDecoder().decode(ProductionFloorConfiguration.self, from: data),
              configuration.isReady else { return nil }
        return configuration
    }

    @discardableResult
    static func save(_ configuration: ProductionFloorConfiguration, defaults: UserDefaults = .standard) -> Bool {
        guard configuration.isReady, let data = try? JSONEncoder().encode(configuration) else { return false }
        defaults.set(data, forKey: key)
        return true
    }
}

public enum ProductionStopWaveClock {
    public enum State: Equatable { case idle, waiting, playing(elapsed: Double, duration: Double), ended }
    public static func state(start: String?, end: String?, now: Date) -> State {
        guard let start, let end, let a = ProtocolDateFormatter.date(from: start),
              let b = ProtocolDateFormatter.date(from: end), b > a else { return .idle }
        if now < a { return .waiting }
        if now >= b { return .ended }
        return .playing(elapsed: now.timeIntervalSince(a), duration: b.timeIntervalSince(a))
    }
}
