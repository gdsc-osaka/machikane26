import Foundation

/// The production socket can suppress gameplay notices during a local-only preview.
@MainActor public protocol DebugNoticeSuspending: AnyObject {
    var isDebugNoticeSuspended: Bool { get }
    func setDebugNoticeSuspended(_ suspended: Bool)
}

@MainActor public enum DebugNoticeSuspension {
    public static func set(_ suspended: Bool, on target: AnyObject) {
        (target as? DebugNoticeSuspending)?.setDebugNoticeSuspended(suspended)
    }
    public static func isSuspended(on target: AnyObject) -> Bool {
        (target as? DebugNoticeSuspending)?.isDebugNoticeSuspended ?? false
    }
}

/// AR 通信・ゲーム進行状態管理
public struct ParticipantJoinQR: Equatable, Sendable {
    public let issueRequestId: String
    public let joinUrl: String
    public let expiresAt: String
    public func isVisible(at now: Date) -> Bool {
        guard let expiry = ProtocolDateFormatter.date(from: expiresAt) else { return false }
        return now < expiry
    }
}

public struct ARCommunicationState: Sendable {
    public private(set) var participantJoinQR: ParticipantJoinQR?
    /// The QR a participant joined with. It is hidden as used up, not reported as unavailable.
    public private(set) var joinedQRIssueId: String?
    public private(set) var presentationGeneration: Int = 0
    private var resetKeys: Set<String> = []
    private var awaitingResetSnapshot = false
    // MARK: - Public private(set) properties

    public private(set) var assignedSessionId: String?
    public private(set) var assignedTeamId: String?
    public private(set) var phase: String?
    public private(set) var interferenceCleared: Bool
    public private(set) var finalPuzzleUnlocked: Bool
    public private(set) var coordinatesRevealed: Bool
    public private(set) var completedSteps: Int
    public private(set) var noiseVisible: Bool
    /// Shared start time of the noise from INTERFERENCE_STARTED. Nil when the noise is already showing.
    public private(set) var noiseEffectAt: String?
    public private(set) var lastStateVersion: Int?
    public private(set) var stopWaveStartedAt: String?
    public private(set) var stopWaveEndsAt: String?
    public private(set) var lastErrorCode: String?
    /// A terminal notice rejection requires a deliberate operator retry.
    public private(set) var rejectedNoticeType: String?
    public private(set) var pendingNotices: [AROutgoingNotice]

    // MARK: - Internal state

    private var isConnectionReady: Bool
    private var processedEvents: Set<String> = []
    private var finalCompletionRejected = false
    private var appliedOverrideRequestIds: Set<String>

    // MARK: - Initializer

    public init() {
        self.assignedSessionId = nil
        self.assignedTeamId = nil
        self.phase = nil
        self.interferenceCleared = false
        self.finalPuzzleUnlocked = false
        self.coordinatesRevealed = false
        self.completedSteps = 0
        self.noiseVisible = false
        self.noiseEffectAt = nil
        self.lastStateVersion = nil
        self.stopWaveStartedAt = nil
        self.stopWaveEndsAt = nil
        self.lastErrorCode = nil
        self.pendingNotices = []
        self.isConnectionReady = false
        self.appliedOverrideRequestIds = []
    }

    // MARK: - Connection & Snapshot

    public mutating func setConnectionReady(_ ready: Bool) {
        self.isConnectionReady = ready
    }

    public mutating func applySnapshot(_ snapshot: ARStateSyncData) -> [ARCommunicationEffect] {
        var effects: [ARCommunicationEffect] = []

        let newSession = snapshot.assigned ? snapshot.sessionId : nil
        let newTeam = snapshot.assigned ? snapshot.teamId : nil

        let assignmentChanged = (assignedSessionId != newSession || assignedTeamId != newTeam)
        let keepsPendingNoise = !assignmentChanged && !awaitingResetSnapshot &&
            lastStateVersion == snapshot.stateVersion && noiseVisible &&
            snapshot.assigned && snapshot.phase == "INTERFERENCE" && !(snapshot.interferenceCleared ?? false)

        if !assignmentChanged, !awaitingResetSnapshot, let version = lastStateVersion, snapshot.stateVersion < version {
            return [.log(event: "STALE_SNAPSHOT_IGNORED", details: "version=\(snapshot.stateVersion)")]
        }
        if assignmentChanged {
            presentationGeneration += 1
            participantJoinQR = nil; joinedQRIssueId = nil
            resetKeys.removeAll()
            processedEvents.removeAll()
            finalCompletionRejected = false
            rejectedNoticeType = nil
            // 割り当て変更または未割り当て化時はローカル途中進行・pending・重複IDをリセット
            completedSteps = 0
            pendingNotices.removeAll()
            appliedOverrideRequestIds.removeAll()
        }

        assignedSessionId = newSession
        assignedTeamId = newTeam
        phase = snapshot.phase
        interferenceCleared = snapshot.interferenceCleared ?? false
        finalPuzzleUnlocked = snapshot.finalPuzzleUnlocked ?? false
        coordinatesRevealed = snapshot.coordinatesRevealed ?? false
        stopWaveStartedAt = snapshot.stopWaveEffectStarted == true ? snapshot.stopWaveEffectStartedAt : nil
        stopWaveEndsAt = snapshot.stopWaveEffectStarted == true ? snapshot.stopWaveEffectEndsAt : nil
        lastStateVersion = snapshot.stateVersion
        awaitingResetSnapshot = false
        if rejectedNoticeType == nil { lastErrorCode = nil }

        // ノイズ表示フラグ: INTERFERENCE フェーズかつノイズ未解除
        noiseVisible = snapshot.assigned && (snapshot.phase == "INTERFERENCE") && !(snapshot.interferenceCleared ?? false)
        // Keep a known reservation for the same state; a snapshot carries no effectAt itself.
        if !keepsPendingNoise { noiseEffectAt = nil }

        if coordinatesRevealed {
            finalCompletionRejected = false
            if rejectedNoticeType == "FINAL_PUZZLE_COMPLETED" { rejectedNoticeType = nil; lastErrorCode = nil }
            completedSteps = 3
        }
        if finalPuzzleUnlocked && rejectedNoticeType == "INTERFERENCE_REMOVAL_PRESENTED" {
            rejectedNoticeType = nil; lastErrorCode = nil
        }

        // pendingNotices のリコンサイル
        var reconciledNotices: [AROutgoingNotice] = []
        for notice in pendingNotices {
            // 同一割当のみ
            guard notice.sessionId == assignedSessionId && notice.teamId == assignedTeamId else {
                continue
            }
            if notice.type == "INTERFERENCE_REMOVAL_PRESENTED" {
                if finalPuzzleUnlocked {
                    // すでに受理済みのため破棄
                    continue
                }
                if interferenceCleared {
                    // 前提条件が成立しているため保持・再試行
                    reconciledNotices.append(notice)
                    effects.append(.sendNotice(notice))
                    effects.append(.log(event: "NOTICE_RECONCILED_RETRY", details: "type=\(notice.type) reqId=\(notice.requestId)"))
                }
            } else if notice.type == "FINAL_PUZZLE_COMPLETED" {
                if coordinatesRevealed {
                    // すでに座標公開済みのため破棄
                    continue
                }
                if finalPuzzleUnlocked && completedSteps == 3 {
                    // 前提条件が成立しているため保持・再試行
                    reconciledNotices.append(notice)
                    effects.append(.sendNotice(notice))
                    effects.append(.log(event: "NOTICE_RECONCILED_RETRY", details: "type=\(notice.type) reqId=\(notice.requestId)"))
                }
            }
        }
        pendingNotices = reconciledNotices

        effects.append(.log(event: "SNAPSHOT_APPLIED", details: "assigned=\(snapshot.assigned) version=\(snapshot.stateVersion)"))
        return effects
    }

    // MARK: - Inbound Message Receive

    public mutating func receive(_ message: ARGameplayEnvelope) -> [ARCommunicationEffect] {
        guard isConnectionReady else {
            return [.log(event: "GAMEPLAY_BEFORE_SYNC_IGNORED", details: "")]
        }
        // スコープ検証
        guard message.sessionId == assignedSessionId else {
            return [.log(event: "MESSAGE_IGNORED", details: "reason=SESSION_MISMATCH")]
        }
        if let msgTeam = message.teamId, msgTeam != assignedTeamId {
            return [.log(event: "MESSAGE_IGNORED", details: "reason=TEAM_MISMATCH")]
        }

        // A reset targets one team although its envelope is session-scoped.
        // It invalidates the old watermark BEFORE asking for a replacement snapshot.
        if case .teamReset(let team) = message.payload {
            guard team == assignedTeamId else { return [] }
            let key = "\(message.stateVersion):\(message.timestamp)"
            guard !resetKeys.contains(key) else { return [] }
            resetKeys.insert(key)
            presentationGeneration += 1
            awaitingResetSnapshot = true
            completedSteps = 0; pendingNotices.removeAll(); appliedOverrideRequestIds.removeAll(); processedEvents.removeAll()
            finalCompletionRejected = false; rejectedNoticeType = nil; lastErrorCode = nil
            interferenceCleared = false; finalPuzzleUnlocked = false; coordinatesRevealed = false
            noiseVisible = false; noiseEffectAt = nil; stopWaveStartedAt = nil; stopWaveEndsAt = nil; participantJoinQR = nil; joinedQRIssueId = nil
            lastStateVersion = nil; isConnectionReady = false
            return [.requestSync, .log(event: "TEAM_RESET_APPLIED", details: "")]
        }

        // Correlate results before updating the freshness watermark.
        if message.requestId != nil {
            let noticeType = message.type == "FINAL_PUZZLE_COMPLETED_RESULT" ? "FINAL_PUZZLE_COMPLETED" : "INTERFERENCE_REMOVAL_PRESENTED"
            guard pendingNotices.contains(where: { $0.type == noticeType && $0.requestId == message.requestId }) else {
                return [.log(event: "RESULT_IGNORED", details: "reason=NO_PENDING_REQUEST")]
            }
        }
        if case .finalPuzzleStepSet(let id, _) = message.payload, appliedOverrideRequestIds.contains(id) {
            return [.log(event: "OVERRIDE_IGNORED_DUPLICATE", details: "overrideRequestId=\(id)")]
        }
        let isOverride: Bool
        if case .finalPuzzleStepSet = message.payload { isOverride = true } else { isOverride = false }
        let eventKey: String
        if case .participantJoinQR(let issue, _, _) = message.payload {
            // PR34 issues a new QR without incrementing the gameplay stateVersion.
            eventKey = "\(message.type):\(issue)"
        } else if case .participantJoined = message.payload {
            // A join after a reissued QR also keeps the stateVersion; it belongs to the QR shown now.
            eventKey = "\(message.type):\(participantJoinQR?.issueRequestId ?? "none")"
        } else { eventKey = "\(message.type):\(message.stateVersion)" }
        if message.requestId == nil && !isOverride && processedEvents.contains(eventKey) {
            return [.log(event: "DUPLICATE_EVENT_IGNORED", details: "type=\(message.type)")]
        }
        var effects: [ARCommunicationEffect] = []

        // stateVersion 検証
        if let currentVer = lastStateVersion {
            if message.stateVersion < currentVer {
                // 古いバージョンのメッセージは破棄（ロールバックしない）
                return [.log(event: "STALE_STATE_VERSION_IGNORED", details: "current=\(currentVer) msg=\(message.stateVersion) type=\(message.type)")]
            }
            if message.stateVersion > currentVer + 1 {
                // バージョンギャップ検知: 再同期を要求
                effects.append(.requestSync)
                effects.append(.log(event: "VERSION_GAP_DETECTED", details: "current=\(currentVer) msg=\(message.stateVersion)"))
            }
        }
        lastStateVersion = message.stateVersion
        if message.requestId == nil && !isOverride { processedEvents.insert(eventKey) }

        switch message.payload {
        case .teamReset: break // Handled before watermark validation.
        case .participantJoinQR(let id, let url, let expiry):
            participantJoinQR = ParticipantJoinQR(issueRequestId: id, joinUrl: url, expiresAt: expiry)
        case .participantJoined:
            if let qr = participantJoinQR {
                joinedQRIssueId = qr.issueRequestId
                participantJoinQR = nil
            }
        case .interferenceStarted(let newPhase, let effectAt):
            phase = newPhase
            noiseVisible = true
            noiseEffectAt = effectAt
            interferenceCleared = false
            if rejectedNoticeType == "INTERFERENCE_REMOVAL_PRESENTED" { rejectedNoticeType = nil; lastErrorCode = nil }
            effects.append(.log(event: "INTERFERENCE_STARTED", details: "phase=\(newPhase) effectAt=\(effectAt ?? "immediate")"))

        case .interferenceCleared(let cleared):
            interferenceCleared = cleared
            noiseVisible = false
            noiseEffectAt = nil
            effects.append(.log(event: "INTERFERENCE_CLEARED", details: "cleared=\(cleared)"))

        case .interferenceRemovalPresentedResult(_, let unlocked):
            if let index = pendingNotices.firstIndex(where: {
                $0.type == "INTERFERENCE_REMOVAL_PRESENTED" &&
                $0.requestId == message.requestId &&
                $0.sessionId == message.sessionId &&
                $0.teamId == message.teamId
            }) {
                pendingNotices.remove(at: index)
                finalPuzzleUnlocked = unlocked
                if rejectedNoticeType == "INTERFERENCE_REMOVAL_PRESENTED" { rejectedNoticeType = nil; lastErrorCode = nil }
                effects.append(.log(event: "RESULT_ACCEPTED", details: "type=INTERFERENCE_REMOVAL_PRESENTED_RESULT reqId=\(message.requestId ?? "")"))
            } else {
                effects.append(.log(event: "RESULT_IGNORED", details: "type=INTERFERENCE_REMOVAL_PRESENTED_RESULT reqId=\(message.requestId ?? "")"))
            }

        case .finalPuzzleCompletedResult(let accepted):
            if let index = pendingNotices.firstIndex(where: {
                $0.type == "FINAL_PUZZLE_COMPLETED" &&
                $0.requestId == message.requestId &&
                $0.sessionId == message.sessionId &&
                $0.teamId == message.teamId
            }) {
                pendingNotices.remove(at: index)
                coordinatesRevealed = accepted
                if rejectedNoticeType == "FINAL_PUZZLE_COMPLETED" { rejectedNoticeType = nil; lastErrorCode = nil }
                effects.append(.log(event: "RESULT_ACCEPTED", details: "type=FINAL_PUZZLE_COMPLETED_RESULT reqId=\(message.requestId ?? "")"))
            } else {
                effects.append(.log(event: "RESULT_IGNORED", details: "type=FINAL_PUZZLE_COMPLETED_RESULT reqId=\(message.requestId ?? "")"))
            }

        case .finalPuzzleStepSet(let overrideRequestId, let step):
            if appliedOverrideRequestIds.contains(overrideRequestId) {
                // 重複した強制指示は無視（その後のローカル進行を巻き戻さない）
                effects.append(.log(event: "OVERRIDE_IGNORED_DUPLICATE", details: "overrideRequestId=\(overrideRequestId)"))
                return effects
            }
            appliedOverrideRequestIds.insert(overrideRequestId)
            completedSteps = step
            if step == 3 {
                coordinatesRevealed = true
                pendingNotices.removeAll(where: { $0.type == "FINAL_PUZZLE_COMPLETED" })
                finalCompletionRejected = false
                if rejectedNoticeType == "FINAL_PUZZLE_COMPLETED" { rejectedNoticeType = nil; lastErrorCode = nil }
            }
            effects.append(.log(event: "STEP_OVERRIDDEN", details: "overrideRequestId=\(overrideRequestId) step=\(step)"))

        case .finalTransmissionStarted(let newPhase):
            phase = newPhase
            effects.append(.log(event: "FINAL_TRANSMISSION_STARTED", details: "phase=\(newPhase)"))

        case .stopWaveEffectStarted(_, let startAt, let endsAt):
            stopWaveStartedAt = startAt
            stopWaveEndsAt = endsAt
            effects.append(.log(event: "STOP_WAVE_EFFECT_STARTED", details: "startedAt=\(startAt) endsAt=\(endsAt)"))
        }

        return effects
    }

    /// Whether to draw the noise now. It waits for effectAt so it appears together with the LED warning
    /// and the warning sound; a late event or a snapshot shows it at once.
    public func isNoiseShown(at now: Date) -> Bool {
        guard noiseVisible else { return false }
        guard let effectAt = noiseEffectAt, let start = ProtocolDateFormatter.date(from: effectAt) else { return true }
        return now >= start
    }

    public mutating func finishNoisePresentation() -> [ARCommunicationEffect] {
        guard canPerform(.removalPresented), let session = assignedSessionId, let team = assignedTeamId else { return [] }
        let notice = AROutgoingNotice(type: "INTERFERENCE_REMOVAL_PRESENTED", requestId: UUID().uuidString, sessionId: session, teamId: team)
        pendingNotices.append(notice)
        return [.sendNotice(notice)]
    }

    public mutating func commitValidatedScan(step: Int) -> [ARCommunicationEffect] {
        guard canPerform(.advanceFinalPuzzleStep), step == completedSteps + 1,
              let session = assignedSessionId, let team = assignedTeamId else { return [] }
        completedSteps = step
        guard step == 3 else { return [] }
        let notice = AROutgoingNotice(type: "FINAL_PUZZLE_COMPLETED", requestId: UUID().uuidString, sessionId: session, teamId: team)
        pendingNotices.append(notice)
        return [.sendNotice(notice)]
    }

    // MARK: - Debug Actions

    public func canPerform(_ action: ARDebugAction) -> Bool {
        guard isConnectionReady else { return false }
        guard assignedSessionId != nil && assignedTeamId != nil else { return false }

        switch action {
        case .removalPresented:
            return interferenceCleared && !finalPuzzleUnlocked && rejectedNoticeType != "INTERFERENCE_REMOVAL_PRESENTED"
                && !pendingNotices.contains(where: { $0.type == "INTERFERENCE_REMOVAL_PRESENTED" })

        case .advanceFinalPuzzleStep:
            return finalPuzzleUnlocked && completedSteps < 3 && !coordinatesRevealed && !pendingNotices.contains(where: { $0.type == "FINAL_PUZZLE_COMPLETED" })

        case .retryPendingNotices:
            if rejectedNoticeType == "INTERFERENCE_REMOVAL_PRESENTED" && interferenceCleared && !finalPuzzleUnlocked { return true }
            if finalCompletionRejected && finalPuzzleUnlocked && completedSteps == 3 && !coordinatesRevealed { return true }
            guard !pendingNotices.isEmpty else { return false }
            for notice in pendingNotices {
                if notice.type == "INTERFERENCE_REMOVAL_PRESENTED" && interferenceCleared && !finalPuzzleUnlocked {
                    return true
                }
                if notice.type == "FINAL_PUZZLE_COMPLETED" && finalPuzzleUnlocked && completedSteps == 3 && !coordinatesRevealed {
                    return true
                }
            }
            return false
        }
    }

    public mutating func perform(_ action: ARDebugAction) -> [ARCommunicationEffect] {
        guard canPerform(action) else {
            return [.log(event: "ACTION_REJECTED", details: "action=\(action.rawValue)")]
        }
        guard let sessionId = assignedSessionId, let teamId = assignedTeamId else {
            return []
        }

        switch action {
        case .removalPresented:
            let notice = AROutgoingNotice(
                type: "INTERFERENCE_REMOVAL_PRESENTED",
                requestId: UUID().uuidString,
                sessionId: sessionId,
                teamId: teamId
            )
            pendingNotices.append(notice)
            return [
                .sendNotice(notice),
                .log(event: "NOTICE_SENT", details: "type=\(notice.type) reqId=\(notice.requestId)")
            ]

        case .advanceFinalPuzzleStep:
            completedSteps += 1
            if completedSteps == 3 {
                let notice = AROutgoingNotice(
                    type: "FINAL_PUZZLE_COMPLETED",
                    requestId: UUID().uuidString,
                    sessionId: sessionId,
                    teamId: teamId
                )
                pendingNotices.append(notice)
                return [
                    .sendNotice(notice),
                    .log(event: "FINAL_PUZZLE_STEP_ADVANCED", details: "completedSteps=3 reqId=\(notice.requestId)")
                ]
            } else {
                return [.log(event: "FINAL_PUZZLE_STEP_ADVANCED", details: "completedSteps=\(completedSteps)")]
            }

        case .retryPendingNotices:
            var effects: [ARCommunicationEffect] = []
            if rejectedNoticeType == "INTERFERENCE_REMOVAL_PRESENTED" && interferenceCleared && !finalPuzzleUnlocked {
                let notice = AROutgoingNotice(type: "INTERFERENCE_REMOVAL_PRESENTED", requestId: UUID().uuidString, sessionId: sessionId, teamId: teamId)
                pendingNotices.append(notice)
                rejectedNoticeType = nil; lastErrorCode = nil
                effects.append(.sendNotice(notice))
                return effects
            }
            // A terminal rejection ends the old request. A deliberate new attempt gets a new UUID.
            if finalCompletionRejected && finalPuzzleUnlocked && completedSteps == 3 && !coordinatesRevealed {
                let notice = AROutgoingNotice(type: "FINAL_PUZZLE_COMPLETED", requestId: UUID().uuidString, sessionId: sessionId, teamId: teamId)
                pendingNotices.append(notice)
                finalCompletionRejected = false
                rejectedNoticeType = nil; lastErrorCode = nil
                effects.append(.sendNotice(notice))
                return effects
            }
            for notice in pendingNotices {
                if notice.type == "INTERFERENCE_REMOVAL_PRESENTED" && interferenceCleared && !finalPuzzleUnlocked {
                    effects.append(.sendNotice(notice))
                    effects.append(.log(event: "NOTICE_RETRIED", details: "type=\(notice.type) reqId=\(notice.requestId)"))
                } else if notice.type == "FINAL_PUZZLE_COMPLETED" && finalPuzzleUnlocked && completedSteps == 3 && !coordinatesRevealed {
                    effects.append(.sendNotice(notice))
                    effects.append(.log(event: "NOTICE_RETRIED", details: "type=\(notice.type) reqId=\(notice.requestId)"))
                }
            }
            return effects
        }
    }

    // MARK: - Error Handling

    public mutating func handleError(requestId: String?, code: String, retryable: Bool) -> [ARCommunicationEffect] {
        let safeCode = ProtocolConstants.allowedErrorCodes.contains(code) ? code : "UNKNOWN_ERROR"
        lastErrorCode = safeCode

        if let reqId = requestId {
            if !retryable {
                // 再試行不可能なエラーは無限ループを防ぐため pendingNotices から削除
                if let rejected = pendingNotices.first(where: { $0.requestId == reqId }) {
                    rejectedNoticeType = rejected.type
                    if rejected.type == "FINAL_PUZZLE_COMPLETED" { finalCompletionRejected = true }
                }
                pendingNotices.removeAll(where: { $0.requestId == reqId })
            }
        }

        return [.log(event: "GAMEPLAY_ERROR", details: "code=\(safeCode) retryable=\(retryable)")]
    }

    // MARK: - Stop Wave Timeline

    public func stopWaveStatus(at date: Date = Date()) -> String {
        guard let startStr = stopWaveStartedAt,
              let endStr = stopWaveEndsAt,
              let startDate = ProtocolDateFormatter.date(from: startStr),
              let endDate = ProtocolDateFormatter.date(from: endStr) else {
            if phase == "FINAL_TRANSMISSION" {
                return "停止波演出待機中（開始予約待ち）"
            }
            return "未開始"
        }

        if date < startDate {
            let remain = max(0, Int(ceil(startDate.timeIntervalSince(date))))
            return "開始待機中 (あと\(remain)秒)"
        } else if date < endDate {
            let total = endDate.timeIntervalSince(startDate)
            let elapsed = date.timeIntervalSince(startDate)
            let p = total > 0 ? min(1.0, max(0.0, elapsed / total)) : 1.0
            let percentage = Int(p * 100.0)
            return "停止波演出中 (\(percentage)%)"
        } else {
            return "停止波演出完了"
        }
    }

    public func stopWaveProgress(at date: Date = Date()) -> Double {
        guard let startStr = stopWaveStartedAt,
              let endStr = stopWaveEndsAt,
              let startDate = ProtocolDateFormatter.date(from: startStr),
              let endDate = ProtocolDateFormatter.date(from: endStr) else {
            return 0.0
        }

        if date < startDate {
            return 0.0
        } else if date < endDate {
            let total = endDate.timeIntervalSince(startDate)
            let elapsed = date.timeIntervalSince(startDate)
            return total > 0 ? min(1.0, max(0.0, elapsed / total)) : 1.0
        } else {
            return 1.0
        }
    }
}
