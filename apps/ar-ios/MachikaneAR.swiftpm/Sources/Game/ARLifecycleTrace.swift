import Foundation

/// In-memory diagnostics only. Values are deliberately limited to lifecycle facts: never image,
/// session/team identifiers, connection URLs, tokens, QR data, or arbitrary error descriptions.
struct ARLifecycleTrace {
    enum AppState: String { case active, inactive, background, unknown }
    enum Event: Equatable {
        case attached, detached, guidedOn, guidedOff
        case appWillResign, appDidBecomeActive, appDidEnterBackground, appWillEnterForeground
        case sceneActive, sceneInactive, sceneBackground, sceneUnknown
        case interrupted, interruptionEnded, interruptionHolding, resetDeferred, cameraStartRequested, cameraAuthorized, cameraUndetermined, cameraDenied
        case startRequested, startIgnored, startWait, startTimedOut
        case runRequested, runReturned, pauseInactive, pauseInterruption, pauseReset, pauseError, pauseOther, pauseReturned
        case trackingNormal, trackingLimited, trackingUnavailable, trackingUnknown
        case sessionError(Int)

        var label: String {
            switch self {
            case .attached: return "AR attach"
            case .detached: return "AR detach"
            case .guidedOn: return "アクセスガイド ON"
            case .guidedOff: return "アクセスガイド OFF"
            case .appWillResign: return "アプリ willResignActive"
            case .appDidBecomeActive: return "アプリ didBecomeActive"
            case .appDidEnterBackground: return "アプリ didEnterBackground"
            case .appWillEnterForeground: return "アプリ willEnterForeground"
            case .sceneActive: return "画面 scenePhase active"
            case .sceneInactive: return "画面 scenePhase inactive"
            case .sceneBackground: return "画面 scenePhase background"
            case .sceneUnknown: return "画面 scenePhase unknown"
            case .interrupted: return "ARKit 中断開始"
            case .interruptionEnded: return "ARKit 中断終了"
            case .interruptionHolding: return "中断中のため ARKit の復帰を待機"
            case .resetDeferred: return "ARリセットを中断終了まで保留"
            case .cameraStartRequested: return "カメラ起動処理を要求"
            case .cameraAuthorized: return "カメラ権限あり"
            case .cameraUndetermined: return "カメラ権限の確認待ち"
            case .cameraDenied: return "カメラ権限なし／不明"
            case .startRequested: return "AR 起動を要求"
            case .startIgnored: return "AR 起動要求を保留または無視"
            case .startWait: return "AR 起動条件を待機"
            case .startTimedOut: return "AR 起動待機がタイムアウト"
            case .runRequested: return "ARSession.run 呼出前"
            case .runReturned: return "ARSession.run 復帰後"
            case .pauseInactive: return "ARSession.pause 非アクティブ"
            case .pauseInterruption: return "ARSession.pause 中断通知"
            case .pauseReset: return "ARSession.pause リセット"
            case .pauseError: return "ARSession.pause エラー"
            case .pauseOther: return "ARSession.pause その他"
            case .pauseReturned: return "ARSession.pause 復帰後"
            case .trackingNormal: return "追跡 NORMAL"
            case .trackingLimited: return "追跡 LIMITED"
            case .trackingUnavailable: return "追跡 UNAVAILABLE"
            case .trackingUnknown: return "追跡 UNKNOWN"
            case .sessionError(let code): return "ARSession エラー code=\(code)"
            }
        }
    }
    struct Entry {
        let date: Date
        let event: Event
        let app: AppState
        let guided: Bool
        let phase: String
    }

    private(set) var entries: [Entry] = []
    private(set) var frameCount = 0
    private(set) var acceptedFrameCount = 0
    private(set) var lastFrameAt: Date?
    private(set) var lastAcceptedAt: Date?
    private(set) var lastFrameTimestamp: TimeInterval?
    private(set) var latestPhase = "detached"
    private let capacity: Int

    init(capacity: Int = 32) { self.capacity = max(1, capacity) }

    mutating func record(_ event: Event, at date: Date, app: AppState, guided: Bool, phase: String) {
        latestPhase = phase
        entries.append(Entry(date: date, event: event, app: app, guided: guided, phase: phase))
        if entries.count > capacity { entries.removeFirst(entries.count - capacity) }
    }

    /// Record numbers only, never retain ARFrame or its captured image.
    mutating func frame(at date: Date, timestamp: TimeInterval, phase: String, accepted: Bool) {
        latestPhase = phase
        if accepted {
            acceptedFrameCount += 1
            lastAcceptedAt = date
        } else {
            frameCount += 1
            lastFrameAt = date
            lastFrameTimestamp = timestamp.isFinite ? timestamp : nil
        }
    }

    func summary(now: Date, app: AppState, guided: Bool) -> String {
        let formatter = DateFormatter()
        formatter.dateFormat = "HH:mm:ss.SSS"
        func age(_ date: Date?) -> String {
            guard let date else { return "未受信" }
            return String(format: "%.1f秒前 (%@)", max(0, now.timeIntervalSince(date)), formatter.string(from: date))
        }
        let timestamp = lastFrameTimestamp.map { String(format: "%.3f", $0) } ?? "—"
        let header = [
            "現在 app=\(app.rawValue) / GA=\(guided ? "ON" : "OFF") / AR=\(latestPhase)",
            "ARフレーム callback \(frameCount)回: \(age(lastFrameAt)) / timestamp \(timestamp)",
            "ARフレーム 処理対象 \(acceptedFrameCount)回: \(age(lastAcceptedAt))",
            "直近イベント（このアプリ実行中のみ）"
        ]
        let lines = entries.suffix(capacity).map { entry in
            "\(formatter.string(from: entry.date)) \(entry.event.label) / app=\(entry.app.rawValue) GA=\(entry.guided ? "ON" : "OFF") AR=\(entry.phase)"
        }
        return (header + lines).joined(separator: "\n")
    }
}
