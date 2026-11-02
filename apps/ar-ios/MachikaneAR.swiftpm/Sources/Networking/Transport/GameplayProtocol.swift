import Foundation
import CoreFoundation

/// AR 向けデバッグ操作
public enum ARDebugAction: String, CaseIterable, Sendable {
    case removalPresented
    case advanceFinalPuzzleStep
    case retryPendingNotices
}

/// 送信可能通知エラー
public enum AROutgoingNoticeError: String, Error, Equatable, Sendable {
    case disallowedType
    case invalidRequestId
    case invalidSessionId
    case invalidTeamId
}

/// AR 送信通知モデル（厳格な wire 契約）
public struct AROutgoingNotice: Equatable, Sendable {
    public let type: String
    public let requestId: String
    public let sessionId: String
    public let teamId: String

    public init(type: String, requestId: String, sessionId: String, teamId: String) {
        self.type = type
        self.requestId = requestId
        self.sessionId = sessionId
        self.teamId = teamId
    }

    public func encodedData(timestamp: Date = Date()) throws -> Data {
        guard type == "INTERFERENCE_REMOVAL_PRESENTED" || type == "FINAL_PUZZLE_COMPLETED" else {
            throw AROutgoingNoticeError.disallowedType
        }
        guard UUID(uuidString: requestId) != nil else {
            throw AROutgoingNoticeError.invalidRequestId
        }
        guard ConnectionStateMachine.isValidClientId(sessionId) else {
            throw AROutgoingNoticeError.invalidSessionId
        }
        guard ["A", "B", "C", "D"].contains(teamId) else {
            throw AROutgoingNoticeError.invalidTeamId
        }

        let dict: [String: Any] = [
            "protocolVersion": "0.1",
            "type": type,
            "requestId": requestId,
            "sessionId": sessionId,
            "teamId": teamId,
            "timestamp": ProtocolDateFormatter.string(from: timestamp),
            "payload": [String: Any]()
        ]

        return try JSONSerialization.data(withJSONObject: dict, options: [.sortedKeys])
    }
}

/// デコード失敗時の安全な固定エラー一覧（秘密漏洩防止）
public enum ARGameplayDecodeError: String, Error, Equatable, Sendable {
    case invalidJson
    case unsupportedVersion
    case unsupportedType
    case missingRequiredField
    case forbiddenField
    case invalidRequestId
    case invalidSessionId
    case invalidTeamId
    case invalidTimestamp
    case invalidStateVersion
    case invalidPayload
}

/// 型安全な AR ゲームプレイ payload
public enum ARGameplayPayload: Equatable, Sendable {
    case teamReset(teamId: String)
    case participantJoinQR(issueRequestId: String, joinUrl: String, expiresAt: String)
    /// The team's participant opened the page with the shown QR, which is now used up.
    case participantJoined
    /// effectAt is the Server's shared start time for the noise, the LED warning and the warning sound.
    case interferenceStarted(phase: String, effectAt: String?)
    case interferenceCleared(cleared: Bool)
    case interferenceRemovalPresentedResult(ok: Bool, finalPuzzleUnlocked: Bool)
    case finalPuzzleCompletedResult(accepted: Bool)
    case finalPuzzleStepSet(overrideRequestId: String, step: Int)
    case finalTransmissionStarted(phase: String)
    case stopWaveEffectStarted(started: Bool, startedAt: String, endsAt: String)
}

/// AR 向け受信 Envelope（厳格なスキーマ検証）
public struct ARGameplayEnvelope: Sendable {
    public static let supportedTypes: Set<String> = [
        "TEAM_RESET",
        "PARTICIPANT_JOIN_QR_SET",
        "PARTICIPANT_JOINED",
        "INTERFERENCE_STARTED",
        "INTERFERENCE_CLEARED",
        "INTERFERENCE_REMOVAL_PRESENTED_RESULT",
        "FINAL_PUZZLE_COMPLETED_RESULT",
        "FINAL_PUZZLE_STEP_SET",
        "FINAL_TRANSMISSION_STARTED",
        "STOP_WAVE_EFFECT_STARTED"
    ]

    public let protocolVersion: String
    public let type: String
    public let requestId: String?
    public let sessionId: String
    public let teamId: String?
    public let timestamp: String
    public let stateVersion: Int
    public let payload: ARGameplayPayload

    public init(
        protocolVersion: String,
        type: String,
        requestId: String?,
        sessionId: String,
        teamId: String?,
        timestamp: String,
        stateVersion: Int,
        payload: ARGameplayPayload
    ) {
        self.protocolVersion = protocolVersion
        self.type = type
        self.requestId = requestId
        self.sessionId = sessionId
        self.teamId = teamId
        self.timestamp = timestamp
        self.stateVersion = stateVersion
        self.payload = payload
    }

    private static func jsonBool(_ value: Any?) -> Bool? {
        guard let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() else { return nil }
        return number.boolValue
    }
    private static func jsonInt(_ value: Any?) -> Int? {
        guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        return value as? Int
    }

    public static func decode(_ data: Data) throws -> ARGameplayEnvelope {
        guard let rawObject = try? JSONSerialization.jsonObject(with: data, options: []),
              let dict = rawObject as? [String: Any] else {
            throw ARGameplayDecodeError.invalidJson
        }

        // protocolVersion: const "0.1"
        guard let pv = dict["protocolVersion"] as? String, pv == ProtocolConstants.protocolVersion else {
            throw ARGameplayDecodeError.unsupportedVersion
        }

        // type: supportedTypes exactly
        guard let type = dict["type"] as? String, supportedTypes.contains(type) else {
            throw ARGameplayDecodeError.unsupportedType
        }

        let isResult = (type == "INTERFERENCE_REMOVAL_PRESENTED_RESULT" || type == "FINAL_PUZZLE_COMPLETED_RESULT")
        let allowedKeys: Set<String>
        if isResult {
            allowedKeys = ["protocolVersion", "type", "requestId", "sessionId", "teamId", "timestamp", "stateVersion", "payload"]
        } else {
            allowedKeys = ["protocolVersion", "type", "sessionId", "teamId", "timestamp", "stateVersion", "payload"]
        }

        let actualKeys = Set(dict.keys)
        guard actualKeys.isSubset(of: allowedKeys) else {
            throw ARGameplayDecodeError.forbiddenField
        }
        guard actualKeys == allowedKeys else {
            throw ARGameplayDecodeError.missingRequiredField
        }

        // requestId 検証 (Result系はUUID必須、Event系はforbidden)
        var decodedRequestId: String? = nil
        if isResult {
            guard let reqId = dict["requestId"] as? String, UUID(uuidString: reqId) != nil else {
                throw ARGameplayDecodeError.invalidRequestId
            }
            decodedRequestId = reqId
        }

        // sessionId: common.schema.json id pattern (^[A-Za-z0-9_-]+$)
        guard let sessionId = dict["sessionId"] as? String, ConnectionStateMachine.isValidClientId(sessionId) else {
            throw ARGameplayDecodeError.invalidSessionId
        }

        // teamId: type に応じたスコープ検証
        var decodedTeamId: String? = nil
        let teamIdRequiredTypes: Set<String> = [
            "PARTICIPANT_JOIN_QR_SET",
            "PARTICIPANT_JOINED",
            "INTERFERENCE_CLEARED",
            "INTERFERENCE_REMOVAL_PRESENTED_RESULT",
            "FINAL_PUZZLE_COMPLETED_RESULT",
            "FINAL_PUZZLE_STEP_SET"
        ]
        if teamIdRequiredTypes.contains(type) {
            guard let tId = dict["teamId"] as? String, ["A", "B", "C", "D"].contains(tId) else {
                throw ARGameplayDecodeError.invalidTeamId
            }
            decodedTeamId = tId
        } else {
            // Null required
            guard dict["teamId"] is NSNull else {
                throw ARGameplayDecodeError.invalidTeamId
            }
            decodedTeamId = nil
        }

        // timestamp: valid ISO8601
        guard let timestamp = dict["timestamp"] as? String, ProtocolDateFormatter.isValidISO8601(timestamp) else {
            throw ARGameplayDecodeError.invalidTimestamp
        }

        // stateVersion: non-negative integer >= 0
        guard let stateVersion = jsonInt(dict["stateVersion"]), stateVersion >= 0 else {
            throw ARGameplayDecodeError.invalidStateVersion
        }

        // payload: object & strict fields
        guard let payloadDict = dict["payload"] as? [String: Any] else {
            throw ARGameplayDecodeError.invalidPayload
        }

        let decodedPayload: ARGameplayPayload
        switch type {
        case "TEAM_RESET":
            guard Set(payloadDict.keys) == Set(["teamId"]), let team = payloadDict["teamId"] as? String,
                  ["A", "B", "C", "D"].contains(team) else { throw ARGameplayDecodeError.invalidPayload }
            decodedPayload = .teamReset(teamId: team)

        case "PARTICIPANT_JOIN_QR_SET":
            guard Set(payloadDict.keys) == Set(["issueRequestId", "joinUrl", "expiresAt"]),
                  let id = payloadDict["issueRequestId"] as? String, UUID(uuidString: id) != nil,
                  let text = payloadDict["joinUrl"] as? String, !text.isEmpty, text.unicodeScalars.count <= 512,
                  text.rangeOfCharacter(from: .whitespacesAndNewlines) == nil,
                  let url = URL(string: text), ["http", "https"].contains(url.scheme?.lowercased() ?? ""), url.host != nil,
                  let expiry = payloadDict["expiresAt"] as? String, ProtocolDateFormatter.isValidISO8601(expiry)
            else { throw ARGameplayDecodeError.invalidPayload }
            decodedPayload = .participantJoinQR(issueRequestId: id, joinUrl: text, expiresAt: expiry)

        case "PARTICIPANT_JOINED":
            guard payloadDict.isEmpty else { throw ARGameplayDecodeError.invalidPayload }
            decodedPayload = .participantJoined

        case "INTERFERENCE_STARTED":
            guard (Set(payloadDict.keys) == Set(["phase"]) || Set(payloadDict.keys) == Set(["phase", "effectAt"])),
                  let phase = payloadDict["phase"] as? String, phase == "INTERFERENCE" else {
                throw ARGameplayDecodeError.invalidPayload
            }
            var effectAt: String?
            if payloadDict.keys.contains("effectAt") {
                guard let value = payloadDict["effectAt"] as? String, ProtocolDateFormatter.isValidISO8601(value) else {
                    throw ARGameplayDecodeError.invalidPayload
                }
                effectAt = value
            }
            decodedPayload = .interferenceStarted(phase: phase, effectAt: effectAt)

        case "INTERFERENCE_CLEARED":
            guard Set(payloadDict.keys) == Set(["cleared"]),
                  let cleared = jsonBool(payloadDict["cleared"]),
                  cleared == true else {
                throw ARGameplayDecodeError.invalidPayload
            }
            decodedPayload = .interferenceCleared(cleared: cleared)

        case "INTERFERENCE_REMOVAL_PRESENTED_RESULT":
            guard Set(payloadDict.keys) == Set(["ok", "finalPuzzleUnlocked"]),
                  let ok = jsonBool(payloadDict["ok"]), ok == true,
                  let unlocked = jsonBool(payloadDict["finalPuzzleUnlocked"]), unlocked == true else {
                throw ARGameplayDecodeError.invalidPayload
            }
            decodedPayload = .interferenceRemovalPresentedResult(ok: ok, finalPuzzleUnlocked: unlocked)

        case "FINAL_PUZZLE_COMPLETED_RESULT":
            guard Set(payloadDict.keys) == Set(["accepted"]),
                  let accepted = jsonBool(payloadDict["accepted"]), accepted == true else {
                throw ARGameplayDecodeError.invalidPayload
            }
            decodedPayload = .finalPuzzleCompletedResult(accepted: accepted)

        case "FINAL_PUZZLE_STEP_SET":
            guard Set(payloadDict.keys) == Set(["overrideRequestId", "step"]),
                  let overrideReqId = payloadDict["overrideRequestId"] as? String,
                  UUID(uuidString: overrideReqId) != nil,
                  let step = jsonInt(payloadDict["step"]),
                  step >= 1 && step <= 3 else {
                throw ARGameplayDecodeError.invalidPayload
            }
            decodedPayload = .finalPuzzleStepSet(overrideRequestId: overrideReqId, step: step)

        case "FINAL_TRANSMISSION_STARTED":
            guard Set(payloadDict.keys) == Set(["phase"]),
                  let phase = payloadDict["phase"] as? String,
                  phase == "FINAL_TRANSMISSION" else {
                throw ARGameplayDecodeError.invalidPayload
            }
            decodedPayload = .finalTransmissionStarted(phase: phase)

        case "STOP_WAVE_EFFECT_STARTED":
            guard Set(payloadDict.keys) == Set(["started", "startedAt", "endsAt"]),
                  let started = jsonBool(payloadDict["started"]), started == true,
                  let startAt = payloadDict["startedAt"] as? String, ProtocolDateFormatter.isValidISO8601(startAt),
                  let endsAt = payloadDict["endsAt"] as? String, ProtocolDateFormatter.isValidISO8601(endsAt) else {
                throw ARGameplayDecodeError.invalidPayload
            }
            guard let start = ProtocolDateFormatter.date(from: startAt),
                  let end = ProtocolDateFormatter.date(from: endsAt), end > start else {
                throw ARGameplayDecodeError.invalidPayload
            }
            decodedPayload = .stopWaveEffectStarted(started: started, startedAt: startAt, endsAt: endsAt)

        default:
            throw ARGameplayDecodeError.unsupportedType
        }

        return ARGameplayEnvelope(
            protocolVersion: pv,
            type: type,
            requestId: decodedRequestId,
            sessionId: sessionId,
            teamId: decodedTeamId,
            timestamp: timestamp,
            stateVersion: stateVersion,
            payload: decodedPayload
        )
    }
}

/// AR 通信エフェクト
public enum ARCommunicationEffect: Equatable, Sendable {
    case sendNotice(AROutgoingNotice)
    case requestSync
    case log(event: String, details: String)
}
