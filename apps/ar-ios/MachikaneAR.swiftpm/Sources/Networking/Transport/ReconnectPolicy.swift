import Foundation

/// 再接続バックオフとリトライ可否を判定するポリシー
public struct ReconnectPolicy: Sendable {
    public let baseDelay: Double
    public let maxDelay: Double
    public let maxAttempts: Int?
    public let jitterRatio: Double

    public init(
        baseDelay: Double = 1.0,
        maxDelay: Double = 30.0,
        maxAttempts: Int? = nil,
        jitterRatio: Double = 0.1
    ) {
        self.baseDelay = baseDelay
        self.maxDelay = maxDelay
        self.maxAttempts = maxAttempts
        self.jitterRatio = jitterRatio
    }

    /// 指定した試行回数 (0-indexed) に対する公称遅延（ジッターなし）
    public func backoffDelay(forAttempt attempt: Int) -> Double {
        guard attempt >= 0 else { return baseDelay }
        let clampedAttempt = min(attempt, 10)
        let delay = baseDelay * pow(2.0, Double(clampedAttempt))
        return min(delay, maxDelay)
    }

    /// ジッターを適用した遅延時間を計算
    /// randomFactor に 0.0...1.0 を指定することでテスト時の決定論的検証が可能
    public func delayWithJitter(forAttempt attempt: Int, randomFactor: Double? = nil) -> Double {
        let nominal = backoffDelay(forAttempt: attempt)
        let factor = randomFactor ?? Double.random(in: 0.0...1.0)
        let clampedFactor = max(0.0, min(factor, 1.0))
        // [-jitterRatio, +jitterRatio] の範囲でジッターを付与
        let jitterMultiplier = 1.0 + (clampedFactor * 2.0 - 1.0) * jitterRatio
        let delay = nominal * jitterMultiplier
        return max(0.1, min(delay, maxDelay))
    }

    /// DisconnectReason に基づく再接続可否の判定
    public static func isRetryable(reason: DisconnectReason) -> Bool {
        switch reason {
        case .userInitiated, .backgroundTransition, .unauthenticated:
            return false
        case .protocolViolation:
            return false
        case .serverError(let code):
            return isRetryableErrorCode(code)
        case .helloTimeout, .initialSyncTimeout, .additionalSyncTimeout:
            return true
        case .transportClosed(let code):
            // 4000: another device connection replaced this one; 4001: assignment changed.
            // Retrying the old socket would fight the new connection or rejoin the old session.
            return code != 1008 && code != 1009 && code != 4000 && code != 4001
        }
    }

    /// 恒久的エラーコード判定（再試行しても成功しないエラー）
    public static func isPermanentErrorCode(_ code: String) -> Bool {
        switch code {
        case "UNAUTHENTICATED", "FORBIDDEN", "EMPTY_TOKEN", "INVALID_CLIENT_ID", "INVALID_CLIENT_VERSION", "INVALID_URL":
            return true
        case "SESSION_NOT_FOUND", "TEAM_NOT_FOUND":
            return true
        default:
            return false
        }
    }

    /// サーバーエラーコードに基づく再試行可否判定
    public static func isRetryableErrorCode(_ code: String) -> Bool {
        if isPermanentErrorCode(code) {
            return false
        }
        return true
    }
}
