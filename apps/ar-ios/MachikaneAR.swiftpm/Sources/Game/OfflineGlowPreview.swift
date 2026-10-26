import Foundation

/// Temporary presentation-only diagnostic; never changes a pose, scan or puzzle state.
enum OfflineGlowPreview {
    private static var expiresAt: Date?
    /// The forced preview is independent of the chosen cue, but the material
    /// can only encode it on RED in an unpeeled, ordinary observation state.
    static func unavailableReason(red: Bool, tracking: Bool, poseValid: Bool, opening: Bool,
                                  step: Int, peeling: Bool, mode: Int) -> String? {
        if !red { return "先にREDフィルターを適用してください。" }
        if !tracking || !poseValid { return "床を捕捉し、観測位置が表示されるまで待ってください。" }
        if !opening { return "初回表示が終わるまで待ってください。" }
        if step != 0 || peeling || mode != 0 { return "初期表示・フィルター、またはStep 1の未解析状態で確認してください。" }
        return nil
    }
    static func packedY(original: Float, step: Int, peeling: Bool, glow: Float) -> Float {
        guard step == 0 && !peeling else { return original }
        return -max(0, min(1, glow.isFinite ? glow : 0))
    }
    static func start(at date: Date) { expiresAt = date.addingTimeInterval(15) }
    static func cancel() { expiresAt = nil }
    /// This describes the input gate, not whether the GPU produced visible pixels.
    static func status(at date: Date, reason: String?) -> String? {
        guard let expiry = expiresAt, date < expiry else { return nil }
        return reason.map { "強発光確認 / 待機: " + $0 } ?? "強発光確認 / 入力条件OK"
    }
    static func target(normal: Float, at date: Date, eligible: Bool) -> Float {
        if let expiry = expiresAt {
            if date >= expiry { expiresAt = nil }
            else if eligible { return 1 }
        }
        return normal.isFinite ? max(0, min(1, normal)) : 0
    }
}
