import SwiftUI
import WebKit

/// A genuinely screen-space HUD over native RealityKit. Only bundled local files can navigate.
struct NativeStopWaveHUD: UIViewRepresentable {
    let state: ProductionStopWaveClock.State
    func makeCoordinator() -> Coordinator { Coordinator() }
    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.isOpaque = false; view.backgroundColor = .clear; view.scrollView.backgroundColor = .clear
        view.scrollView.isScrollEnabled = false; view.navigationDelegate = context.coordinator
        if let root = Bundle.main.url(forResource: "StopWaveHUD", withExtension: nil),
           FileManager.default.fileExists(atPath: root.appendingPathComponent("index.html").path) {
            context.coordinator.root = root
            view.loadFileURL(root.appendingPathComponent("index.html"), allowingReadAccessTo: root)
        }
        return view
    }
    func updateUIView(_ view: WKWebView, context: Context) {
        let active: Bool, elapsed: Double, duration: Double
        if case .playing(let e, let d) = state { active = true; elapsed = e; duration = d }
        else if case .ended = state { active = true; elapsed = 15; duration = 15 }
        else { active = false; elapsed = 0; duration = 15 }
        let value: [String: Any] = ["active": active, "elapsed": elapsed, "duration": duration]
        guard let bytes = try? JSONSerialization.data(withJSONObject: value,options:.sortedKeys), let json = String(data: bytes, encoding: .utf8) else { return }
        context.coordinator.submit(json,to:view)
    }
    final class Coordinator: NSObject, WKNavigationDelegate {
        var root: URL?
        var lastJSON="",pending:String?,ready=false
        func submit(_ json:String,to view:WKWebView) {
            guard json != lastJSON else { return };lastJSON=json;pending=json;flush(view)
        }
        func flush(_ view:WKWebView) {
            guard ready,let json=pending else { return };pending=nil
            view.evaluateJavaScript("window.updateStopWave && window.updateStopWave(\(json))",completionHandler:nil)
        }
        func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!) { ready=true;flush(webView) }
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let root, let url = action.request.url, url.isFileURL,
                  url.standardizedFileURL.path.hasPrefix(root.standardizedFileURL.path + "/") else { decisionHandler(.cancel); return }
            decisionHandler(.allow)
        }
    }
    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) { view.evaluateJavaScript("window.updateStopWave && window.updateStopWave({active:false})",completionHandler:nil); view.stopLoading(); view.navigationDelegate = nil }
}
