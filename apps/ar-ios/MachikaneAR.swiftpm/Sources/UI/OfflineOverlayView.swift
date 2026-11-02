import SwiftUI
import WebKit

struct OfflineOverlayView: UIViewRepresentable {
    @ObservedObject var session: ProductionSession
    @ObservedObject var tracking: GameState
    func makeCoordinator() -> Coordinator { Coordinator() }
    func makeUIView(context: Context) -> WKWebView {
        let configuration=WKWebViewConfiguration();configuration.websiteDataStore = .nonPersistent()
        let view=WKWebView(frame:.zero,configuration:configuration)
        view.isOpaque=false;view.backgroundColor = .clear;view.scrollView.backgroundColor = .clear
        view.isUserInteractionEnabled=false;view.scrollView.isScrollEnabled=false
        view.navigationDelegate=context.coordinator
        if let root=Bundle.main.url(forResource:"OfflineOverlay",withExtension:nil) {
            context.coordinator.root=root
            view.loadFileURL(root.appendingPathComponent("index.html"),allowingReadAccessTo:root)
        }
        return view
    }
    func updateUIView(_ view: WKWebView,context: Context) {
        let pose=tracking.isTrackingNormal && tracking.isObservationPoseValid
        let mode=tracking.offlineVisual.mode
        let chartVisible = mode == 4 || (mode == 5 && OfflineVisualTimeline.identificationOpacity(mode: mode, elapsed: tracking.offlineVisual.elapsed) > 0)
        let prismHidden = InterferencePrismPresentation.hidesContents(mode: mode, elapsed: tracking.offlineVisual.elapsed)
        let active = chartVisible || (mode < 4 && !prismHidden && pose && tracking.productionOpeningSeconds < 4.65)
        let key="\(active)/\(pose)/\(mode)"
        let now=ProcessInfo.processInfo.systemUptime
        let coordinator=context.coordinator
        guard key != coordinator.lastKey || (active && now-coordinator.lastSent >= 1.0/30) else { return }
        coordinator.lastKey=key;coordinator.lastSent=now
        let projection:Any = chartVisible ? (tracking.offlineProjectionJSON.data(using:.utf8).flatMap{try? JSONSerialization.jsonObject(with:$0)}) ?? [:] : [:]
        let coordinates = session.coordinates
        // During the short handover draw the last identified chart, then send
        // active=false so its requestAnimationFrame loop and canvas both stop.
        let overlayMode = mode == 5 ? 4 : mode
        let overlayElapsed = mode == 5 ? 5.95 : tracking.offlineVisual.elapsed
        let object:[String:Any] = ["active":active,"projection":projection,"valid":pose,"mode":overlayMode,
            "showCoordinates":coordinates != nil,
            "raDegrees":coordinates.map { $0.ra as Any } ?? NSNull(), "decDegrees":coordinates.map { $0.dec as Any } ?? NSNull(),
            "elapsed":overlayElapsed,"chartTime":tracking.offlineVisual.chartTime,
            "dim":session.isPeeling || session.filterPanelOpen || session.injector.isBusy,
            "opening":tracking.productionOpeningSeconds]
        guard let data=try? JSONSerialization.data(withJSONObject:object),let json=String(data:data,encoding:.utf8) else { return }
        coordinator.submit(json,to:view)
    }
    final class Coordinator: NSObject,WKNavigationDelegate {
        var root: URL?
        var lastKey="",lastSent:Double=0,ready=false,inFlight=false
        var pending:String?
        func submit(_ json:String,to view:WKWebView) {
            pending=json
            flush(view)
        }
        func flush(_ view:WKWebView) {
            guard ready,!inFlight,let json=pending else { return }
            pending=nil;inFlight=true
            view.evaluateJavaScript("window.updateOffline && window.updateOffline(\(json))") { [weak self,weak view] _,_ in
                guard let self else { return }; self.inFlight=false
                if let view { self.flush(view) }
            }
        }
        func webView(_ webView: WKWebView,didFinish navigation:WKNavigation!) { ready=true;flush(webView) }
        func webView(_ webView: WKWebView,decidePolicyFor action: WKNavigationAction,decisionHandler: @escaping(WKNavigationActionPolicy)->Void) {
            guard let root,let url=action.request.url,url.isFileURL,url.standardizedFileURL.path.hasPrefix(root.standardizedFileURL.path+"/") else { decisionHandler(.cancel);return }
            decisionHandler(.allow)
        }
    }
    static func dismantleUIView(_ view:WKWebView,coordinator:Coordinator) {
        view.evaluateJavaScript("window.updateOffline && window.updateOffline({active:false})",completionHandler:nil)
        view.stopLoading();view.navigationDelegate=nil
    }
}
