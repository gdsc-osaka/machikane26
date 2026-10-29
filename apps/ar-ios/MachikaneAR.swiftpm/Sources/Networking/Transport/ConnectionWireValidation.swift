import Foundation
import CoreFoundation

/// Common-connection message shape checks against the pinned JSON Schema.
public enum ConnectionWireValidation {
    public static func validate(_ data: Data, type: String) -> Bool {
        guard data.count <= 65536,
              let object = try? JSONSerialization.jsonObject(with: data),
              let top = object as? [String: Any],
              top["protocolVersion"] as? String == "0.1", top["type"] as? String == type,
              let timestamp = top["timestamp"] as? String, ProtocolDateFormatter.isValidISO8601(timestamp),
              let payload = top["payload"] as? [String: Any] else { return false }
        let required: Set<String> = ["protocolVersion", "type", "sessionId", "teamId", "timestamp", "payload"]
        let allowed = required.union(["requestId", "stateVersion"])
        guard required.isSubset(of: Set(top.keys)), Set(top.keys).isSubset(of: allowed) else { return false }
        guard (top["sessionId"] is NSNull) || ((top["sessionId"] as? String).map(ConnectionStateMachine.isValidClientId) == true),
              (top["teamId"] is NSNull) || ["A", "B", "C", "D"].contains(top["teamId"] as? String ?? "") else { return false }
        if top.keys.contains("requestId") {
            guard let id = top["requestId"] as? String, UUID(uuidString: id) != nil else { return false }
        }
        if top.keys.contains("stateVersion") {
            guard let number = top["stateVersion"] as? NSNumber,
                  CFGetTypeID(number) != CFBooleanGetTypeID(), let version = top["stateVersion"] as? Int, version >= 0 else { return false }
        }
        switch type {
        case "CLIENT_HELLO_RESULT":
            return top.keys.contains("requestId") && Set(payload.keys) == Set(["accepted", "role", "clientId", "assignedSessionId", "assignedTeamId"])
        case "STATE_SYNC":
            return !top.keys.contains("requestId") && top.keys.contains("stateVersion") &&
                Set(payload.keys) == Set(["role", "assigned", "phase", "interferenceCleared", "finalPuzzleUnlocked", "coordinatesRevealed", "stopWaveEffectStarted", "stopWaveEffectStartedAt", "stopWaveEffectEndsAt", "gameClearedAt"])
        case "ERROR":
            let requiredPayload: Set<String> = ["code", "message", "retryable"]
            guard requiredPayload.isSubset(of: Set(payload.keys)), Set(payload.keys).isSubset(of: requiredPayload.union(["details"])),
                  let message = payload["message"] as? String, !message.isEmpty else { return false }
            if let details = payload["details"] {
                guard let fields = details as? [String: Any], Set(fields.keys).isSubset(of: ["field", "retryAfterMs"]) else { return false }
                if let field = fields["field"] { guard let value = field as? String, !value.isEmpty else { return false } }
                if let retry = fields["retryAfterMs"] {
                    guard let number = retry as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(), let delay = retry as? Int, delay >= 0 else { return false }
                }
            }
            return true
        default: return false
        }
    }
}
