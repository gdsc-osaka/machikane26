import Foundation

/// 接続状態マシンのアクション
public enum StateMachineAction: Equatable, Sendable {
    case none
    case sendHello(requestId: String, envelopeData: Data)
    case startTimer(timerType: TimerType, timeoutSeconds: Double)
    case cancelTimer(timerType: TimerType)
    case cancelAllTimers
    case updateSyncData(ARStateSyncData, isInitial: Bool)
    case closeTransport(reason: DisconnectReason)
    case notifyStatusChange(ConnectionStatus)
    case log(event: String, details: String)
}

public enum TimerType: String, Equatable, Sendable {
    case helloResponse
    case initialSync
    case additionalSync
}

/// 接続状態マシン内部状態
public enum StateMachineInternalState: Equatable, Sendable {
    case disconnected(DisconnectReason)
    case connecting(endpoint: ValidConnectionEndpoint)
    case awaitingHelloResult(
        endpoint: ValidConnectionEndpoint,
        requestId: String,
        clientId: String
    )
    case awaitingInitialSync(
        endpoint: ValidConnectionEndpoint,
        assignedSessionId: String?,
        assignedTeamId: String?
    )
    case synced(
        endpoint: ValidConnectionEndpoint,
        assignedSessionId: String?,
        assignedTeamId: String?,
        currentStateVersion: Int,
        isSyncing: Bool
    )
    case error(code: String, retryable: Bool)
}

/// 接続状態マシン（単体テスト可能・UI非依存）
public final class ConnectionStateMachine: @unchecked Sendable {
    public private(set) var currentState: StateMachineInternalState = .disconnected(.userInitiated)
    public private(set) var currentGeneration: UUID = UUID()

    public private(set) var initialSyncCount: Int = 0
    public private(set) var additionalSyncCount: Int = 0

    private var resetSnapshotGeneration: UUID?
    public init() {}

    /// Called only after a validated TEAM_RESET actually changed the presentation epoch.
    public func expectTeamResetSnapshot(sessionId: String, teamId: String, generation: UUID) {
        guard generation == currentGeneration,
              case .synced(_, let session, let team, _, _) = currentState,
              session == sessionId, team == teamId else { return }
        resetSnapshotGeneration = generation
    }

    /// 新規接続を開始
    public func startConnection(
        endpoint: ValidConnectionEndpoint,
        clientId: String,
        clientVersion: String,
        deviceToken: String
    ) -> [StateMachineAction] {
        currentGeneration = UUID()
        initialSyncCount = 0
        additionalSyncCount = 0
        currentState = .connecting(endpoint: endpoint)

        var actions: [StateMachineAction] = [
            .cancelAllTimers,
            .notifyStatusChange(.connecting),
            .log(event: "WS_CONNECTING", details: "session=\(endpoint.sessionId) team=\(endpoint.teamId ?? "null")")
        ]

        // HELLO Envelope 生成
        let helloRequestId = UUID().uuidString
        let payload = ClientHelloPayload(role: "AR", clientId: clientId, clientVersion: clientVersion, deviceToken: deviceToken)
        let envelope = ClientHelloEnvelope(requestId: helloRequestId, payload: payload)

        do {
            let data = try JSONEncoder().encode(envelope)
            currentState = .awaitingHelloResult(endpoint: endpoint, requestId: helloRequestId, clientId: clientId)
            actions.append(.sendHello(requestId: helloRequestId, envelopeData: data))
            actions.append(.startTimer(timerType: .helloResponse, timeoutSeconds: 10.0))
            actions.append(.notifyStatusChange(.awaitingHelloResult))
            actions.append(.log(event: "HELLO_SENT", details: "reqId=\(helloRequestId)"))
        } catch {
            currentState = .disconnected(.protocolViolation(reasonCode: "HELLO_ENCODE_FAILED"))
            actions.append(.notifyStatusChange(.disconnected(reason: .protocolViolation(reasonCode: "HELLO_ENCODE_FAILED"))))
            actions.append(.log(event: "PROTOCOL_VIOLATION", details: "code=HELLO_ENCODE_FAILED"))
        }

        return actions
    }

    private static let validClientIdRegex: NSRegularExpression = {
        return try! NSRegularExpression(pattern: "^[A-Za-z0-9_-]{1,64}$")
    }()

    public static func isValidClientId(_ clientId: String) -> Bool {
        let range = NSRange(location: 0, length: clientId.utf16.count)
        return validClientIdRegex.firstMatch(in: clientId, options: [], range: range)?.range == range
    }

    /// CLIENT_HELLO_RESULT 受信時の処理
    public func handleHelloResult(
        envelope: ClientHelloResultEnvelope,
        generation: UUID
    ) -> [StateMachineAction] {
        guard generation == currentGeneration else {
            return [.log(event: "STALE_TASK_IGNORED", details: "event=HELLO_RESULT")]
        }

        guard case .awaitingHelloResult(let endpoint, let sentRequestId, let sentClientId) = currentState else {
            return [.log(event: "UNEXPECTED_MESSAGE", details: "type=CLIENT_HELLO_RESULT")]
        }

        // protocolVersion 検証
        guard envelope.protocolVersion == ProtocolConstants.protocolVersion else {
            return triggerViolation(reasonCode: "PROTOCOL_VERSION_MISMATCH", generation: generation)
        }

        // type 検証
        guard envelope.type == "CLIENT_HELLO_RESULT" else {
            return triggerViolation(reasonCode: "TYPE_MISMATCH", generation: generation)
        }

        // timestamp 検証 (ISO8601)
        guard ProtocolDateFormatter.isValidISO8601(envelope.timestamp) else {
            return triggerViolation(reasonCode: "INVALID_TIMESTAMP", generation: generation)
        }

        // requestId 照合
        guard envelope.requestId == sentRequestId else {
            return triggerViolation(reasonCode: "REQUEST_ID_MISMATCH", generation: generation)
        }

        // accepted == true
        guard envelope.payload.accepted else {
            return triggerViolation(reasonCode: "HELLO_NOT_ACCEPTED", generation: generation)
        }

        // role == "AR"
        guard envelope.payload.role == "AR" else {
            return triggerViolation(reasonCode: "ROLE_MISMATCH", generation: generation)
        }

        // clientId 照合 & フォーマット検証
        guard envelope.payload.clientId == sentClientId, Self.isValidClientId(envelope.payload.clientId) else {
            return triggerViolation(reasonCode: "CLIENT_ID_MISMATCH", generation: generation)
        }

        // envelope session/team と payload assignment 一致検証
        guard envelope.sessionId == envelope.payload.assignedSessionId && envelope.teamId == envelope.payload.assignedTeamId else {
            return triggerViolation(reasonCode: "ASSIGNMENT_MISMATCH", generation: generation)
        }

        // URL指定割当またはnull pairのみ受理
        let assignedSession = envelope.payload.assignedSessionId
        let assignedTeam = envelope.payload.assignedTeamId
        let isExpectedPair = (assignedSession == endpoint.sessionId && assignedTeam == endpoint.teamId)
        let isNullPair = (assignedSession == nil && assignedTeam == nil)
        guard isExpectedPair || isNullPair else {
            return triggerViolation(reasonCode: "ASSIGNMENT_MISMATCH", generation: generation)
        }

        // 状態遷移: awaitingInitialSync へ
        currentState = .awaitingInitialSync(
            endpoint: endpoint,
            assignedSessionId: assignedSession,
            assignedTeamId: assignedTeam
        )

        return [
            .cancelTimer(timerType: .helloResponse),
            .startTimer(timerType: .initialSync, timeoutSeconds: 10.0),
            .notifyStatusChange(.awaitingInitialSync),
            .log(event: "RESULT_RECEIVED", details: "reqId=\(envelope.requestId) session=\(assignedSession ?? "null") team=\(assignedTeam ?? "null")")
        ]
    }

    /// STATE_SYNC 受信時の処理
    public func handleStateSync(
        envelope: StateSyncEnvelope,
        generation: UUID
    ) -> [StateMachineAction] {
        guard generation == currentGeneration else {
            return [.log(event: "STALE_TASK_IGNORED", details: "event=STATE_SYNC")]
        }

        // protocolVersion 検証
        guard envelope.protocolVersion == ProtocolConstants.protocolVersion else {
            return triggerViolation(reasonCode: "PROTOCOL_VERSION_MISMATCH", generation: generation)
        }

        // type 検証
        guard envelope.type == "STATE_SYNC" else {
            return triggerViolation(reasonCode: "TYPE_MISMATCH", generation: generation)
        }

        // timestamp 検証 (ISO8601)
        guard ProtocolDateFormatter.isValidISO8601(envelope.timestamp) else {
            return triggerViolation(reasonCode: "INVALID_TIMESTAMP", generation: generation)
        }

        // stateVersion >= 0 検証
        guard envelope.stateVersion >= 0 else {
            return triggerViolation(reasonCode: "INVALID_STATE_VERSION", generation: generation)
        }

        // role == "AR" 検証
        guard envelope.payload.role == "AR" else {
            return triggerViolation(reasonCode: "STATE_SYNC_ROLE_MISMATCH", generation: generation)
        }

        // assigned: true / false 検証
        if envelope.payload.assigned {
            guard let session = envelope.sessionId, Self.isValidClientId(session),
                  let team = envelope.teamId, ["A", "B", "C", "D"].contains(team) else {
                return triggerViolation(reasonCode: "INVALID_ASSIGNMENT", generation: generation)
            }
            if envelope.payload.stopWaveEffectStarted == true {
                guard let start = envelope.payload.stopWaveEffectStartedAt.flatMap(ProtocolDateFormatter.date),
                      let end = envelope.payload.stopWaveEffectEndsAt.flatMap(ProtocolDateFormatter.date), end > start else {
                    return triggerViolation(reasonCode: "INVALID_STOP_WAVE_WINDOW", generation: generation)
                }
            }
            // phase 既知5enum 検証
            guard let phase = envelope.payload.phase, ProtocolConstants.knownGamePhases.contains(phase) else {
                return triggerViolation(reasonCode: "INVALID_PHASE", generation: generation)
            }
            // bool 4つ非null検証
            guard envelope.payload.interferenceCleared != nil,
                  envelope.payload.finalPuzzleUnlocked != nil,
                  envelope.payload.coordinatesRevealed != nil,
                  envelope.payload.stopWaveEffectStarted != nil else {
                return triggerViolation(reasonCode: "MISSING_ASSIGNED_FIELDS", generation: generation)
            }
            // 日時 null または有効 ISO 検証
            if let startAt = envelope.payload.stopWaveEffectStartedAt, !ProtocolDateFormatter.isValidISO8601(startAt) {
                return triggerViolation(reasonCode: "INVALID_TIMESTAMP", generation: generation)
            }
            if let endsAt = envelope.payload.stopWaveEffectEndsAt, !ProtocolDateFormatter.isValidISO8601(endsAt) {
                return triggerViolation(reasonCode: "INVALID_TIMESTAMP", generation: generation)
            }
            if let clearedAt = envelope.payload.gameClearedAt, !ProtocolDateFormatter.isValidISO8601(clearedAt) {
                return triggerViolation(reasonCode: "INVALID_TIMESTAMP", generation: generation)
            }
        } else {
            // assigned: false は envelope sessionId/teamId null、payload全null
            guard envelope.sessionId == nil && envelope.teamId == nil else {
                return triggerViolation(reasonCode: "UNASSIGNED_ENVELOPE_NOT_NULL", generation: generation)
            }
            guard envelope.payload.phase == nil,
                  envelope.payload.interferenceCleared == nil,
                  envelope.payload.finalPuzzleUnlocked == nil,
                  envelope.payload.coordinatesRevealed == nil,
                  envelope.payload.stopWaveEffectStarted == nil,
                  envelope.payload.stopWaveEffectStartedAt == nil,
                  envelope.payload.stopWaveEffectEndsAt == nil,
                  envelope.payload.gameClearedAt == nil else {
                return triggerViolation(reasonCode: "UNASSIGNED_PAYLOAD_NOT_NULL", generation: generation)
            }
        }

        let syncData = ARStateSyncData(
            assigned: envelope.payload.assigned,
            phase: envelope.payload.phase,
            interferenceCleared: envelope.payload.interferenceCleared,
            finalPuzzleUnlocked: envelope.payload.finalPuzzleUnlocked,
            coordinatesRevealed: envelope.payload.coordinatesRevealed,
            stopWaveEffectStarted: envelope.payload.stopWaveEffectStarted,
            stopWaveEffectStartedAt: envelope.payload.stopWaveEffectStartedAt,
            stopWaveEffectEndsAt: envelope.payload.stopWaveEffectEndsAt,
            gameClearedAt: envelope.payload.gameClearedAt,
            stateVersion: envelope.stateVersion,
            sessionId: envelope.sessionId,
            teamId: envelope.teamId,
            timestamp: envelope.timestamp
        )

        switch currentState {
        case .awaitingInitialSync(let endpoint, let assignedSession, let assignedTeam):
            // 初回同期検証
            guard envelope.sessionId == assignedSession && envelope.teamId == assignedTeam else {
                return triggerViolation(reasonCode: "STATE_SYNC_ASSIGNMENT_MISMATCH", generation: generation)
            }
            initialSyncCount += 1
            currentState = .synced(
                endpoint: endpoint,
                assignedSessionId: assignedSession,
                assignedTeamId: assignedTeam,
                currentStateVersion: envelope.stateVersion,
                isSyncing: false
            )
            return [
                .cancelTimer(timerType: .initialSync),
                .updateSyncData(syncData, isInitial: true),
                .notifyStatusChange(.synced),
                .log(event: "STATE_SYNC_RECEIVED", details: "initial=true session=\(envelope.sessionId ?? "null") team=\(envelope.teamId ?? "null") version=\(envelope.stateVersion) assigned=\(envelope.payload.assigned)")
            ]

        case .synced(let endpoint, let assignedSession, let assignedTeam, let version, let isSyncing):
            if envelope.sessionId == assignedSession, envelope.teamId == assignedTeam, envelope.stateVersion < version, resetSnapshotGeneration != generation {
                return [.log(event: "STALE_SNAPSHOT_IGNORED", details: "version=\(envelope.stateVersion)")]
            }
            resetSnapshotGeneration = nil
            // 追加同期（再同期要求またはサーバーからの更新）
            let newSession = envelope.sessionId
            let newTeam = envelope.teamId
            let isAssignmentChanged = (newSession != assignedSession || newTeam != assignedTeam)

            let updatedEndpoint: ValidConnectionEndpoint
            if let s = newSession {
                updatedEndpoint = endpoint.updatingAssignment(sessionId: s, teamId: newTeam)
            } else {
                updatedEndpoint = endpoint.updatingAssignment(sessionId: endpoint.sessionId, teamId: nil)
            }

            if isSyncing {
                additionalSyncCount += 1
            }
            currentState = .synced(
                endpoint: updatedEndpoint,
                assignedSessionId: newSession,
                assignedTeamId: newTeam,
                currentStateVersion: envelope.stateVersion,
                isSyncing: false
            )
            var actions: [StateMachineAction] = []
            if isSyncing {
                actions.append(.cancelTimer(timerType: .additionalSync))
            }
            actions.append(.updateSyncData(syncData, isInitial: false))
            actions.append(.notifyStatusChange(.synced))
            if isAssignmentChanged {
                actions.append(.log(event: "STATE_SYNC_ASSIGNMENT_UPDATED", details: "session=\(newSession ?? "null") team=\(newTeam ?? "null") version=\(envelope.stateVersion)"))
            } else {
                actions.append(.log(event: "STATE_SYNC_RECEIVED", details: "additional=true session=\(envelope.sessionId ?? "null") team=\(envelope.teamId ?? "null") version=\(envelope.stateVersion) assigned=\(envelope.payload.assigned)"))
            }
            return actions

        default:
            return [.log(event: "UNEXPECTED_MESSAGE", details: "type=STATE_SYNC")]
        }
    }

    /// 再同期要求 (STATE_SYNC_REQUESTED)
    public func requestSync(generation: UUID) -> [StateMachineAction] {
        guard generation == currentGeneration else {
            return [.log(event: "STALE_TASK_IGNORED", details: "event=REQUEST_SYNC")]
        }

        guard case .synced(let endpoint, let assignedSession, let assignedTeam, let version, let isSyncing) = currentState else {
            return [.log(event: "SYNC_REQUEST_REJECTED", details: "reason=NOT_SYNCED")]
        }

        // 同時送信禁止（直列化）
        guard !isSyncing else {
            return [.log(event: "SYNC_REQUEST_REJECTED", details: "reason=ALREADY_SYNCING")]
        }

        currentState = .synced(
            endpoint: endpoint,
            assignedSessionId: assignedSession,
            assignedTeamId: assignedTeam,
            currentStateVersion: version,
            isSyncing: true
        )

        let reqId = UUID().uuidString
        let envelope = StateSyncRequestedEnvelope(requestId: reqId, sessionId: assignedSession, teamId: assignedTeam)

        do {
            let data = try JSONEncoder().encode(envelope)
            return [
                .startTimer(timerType: .additionalSync, timeoutSeconds: 10.0),
                .sendHello(requestId: reqId, envelopeData: data), // sendHello action を汎用送信として利用
                .log(event: "SYNC_REQUESTED", details: "reqId=\(reqId)")
            ]
        } catch {
            return triggerViolation(reasonCode: "SYNC_REQUEST_ENCODE_FAILED", generation: generation)
        }
    }

    /// ERROR 受信時の処理
    public func handleError(envelope: ErrorEnvelope, generation: UUID) -> [StateMachineAction] {
        guard generation == currentGeneration else {
            return [.log(event: "STALE_TASK_IGNORED", details: "event=ERROR")]
        }

        guard envelope.protocolVersion == ProtocolConstants.protocolVersion,
              envelope.type == "ERROR",
              ProtocolDateFormatter.isValidISO8601(envelope.timestamp) else {
            return triggerViolation(reasonCode: "INVALID_ERROR_ENVELOPE", generation: generation)
        }
        let rawCode = envelope.payload.code
        let safeCode = ProtocolConstants.allowedErrorCodes.contains(rawCode) ? rawCode : "UNKNOWN_ERROR"
        let retryable = envelope.payload.retryable

        if case .synced = currentState, safeCode == "INVALID_STATE" {
            return [
                .log(event: "GAMEPLAY_ERROR_RECEIVED", details: "code=INVALID_STATE retryable=\(retryable)")
            ]
        }

        currentState = .error(code: safeCode, retryable: retryable)
        return [
            .cancelAllTimers,
            .closeTransport(reason: .serverError(code: safeCode)),
            .notifyStatusChange(.error(code: safeCode, retryable: retryable)),
            .log(event: "ERROR_RECEIVED", details: "code=\(safeCode) retryable=\(retryable)")
        ]
    }

    /// タイマータイムアウト時の処理
    public func handleTimeout(timerType: TimerType, generation: UUID) -> [StateMachineAction] {
        guard generation == currentGeneration else {
            return [.log(event: "STALE_TASK_IGNORED", details: "event=TIMEOUT_\(timerType.rawValue)")]
        }

        switch timerType {
        case .helloResponse:
            guard case .awaitingHelloResult = currentState else {
                return [.log(event: "STALE_TIMER_IGNORED", details: "timer=helloResponse")]
            }
            let reason = DisconnectReason.helloTimeout
            currentState = .disconnected(reason)
            return [
                .cancelAllTimers,
                .closeTransport(reason: reason),
                .notifyStatusChange(.disconnected(reason: reason)),
                .log(event: "TIMEOUT_DISCONNECT", details: "timer=helloResponse")
            ]

        case .initialSync:
            guard case .awaitingInitialSync = currentState else {
                return [.log(event: "STALE_TIMER_IGNORED", details: "timer=initialSync")]
            }
            let reason = DisconnectReason.initialSyncTimeout
            currentState = .disconnected(reason)
            return [
                .cancelAllTimers,
                .closeTransport(reason: reason),
                .notifyStatusChange(.disconnected(reason: reason)),
                .log(event: "TIMEOUT_DISCONNECT", details: "timer=initialSync")
            ]

        case .additionalSync:
            guard case .synced(_, _, _, _, let isSyncing) = currentState, isSyncing else {
                return [.log(event: "STALE_TIMER_IGNORED", details: "timer=additionalSync")]
            }
            let reason = DisconnectReason.additionalSyncTimeout
            currentState = .disconnected(reason)
            return [
                .cancelAllTimers,
                .closeTransport(reason: reason),
                .notifyStatusChange(.disconnected(reason: reason)),
                .log(event: "TIMEOUT_DISCONNECT", details: "timer=additionalSync")
            ]
        }
    }

    /// ユーザーまたは外部による明示的切断
    public func disconnect(reason: DisconnectReason, generation: UUID) -> [StateMachineAction] {
        guard generation == currentGeneration else {
            return [.log(event: "STALE_TASK_IGNORED", details: "event=DISCONNECT")]
        }

        currentState = .disconnected(reason)
        return [
            .cancelAllTimers,
            .closeTransport(reason: reason),
            .notifyStatusChange(.disconnected(reason: reason)),
            .log(event: "DISCONNECTED", details: "reason=\(reason.description)")
        ]
    }

    /// 未知のメッセージを受信した時の処理（安全に記録し継続）
    public func handleUnknownType(typeName: String, generation: UUID) -> [StateMachineAction] {
        guard generation == currentGeneration else {
            return [.log(event: "STALE_TASK_IGNORED", details: "event=UNKNOWN_TYPE")]
        }

        // 入力文字列（token等）の漏洩防止のため固定UNKNOWN_TYPEのみ記録
        return [.log(event: "UNKNOWN_TYPE_IGNORED", details: "type=UNKNOWN_TYPE")]
    }

    private func triggerViolation(reasonCode: String, generation: UUID) -> [StateMachineAction] {
        let reason = DisconnectReason.protocolViolation(reasonCode: reasonCode)
        currentState = .disconnected(reason)
        return [
            .cancelAllTimers,
            .closeTransport(reason: reason),
            .notifyStatusChange(.disconnected(reason: reason)),
            .log(event: "PROTOCOL_VIOLATION", details: "code=\(reasonCode)")
        ]
    }
}
