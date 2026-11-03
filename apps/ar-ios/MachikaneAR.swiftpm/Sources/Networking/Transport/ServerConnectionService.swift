import Foundation
import Combine

/// ネットワーク層とUIを繋ぐ接続サービス
@MainActor
public final class ServerConnectionService: NSObject, ObservableObject, URLSessionWebSocketDelegate, DebugNoticeSuspending {
    @Published public private(set) var status: ConnectionStatus = .disconnected(reason: .userInitiated)
    @Published public private(set) var initialSyncCount: Int = 0
    @Published public private(set) var additionalSyncCount: Int = 0
    @Published public private(set) var latestSyncData: ARStateSyncData? = nil
    @Published public private(set) var isSyncing: Bool = false

    // MARK: - Communication POC B APIs for C
    @Published public private(set) var progress = ARCommunicationState()
    @Published public var automaticReconnectEnabled: Bool = true {
        didSet { if !automaticReconnectEnabled { cancelReconnectTask() } }
    }
    @Published public private(set) var reconnectAttempt: Int = 0
    /// Server の時計に合わせた時刻。演出の時刻（effectAt・startedAt・endsAt）はこれで判断する
    public let serverClock = ServerClock()
    @Published public private(set) var timeSyncPending = false
    @Published public private(set) var serverClockRevision = 0

    private let stateMachine = ConnectionStateMachine()
    private let reconnectPolicy = ReconnectPolicy()
    private var webSocketTask: URLSessionWebSocketTask? = nil
    private var session: URLSession? = nil
    private var activeGeneration: UUID = UUID()

    private var timerWorkItems: [TimerType: DispatchWorkItem] = [:]
    private var timerTokens: [TimerType: UUID] = [:]

    private var reconnectWorkItem: DispatchWorkItem? = nil
    private var reconnectToken: UUID?
    private var retrySuppressed = false
    private var isBackground = false
    private var noticeDeadlines: [String: (token: UUID, work: DispatchWorkItem)] = [:]
    private var noticesInFlight: Set<String> = []
    @Published public private(set) var isDebugNoticeSuspended = false
    private var resumeNoticesAfterSync = false

    #if RECONNECT_FIXTURE
    // Fixture traffic still passes through the real connection and gameplay state machines.
    internal var fixtureSend: ((Data) -> Void)?
    internal func fixtureReceive(_ data: Data) {
        processIncomingData(data, generation: activeGeneration, receivedAt: ServerClock.continuousSeconds())
    }
    #if QR_VISIBILITY_FIXTURE
    internal func fixtureSetTimeSyncPending(_ pending: Bool) { timeSyncPending = pending }
    #endif
    #endif
    private var timeSyncTask: Task<Void, Never>? = nil
    private var timeSyncTimeoutTask: Task<Void, Never>? = nil
    /// 返事を待っている TIME_SYNC の送信時刻（ServerClock.continuousSeconds）
    private var timeSyncSentAt: [String: TimeInterval] = [:]

    private struct MemoryConnectionConfig {
        var urlString: String
        var clientId: String
        var clientVersion: String
        var deviceToken: String
        var endpoint: ValidConnectionEndpoint
    }
    private var lastConfig: MemoryConnectionConfig? = nil
    private var wasConnectedOrConnectingBeforeBackground: Bool = false

    public override init() {
        super.init()
    }

    /// 接続を開始
    public func connect(
        urlString: String,
        clientId: String,
        clientVersion: String,
        deviceToken: String,
        allowAnonymousDevice: Bool = false
    ) {
        cancelReconnectTask()
        retrySuppressed = false
        self.reconnectAttempt = 0

        // 既存タスクがあれば切断し、同期データとカウンターを初期化
        if webSocketTask != nil || session != nil || status.isConnectedOrConnecting {
            disconnect(reason: .userInitiated)
        }
        self.latestSyncData = nil
        self.initialSyncCount = 0
        self.additionalSyncCount = 0

        // トークン空チェック
        guard !deviceToken.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
                (allowAnonymousDevice && clientId.hasPrefix("anon_")) else {
            SafeLogger.shared.log(event: "VALIDATION_FAILED", details: "reason=EMPTY_TOKEN")
            self.status = .error(code: "EMPTY_TOKEN", retryable: false)
            return
        }

        // clientId チェック
        let trimmedClientId = clientId.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedClientId.isEmpty && ConnectionStateMachine.isValidClientId(trimmedClientId) else {
            SafeLogger.shared.log(event: "VALIDATION_FAILED", details: "reason=INVALID_CLIENT_ID")
            self.status = .error(code: "INVALID_CLIENT_ID", retryable: false)
            return
        }

        // clientVersion チェック
        let trimmedVersion = clientVersion.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedVersion.isEmpty && trimmedVersion.count <= 32 else {
            SafeLogger.shared.log(event: "VALIDATION_FAILED", details: "reason=INVALID_CLIENT_VERSION")
            self.status = .error(code: "INVALID_CLIENT_VERSION", retryable: false)
            return
        }

        // URL バリデーション (未割り当てARのための missing team 許容)
        let validationResult = URLValidator.validate(urlString: urlString, allowMissingTeam: true)
        switch validationResult {
        case .failure(let err):
            SafeLogger.shared.log(event: "URL_VALIDATION_ERROR", details: "reason=\(err.safeDescription)")
            self.status = .error(code: "INVALID_URL", retryable: false)
            return
        case .success(let endpoint):
            SafeLogger.shared.log(event: "ENDPOINT_VALIDATED", details: "session=\(endpoint.sessionId) team=\(endpoint.teamId ?? "null")")

            self.lastConfig = MemoryConnectionConfig(
                urlString: urlString,
                clientId: trimmedClientId,
                clientVersion: trimmedVersion,
                deviceToken: deviceToken,
                endpoint: endpoint
            )

            startSession(endpoint: endpoint, clientId: trimmedClientId, clientVersion: trimmedVersion, deviceToken: deviceToken)
        }
    }

    private func startSession(
        endpoint: ValidConnectionEndpoint,
        clientId: String,
        clientVersion: String,
        deviceToken: String
    ) {
        // ephemeral session 作成 (Cookie・認証ストレージ無効、Origin付与なし)
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieAcceptPolicy = .never
        config.httpShouldSetCookies = false
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.httpAdditionalHeaders = [:]

        let session = URLSession(configuration: config, delegate: self, delegateQueue: nil)
        self.session = session

        // 状態マシン開始
        let actions = stateMachine.startConnection(
            endpoint: endpoint,
            clientId: clientId,
            clientVersion: clientVersion,
            deviceToken: deviceToken
        )

        let gen = stateMachine.currentGeneration
        self.activeGeneration = gen

        // WebSocket タスク作成
        let task = session.webSocketTask(with: endpoint.url)
        task.maximumMessageSize = 65536
        self.webSocketTask = task

        #if RECONNECT_FIXTURE
        if fixtureSend == nil {
            listenForMessages(task: task, generation: gen)
            task.resume()
        }
        #else
        // 重要: HELLO送信前に receive loop を起動する
        listenForMessages(task: task, generation: gen)

        // タスク開始
        task.resume()
        #endif

        // アクション実行
        executeActions(actions, generation: gen)
    }

    /// 再同期要求
    public func requestSync() {
        guard status.canRequestSync && !isSyncing else {
            SafeLogger.shared.log(event: "SYNC_REQUEST_BLOCKED", details: "status=\(status.displayTitle) isSyncing=\(isSyncing)")
            return
        }
        isSyncing = true
        let actions = stateMachine.requestSync(generation: activeGeneration)
        executeActions(actions, generation: activeGeneration)
    }

    /// 切断処理
    public func disconnect(reason: DisconnectReason) {
        cancelAllTimers()
        cancelReconnectTask()
        stopTimeSync()
        isSyncing = false
        progress.setConnectionReady(false)

        if reason == .userInitiated {
            reconnectAttempt = 0
            lastConfig = nil
        }

        let actions = stateMachine.disconnect(reason: reason, generation: activeGeneration)
        executeActions(actions, generation: activeGeneration)

        webSocketTask?.cancel(with: .normalClosure, reason: nil)
        webSocketTask = nil
        session?.invalidateAndCancel()
        session = nil

    }

    /// Invalidate all old-game callbacks and notices before applying a new device assignment.
    /// This deliberately does not affect the independent device-control socket.
    public func prepareForDeviceAssignment() {
        disconnect(reason: .userInitiated)
        activeGeneration = UUID()
        latestSyncData = nil
        initialSyncCount = 0
        additionalSyncCount = 0
        progress = ARCommunicationState()
    }

    /// バックグラウンド移行時の切断
    public func handleBackgroundTransition() {
        // inactive → background must preserve the first transition's reconnect intent.
        guard !isBackground else { return }
        isBackground = true
        wasConnectedOrConnectingBeforeBackground = status.isConnectedOrConnecting || (reconnectWorkItem != nil)
        cancelReconnectTask()
        if status.isConnectedOrConnecting {
            SafeLogger.shared.log(event: "BACKGROUND_TRANSITION", details: "auto-disconnect")
            disconnect(reason: .backgroundTransition)
        }
    }

    /// フォアグラウンド復帰時の自動再開
    public func handleForegroundTransition() {
        isBackground = false
        SafeLogger.shared.log(event: "FOREGROUND_TRANSITION", details: "resume-check")
        if automaticReconnectEnabled && !retrySuppressed && wasConnectedOrConnectingBeforeBackground, let config = lastConfig {
            wasConnectedOrConnectingBeforeBackground = false
            reconnectAttempt = 0
            SafeLogger.shared.log(event: "FOREGROUND_RESUME", details: "reconnecting")
            startSession(
                endpoint: config.endpoint,
                clientId: config.clientId,
                clientVersion: config.clientVersion,
                deviceToken: config.deviceToken
            )
        } else {
            wasConnectedOrConnectingBeforeBackground = false
        }
    }

    /// Keep live socket/STATE_SYNC updates, but never send gameplay notices during local preview.
    public func setDebugNoticeSuspended(_ suspended: Bool) {
        if suspended {
            guard !isDebugNoticeSuspended || resumeNoticesAfterSync else { return }
            isDebugNoticeSuspended = true
            resumeNoticesAfterSync = false
            // Results already sent can still arrive; retain reducer state while stopping deadlines.
            for entry in noticeDeadlines.values { entry.work.cancel() }
            noticeDeadlines.removeAll()
            noticesInFlight.removeAll()
        } else {
            guard isDebugNoticeSuspended, !resumeNoticesAfterSync else { return }
            // Until a fresh snapshot arrives, both new notices and retries remain blocked.
            resumeNoticesAfterSync = true
            if status == .synced { requestSync() }
        }
    }

    /// デバッグアクションの実行 (UI用)
    public func performDebugAction(_ action: ARDebugAction) {
        guard !isDebugNoticeSuspended, status == .synced, progress.canPerform(action) else {
            SafeLogger.shared.log(event: "DEBUG_ACTION_BLOCKED", details: "action=\(action.rawValue)")
            return
        }
        let effects = progress.perform(action)
        executeEffects(effects)
    }

    /// Only call from the current, completed visual-removal generation.
    public func finishNoisePresentation() {
        guard !isDebugNoticeSuspended, status == .synced else { return }
        executeEffects(progress.finishNoisePresentation())
    }

    /// The participant SCAN gate and peel completion are checked by ProductionSession.
    public func commitValidatedScan(step: Int) {
        guard !isDebugNoticeSuspended, status == .synced else { return }
        executeEffects(progress.commitValidatedScan(step: step))
    }

    // MARK: - 自動再接続管理

    private func scheduleReconnectIfNeeded(reason: DisconnectReason) {
        guard automaticReconnectEnabled && !retrySuppressed && !isBackground else { return }
        guard ReconnectPolicy.isRetryable(reason: reason) else { return }
        guard lastConfig != nil else { return }

        cancelReconnectTask()
        reconnectAttempt += 1

        let delay = reconnectPolicy.delayWithJitter(forAttempt: reconnectAttempt - 1)
        SafeLogger.shared.log(event: "RECONNECT_SCHEDULED", details: "attempt=\(reconnectAttempt) delay=\(String(format: "%.2f", delay))s")

        let token = UUID()
        reconnectToken = token
        let workItem = DispatchWorkItem { [weak self] in
            Task { @MainActor [weak self] in
                guard let self = self, self.reconnectToken == token, !self.isBackground, !self.retrySuppressed else { return }
                self.reconnectToken = nil
                self.reconnectWorkItem = nil
                guard self.automaticReconnectEnabled else { return }
                guard let currentConfig = self.lastConfig else { return }
                SafeLogger.shared.log(event: "RECONNECT_ATTEMPT_START", details: "attempt=\(self.reconnectAttempt)")
                self.startSession(
                    endpoint: currentConfig.endpoint,
                    clientId: currentConfig.clientId,
                    clientVersion: currentConfig.clientVersion,
                    deviceToken: currentConfig.deviceToken
                )
            }
        }
        self.reconnectWorkItem = workItem
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: workItem)
    }

    private func cancelReconnectTask() {
        reconnectToken = nil
        reconnectWorkItem?.cancel()
        reconnectWorkItem = nil
    }

    // MARK: - メッセージ受信ループ

    private func listenForMessages(task: URLSessionWebSocketTask, generation: UUID) {
        task.receive { [weak self, weak task] result in
            // 時計差の測定に使う受信時刻。AR の描画で main が混んでいても遅れないよう、移る前に取る
            let receivedAt = ServerClock.continuousSeconds()
            Task { @MainActor [weak self] in
                guard let self = self, let currentTask = task, self.activeGeneration == generation else {
                    return
                }

                switch result {
                case .failure:
                    let closeCode = currentTask.closeCode
                    let codeInt: Int? = (closeCode == .invalid) ? nil : closeCode.rawValue
                    let actions = self.stateMachine.disconnect(
                        reason: .transportClosed(code: codeInt),
                        generation: generation
                    )
                    self.executeActions(actions, generation: generation)

                case .success(let message):
                    switch message {
                    case .string(let text):
                        if let data = text.data(using: .utf8) {
                            self.processIncomingData(data, generation: generation, receivedAt: receivedAt)
                        } else {
                            SafeLogger.shared.log(event: "INVALID_UTF8_MESSAGE")
                        }
                    case .data(let data):
                        self.processIncomingData(data, generation: generation, receivedAt: receivedAt)
                    @unknown default:
                        break
                    }

                    // 接続が継続していれば次のメッセージを待機
                    if self.status.isConnectedOrConnecting && self.activeGeneration == generation {
                        self.listenForMessages(task: currentTask, generation: generation)
                    }
                }
            }
        }
    }

    private func processIncomingData(_ data: Data, generation: UUID, receivedAt: TimeInterval) {
        // 1. EnvelopeHeader で type を判定
        guard let header = try? JSONDecoder().decode(EnvelopeHeader.self, from: data) else {
            SafeLogger.shared.log(event: "INVALID_JSON_RECEIVED")
            return
        }

        if ["CLIENT_HELLO_RESULT", "STATE_SYNC", "ERROR"].contains(header.type),
           !ConnectionWireValidation.validate(data, type: header.type) {
            disconnect(reason: .protocolViolation(reasonCode: "INVALID_CONNECTION_ENVELOPE"))
            return
        }
        switch header.type {
        case "CLIENT_HELLO_RESULT":
            do {
                let envelope = try JSONDecoder().decode(ClientHelloResultEnvelope.self, from: data)
                let actions = stateMachine.handleHelloResult(envelope: envelope, generation: generation)
                executeActions(actions, generation: generation)
            } catch {
                let actions = stateMachine.disconnect(reason: .protocolViolation(reasonCode: "RESULT_DECODE_ERROR"), generation: generation)
                executeActions(actions, generation: generation)
            }

        case "STATE_SYNC":
            if header.requestId != nil {
                let actions = stateMachine.disconnect(reason: .protocolViolation(reasonCode: "STATE_SYNC_CONTAINS_REQUEST_ID"), generation: generation)
                executeActions(actions, generation: generation)
                return
            }
            do {
                let envelope = try JSONDecoder().decode(StateSyncEnvelope.self, from: data)
                let actions = stateMachine.handleStateSync(envelope: envelope, generation: generation)
                executeActions(actions, generation: generation)

                if self.status == .synced, actions.contains(where: {
                    if case .updateSyncData = $0 { return true }; return false
                }) {
                    self.reconnectAttempt = 0
                    self.progress.setConnectionReady(true)
                    if let syncData = self.latestSyncData {
                        if self.resumeNoticesAfterSync {
                            self.resumeNoticesAfterSync = false
                            self.isDebugNoticeSuspended = false
                        }
                        let effects = self.progress.applySnapshot(syncData)
                        self.executeEffects(effects)

                        // 動的 assignment 更新があれば内部 endpoint を更新
                        if let conf = self.lastConfig {
                            let updated = conf.endpoint.updatingAssignment(sessionId: syncData.sessionId ?? conf.endpoint.sessionId, teamId: syncData.teamId)
                            self.lastConfig?.endpoint = updated
                        }
                    }
                }
            } catch {
                let actions = stateMachine.disconnect(reason: .protocolViolation(reasonCode: "STATE_SYNC_DECODE_ERROR"), generation: generation)
                executeActions(actions, generation: generation)
            }

        case "ERROR":
            do {
                let envelope = try JSONDecoder().decode(ErrorEnvelope.self, from: data)
                let rawCode = envelope.payload.code
                let safeCode = ProtocolConstants.allowedErrorCodes.contains(rawCode) ? rawCode : "UNKNOWN_ERROR"

                guard envelope.protocolVersion == "0.1", ProtocolDateFormatter.isValidISO8601(envelope.timestamp),
                      envelope.requestId == nil || UUID(uuidString: envelope.requestId!) != nil else {
                    disconnect(reason: .protocolViolation(reasonCode: "INVALID_ERROR_ENVELOPE"))
                    return
                }
                if let requestId = envelope.requestId, timeSyncSentAt.removeValue(forKey: requestId) != nil {
                    // TIME_SYNC を知らない古い Server。接続は保ち、測るのをやめてそれまでの測定か OS の時計を使う
                    SafeLogger.shared.log(event: "TIME_SYNC_UNSUPPORTED", details: "code=\(safeCode)")
                    stopTimeSync()
                    return
                }
                if self.status == .synced && !ReconnectPolicy.isPermanentErrorCode(safeCode) {
                    guard envelope.sessionId == progress.assignedSessionId, envelope.teamId == progress.assignedTeamId else {
                        SafeLogger.shared.log(event: "ERROR_SCOPE_IGNORED")
                        return
                    }
                    SafeLogger.shared.log(event: "GAMEPLAY_ERROR_RECEIVED", details: "code=\(safeCode)")
                    if envelope.payload.retryable, let id = envelope.requestId {
                        noticesInFlight.remove(id)
                    }
                    let effects = self.progress.handleError(requestId: envelope.requestId, code: safeCode, retryable: envelope.payload.retryable)
                    self.executeEffects(effects)
                } else {
                    retrySuppressed = !envelope.payload.retryable || ReconnectPolicy.isPermanentErrorCode(safeCode)
                    let actions = stateMachine.handleError(envelope: envelope, generation: generation)
                    executeActions(actions, generation: generation)
                }
            } catch {
                let actions = stateMachine.disconnect(reason: .protocolViolation(reasonCode: "ERROR_DECODE_ERROR"), generation: generation)
                executeActions(actions, generation: generation)
            }

        case "TIME_SYNC_RESULT":
            // 測定に使えないだけなので、形が違っても接続は切らない
            guard let result = TimeSyncResult.parse(data),
                  let sentAt = timeSyncSentAt.removeValue(forKey: result.requestId) else {
                SafeLogger.shared.log(event: "TIME_SYNC_RESULT_IGNORED")
                return
            }
            if serverClock.addSample(sentAt: sentAt, serverReceivedAt: result.serverReceivedAt,
                                     serverSentAt: result.serverSentAt, receivedAt: receivedAt),
               let estimate = serverClock.estimate {
                timeSyncPending = false
                serverClockRevision += 1
                SafeLogger.shared.log(event: "TIME_SYNC", details: String(format: "deviceAheadMs=%.0f errorMs=%.0f",
                                                                         estimate.deviceAhead * 1000, estimate.error * 1000))
            }

        default:
            // 7種類の gameplay メッセージの受信処理
            if ARGameplayEnvelope.supportedTypes.contains(header.type) {
                guard status == .synced else {
                    SafeLogger.shared.log(event: "GAMEPLAY_BEFORE_SYNC_IGNORED")
                    return
                }
                do {
                    let envelope = try ARGameplayEnvelope.decode(data)
                    let previousEpoch = self.progress.presentationGeneration
                    let effects = self.progress.receive(envelope)
                    if previousEpoch != self.progress.presentationGeneration,
                       case .teamReset(let team) = envelope.payload {
                        self.stateMachine.expectTeamResetSnapshot(sessionId: envelope.sessionId, teamId: team, generation: generation)
                    }
                    self.executeEffects(effects)
                } catch {
                    SafeLogger.shared.log(event: "GAMEPLAY_DECODE_ERROR", details: "type=\(header.type)")
                }
            } else {
                // 未知のメッセージを受信した場合は安全に記録して継続
                let actions = stateMachine.handleUnknownType(typeName: header.type, generation: generation)
                executeActions(actions, generation: generation)
            }
        }
    }

    // MARK: - エフェクト実行

    private func executeEffects(_ effects: [ARCommunicationEffect]) {
        for effect in effects {
            switch effect {
            case .sendNotice(let notice):
                do {
                    let data = try notice.encodedData()
                    sendNoticeData(data, type: notice.type, requestId: notice.requestId)
                } catch {
                    SafeLogger.shared.log(event: "NOTICE_ENCODE_FAILED", details: "type=\(notice.type)")
                }
            case .requestSync:
                requestSync()
            case .log(let event, let details):
                SafeLogger.shared.log(event: event, details: details)
            }
        }
        pruneNoticeDeadlines()
    }

    private func sendNoticeData(_ data: Data, type: String, requestId: String) {
        pruneNoticeDeadlines()
        guard !isDebugNoticeSuspended, status == .synced, let socket = webSocketTask,
              let text = String(data: data, encoding: .utf8) else { return }
        guard !noticesInFlight.contains(requestId) else { return }
        let generation = activeGeneration
        noticeDeadlines[requestId]?.work.cancel()
        noticesInFlight.insert(requestId)
        let token = UUID()
        let deadline = DispatchWorkItem { [weak self] in
            Task { @MainActor [weak self] in
                guard let self = self, self.activeGeneration == generation,
                      self.noticeDeadlines[requestId]?.token == token,
                      self.progress.pendingNotices.contains(where: { $0.requestId == requestId }) else { return }
                SafeLogger.shared.log(event: "NOTICE_RESULT_TIMEOUT", details: "reqId=\(requestId)")
                self.disconnect(reason: .transportClosed(code: nil))
            }
        }
        noticeDeadlines[requestId] = (token, deadline)
        DispatchQueue.main.asyncAfter(deadline: .now() + 10, execute: deadline)
        #if RECONNECT_FIXTURE
        if let fixtureSend {
            fixtureSend(data)
            return
        }
        #endif
        socket.send(.string(text)) { [weak self, weak socket] error in
            Task { @MainActor [weak self] in
                guard let self = self, self.activeGeneration == generation,
                      let socket = socket, socket === self.webSocketTask else { return }
                if error != nil {
                    SafeLogger.shared.log(event: "NOTICE_SEND_FAILED", details: "type=\(type) reqId=\(requestId)")
                    self.disconnect(reason: .transportClosed(code: nil))
                } else {
                    SafeLogger.shared.log(event: "NOTICE_SENT", details: "type=\(type) reqId=\(requestId)")
                }
            }
        }
    }

    private func pruneNoticeDeadlines() {
        let pending = Set(progress.pendingNotices.map { $0.requestId })
        for id in Array(noticeDeadlines.keys) where !pending.contains(id) {
            noticeDeadlines.removeValue(forKey: id)?.work.cancel()
            noticesInFlight.remove(id)
        }
    }

    // MARK: - アクション実行

    private func executeActions(_ actions: [StateMachineAction], generation: UUID) {
        guard activeGeneration == generation else { return }

        for action in actions {
            switch action {
            case .none:
                break

            case .sendHello(_, let envelopeData):
                #if RECONNECT_FIXTURE
                if let fixtureSend {
                    fixtureSend(envelopeData)
                    break
                }
                #endif
                if let jsonString = String(data: envelopeData, encoding: .utf8) {
                    webSocketTask?.send(.string(jsonString)) { [weak self] error in
                        if error != nil {
                            Task { @MainActor [weak self] in
                                guard let self = self, self.activeGeneration == generation else { return }
                                SafeLogger.shared.log(event: "SEND_FAILED")
                                let sendFailActions = self.stateMachine.disconnect(
                                    reason: .transportClosed(code: nil),
                                    generation: generation
                                )
                                self.executeActions(sendFailActions, generation: generation)
                            }
                        }
                    }
                }

            case .startTimer(let timerType, let timeoutSeconds):
                startTimer(timerType: timerType, seconds: timeoutSeconds, generation: generation)

            case .cancelTimer(let timerType):
                cancelTimer(timerType: timerType)

            case .cancelAllTimers:
                cancelAllTimers()

            case .updateSyncData(let data, let isInitial):
                self.latestSyncData = data
                if isInitial {
                    self.initialSyncCount = stateMachine.initialSyncCount
                } else {
                    self.additionalSyncCount = stateMachine.additionalSyncCount
                }
                self.isSyncing = false

            case .closeTransport(let reason):
                webSocketTask?.cancel(with: .normalClosure, reason: nil)
                webSocketTask = nil
                session?.invalidateAndCancel()
                session = nil
                self.activeGeneration = UUID()
                self.cancelAllTimers()
                self.stopTimeSync()
                self.isSyncing = false
                self.progress.setConnectionReady(false)
                self.status = .disconnected(reason: reason)
                if reason != .userInitiated && reason != .backgroundTransition {
                    self.scheduleReconnectIfNeeded(reason: reason)
                }

            case .notifyStatusChange(let newStatus):
                let wasSynced = self.status == .synced
                self.status = newStatus
                if newStatus == .synced && !wasSynced { startTimeSync(generation: generation) }

            case .log(let event, let details):
                SafeLogger.shared.log(event: event, details: details)
            }
        }
    }

    // MARK: - 時計差の測定（message-catalog 2.7）

    /// つながった直後に 100ms おきに8回、その後は 30 秒ごとに3回 TIME_SYNC を送る
    private func startTimeSync(generation: UUID) {
        stopTimeSync()
        #if RECONNECT_FIXTURE
        // The fixture has no socket peer; production TIME_SYNC is exercised separately.
        if fixtureSend != nil { return }
        #endif
        timeSyncPending = true
        timeSyncTimeoutTask = Task { @MainActor [weak self] in
            do { try await Task.sleep(nanoseconds: 2_000_000_000) } catch { return }
            guard let self = self, self.activeGeneration == generation else { return }
            self.timeSyncPending = false
        }
        timeSyncTask = Task { @MainActor [weak self] in
            var count = 8
            while true {
                for _ in 0..<count {
                    guard let self = self, !Task.isCancelled, self.activeGeneration == generation,
                          self.status == .synced else { return }
                    self.sendTimeSyncRequest()
                    do { try await Task.sleep(nanoseconds: 100_000_000) } catch { return }
                }
                count = 3
                do { try await Task.sleep(nanoseconds: 30_000_000_000) } catch { return }
            }
        }
    }

    private func stopTimeSync() {
        timeSyncPending = false
        timeSyncTimeoutTask?.cancel()
        timeSyncTimeoutTask = nil
        timeSyncTask?.cancel()
        timeSyncTask = nil
        timeSyncSentAt.removeAll()
        serverClock.reset()
        serverClockRevision += 1
    }

    private func sendTimeSyncRequest() {
        guard let socket = webSocketTask else { return }
        let envelope = TimeSyncRequestEnvelope()
        guard let data = try? JSONEncoder().encode(envelope), let text = String(data: data, encoding: .utf8) else { return }
        let now = ServerClock.continuousSeconds()
        // 返事の来ない request を溜めない。往復の上限を過ぎた返事は使わない
        timeSyncSentAt = timeSyncSentAt.filter { now - $0.value <= ServerClock.maxDelay }
        timeSyncSentAt[envelope.requestId] = now
        // 送れなければ受信 loop が切断を見つけて再接続する
        socket.send(.string(text)) { _ in }
    }

    // MARK: - タイマー管理

    private func startTimer(timerType: TimerType, seconds: Double, generation: UUID) {
        cancelTimer(timerType: timerType)
        let timerToken = UUID()
        timerTokens[timerType] = timerToken

        let workItem = DispatchWorkItem { [weak self] in
            Task { @MainActor [weak self] in
                guard let self = self, self.activeGeneration == generation,
                      self.timerTokens[timerType] == timerToken else { return }
                self.timerTokens.removeValue(forKey: timerType)
                self.timerWorkItems.removeValue(forKey: timerType)
                let actions = self.stateMachine.handleTimeout(timerType: timerType, generation: generation)
                self.executeActions(actions, generation: generation)
            }
        }

        timerWorkItems[timerType] = workItem
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: workItem)
    }

    private func cancelTimer(timerType: TimerType) {
        timerTokens.removeValue(forKey: timerType)
        if let work = timerWorkItems.removeValue(forKey: timerType) {
            work.cancel()
        }
    }

    private func cancelAllTimers() {
        for (_, work) in timerWorkItems {
            work.cancel()
        }
        for deadline in noticeDeadlines.values { deadline.work.cancel() }
        noticeDeadlines.removeAll()
        noticesInFlight.removeAll()
        timerWorkItems.removeAll()
        timerTokens.removeAll()
    }

    // MARK: - URLSessionWebSocketDelegate

    nonisolated public func urlSession(
        _ session: URLSession,
        webSocketTask: URLSessionWebSocketTask,
        didOpenWithProtocol protocol: String?
    ) {
        Task { @MainActor [weak self] in
            guard let self = self else { return }
            guard webSocketTask === self.webSocketTask && session === self.session else { return }
            SafeLogger.shared.log(event: "WS_CONNECTED")
        }
    }

    nonisolated public func urlSession(
        _ session: URLSession,
        webSocketTask: URLSessionWebSocketTask,
        didCloseWith closeCode: URLSessionWebSocketTask.CloseCode,
        reason: Data?
    ) {
        Task { @MainActor [weak self] in
            guard let self = self else { return }
            guard webSocketTask === self.webSocketTask && session === self.session else { return }
            let codeStr = (closeCode == .invalid) ? "unknown" : "\(closeCode.rawValue)"
            SafeLogger.shared.log(event: "WS_CLOSED", details: "code=\(codeStr)")
            if self.status.isConnectedOrConnecting {
                let codeInt: Int? = (closeCode == .invalid) ? nil : closeCode.rawValue
                self.disconnect(reason: .transportClosed(code: codeInt))
            }
        }
    }
}
