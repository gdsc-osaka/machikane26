import Combine
import Foundation
import UIKit

/// Only the diagnostic view observes event changes. Frame updates do not invalidate SwiftUI.
final class ARLifecycleMonitor: ObservableObject {
    static let shared = ARLifecycleMonitor()
    @Published private(set) var revision = 0
    private var trace = ARLifecycleTrace()
    private init() {}

    static func appState() -> ARLifecycleTrace.AppState {
        switch UIApplication.shared.applicationState {
        case .active: return .active
        case .inactive: return .inactive
        case .background: return .background
        @unknown default: return .unknown
        }
    }
    func event(_ event: ARLifecycleTrace.Event, phase: String) {
        trace.record(event, at: Date(), app: Self.appState(), guided: UIAccessibility.isGuidedAccessEnabled, phase: phase)
        revision += 1
    }
    func sceneEvent(_ event: ARLifecycleTrace.Event) {
        self.event(event, phase: trace.latestPhase)
    }
    func frame(timestamp: TimeInterval, phase: String, accepted: Bool) {
        trace.frame(at: Date(), timestamp: timestamp, phase: phase, accepted: accepted)
    }
    func summary(now: Date) -> String {
        trace.summary(now: now, app: Self.appState(), guided: UIAccessibility.isGuidedAccessEnabled)
    }
}
