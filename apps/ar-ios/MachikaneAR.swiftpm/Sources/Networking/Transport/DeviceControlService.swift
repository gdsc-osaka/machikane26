import Foundation
import Combine
import CoreFoundation
import Security

/// The fixed device identity belongs to the device, not a game session.
private enum DeviceCredentialStore {
    static func save(_ token: String, clientId: String) -> Bool {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "jp.machikane.ar.device-control", kSecAttrAccount as String: clientId]
        let data = Data(token.utf8)
        let status = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecSuccess { return true }
        guard status == errSecItemNotFound else { return false }
        var attributes = query
        attributes[kSecValueData as String] = data
        attributes[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(attributes as CFDictionary, nil) == errSecSuccess
    }
    static func load(clientId: String) -> String? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "jp.machikane.ar.device-control", kSecAttrAccount as String: clientId,
            kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var value: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &value) == errSecSuccess,
              let data = value as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
}

/// Independent management transport. A game socket is opened only for a server-provided assignment.
struct AnonymousTeamConflict: Equatable {
    let team: String
    let occupantId: String
    let assignmentVersion: Int
}

@MainActor
final class DeviceControlService: NSObject, ObservableObject {
    @Published private(set) var status = "管理接続: 未接続"
    @Published private(set) var lastTransportFailure: String?
    @Published private(set) var currentAssignment: DeviceAssignment?
    @Published private(set) var managementOnline = false
    @Published private(set) var isEnabled = false
    @Published private(set) var qrIssueId: String?
    @Published private(set) var qrUrl: String?
    @Published private(set) var qrTeam: String?
    @Published private(set) var usesAnonymousDevice = false
    @Published private(set) var selectedAnonymousTeam = "A"
    @Published private(set) var teamConflict: AnonymousTeamConflict?
    @Published private(set) var isClaimPending = false
    private let game: ServerConnectionService
    private var subscriptions = Set<AnyCancellable>()
    private var socket: URLSessionWebSocketTask?
    private var transport: URLSession?
    private var epoch = UUID()
    private var clientId = ""
    private var slot = ""
    private var credential = ""
    private var managementURL: URL?
    private var helloId: String?
    private var pendingClaim: (requestId: String, team: String)?
    private var requestedTeamOnHello: String?
    private var uncertainTeam: String?
    private var claimTimeout: DispatchWorkItem?
    private var authenticated = false
    private var foreground = true
    private var wantsConnection = false
    private var reconnectAttempt = 0
    private var reconnectWork: DispatchWorkItem?
    private var helloTimeout: DispatchWorkItem?
    private var expiryWork: DispatchWorkItem?
    private var pendingReports: [String: (data: Data, assignment: DeviceAssignment, status: String, issue: String?, errorCode: String?, retries: Int)] = [:]
    private var reportedConnected = false
    private var displayedIssue: String?
    /// The QR image may finish rendering before the queued CONNECTED callback runs.
    private var visibleRenderedIssue: String?
    private var visibleRenderFailureIssue: String?
    private var gameWasSynced = false
    private var applying = false
    private var qrExpiry: Date?
    private var rejectedIssueId: String?
    private var clockExpiredIssueId: String?
    private var resumePlaying = false
    private var missingQRFromRestart = false
    private var observedGameGeneration: Int?
    private let defaults: UserDefaults

    #if QR_VISIBILITY_FIXTURE
    // Only the transport boundary and callback ordering are controlled by the fixture.
    internal var fixtureControlSend: ((String) -> Void)?
    internal var fixtureHoldGameStatus = false
    internal func fixtureAssign(_ assignment: DeviceAssignment) {
        clientId = "fixture-ipad"; credential = "fixture-token"; slot = assignment.teamId
        managementURL = URL(string: "wss://127.0.0.1:1/ws/device-control")
        authenticated = true; managementOnline = true; wantsConnection = true; isEnabled = true
        apply(assignment)
    }
    internal func fixtureReleaseGameStatus() {
        fixtureHoldGameStatus = false
        gameStatusChanged(game.status)
    }
    internal func fixtureDeferGameStatus() {
        fixtureHoldGameStatus = true; reportedConnected = false; gameWasSynced = false
    }
    internal func fixturePendingStatuses(issue: String) -> [String] {
        pendingReports.values.filter { $0.issue == issue }.map { $0.status }
    }
    internal func fixtureReportFailure(issue: String?, error: String) {
        report("FAILED", issue: issue, error: error, retryable: true)
    }
    internal func fixtureHasPending(status: String, issue: String?, error: String?) -> Bool {
        pendingReports.values.contains { $0.status == status && $0.issue == issue && $0.errorCode == error }
    }
    #endif

    init(game: ServerConnectionService, defaults: UserDefaults = .standard) {
        self.game = game; self.defaults = defaults
        super.init()
        game.$status.receive(on: DispatchQueue.main).sink { [weak self] value in
            Task { @MainActor [weak self] in
                guard let self else { return }
                #if QR_VISIBILITY_FIXTURE
                if self.fixtureHoldGameStatus { return }
                #endif
                self.gameStatusChanged(value)
            }
        }.store(in: &subscriptions)
        game.$progress.receive(on: DispatchQueue.main).sink { [weak self] value in
            Task { @MainActor [weak self] in self?.gameProgressChanged(value) }
        }.store(in: &subscriptions)
        // Re-evaluate a QR after the initial clock wait and on later samples.
        game.$timeSyncPending.receive(on: DispatchQueue.main).sink { [weak self] _ in
            Task { @MainActor [weak self] in self?.gameClockChanged() }
        }.store(in: &subscriptions)
        game.$serverClockRevision.receive(on: DispatchQueue.main).sink { [weak self] _ in
            Task { @MainActor [weak self] in self?.gameClockChanged() }
        }.store(in: &subscriptions)
    }

    var savedClientId: String { defaults.string(forKey: "deviceControl.clientId") ?? "" }
    var savedSlot: String { defaults.string(forKey: "deviceControl.slot") ?? "A" }
    /// Production management endpoint, used until the operator saves a different URL.
    static let defaultURL = "wss://machi26.gdgoc-osaka.jp/ws/device-control"
    var savedURL: String { defaults.string(forKey: "deviceControl.url") ?? Self.defaultURL }
    var hasCredential: Bool { DeviceCredentialStore.load(clientId: savedClientId) != nil }
    var anonymousSavedURL: String { defaults.string(forKey: "deviceControl.anonymousURL") ?? savedURL }
    var anonymousSavedSlot: String { defaults.string(forKey: "deviceControl.anonymousSlot") ?? "A" }

    /// Anonymous device IDs are stable for this installation, and are not authentication secrets.
    private func anonymousClientId() -> String {
        if let id = defaults.string(forKey: "deviceControl.anonymousClientId"),
           id.hasPrefix("anon_"), ConnectionStateMachine.isValidClientId(id) { return id }
        let id = "anon_" + UUID().uuidString.lowercased()
        defaults.set(id, forKey: "deviceControl.anonymousClientId")
        return id
    }

    func configureAnonymous(urlString: String, slot: String, restoring: Bool = false) {
        guard ["A", "B", "C", "D"].contains(slot),
              let url = DeviceControlPolicy.anonymousManagementURL(urlString) else {
            status = "Serverのリンクを確認してください（https:// または wss://）"; return
        }
        if usesAnonymousDevice && wantsConnection && managementURL == url {
            requestTeam(slot)
            return
        }
        let id = anonymousClientId()
        stop(clearGame: true)
        usesAnonymousDevice = true
        self.clientId = id; self.slot = slot; selectedAnonymousTeam = slot; credential = ""; managementURL = url
        requestedTeamOnHello = restoring ? nil : slot
        defaults.set("anonymous", forKey: "deviceControl.mode")
        defaults.set(url.absoluteString, forKey: "deviceControl.anonymousURL")
        if !defaults.bool(forKey: "deviceControl.anonymousEverClaimed") {
            defaults.set(slot, forKey: "deviceControl.anonymousSlot")
        }
        // Persist a selected team only once the server accepts it.
        wantsConnection = true; isEnabled = true
        start()
    }

    func requestTeam(_ team: String) {
        guard usesAnonymousDevice, authenticated, ["A", "B", "C", "D"].contains(team), !isClaimPending else {
            status = "管理接続が完了してからチームを選んでください"; return
        }
        teamConflict = nil
        sendClaim(team: team, takeover: false, occupant: nil, version: nil)
    }

    func confirmTeamTakeover() {
        guard let conflict = teamConflict, usesAnonymousDevice, authenticated, !isClaimPending else { return }
        teamConflict = nil
        sendClaim(team: conflict.team, takeover: true, occupant: conflict.occupantId, version: conflict.assignmentVersion)
    }

    func cancelTeamTakeover() { teamConflict = nil; status = "チーム変更をキャンセルしました" }

    private func sendClaim(team: String, takeover: Bool, occupant: String?, version: Int?) {
        let request = UUID().uuidString
        guard let data = try? DeviceControlPolicy.claimData(team: team, takeover: takeover, occupant: occupant,
                    version: version, requestId: request, timestamp: ProtocolDateFormatter.string(from: Date())),
              let text = String(data: data, encoding: .utf8) else { status = "チーム選択を送信できません"; return }
        pendingClaim = (request, team); isClaimPending = true
        status = "チーム\(team)の割当を確認中"
        let generation = epoch
        send(text, generation: generation)
        let timeout = DispatchWorkItem { [weak self] in
            Task { @MainActor [weak self] in
                guard let self, DeviceControlPolicy.shouldReconcileClaim(timeoutRequestId: request,
                    pendingRequestId: self.pendingClaim?.requestId, timeoutEpoch: generation, currentEpoch: self.epoch) else { return }
                // The request may already have committed. Reopen management and read the
                // authoritative assignment; never repeat a takeover automatically.
                self.uncertainTeam = team
                self.requestedTeamOnHello = nil
                self.failTransport()
                self.status = "応答がないため、現在のチーム割当を再同期しています"
            }
        }
        claimTimeout?.cancel(); claimTimeout = timeout
        DispatchQueue.main.asyncAfter(deadline: .now() + 10, execute: timeout)
    }

    func configure(urlString: String, clientId: String, slot: String, token: String) {
        let id = clientId.trimmingCharacters(in: .whitespacesAndNewlines)
        guard ConnectionStateMachine.isValidClientId(id), ["A", "B", "C", "D"].contains(slot),
              let c = URLComponents(string: urlString.trimmingCharacters(in: .whitespacesAndNewlines)),
              c.scheme?.lowercased() == "wss", let host = c.host, !host.isEmpty,
              c.path == "/ws/device-control", c.user == nil, c.password == nil,
              c.query == nil, c.fragment == nil, let url = c.url else {
            status = "管理設定が不正です（wss://…/ws/device-control、端末ID、所属A〜D）"; return
        }
        let trimmedToken = token.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedToken.isEmpty, !DeviceCredentialStore.save(trimmedToken, clientId: id) {
            status = "端末認証情報をKeychainに保存できません"; return
        }
        guard let stored = DeviceCredentialStore.load(clientId: id), !stored.isEmpty else {
            status = "登録済み端末credentialを入力してください"; return
        }
        stop(clearGame: true)
        usesAnonymousDevice = false
        self.clientId = id; self.slot = slot; credential = stored; managementURL = url
        defaults.set("credential", forKey: "deviceControl.mode")
        defaults.set(id, forKey: "deviceControl.clientId")
        defaults.set(slot, forKey: "deviceControl.slot")
        defaults.set(url.absoluteString, forKey: "deviceControl.url")
        wantsConnection = true; isEnabled = true
        start()
    }
    func restore() {
        guard !wantsConnection else { return }
        if defaults.string(forKey: "deviceControl.mode") == "anonymous" {
            guard !anonymousSavedURL.isEmpty else { return }
            configureAnonymous(urlString: anonymousSavedURL, slot: anonymousSavedSlot, restoring: true)
            return
        }
        guard !savedURL.isEmpty, !savedClientId.isEmpty, hasCredential else { return }
        configure(urlString: savedURL, clientId: savedClientId, slot: savedSlot, token: "")
    }
    func setForeground(_ active: Bool) {
        foreground = active
        if !active {
            reconnectWork?.cancel(); reconnectWork = nil
            closeTransport()
            managementOnline = false
            status = "管理接続: バックグラウンド"
        } else if wantsConnection { start() }
    }
    func stop(clearGame: Bool = false) {
        wantsConnection = false; isEnabled = false; reconnectWork?.cancel(); reconnectWork = nil
        closeTransport(); currentAssignment = nil; pendingReports.removeAll()
        teamConflict = nil; pendingClaim = nil; requestedTeamOnHello = nil; uncertainTeam = nil; isClaimPending = false
        clearQR(); rejectedIssueId = nil; clockExpiredIssueId = nil; reportedConnected = false; gameWasSynced = false; observedGameGeneration = nil
        if clearGame { game.prepareForDeviceAssignment() }
        lastTransportFailure = nil
        status = "管理接続: 未接続"
    }
    private func closeTransport() {
        epoch = UUID(); helloTimeout?.cancel(); helloTimeout = nil
        claimTimeout?.cancel(); claimTimeout = nil
        socket?.cancel(with: .normalClosure, reason: nil); socket = nil
        transport?.invalidateAndCancel(); transport = nil
        authenticated = false; managementOnline = false; helloId = nil
        pendingClaim = nil; isClaimPending = false
        if wantsConnection { game.automaticReconnectEnabled = false; clearQR() }
    }
    private func start() {
        guard foreground, wantsConnection, let url = managementURL else { return }
        closeTransport()
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieAcceptPolicy = .never; config.httpShouldSetCookies = false
        config.httpCookieStorage = nil; config.urlCredentialStorage = nil
        let session = URLSession(configuration: config)
        transport = session
        let task = session.webSocketTask(with: url); task.maximumMessageSize = 65536
        socket = task
        let generation = epoch
        let hello = ClientHelloEnvelope(payload: ClientHelloPayload(clientId: clientId, clientVersion: "production-20261027", deviceToken: credential))
        helloId = hello.requestId
        status = "管理接続: 認証中"
        receive(task, generation: generation)
        task.resume()
        if let data = try? JSONEncoder().encode(hello), let text = String(data: data, encoding: .utf8) {
            send(text, generation: generation)
        } else { failTransport() }
        let timeout = DispatchWorkItem { [weak self] in
            Task { @MainActor [weak self] in
                guard let self, self.epoch == generation, !self.authenticated else { return }
                self.failTransport()
            }
        }
        helloTimeout = timeout
        DispatchQueue.main.asyncAfter(deadline: .now() + 10, execute: timeout)
    }
    private func receive(_ task: URLSessionWebSocketTask, generation: UUID) {
        task.receive { [weak self, weak task] result in
            Task { @MainActor [weak self] in
                guard let self, let task, self.epoch == generation, task === self.socket else { return }
                switch result {
                case .failure(let error):
                    self.lastTransportFailure = DeviceControlPolicy.transportErrorDiagnostic(error)
                    let code = task.closeCode.rawValue
                    if self.usesAnonymousDevice && code == 4000 {
                        self.wantsConnection = false; self.isEnabled = false
                        self.currentAssignment = nil; self.pendingReports.removeAll(); self.clearQR()
                        self.game.prepareForDeviceAssignment()
                        self.failTransport(permanent: true)
                        self.status = "別のiPadへチームが切り替わりました。再接続時はチームを確認してください"
                        return
                    }
                    self.failTransport(permanent: code == 1008 || code == 1009 || code == 4000)
                    return
                case .success(let message):
                    let data: Data?
                    switch message {
                    case .string(let text): data = text.data(using: .utf8)
                    case .data(let bytes): data = bytes
                    @unknown default: data = nil
                    }
                    if let data { self.handle(data) }
                    if self.epoch == generation { self.receive(task, generation: generation) }
                }
            }
        }
    }
    private func send(_ text: String, generation: UUID) {
        #if QR_VISIBILITY_FIXTURE
        if let fixtureControlSend { fixtureControlSend(text); return }
        #endif
        socket?.send(.string(text)) { [weak self] error in
            guard let error else { return }
            Task { @MainActor [weak self] in
                guard let self, self.epoch == generation else { return }
                self.lastTransportFailure = DeviceControlPolicy.transportErrorDiagnostic(error)
                self.failTransport()
            }
        }
    }
    private func failTransport(permanent: Bool = false) {
        if permanent && usesAnonymousDevice {
            wantsConnection = false; isEnabled = false; currentAssignment = nil
            pendingReports.removeAll(); clearQR(); game.prepareForDeviceAssignment()
        }
        closeTransport()
        status = permanent ? "管理接続: 停止。端末設定や重複接続を確認してください" : "管理接続: 切断・再接続待ち"
        guard !permanent, wantsConnection, foreground else { return }
        reconnectAttempt += 1
        let delay = min(30.0, pow(2.0, Double(min(reconnectAttempt, 5))))
        let work = DispatchWorkItem { [weak self] in Task { @MainActor [weak self] in self?.start() } }
        reconnectWork?.cancel(); reconnectWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
    }
    private func handle(_ data: Data) {
        guard let object = try? JSONSerialization.jsonObject(with: data), let d = object as? [String: Any],
              d["protocolVersion"] as? String == "0.1", let type = d["type"] as? String,
              d["sessionId"] is NSNull, d["teamId"] is NSNull,
              let stamp = d["timestamp"] as? String, ProtocolDateFormatter.isValidISO8601(stamp),
              let p = d["payload"] as? [String: Any] else { return }
        if type == "CLIENT_HELLO_RESULT" {
            guard Set(d.keys) == Set(["protocolVersion", "type", "requestId", "sessionId", "teamId", "timestamp", "payload"]),
                  d["requestId"] as? String == helloId, p["accepted"] as? Bool == true,
                  p["role"] as? String == "AR", p["clientId"] as? String == clientId else { failTransport(permanent: true); return }
            authenticated = true; managementOnline = true; reconnectAttempt = 0; helloTimeout?.cancel()
            lastTransportFailure = nil
            status = "管理接続: 割当待ち"
            if usesAnonymousDevice {
                let requested = requestedTeamOnHello
                requestedTeamOnHello = nil
                let assigned = (p["assignedTeamId"] as? String).flatMap {
                    ["A", "B", "C", "D"].contains($0) ? $0 : nil
                }
                if let assigned {
                    slot = assigned; selectedAnonymousTeam = assigned
                    defaults.set(assigned, forKey: "deviceControl.anonymousSlot")
                    defaults.set(true, forKey: "deviceControl.anonymousEverClaimed")
                }
                if let requested {
                    requestTeam(requested)
                } else if let assigned {
                    requestTeam(assigned)
                } else if defaults.bool(forKey: "deviceControl.anonymousEverClaimed") {
                    // A different iPad may have taken over while this device was offline.
                    // Never reclaim the old team without an operator choosing it again.
                    currentAssignment = nil; pendingReports.removeAll(); clearQR()
                    game.prepareForDeviceAssignment()
                    uncertainTeam = nil
                    status = "以前のチームは解除されています。接続設定でチームを選んでください"
                } else {
                    requestTeam(slot)
                }
            }
            // Wait for the authoritative assignment after every management reconnect.
            return
        }
        guard authenticated else { return }
        if type == "AR_TEAM_CLAIM_RESULT", usesAnonymousDevice {
            guard let request = d["requestId"] as? String, let pending = pendingClaim,
                  request == pending.requestId, let team = p["teamId"] as? String, team == pending.team,
                  let result = p["status"] as? String else { return }
            claimTimeout?.cancel(); claimTimeout = nil
            pendingClaim = nil
            if result == "CLAIMED" {
                if currentAssignment?.teamId != team {
                    currentAssignment = nil; pendingReports.removeAll(); clearQR()
                    reportedConnected = false; gameWasSynced = false; observedGameGeneration = nil
                    game.prepareForDeviceAssignment()
                }
                slot = team; selectedAnonymousTeam = team; defaults.set(team, forKey: "deviceControl.anonymousSlot")
                defaults.set(true, forKey: "deviceControl.anonymousEverClaimed")
                if let uncertain = uncertainTeam, uncertain != team {
                    status = "再同期しました。現在はチーム\(team)です。必要ならチーム\(uncertain)を再選択してください"
                } else {
                    status = p["sessionId"] is NSNull ? "チーム\(team)を確保。セッション待ち" : "チーム\(team)を確保。同期待ち"
                }
                uncertainTeam = nil
            } else if result == "TEAM_IN_USE", let occupant = p["occupantId"] as? String,
                      ConnectionStateMachine.isValidClientId(occupant), let n = p["assignmentVersion"] as? NSNumber,
                      CFGetTypeID(n) != CFBooleanGetTypeID(), n.doubleValue.rounded() == n.doubleValue,
                      n.doubleValue >= 0, n.doubleValue <= 9_007_199_254_740_991 {
                teamConflict = AnonymousTeamConflict(team: team, occupantId: occupant, assignmentVersion: n.intValue)
                uncertainTeam = nil
                status = "チーム\(team)は別のiPadが使用中です"
            } else {
                uncertainTeam = nil
                status = "割当が変更されました。チームをもう一度選択してください"
            }
            isClaimPending = false
            return
        }
        if type == "AR_SESSION_ASSIGNMENT_SET" {
            guard Set(d.keys) == Set(["protocolVersion", "type", "sessionId", "teamId", "timestamp", "payload"]),
                  Set(p.keys) == Set(["switchId", "assignmentVersion", "sessionId", "teamId"]),
                  let switchId = p["switchId"] as? String, ConnectionStateMachine.isValidClientId(switchId),
                  let n = p["assignmentVersion"] as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(),
                  n.doubleValue.rounded() == n.doubleValue, n.doubleValue >= 1, n.doubleValue <= 9_007_199_254_740_991,
                  let sessionId = p["sessionId"] as? String, ConnectionStateMachine.isValidClientId(sessionId),
                  let team = p["teamId"] as? String, ["A", "B", "C", "D"].contains(team) else { return }
            // An outdated assignment can be in flight while a new team is being claimed.
            if usesAnonymousDevice && team != slot { return }
            apply(DeviceAssignment(switchId: switchId, version: n.intValue, sessionId: sessionId, teamId: team)); return
        }
        if type == "AR_SESSION_SWITCH_STATUS_RESULT", let req = d["requestId"] as? String,
           let pending = pendingReports[req], p["ok"] as? Bool == true,
           p["switchId"] as? String == pending.assignment.switchId,
           p["assignmentVersion"] as? Int == pending.assignment.version {
            pendingReports.removeValue(forKey: req); return
        }
        if type == "ERROR" {
            if let request = d["requestId"] as? String, request == pendingClaim?.requestId {
                claimTimeout?.cancel(); claimTimeout = nil
                pendingClaim = nil; uncertainTeam = nil; isClaimPending = false
                status = "チーム選択が拒否されました (\(p["code"] as? String ?? "UNKNOWN"))"
                return
            }
            if let request = d["requestId"] as? String, let pending = pendingReports[request] {
                if p["retryable"] as? Bool == true, pending.assignment == currentAssignment, pending.retries < 3 {
                    pendingReports[request] = (pending.data, pending.assignment, pending.status, pending.issue, pending.errorCode, pending.retries + 1)
                    let generation = epoch
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
                        Task { @MainActor [weak self] in
                            guard let self, self.epoch == generation, self.authenticated,
                                  let same = self.pendingReports[request], same.assignment == self.currentAssignment,
                                  let text = String(data: same.data, encoding: .utf8) else { return }
                            self.send(text, generation: generation)
                        }
                    }
                } else {
                    pendingReports.removeValue(forKey: request)
                    if pending.status == "READY", p["retryable"] as? Bool != true {
                        // Server rejected this READY; do not present the stale QR as current.
                        rejectedIssueId = qrIssueId
                        clearQR()
                    }
                }
            }
            let code = p["code"] as? String ?? "UNKNOWN"
            if code == "UNAUTHENTICATED" { failTransport(permanent: true) }
            else { status = "管理接続: 報告が拒否されました (\(code))" }
        }
    }
    private func apply(_ assignment: DeviceAssignment) {
        switch DeviceControlPolicy.assignment(current: currentAssignment, incoming: assignment, slot: slot) {
        case .stale: return
        case .conflict: status = "同一世代の割当が矛盾しています"; return
        case .duplicate:
                guard assignment.teamId == slot else {
                    report("FAILED", issue: nil, error: "ASSIGNMENT_MISMATCH", retryable: false); return
                }
                game.automaticReconnectEnabled = true
                status = "管理接続: 同じ割当を確認"
                let pendingConnected = resendPendingReports(for: assignment)
                if game.status == .synced {
                    reportedConnected = pendingConnected; gameStatusChanged(game.status)
                    gameProgressChanged(game.progress)
                }
                else if !game.status.isConnectedOrConnecting { connectGame(assignment, reset: false) }
                return
        case .wrongSlot:
            currentAssignment = assignment; clearQR(); game.prepareForDeviceAssignment()
            report("FAILED", issue: nil, error: "ASSIGNMENT_MISMATCH", retryable: false)
            status = "端末のチームと割当が一致しません"; return
        case .apply: break
        }
        applying = true
        currentAssignment = assignment; pendingReports.removeAll(); clearQR(); rejectedIssueId = nil; clockExpiredIssueId = nil
        reportedConnected = false; gameWasSynced = false; observedGameGeneration = nil
        let samePersistedAssignment = defaults.string(forKey: "deviceControl.lastSwitch") == assignment.switchId
            && defaults.integer(forKey: "deviceControl.lastVersion") == assignment.version
        resumePlaying = samePersistedAssignment && defaults.bool(forKey: "deviceControl.enteredExperience")
        missingQRFromRestart = samePersistedAssignment && !resumePlaying && defaults.bool(forKey: "deviceControl.qrShown")
        game.prepareForDeviceAssignment()
        applying = false
        game.automaticReconnectEnabled = true
        connectGame(assignment, reset: false)
    }
    private func connectGame(_ assignment: DeviceAssignment, reset: Bool) {
        guard var c = managementURL.flatMap({ URLComponents(url: $0, resolvingAgainstBaseURL: false) }) else { return }
        c.path = "/ws"
        c.queryItems = [URLQueryItem(name: "sessionId", value: assignment.sessionId), URLQueryItem(name: "teamId", value: assignment.teamId)]
        guard let url = c.url else { return }
        status = "ゲーム接続: 認証・同期中"
        game.connect(urlString: url.absoluteString, clientId: clientId, clientVersion: "production-20261027", deviceToken: credential,
                     allowAnonymousDevice: usesAnonymousDevice)
    }
    private func gameStatusChanged(_ value: ConnectionStatus) {
        guard !applying, value == game.status, let assignment = currentAssignment else { return }
        if value != .synced, gameWasSynced {
            // The Server forgets CONNECTED/READY when its game socket closes. A later sync
            // is a new report, even if the previous RESULT was lost on management transport.
            reportedConnected = false; gameWasSynced = false; clearQR()
            pendingReports = pendingReports.filter { $0.value.status != "CONNECTED" && $0.value.status != "READY" }
        }
        guard authenticated else { return }
        if value == .synced {
            guard let sync = game.latestSyncData, sync.assigned, sync.sessionId == assignment.sessionId,
                  sync.teamId == assignment.teamId else { return }
            if !gameWasSynced || !reportedConnected {
                gameWasSynced = true; reportedConnected = true
                report("CONNECTED", issue: nil)
                status = "ゲーム同期完了・参加QR待ち"
                if missingQRFromRestart {
                    missingQRFromRestart = false
                    report("FAILED", issue: nil, error: "QR_UNAVAILABLE", retryable: true)
                    status = "QRを再発行してください"
                }
                if let issue = visibleRenderFailureIssue, qrIssueId == issue {
                    qrRendered(issue: issue, succeeded: false)
                } else if let issue = visibleRenderedIssue, qrIssueId == issue {
                    if displayedIssue == issue { report("READY", issue: issue) }
                    else { qrRendered(issue: issue, succeeded: true) }
                }
            }
        } else {
            switch value {
            case .disconnected(let reason):
                if reason == .backgroundTransition || reason == .userInitiated { return }
                if reason == .transportClosed(code: 4001) { status = "新しいセッション割当を待っています"; return }
                if reason == .transportClosed(code: 4000) {
                    report("FAILED", issue: nil, error: "GAME_CONNECTION_FAILED", retryable: false)
                    status = "別の接続に置き換わりました"; return
                }
                report("FAILED", issue: nil, error: reason == .initialSyncTimeout ? "STATE_SYNC_TIMEOUT" : "GAME_CONNECTION_FAILED", retryable: true)
            case .error(let code, let retryable):
                report("FAILED", issue: nil, error: code == "UNAUTHENTICATED" ? "GAME_AUTHENTICATION_FAILED" : "GAME_CONNECTION_FAILED", retryable: retryable)
            default: break
            }
        }
    }
    private func gameProgressChanged(_ state: ARCommunicationState) {
        guard authenticated, game.status == .synced, let assignment = currentAssignment, state.assignedSessionId == assignment.sessionId,
              state.assignedTeamId == assignment.teamId else { return }
        // Published callbacks may execute after a newer issue or reset. Never apply an older snapshot.
        guard state.presentationGeneration == game.progress.presentationGeneration,
              state.phase == game.progress.phase, state.lastStateVersion == game.progress.lastStateVersion,
              state.participantJoinQR == game.progress.participantJoinQR,
              state.joinedQRIssueId == game.progress.joinedQRIssueId else { return }
        let changedGeneration = observedGameGeneration != nil && observedGameGeneration != state.presentationGeneration
        if !changedGeneration, let joined = state.joinedQRIssueId, joined == qrIssueId {
            // The team's participant opened the page with this QR. It is used up, not unavailable:
            // hide it without FAILED, and do not ask for a reissue after a restart.
            clearQR()
            defaults.set(false, forKey: "deviceControl.qrShown")
            status = "参加者の接続を確認しました"
        }
        let oldIssue = qrIssueId
        let invalidate = DeviceControlPolicy.shouldInvalidateQR(visibleIssue: oldIssue,
            incomingIssue: state.participantJoinQR?.issueRequestId,
            currentGeneration: observedGameGeneration, incomingGeneration: state.presentationGeneration)
        observedGameGeneration = state.presentationGeneration
        if changedGeneration {
            // TEAM_RESET invalidates the old gameplay/QR and permits the newly issued QR to appear.
            resumePlaying = false; missingQRFromRestart = false; rejectedIssueId = nil; clockExpiredIssueId = nil
            defaults.set(false, forKey: "deviceControl.enteredExperience")
            defaults.set(false, forKey: "deviceControl.qrShown")
        }
        if invalidate {
            clearQR()
            // A newer QR issue replaces the old one immediately; do not report a stale issue failure.
            if state.participantJoinQR == nil {
                report("FAILED", issue: nil, error: "QR_UNAVAILABLE", retryable: true)
            }
        }
        // The prepared GameState snapshot is already OBSERVATION, not WAITING.
        // OBSERVATION alone therefore cannot indicate that participants scanned the QR.
        if let phase = state.phase, phase != "OBSERVATION" {
            resumePlaying = true
            if let issue = qrIssueId { report("FAILED", issue: issue, error: "QR_UNAVAILABLE", retryable: true) }
            clearQR(); return
        }
        guard !resumePlaying, let qr = state.participantJoinQR else { return }
        guard !game.timeSyncPending else { return }
        guard qr.issueRequestId != rejectedIssueId else { return }
        rejectedIssueId = nil
        if qr.issueRequestId == qrIssueId { return }
        guard let expiry = ProtocolDateFormatter.date(from: qr.expiresAt),
              case .valid = DeviceControlPolicy.qrExpiry(expires: expiry, now: game.serverClock.now(), timeSyncPending: false) else {
            rejectedIssueId = qr.issueRequestId; clockExpiredIssueId = qr.issueRequestId; clearQR()
            report("FAILED", issue: qr.issueRequestId, error: "QR_EXPIRED", retryable: true); return
        }
        clockExpiredIssueId = nil
        clearQR()
        qrIssueId = qr.issueRequestId; qrUrl = qr.joinUrl; qrTeam = assignment.teamId; qrExpiry = expiry
        scheduleQRExpiry(issue: qr.issueRequestId, expiry: expiry)
    }
    private func gameClockChanged() {
        guard authenticated, game.status == .synced else { return }
        // A delayed first sample can correct a fallback-clock expiry decision.
        // Only retry a QR rejected for its clock expiry, never other failures.
        if !game.timeSyncPending, let qr = game.progress.participantJoinQR,
           qr.issueRequestId == clockExpiredIssueId,
           let expiry = ProtocolDateFormatter.date(from: qr.expiresAt),
           case .valid = DeviceControlPolicy.qrExpiry(expires: expiry, now: game.serverClock.now(), timeSyncPending: false) {
            rejectedIssueId = nil; clockExpiredIssueId = nil
        }
        if let issue = qrIssueId, let expiry = qrExpiry { scheduleQRExpiry(issue: issue, expiry: expiry) }
        if !game.timeSyncPending {
            gameProgressChanged(game.progress)
            if let issue = visibleRenderFailureIssue { qrRendered(issue: issue, succeeded: false) }
            else if let issue = visibleRenderedIssue { qrRendered(issue: issue, succeeded: true) }
        }
    }
    private func scheduleQRExpiry(issue: String, expiry: Date) {
        expiryWork?.cancel(); expiryWork = nil
        guard qrIssueId == issue, qrExpiry == expiry else { return }
        let remaining: TimeInterval
        switch DeviceControlPolicy.qrExpiry(expires: expiry, now: game.serverClock.now(), timeSyncPending: game.timeSyncPending) {
        case .waitingForClock: return
        case .expired:
            rejectedIssueId = issue; clockExpiredIssueId = issue; clearQR()
            report("FAILED", issue: issue, error: "QR_EXPIRED", retryable: true)
            return
        case .valid(let value): remaining = value
        }
        let work = DispatchWorkItem { [weak self] in
            Task { @MainActor [weak self] in
                guard let self, self.qrIssueId == issue, self.qrExpiry == expiry else { return }
                // The offset can change or expire while the timer is waiting.
                self.scheduleQRExpiry(issue: issue, expiry: expiry)
            }
        }
        expiryWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + min(remaining, 30), execute: work)
    }
    func qrRendered(issue: String, succeeded: Bool) {
        guard issue == qrIssueId else { return }
        if succeeded { visibleRenderedIssue = issue; visibleRenderFailureIssue = nil }
        else {
            visibleRenderedIssue = nil
            visibleRenderFailureIssue = issue
            displayedIssue = nil
            discardSupersededQRReports(issue: issue, visible: false)
        }
        guard !game.timeSyncPending,
              DeviceControlPolicy.canReportReady(issue: issue, currentIssue: qrIssueId, expires: qrExpiry, now: game.serverClock.now(),
            managementOnline: authenticated, gameSynced: game.status == .synced, connectedReported: reportedConnected) else { return }
        guard succeeded else {
            visibleRenderFailureIssue = nil
            report("FAILED", issue: issue, error: "QR_RENDER_FAILED", retryable: true)
            return
        }
        guard displayedIssue != issue else { return }
        discardSupersededQRReports(issue: issue, visible: true)
        displayedIssue = issue; status = "参加QRを表示中"
        if let assignment = currentAssignment {
            defaults.set(assignment.switchId, forKey: "deviceControl.lastSwitch")
            defaults.set(assignment.version, forKey: "deviceControl.lastVersion")
            defaults.set(true, forKey: "deviceControl.qrShown")
            defaults.set(false, forKey: "deviceControl.enteredExperience")
        }
        report("READY", issue: issue)
    }
    func enterExperience() {
        // An explicit operator action, never inferred from QR display or READY.
        resumePlaying = true
        defaults.set(true, forKey: "deviceControl.enteredExperience")
        if let issue = qrIssueId { report("FAILED", issue: issue, error: "QR_UNAVAILABLE", retryable: true) }
        clearQR()
    }
    func qrHidden(issue: String) {
        guard qrIssueId == issue else { return }
        if visibleRenderedIssue == issue { visibleRenderedIssue = nil }
        if visibleRenderFailureIssue == issue { visibleRenderFailureIssue = nil }
        guard displayedIssue == issue else { return }
        discardSupersededQRReports(issue: issue, visible: false)
        displayedIssue = nil
        report("FAILED", issue: issue, error: "QR_UNAVAILABLE", retryable: true)
    }
    private func discardSupersededQRReports(issue: String, visible: Bool) {
        guard let assignment = currentAssignment else { return }
        pendingReports = pendingReports.filter { _, pending in
            !DeviceControlPolicy.supersedesQRReport(pendingStatus: pending.status, pendingIssue: pending.issue, pendingError: pending.errorCode,
                pendingAssignment: pending.assignment, currentAssignment: assignment, currentIssue: issue, visible: visible)
        }
    }
    private func clearQR() {
        expiryWork?.cancel(); expiryWork = nil
        pendingReports = pendingReports.filter { $0.value.status != "READY" }
        qrIssueId = nil; qrUrl = nil; qrTeam = nil; qrExpiry = nil; displayedIssue = nil; visibleRenderedIssue = nil; visibleRenderFailureIssue = nil
    }
    private func report(_ statusValue: String, issue: String?, error: String? = nil, retryable: Bool? = nil) {
        guard authenticated, let a = currentAssignment else { return }
        let requestId = UUID().uuidString
        guard let data = try? DeviceControlPolicy.reportData(assignment: a, status: statusValue, issue: issue, error: error,
            retryable: retryable, requestId: requestId, timestamp: ProtocolDateFormatter.string(from: Date())),
              let text = String(data: data, encoding: .utf8) else { return }
        pendingReports[requestId] = (data, a, statusValue, issue, error, 0); send(text, generation: epoch)
        scheduleReportRetry(requestId, generation: epoch)
    }
    private func resendPendingReports(for assignment: DeviceAssignment) -> Bool {
        var connected = false
        for (requestId, pending) in Array(pendingReports) where pending.assignment == assignment {
            guard let text = String(data: pending.data, encoding: .utf8) else { continue }
            pendingReports[requestId] = (pending.data, pending.assignment, pending.status, pending.issue, pending.errorCode, 0)
            send(text, generation: epoch)
            scheduleReportRetry(requestId, generation: epoch)
            if pending.status == "CONNECTED" { connected = true }
        }
        return connected
    }
    private func scheduleReportRetry(_ requestId: String, generation: UUID) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in
            Task { @MainActor [weak self] in
                guard let self, self.epoch == generation, self.authenticated,
                      let pending = self.pendingReports[requestId], pending.assignment == self.currentAssignment,
                      let retry = String(data: pending.data, encoding: .utf8) else { return }
                if pending.retries >= 3 {
                    self.failTransport()
                    return
                }
                self.pendingReports[requestId] = (pending.data, pending.assignment, pending.status, pending.issue, pending.errorCode, pending.retries + 1)
                self.send(retry, generation: generation)
                self.scheduleReportRetry(requestId, generation: generation)
            }
        }
    }
}
