import Foundation

/// Single start reservation prevents attach/foreground/retry callbacks from restarting a live AR session.
public struct ARStartGate {
    public enum Phase: String { case detached, idle, waiting, running, paused }
    public private(set) var phase: Phase = .detached
    private var reservation: UUID?
    public init() {}
    public mutating func attach() { phase = .idle; reservation = nil }
    public mutating func request() -> UUID? {
        guard phase == .idle || phase == .paused else { return nil }
        let token = UUID(); reservation = token; phase = .waiting; return token
    }
    public func permits(_ token: UUID) -> Bool { phase == .waiting && reservation == token }
    @discardableResult public mutating func started(_ token: UUID) -> Bool {
        guard permits(token) else { return false }; phase = .running; reservation = nil; return true
    }
    public mutating func failed(_ token: UUID) { if permits(token) { phase = .idle; reservation = nil } }
    public mutating func pause() { if phase != .detached { phase = .paused }; reservation = nil }
    public mutating func detach() { phase = .detached; reservation = nil }
}

/// Safety net for a camera that should be live but is not. Screen sleep/wake can leave the feed frozen
/// when ARKit stops delivering frames without an interruption callback, or a resumable pause never gets
/// its restart notification. Sampled once per tick with the session's latest frame timestamp.
public struct ARCameraWatchdog {
    public static let graceSeconds: Double = 3
    private var lastFrame: Double?
    private var quietSince: Double
    public init(now: Double = 0) { quietSince = now }
    /// A run was just issued: give it a full grace period to deliver its first frame.
    public mutating func restarted(at now: Double) { quietSince = now }
    /// `resumable` is false for pauses that wait for the operator (session errors).
    /// `visible` means the app is active and the AR view is in a window.
    public mutating func needsRestart(phase: ARStartGate.Phase, resumable: Bool, visible: Bool,
                                      frame: Double?, at now: Double) -> Bool {
        let advanced = frame != lastFrame
        lastFrame = frame
        let watched: Bool
        switch phase {
        case .running: watched = !advanced
        case .paused: watched = resumable
        case .detached, .idle, .waiting: watched = false
        }
        guard watched, visible else { quietSince = now; return false }
        guard now - quietSince >= Self.graceSeconds else { return false }
        quietSince = now // At most one restart per grace period while the camera stays unavailable.
        return true
    }
}

/// Losing the image stops correction; it does not remove an independently placed world anchor.
public struct FloorTrackingState {
    public enum Removal: Equatable { case unrelated, imageLost, worldLost }
    public private(set) var usableImageID: UUID?
    public private(set) var worldAnchorID: UUID?
    public var canCorrect: Bool { usableImageID != nil && worldAnchorID != nil }
    public init() {}
    public mutating func observeImage(_ id: UUID) { usableImageID = id }
    public mutating func placedWorld(_ id: UUID) { worldAnchorID = id }
    public mutating func invalidateImage() { usableImageID = nil }
    public mutating func clearPlacement() { worldAnchorID = nil; usableImageID = nil }
    public mutating func remove(_ id: UUID) -> Removal {
        if id == worldAnchorID { clearPlacement(); return .worldLost }
        if id == usableImageID { invalidateImage(); return .imageLost }
        return .unrelated
    }
}

/// POC08 motion-masking coefficients. Units are metres and metres/second, unchanged from that POC.
public enum FloorCorrection {
    public static func next(current: SIMD3<Float>, target: SIMD3<Float>, speed: Float) -> SIMD3<Float> {
        let length: (SIMD3<Float>) -> Float = { sqrt($0.x*$0.x + $0.y*$0.y + $0.z*$0.z) }
        guard speed.isFinite, current.x.isFinite, current.y.isFinite, current.z.isFinite,
              target.x.isFinite, target.y.isFinite, target.z.isFinite,
              length(target) < 0.35, speed >= 0.04 else { return current }
        let diff = target-current, distance = length(diff)
        guard distance > 0.0005 else { return current }
        let ratio = min(1,(speed-0.04)/(0.22-0.04)), step = min(distance*0.06*ratio,0.003)
        return current + diff/distance*step
    }
}

/// Operator-only snapshot. Contains no connection URL, token, team identifier or participant QR.
public struct FloorTrackingDiagnostics: Equatable {
    public var session = "detached"
    public var tracking = "未取得"
    public var imageTracked = false
    public var worldPlaced = false
    public var cameraSpeed: Float = 0
    public var offset = SIMD3<Float>(repeating: 0)
    public var imagePosition: SIMD3<Float>?
    public var fixedPosition: SIMD3<Float>?
    public var renderedPosition: SIMD3<Float>?
    public var cameraPosition: SIMD3<Float>?
    public var imageToFixedCM: Float?
    public var planeSnapHit: Bool?
    public init() {}
    public var offsetCM: Float { sqrt(offset.x*offset.x+offset.y*offset.y+offset.z*offset.z)*100 }
    public var summary: String {
        func position(_ p: SIMD3<Float>?) -> String {
            guard let p else { return "—" }
            return String(format:"(%+.3f, %+.3f, %+.3f)m",p.x,p.y,p.z)
        }
        return ["AR: \(session) / \(tracking)",
            "画像: \(imageTracked ? "追跡中" : "未追跡") / World Anchor: \(worldPlaced ? "保持" : "なし")",
            String(format:"カメラ速度 %.3f m/s / 補正量 %.2f cm",cameraSpeed,offsetCM),
            "カメラ: \(position(cameraPosition))", "画像: \(position(imagePosition))",
            "固定時: \(position(fixedPosition))", "描画アンカー: \(position(renderedPosition))",
            "画像−固定: \(imageToFixedCM.map{String(format:"%.2f cm",$0)} ?? "—")",
            "床Raycast: \(planeSnapHit.map{$0 ? "HIT" : "FALLBACK"} ?? "—")"].joined(separator:"\n")
    }
}
