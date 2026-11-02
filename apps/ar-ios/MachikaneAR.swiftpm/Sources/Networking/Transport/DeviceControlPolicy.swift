import Foundation

struct DeviceAssignment: Equatable {
    let switchId: String
    let version: Int
    let sessionId: String
    let teamId: String
}

enum DeviceAssignmentDecision: Equatable { case apply, duplicate, stale, conflict, wrongSlot }
enum DeviceQRExpiry: Equatable { case waitingForClock, valid(TimeInterval), expired }

/// Pure rules shared by the live controller and its transport tests.
enum DeviceControlPolicy {
    /// A bounded clock wait avoids rejecting a valid QR on a fast device clock.
    static func qrExpiry(expires: Date, now: Date, timeSyncPending: Bool) -> DeviceQRExpiry {
        guard !timeSyncPending else { return .waitingForClock }
        let remaining = expires.timeIntervalSince(now)
        return remaining > 0 ? .valid(remaining) : .expired
    }
    /// Expose only a known error domain and integer code; descriptions may contain URLs or credentials.
    static func transportErrorDiagnostic(_ error: Error) -> String {
        let nsError = error as NSError
        let category: String
        switch nsError.domain {
        case NSURLErrorDomain: category = "URLSession"
        case NSPOSIXErrorDomain: category = "POSIX"
        case "kCFErrorDomainCFNetwork": category = "CFNetwork"
        default: return "その他の通信エラー"
        }
        return "\(category) \(nsError.code)"
    }
    static func shouldReconcileClaim(timeoutRequestId: String, pendingRequestId: String?,
                                     timeoutEpoch: UUID, currentEpoch: UUID) -> Bool {
        timeoutEpoch == currentEpoch && timeoutRequestId == pendingRequestId
    }
    /// A conflict confirmation is tied to the exact occupant and assignment generation.
    static func claimData(team: String, takeover: Bool, occupant: String?, version: Int?,
                          requestId: String, timestamp: String) throws -> Data {
        let payload: [String: Any] = ["teamId": team, "takeover": takeover,
            "expectedOccupantId": occupant as Any? ?? NSNull(),
            "expectedAssignmentVersion": version as Any? ?? NSNull()]
        let envelope: [String: Any] = ["protocolVersion": "0.1", "type": "AR_TEAM_CLAIM_REQUESTED",
            "requestId": requestId, "sessionId": NSNull(), "teamId": NSNull(),
            "timestamp": timestamp, "payload": payload]
        return try JSONSerialization.data(withJSONObject: envelope, options: [.sortedKeys])
    }

    /// Accept an HTTPS origin or a secure websocket URL without credentials/query parameters.
    static func anonymousManagementURL(_ value: String) -> URL? {
        guard var c = URLComponents(string: value.trimmingCharacters(in: .whitespacesAndNewlines)),
              let scheme = c.scheme?.lowercased(), scheme == "https" || scheme == "wss",
              let host = c.host, !host.isEmpty, c.user == nil, c.password == nil,
              c.query == nil, c.fragment == nil,
              ["", "/", "/ws", "/ws/device-control"].contains(c.path) else { return nil }
        c.scheme = "wss"; c.path = "/ws/device-control"
        return c.url
    }

    /// The manual diagnostic only contacts an explicitly entered private IPv4 endpoint.
    static func localDiagnosticURL(_ value: String) -> URL? {
        guard let management = anonymousManagementURL(value),
              var c = URLComponents(url: management, resolvingAgainstBaseURL: false),
              let host = c.host else { return nil }
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 4 else { return nil }
        let bytes = parts.compactMap { part -> UInt8? in
            guard let value = UInt8(part), String(value) == String(part) else { return nil }
            return value
        }
        guard bytes.count == 4,
              bytes[0] == 10 || (bytes[0] == 172 && (16...31).contains(Int(bytes[1]))) ||
                  (bytes[0] == 192 && bytes[1] == 168) || (bytes[0] == 169 && bytes[1] == 254),
              let port = UInt16(exactly: c.port ?? 443), port > 0 else { return nil }
        c.scheme = "https"; c.path = "/"; c.query = nil; c.fragment = nil
        return c.url
    }
    static func assignment(current: DeviceAssignment?, incoming: DeviceAssignment, slot: String) -> DeviceAssignmentDecision {
        if let current {
            if incoming.version < current.version { return .stale }
            if incoming.version == current.version { return incoming == current ? .duplicate : .conflict }
        }
        return incoming.teamId == slot ? .apply : .wrongSlot
    }
    static func canReportReady(issue: String, currentIssue: String?, expires: Date?, now: Date,
                               managementOnline: Bool, gameSynced: Bool, connectedReported: Bool) -> Bool {
        guard managementOnline, gameSynced, connectedReported, issue == currentIssue,
              let expires, expires > now else { return false }
        return true
    }
    /// A visibility change supersedes only the opposite pending report for this QR.
    /// Never discard CONNECTED, another issue, or non-QR failures.
    static func supersedesQRReport(pendingStatus: String, pendingIssue: String?, pendingError: String?,
                                   pendingAssignment: DeviceAssignment, currentAssignment: DeviceAssignment,
                                   currentIssue: String, visible: Bool) -> Bool {
        guard pendingAssignment == currentAssignment else { return false }
        if visible {
            guard pendingStatus == "FAILED" else { return false }
            return pendingIssue == currentIssue || (pendingIssue == nil && pendingError == "QR_UNAVAILABLE")
        }
        return pendingStatus == "READY" && pendingIssue == currentIssue
    }
    static func shouldInvalidateQR(visibleIssue: String?, incomingIssue: String?,
                                   currentGeneration: Int?, incomingGeneration: Int) -> Bool {
        guard visibleIssue != nil else { return false }
        if let currentGeneration, currentGeneration != incomingGeneration { return true }
        return visibleIssue != incomingIssue
    }
    static func reportData(assignment: DeviceAssignment, status: String, issue: String?,
                           error: String? = nil, retryable: Bool? = nil,
                           requestId: String, timestamp: String) throws -> Data {
        var payload: [String: Any] = ["switchId": assignment.switchId, "assignmentVersion": assignment.version,
            "status": status, "issueRequestId": issue as Any? ?? NSNull()]
        if let error, let retryable { payload["errorCode"] = error; payload["retryable"] = retryable }
        let envelope: [String: Any] = ["protocolVersion": "0.1", "type": "AR_SESSION_SWITCH_STATUS", "requestId": requestId,
            "sessionId": NSNull(), "teamId": NSNull(), "timestamp": timestamp, "payload": payload]
        return try JSONSerialization.data(withJSONObject: envelope, options: [.sortedKeys])
    }
}
