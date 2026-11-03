import Combine
import Foundation
import Network

/// The diagnostic never follows redirects or sends credentials or game messages.
private final class LocalDiagnosticRedirectBlocker: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

/// Manual-only probe against the entered private IPv4 endpoint. Independent of the game sockets.
@MainActor
final class LocalNetworkDiagnostic: ObservableObject {
    @Published private(set) var tcpResult = ""
    @Published private(set) var httpsResult = ""
    @Published private(set) var isRunning = false

    private var generation = UUID()
    private var connection: NWConnection?
    private var session: URLSession?
    private var request: URLSessionDataTask?
    private var deadline: DispatchWorkItem?
    private var tcpReached = false
    private var lastLocalNetworkDenied = false

    func start(_ text: String) {
        cancel()
        guard let url = DeviceControlPolicy.localDiagnosticURL(text), let host = url.host,
              let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let rawPort = UInt16(exactly: components.port ?? 443),
              let port = NWEndpoint.Port(rawValue: rawPort) else {
            tcpResult = "ローカルIPv4のHTTPSまたはWSSリンクを入力してください"
            httpsResult = ""
            return
        }

        let id = UUID()
        generation = id
        tcpReached = false
        lastLocalNetworkDenied = false
        tcpResult = "TCP確認中"
        httpsResult = "HTTPS: 未確認"
        isRunning = true
        let probe = NWConnection(host: NWEndpoint.Host(host), port: port, using: .tcp)
        connection = probe
        probe.stateUpdateHandler = { [weak self, weak probe] state in
            let localDenied: Bool
            if case .waiting = state, case .localNetworkDenied? = probe?.currentPath?.unsatisfiedReason {
                localDenied = true
            } else {
                localDenied = false
            }
            Task { @MainActor [weak self] in
                guard let self, self.generation == id, self.isRunning, !self.tcpReached else { return }
                self.lastLocalNetworkDenied = localDenied
                if localDenied {
                    // The system can report denial before the permission alert is answered.
                    // Keep the same connection alive so it can become ready after approval.
                    self.tcpResult = "TCP: ローカルネットワークの許可を確認中"
                    self.httpsResult = "HTTPS: 未確認"
                    return
                }
                switch state {
                case .ready:
                    self.tcpReached = true
                    self.tcpResult = "TCP: 到達（暗号化通信は別途確認）"
                    self.connection?.stateUpdateHandler = nil
                    self.connection?.cancel()
                    self.connection = nil
                    self.checkHTTPS(url, generation: id)
                case .failed:
                    self.tcpResult = "TCP: 接続できませんでした（原因不明）"
                    self.httpsResult = "HTTPS: 未確認"
                    self.finish()
                case .waiting:
                    self.tcpResult = "TCP: 接続待ち（原因を確認中）"
                default:
                    break
                }
            }
        }
        let timeout = DispatchWorkItem { [weak self] in
            Task { @MainActor [weak self] in
                guard let self, self.generation == id, self.isRunning else { return }
                if self.tcpReached { self.httpsResult = "HTTPS: 時間内に確認できませんでした" }
                else if self.lastLocalNetworkDenied {
                    self.tcpResult = "TCP: 時間内にローカルネットワークの許可が得られませんでした（未回答・拒否を含む）"
                } else { self.tcpResult = "TCP: 時間内に確認できませんでした（原因不明）" }
                self.finish()
            }
        }
        deadline = timeout
        DispatchQueue.main.asyncAfter(deadline: .now() + 10, execute: timeout)
        probe.start(queue: DispatchQueue(label: "machikane.local-diagnostic"))
    }

    private func checkHTTPS(_ url: URL, generation id: UUID) {
        httpsResult = "HTTPS確認中"
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.httpShouldSetCookies = false
        config.timeoutIntervalForRequest = 8
        config.timeoutIntervalForResource = 8
        let client = URLSession(configuration: config, delegate: LocalDiagnosticRedirectBlocker(), delegateQueue: nil)
        session = client
        var head = URLRequest(url: url)
        head.httpMethod = "HEAD"
        let task = client.dataTask(with: head) { [weak self] _, response, error in
            Task { @MainActor [weak self] in
                guard let self, self.generation == id, self.isRunning else { return }
                if let error {
                    self.httpsResult = "HTTPS: \(DeviceControlPolicy.transportErrorDiagnostic(error))"
                } else if let status = (response as? HTTPURLResponse)?.statusCode {
                    self.httpsResult = "HTTPS: 応答あり（HTTP \(status)）"
                } else {
                    self.httpsResult = "HTTPS: 応答を確認できませんでした"
                }
                self.finish()
            }
        }
        request = task
        task.resume()
    }

    func cancel() {
        if isRunning {
            if tcpReached { httpsResult = "HTTPS: 確認を中断しました" }
            else {
                tcpResult = "TCP: 確認を中断しました"
                httpsResult = "HTTPS: 未確認"
            }
        }
        generation = UUID()
        finish()
    }

    private func finish() {
        deadline?.cancel(); deadline = nil
        connection?.stateUpdateHandler = nil; connection?.cancel(); connection = nil
        request?.cancel(); request = nil
        session?.invalidateAndCancel(); session = nil
        isRunning = false
    }
}
