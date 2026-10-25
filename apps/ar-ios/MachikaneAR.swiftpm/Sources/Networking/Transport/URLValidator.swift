import Foundation

/// URL検証エラー（秘密漏洩を防ぐため生URLや未知パラメータ値は保持しない）
public enum URLValidationError: Error, Equatable, Sendable {
    case invalidURLFormat
    case invalidScheme(actualScheme: String?)
    case invalidPath(actualPath: String)
    case missingHost
    case disallowedUserInfo
    case disallowedFragment
    case missingSessionId
    case invalidSessionIdFormat
    case missingTeamId
    case invalidTeamId(actualTeam: String)
    case disallowedQueryParameter(key: String)
    case duplicateQueryParameter(key: String)

    public var safeDescription: String {
        switch self {
        case .invalidURLFormat:
            return "URLフォーマットが不正です。"
        case .invalidScheme:
            return "スキームが不正です (wss限定)。"
        case .invalidPath:
            return "パスが不正です (/ws限定)。"
        case .missingHost:
            return "ホスト名が指定されていません。"
        case .disallowedUserInfo:
            return "ユーザー情報(userinfo)を含むURLは禁止されています。"
        case .disallowedFragment:
            return "フラグメント(#)を含むURLは禁止されています。"
        case .missingSessionId:
            return "sessionIdクエリパラメータが必須です。"
        case .invalidSessionIdFormat:
            return "sessionIdの形式が不正です (1-64文字, [A-Za-z0-9_-]+)。"
        case .missingTeamId:
            return "teamIdクエリパラメータが必須です。"
        case .invalidTeamId:
            return "teamIdが不正です (A, B, C, Dのいずれか)。"
        case .disallowedQueryParameter:
            return "許可されていないクエリパラメータが含まれています。"
        case .duplicateQueryParameter:
            return "重複するクエリパラメータが含まれています。"
        }
    }
}

/// URLバリデータ
public enum URLValidator {
    private static let validSessionIdRegex: NSRegularExpression = {
        return try! NSRegularExpression(pattern: "^[A-Za-z0-9_-]{1,64}$")
    }()

    private static let validTeamIds: Set<String> = ["A", "B", "C", "D"]
    private static let allowedQueryKeys: Set<String> = ["sessionId", "teamId"]

    /// URL文字列を検証し、検証済みエンドポイントを返す
    public static func validate(
        urlString: String,
        allowMissingTeam: Bool = false
    ) -> Result<ValidConnectionEndpoint, URLValidationError> {
        let trimmed = urlString.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let components = URLComponents(string: trimmed) else {
            return .failure(.invalidURLFormat)
        }

        guard let scheme = components.scheme?.lowercased() else {
            return .failure(.invalidScheme(actualScheme: nil))
        }
        let isSchemeValid = (scheme == "wss")
        guard isSchemeValid else {
            return .failure(.invalidScheme(actualScheme: components.scheme))
        }

        guard let host = components.host, !host.isEmpty else {
            return .failure(.missingHost)
        }

        guard components.path == "/ws" else {
            return .failure(.invalidPath(actualPath: components.path))
        }

        if components.user != nil || components.password != nil {
            return .failure(.disallowedUserInfo)
        }

        if components.fragment != nil {
            return .failure(.disallowedFragment)
        }

        let queryItems = components.queryItems ?? []
        var foundSessionId: String? = nil
        var foundTeamId: String? = nil
        var seenQueryKeys = Set<String>()

        for item in queryItems {
            let key = item.name
            guard allowedQueryKeys.contains(key) else {
                return .failure(.disallowedQueryParameter(key: key))
            }
            if seenQueryKeys.contains(key) {
                return .failure(.duplicateQueryParameter(key: key))
            }
            seenQueryKeys.insert(key)

            if key == "sessionId" {
                foundSessionId = item.value
            } else if key == "teamId" {
                foundTeamId = item.value
            }
        }

        guard let sessionId = foundSessionId, !sessionId.isEmpty else {
            return .failure(.missingSessionId)
        }

        let sessionRange = NSRange(location: 0, length: sessionId.utf16.count)
        guard validSessionIdRegex.firstMatch(in: sessionId, options: [], range: sessionRange)?.range == sessionRange else {
            return .failure(.invalidSessionIdFormat)
        }

        if let teamId = foundTeamId, !teamId.isEmpty {
            guard validTeamIds.contains(teamId) else {
                return .failure(.invalidTeamId(actualTeam: teamId))
            }
        } else if seenQueryKeys.contains("teamId") || !allowMissingTeam {
            return .failure(.missingTeamId)
        }

        guard let validURL = components.url else {
            return .failure(.invalidURLFormat)
        }

        return .success(ValidConnectionEndpoint(url: validURL, sessionId: sessionId, teamId: foundTeamId))
    }
}
