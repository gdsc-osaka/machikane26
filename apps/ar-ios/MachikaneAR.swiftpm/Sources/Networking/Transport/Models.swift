import Foundation

/// サーバー接続の状態定義
public enum ConnectionStatus: Equatable, Sendable {
    case disconnected(reason: DisconnectReason)
    case connecting
    case awaitingHelloResult
    case awaitingInitialSync
    case synced
    case error(code: String, retryable: Bool)

    public var displayTitle: String {
        switch self {
        case .disconnected(let reason):
            return "切断 (\(reason.description))"
        case .connecting:
            return "WebSocket 接続中..."
        case .awaitingHelloResult:
            return "HELLO 認証待ち..."
        case .awaitingInitialSync:
            return "初回 STATE_SYNC 受信待ち..."
        case .synced:
            return "同期完了 (接続中)"
        case .error(let code, let retryable):
            return "エラー: \(code) (再試行可: \(retryable ? "はい" : "いいえ"))"
        }
    }

    public var isConnectedOrConnecting: Bool {
        switch self {
        case .disconnected, .error:
            return false
        case .connecting, .awaitingHelloResult, .awaitingInitialSync, .synced:
            return true
        }
    }

    public var canRequestSync: Bool {
        return self == .synced
    }
}

/// 切断理由
public enum DisconnectReason: Equatable, Sendable {
    case userInitiated
    case backgroundTransition
    case helloTimeout
    case initialSyncTimeout
    case additionalSyncTimeout
    case transportClosed(code: Int?)
    case serverError(code: String)
    case protocolViolation(reasonCode: String)
    case unauthenticated

    public var description: String {
        switch self {
        case .userInitiated:
            return "ユーザー操作による切断"
        case .backgroundTransition:
            return "バックグラウンド移行のため自動切断"
        case .helloTimeout:
            return "HELLO 応答タイムアウト (10秒)"
        case .initialSyncTimeout:
            return "初回 STATE_SYNC タイムアウト (10秒)"
        case .additionalSyncTimeout:
            return "再同期タイムアウト (誤相関防止のため切断)"
        case .transportClosed(let code):
            if let c = code {
                return "通信終了 (コード: \(c))"
            } else {
                return "通信終了 (コード: 不明)"
            }
        case .serverError(let code):
            return "サーバーエラー (\(code))"
        case .protocolViolation(let reasonCode):
            return "プロトコル違反検知 (\(reasonCode))"
        case .unauthenticated:
            return "認証失敗 (1008切断またはエラー)"
        }
    }
}

/// 検証済み接続エンドポイント
public struct ValidConnectionEndpoint: Equatable, Sendable {
    public let url: URL
    public let sessionId: String
    public let teamId: String?

    public init(url: URL, sessionId: String, teamId: String?) {
        self.url = url
        self.sessionId = sessionId
        self.teamId = teamId
    }

    public init(url: URL, sessionId: String, teamId: String) {
        self.url = url
        self.sessionId = sessionId
        self.teamId = teamId
    }

    public func updatingAssignment(sessionId: String, teamId: String?) -> ValidConnectionEndpoint {
        guard var components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            return ValidConnectionEndpoint(url: url, sessionId: sessionId, teamId: teamId)
        }
        var items: [URLQueryItem] = [URLQueryItem(name: "sessionId", value: sessionId)]
        if let t = teamId {
            items.append(URLQueryItem(name: "teamId", value: t))
        }
        components.queryItems = items
        let newUrl = components.url ?? url
        return ValidConnectionEndpoint(url: newUrl, sessionId: sessionId, teamId: teamId)
    }
}

/// AR向け状態同期データ表示用モデル
public struct ARStateSyncData: Equatable, Sendable {
    public let assigned: Bool
    public let phase: String?
    public let interferenceCleared: Bool?
    public let finalPuzzleUnlocked: Bool?
    public let coordinatesRevealed: Bool?
    public let stopWaveEffectStarted: Bool?
    public let stopWaveEffectStartedAt: String?
    public let stopWaveEffectEndsAt: String?
    public let gameClearedAt: String?
    public let stateVersion: Int
    public let sessionId: String?
    public let teamId: String?
    public let timestamp: String

    public init(
        assigned: Bool,
        phase: String?,
        interferenceCleared: Bool?,
        finalPuzzleUnlocked: Bool?,
        coordinatesRevealed: Bool?,
        stopWaveEffectStarted: Bool?,
        stopWaveEffectStartedAt: String?,
        stopWaveEffectEndsAt: String?,
        gameClearedAt: String?,
        stateVersion: Int,
        sessionId: String?,
        teamId: String?,
        timestamp: String
    ) {
        self.assigned = assigned
        self.phase = phase
        self.interferenceCleared = interferenceCleared
        self.finalPuzzleUnlocked = finalPuzzleUnlocked
        self.coordinatesRevealed = coordinatesRevealed
        self.stopWaveEffectStarted = stopWaveEffectStarted
        self.stopWaveEffectStartedAt = stopWaveEffectStartedAt
        self.stopWaveEffectEndsAt = stopWaveEffectEndsAt
        self.gameClearedAt = gameClearedAt
        self.stateVersion = stateVersion
        self.sessionId = sessionId
        self.teamId = teamId
        self.timestamp = timestamp
    }
}

/// 秘密漏洩防止に配慮した安全ログ項目
public struct SafeLogItem: Identifiable, Equatable, Sendable {
    public let id: UUID
    public let timestamp: String
    public let event: String
    public let details: String

    public init(id: UUID = UUID(), timestamp: String, event: String, details: String) {
        self.id = id
        self.timestamp = timestamp
        self.event = event
        self.details = details
    }

    public var formattedText: String {
        if details.isEmpty {
            return "[\(timestamp)] \(event)"
        } else {
            return "[\(timestamp)] \(event): \(details)"
        }
    }
}
