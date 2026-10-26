import SwiftUI

/// Screen-fixed native text: no camera projection or HTML encoding involved.
struct OfflineAngleReadout: View {
    @ObservedObject var tracking: GameState
    let dimmed: Bool
    let now: Date
    var body: some View {
        GeometryReader { geometry in
            if tracking.offlineVisual.mode < 4 {
                HStack(spacing: 18) {
                    value("AZ", tracking.isTrackingNormal && tracking.isObservationPoseValid
                          ? OfflineVisualTimeline.yawReadout(tracking.relativeYawDegrees) : "—")
                    value("EL", tracking.isTrackingNormal && tracking.isObservationPoseValid
                          ? OfflineVisualTimeline.elevationReadout(tracking.relativeElevationDegrees) : "—")
                }
                .padding(.horizontal, 16).padding(.vertical, 9)
                .background(Color.black.opacity(0.38), in: RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color.cyan.opacity(0.25), lineWidth: 0.7))
                .opacity(dimmed ? 0.2 : 0.9)
                .position(x: geometry.size.width * 0.5, y: geometry.size.height * 0.67)
                .accessibilityLabel("マーカー基準の観測角")
            }
            let reason = OfflineGlowPreview.unavailableReason(red: tracking.currentFilter == .red,
                tracking: tracking.isTrackingNormal, poseValid: tracking.isObservationPoseValid,
                opening: tracking.productionOpeningComplete, step: tracking.finalPuzzleStep,
                peeling: tracking.productionPeelingStep != nil, mode: tracking.offlineVisual.mode)
            if let status = OfflineGlowPreview.status(at: now, reason: reason) {
                Text(status).font(.caption2).foregroundStyle(.white)
                    .padding(.horizontal, 10).padding(.vertical, 6)
                    .background(Color.black.opacity(0.72), in: Capsule())
                    .lineLimit(2).frame(maxWidth: max(0, min(geometry.size.width - 32, 420)))
                    .position(x: geometry.size.width * 0.5, y: geometry.size.height * 0.12)
                    .accessibilityLabel(status)
            }
        }.allowsHitTesting(false)
    }
    private func value(_ label: String, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(label).font(.system(size: 11, weight: .medium, design: .monospaced)).foregroundStyle(.cyan.opacity(0.75))
            Text(value).font(.system(size: 24, weight: .semibold, design: .monospaced))
                .monospacedDigit().foregroundStyle(.white.opacity(0.95)).frame(width: 76, alignment: .trailing)
        }
    }
}
