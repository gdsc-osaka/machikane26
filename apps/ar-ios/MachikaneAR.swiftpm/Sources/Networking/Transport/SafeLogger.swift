import Foundation
import Combine

/// 秘密情報の漏洩を防ぐ安全なログマネージャー
@MainActor
public final class SafeLogger: ObservableObject {
    public static let shared = SafeLogger()

    @Published public private(set) var logs: [SafeLogItem] = []
    private let maxEntries: Int = 200

    private static let logTimeFormatter: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd'T'HH:mm:ss.SSSXXXXX"
        f.timeZone = TimeZone.current
        return f
    }()

    public init() {}

    /// 安全なログを記録する（機微情報・生JSON・エラーメッセージ本文は含めない）
    public func log(event: String, details: String = "") {
        let timestamp = Self.logTimeFormatter.string(from: Date())
        let item = SafeLogItem(timestamp: timestamp, event: event, details: details)
        logs.append(item)
        if logs.count > maxEntries {
            logs.removeFirst(logs.count - maxEntries)
        }
    }

    /// ログをクリア
    public func clear() {
        logs.removeAll()
    }

    /// クリップボード用テキストを出力
    public func exportPlainText() -> String {
        return logs.map { $0.formattedText }.joined(separator: "\n")
    }
}
