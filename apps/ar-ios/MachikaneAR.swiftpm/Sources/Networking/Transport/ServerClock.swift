import Foundation

/// Server の時計に合わせた時刻（message-catalog 2.7 の TIME_SYNC）。
///
/// effectAt・startedAt・endsAt は Server の時計で決まる。iPad の時計は同期先も同期できているかも
/// 分からないので、NTP と同じ式で測った Server との差を足して判断する。測定が返るまでは OS の時計を使う。
public final class ServerClock {
    /// 1回の測定。offset は「Server の時刻 − 単調な時計」、delay は往復時間（Server 内の処理時間を除く）。単位は秒
    struct Sample {
        let offset: TimeInterval
        let delay: TimeInterval
        let at: TimeInterval
    }

    /// 往復がこれより長い測定は使わない
    static let maxDelay: TimeInterval = 3
    /// delay が最小の測定を、この期間の中から選ぶ。水晶のずれが積もらない長さにする
    static let window: TimeInterval = 120
    /// 2つの測定の誤差の範囲がこれ以上離れたら、時計が飛んだとみなして古い測定を捨てる
    static let jumpMargin: TimeInterval = 0.02

    private var samples: [Sample] = []
    private let monotonicNow: () -> TimeInterval
    private let wallNow: () -> Date

    /// Clock estimates belong to a connection, and must not leak to another Server.
    public func reset() { samples.removeAll() }

    public init(monotonicNow: @escaping () -> TimeInterval = ServerClock.continuousSeconds,
                wallNow: @escaping () -> Date = { Date() }) {
        self.monotonicNow = monotonicNow
        self.wallNow = wallNow
    }

    /// Server の時計に合わせた今の時刻
    public func now() -> Date {
        guard let best = best else { return wallNow() }
        return Date(timeIntervalSince1970: monotonicNow() + best.offset)
    }

    /// OS の時計が Server より何秒進んでいるかと、その誤差。測定前は nil
    public var estimate: (deviceAhead: TimeInterval, error: TimeInterval)? {
        guard let best = best else { return nil }
        return (wallNow().timeIntervalSince1970 - (monotonicNow() + best.offset), best.delay / 2)
    }

    /// sentAt・receivedAt は continuousSeconds() で測った送信・受信時刻。使えない測定なら false
    @discardableResult
    public func addSample(sentAt t0: TimeInterval, serverReceivedAt: Date, serverSentAt: Date, receivedAt t3: TimeInterval) -> Bool {
        let t1 = serverReceivedAt.timeIntervalSince1970, t2 = serverSentAt.timeIntervalSince1970
        let delay = (t3 - t0) - (t2 - t1)
        guard delay >= 0, delay <= Self.maxDelay else { return false }
        let sample = Sample(offset: ((t1 - t0) + (t2 - t3)) / 2, delay: delay, at: t3)
        if let best = best, abs(sample.offset - best.offset) > (sample.delay + best.delay) / 2 + Self.jumpMargin {
            samples = []
        }
        samples = samples.filter { t3 - $0.at <= Self.window } + [sample]
        return true
    }

    private var best: Sample? {
        let now = monotonicNow()
        return samples.filter { now - $0.at <= Self.window }.min { $0.delay < $1.delay }
    }

    private static let origin = ContinuousClock.now

    /// スリープ中も進む単調な時計（秒）。OS の時計が直されても飛ばない
    public static func continuousSeconds() -> TimeInterval {
        let elapsed = origin.duration(to: ContinuousClock.now).components
        return TimeInterval(elapsed.seconds) + TimeInterval(elapsed.attoseconds) * 1e-18
    }
}

// MARK: - TIME_SYNC_REQUEST (AR → Server)

/// 接続単位の message なので sessionId・teamId は null
public struct TimeSyncRequestEnvelope: Encodable, Sendable {
    public let protocolVersion = "0.1"
    public let type = "TIME_SYNC_REQUEST"
    public let requestId: String
    public let timestamp: String

    public init(requestId: String = UUID().uuidString, timestamp: String = ProtocolDateFormatter.string(from: Date())) {
        self.requestId = requestId
        self.timestamp = timestamp
    }

    enum CodingKeys: String, CodingKey {
        case protocolVersion, type, requestId, sessionId, teamId, timestamp, payload
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(protocolVersion, forKey: .protocolVersion)
        try container.encode(type, forKey: .type)
        try container.encode(requestId, forKey: .requestId)
        try container.encodeNil(forKey: .sessionId)
        try container.encodeNil(forKey: .teamId)
        try container.encode(timestamp, forKey: .timestamp)
        try container.encode(EmptyPayload(), forKey: .payload)
    }
}

// MARK: - TIME_SYNC_RESULT (Server → AR)

public struct TimeSyncResult: Equatable, Sendable {
    public let requestId: String
    public let serverReceivedAt: Date
    public let serverSentAt: Date

    /// Schema どおりの形でなければ nil。測定に使えないだけなので、接続は切らない
    public static func parse(_ data: Data) -> TimeSyncResult? {
        guard data.count <= 65536,
              let top = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              Set(top.keys).isSubset(of: ["protocolVersion", "type", "requestId", "sessionId", "teamId", "timestamp", "payload", "stateVersion"]),
              top["protocolVersion"] as? String == "0.1", top["type"] as? String == "TIME_SYNC_RESULT",
              top["sessionId"] is NSNull, top["teamId"] is NSNull,
              let timestamp = top["timestamp"] as? String, ProtocolDateFormatter.isValidISO8601(timestamp),
              let requestId = top["requestId"] as? String, UUID(uuidString: requestId) != nil,
              let payload = top["payload"] as? [String: Any], Set(payload.keys) == ["receivedAt", "sentAt"],
              let receivedAt = payload["receivedAt"] as? String, ProtocolDateFormatter.isValidISO8601(receivedAt),
              let sentAt = payload["sentAt"] as? String, ProtocolDateFormatter.isValidISO8601(sentAt),
              let serverReceivedAt = ProtocolDateFormatter.date(from: receivedAt),
              let serverSentAt = ProtocolDateFormatter.date(from: sentAt) else { return nil }
        return TimeSyncResult(requestId: requestId, serverReceivedAt: serverReceivedAt, serverSentAt: serverSentAt)
    }
}
