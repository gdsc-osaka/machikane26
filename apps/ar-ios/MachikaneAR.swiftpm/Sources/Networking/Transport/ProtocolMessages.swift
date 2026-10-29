import Foundation

/// ISO8601 フォーマッタ（ミリ秒あり・なし両対応）
public enum ProtocolDateFormatter {
    private static let formatterWithFraction: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        f.timeZone = TimeZone(secondsFromGMT: 0)
        return f
    }()

    private static let formatterWithoutFraction: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        f.timeZone = TimeZone(secondsFromGMT: 0)
        return f
    }()

    public static func string(from date: Date) -> String {
        return formatterWithFraction.string(from: date)
    }

    public static func date(from string: String) -> Date? {
        return formatterWithFraction.date(from: string) ?? formatterWithoutFraction.date(from: string)
    }

    public static func isValidISO8601(_ string: String) -> Bool {
        let pattern = #"\A[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?(?:Z|[+-][0-9]{2}:[0-9]{2})\z"#
        return string.range(of: pattern, options: .regularExpression) != nil && date(from: string) != nil
    }
}

// MARK: - CLIENT_HELLO (AR → Server)

public struct ClientHelloPayload: Encodable, Sendable {
    public let role: String
    public let clientId: String
    public let clientVersion: String
    public let deviceToken: String

    public init(role: String = "AR", clientId: String, clientVersion: String, deviceToken: String) {
        self.role = role
        self.clientId = clientId
        self.clientVersion = clientVersion
        self.deviceToken = deviceToken
    }
}

public struct ClientHelloEnvelope: Encodable, Sendable {
    public let protocolVersion: String
    public let type: String
    public let requestId: String
    public let timestamp: String
    public let payload: ClientHelloPayload

    public init(
        requestId: String = UUID().uuidString,
        timestamp: String = ProtocolDateFormatter.string(from: Date()),
        payload: ClientHelloPayload
    ) {
        self.protocolVersion = "0.1"
        self.type = "CLIENT_HELLO"
        self.requestId = requestId
        self.timestamp = timestamp
        self.payload = payload
    }

    enum CodingKeys: String, CodingKey {
        case protocolVersion
        case type
        case requestId
        case sessionId
        case teamId
        case timestamp
        case payload
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(protocolVersion, forKey: .protocolVersion)
        try container.encode(type, forKey: .type)
        try container.encode(requestId, forKey: .requestId)
        // 重要: sessionId と teamId は明示的な JSON null で出力する
        try container.encodeNil(forKey: .sessionId)
        try container.encodeNil(forKey: .teamId)
        try container.encode(timestamp, forKey: .timestamp)
        try container.encode(payload, forKey: .payload)
        // stateVersion は含めてはならない
    }
}

// MARK: - CLIENT_HELLO_RESULT (Server → AR)

public struct ClientHelloResultPayload: Decodable, Sendable {
    public let accepted: Bool
    public let role: String
    public let clientId: String
    public let assignedSessionId: String?
    public let assignedTeamId: String?
}

public struct ClientHelloResultEnvelope: Decodable, Sendable {
    public let protocolVersion: String
    public let type: String
    public let requestId: String
    public let sessionId: String?
    public let teamId: String?
    public let timestamp: String
    public let payload: ClientHelloResultPayload
}

// MARK: - STATE_SYNC (Server → AR)

public struct ARStateSyncPayload: Decodable, Sendable {
    public let role: String
    public let assigned: Bool
    public let phase: String?
    public let interferenceCleared: Bool?
    public let finalPuzzleUnlocked: Bool?
    public let coordinatesRevealed: Bool?
    public let stopWaveEffectStarted: Bool?
    public let stopWaveEffectStartedAt: String?
    public let stopWaveEffectEndsAt: String?
    public let gameClearedAt: String?
}

public struct StateSyncEnvelope: Decodable, Sendable {
    public let protocolVersion: String
    public let type: String
    public let sessionId: String?
    public let teamId: String?
    public let timestamp: String
    public let stateVersion: Int
    public let payload: ARStateSyncPayload
    // requestId は存在しない (schema: not: { required: ["requestId"] })
}

// MARK: - STATE_SYNC_REQUESTED (AR → Server)

public struct EmptyPayload: Encodable, Sendable {
    public init() {}
}

public struct StateSyncRequestedEnvelope: Encodable, Sendable {
    public let protocolVersion: String
    public let type: String
    public let requestId: String
    public let sessionId: String?
    public let teamId: String?
    public let timestamp: String
    public let payload: EmptyPayload

    public init(
        requestId: String = UUID().uuidString,
        sessionId: String?,
        teamId: String?,
        timestamp: String = ProtocolDateFormatter.string(from: Date())
    ) {
        self.protocolVersion = "0.1"
        self.type = "STATE_SYNC_REQUESTED"
        self.requestId = requestId
        self.sessionId = sessionId
        self.teamId = teamId
        self.timestamp = timestamp
        self.payload = EmptyPayload()
        // stateVersion は含めない
    }

    enum CodingKeys: String, CodingKey {
        case protocolVersion
        case type
        case requestId
        case sessionId
        case teamId
        case timestamp
        case payload
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(protocolVersion, forKey: .protocolVersion)
        try container.encode(type, forKey: .type)
        try container.encode(requestId, forKey: .requestId)
        if let s = sessionId {
            try container.encode(s, forKey: .sessionId)
        } else {
            try container.encodeNil(forKey: .sessionId)
        }
        if let t = teamId {
            try container.encode(t, forKey: .teamId)
        } else {
            try container.encodeNil(forKey: .teamId)
        }
        try container.encode(timestamp, forKey: .timestamp)
        try container.encode(payload, forKey: .payload)
    }
}

// MARK: - ERROR (Server → AR)

public struct ErrorPayloadDetails: Decodable, Sendable {
    public let field: String?
    public let retryAfterMs: Int?
}

public struct ErrorPayload: Decodable, Sendable {
    public let code: String
    public let message: String
    public let retryable: Bool
    public let details: ErrorPayloadDetails?
}

public struct ErrorEnvelope: Decodable, Sendable {
    public let protocolVersion: String
    public let type: String
    public let requestId: String?
    public let sessionId: String?
    public let teamId: String?
    public let timestamp: String
    public let payload: ErrorPayload
}

// MARK: - 受信メッセージの識別用

public struct EnvelopeHeader: Decodable, Sendable {
    public let protocolVersion: String?
    public let type: String
    public let requestId: String?
    public let sessionId: String?
    public let teamId: String?
    public let stateVersion: Int?
}

// MARK: - スキーマ列挙値定数

public enum ProtocolConstants {
    public static let protocolVersion = "0.1"
    public static let knownGamePhases: Set<String> = [
        "OBSERVATION",
        "ANALYSIS",
        "INTERFERENCE",
        "FINAL_TRANSMISSION",
        "FINISHED"
    ]
    public static let allowedErrorCodes: Set<String> = [
        "INVALID_JSON", "INVALID_MESSAGE", "UNSUPPORTED_VERSION", "UNKNOWN_TYPE",
        "UNAUTHENTICATED", "FORBIDDEN", "SESSION_NOT_FOUND", "TEAM_NOT_FOUND",
        "INVALID_STATE", "CONFLICT", "INTERNAL_ERROR"
    ]
}
