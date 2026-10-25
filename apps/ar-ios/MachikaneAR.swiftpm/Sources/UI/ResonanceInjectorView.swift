import SwiftUI
import UIKit

struct InjectorBarAnchor: PreferenceKey {
    static var defaultValue: Anchor<CGRect>? = nil
    static func reduce(value: inout Anchor<CGRect>?, nextValue: () -> Anchor<CGRect>?) { value = nextValue() ?? value }
}

/// UIKit owns all node touches together: two independent fingers are not collapsed to one gesture.
struct InjectorTouchSurface: UIViewRepresentable {
    let enabled: Bool
    let changed: (Set<OpticalChannel>) -> Void
    func makeUIView(context: Context) -> TouchesView {
        let view = TouchesView(); view.isMultipleTouchEnabled = true
        view.backgroundColor = .clear; view.changed = changed; return view
    }
    func updateUIView(_ view: TouchesView, context: Context) {
        view.changed = changed
        if !enabled { view.cancelAll() }
        view.isUserInteractionEnabled = enabled
    }
    static func dismantleUIView(_ view: TouchesView, coordinator: ()) { view.cancelAll() }
    final class TouchesView: UIView {
        var changed: ((Set<OpticalChannel>) -> Void)?
        private var fingers: [ObjectIdentifier: OpticalChannel] = [:]
        private func channel(_ touch: UITouch) -> OpticalChannel? {
            let p = touch.location(in: self)
            guard bounds.contains(p), bounds.width > 0 else { return nil }
            let i = min(3, max(0, Int(p.x / bounds.width * 4)))
            return OpticalChannel.allCases[i]
        }
        private func update(_ touches: Set<UITouch>, end: Bool) {
            for touch in touches {
                let key = ObjectIdentifier(touch)
                if end { fingers.removeValue(forKey: key) }
                else { fingers[key] = channel(touch) }
            }
            changed?(Set(fingers.values))
        }
        override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) { update(touches, end: false) }
        override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) { update(touches, end: false) }
        override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) { update(touches, end: true) }
        override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) { update(touches, end: true) }
        func cancelAll() { guard !fingers.isEmpty else { return }; fingers.removeAll(); changed?([]) }
    }
}

struct ResonanceNodeBar: View {
    @ObservedObject var session: ProductionSession
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(session.selection.filter?.rawValue.uppercased() ?? "NON-RESONANT").foregroundStyle(.cyan)
                Spacer()
                Button("OFF") { session.clearFilters() }.disabled(session.isPeeling)
            }.font(.system(size: 9, design: .monospaced))
            HStack(spacing: 4) {
                ForEach(Array(OpticalChannel.allCases.enumerated()), id: \.element) { i, channel in
                    let active = session.injector.held.contains(channel)
                    VStack(spacing: 4) {
                        Circle().fill(nodeColor(channel)).frame(width: 7, height: 7)
                        Text("\(i + 1): \(channel.rawValue.uppercased())").font(.system(size: 8, weight: .medium, design: .monospaced))
                    }.frame(width: 68, height: 52)
                        .background(nodeColor(channel).opacity(active ? 0.4 : 0.07), in: RoundedRectangle(cornerRadius: 5))
                        .overlay(RoundedRectangle(cornerRadius: 5).stroke(nodeColor(channel).opacity(active ? 1 : 0.5)))
                }
            }.overlay(InjectorTouchSurface(enabled: !session.isPeeling, changed: session.holdChannels))
                .anchorPreference(key: InjectorBarAnchor.self, value: .bounds) { $0 }
                .accessibilityLabel("波長ノード。適用したい色を長押ししてください")
        }.frame(width: 284)
    }
}

private func nodeColor(_ c: OpticalChannel) -> Color {
    switch c { case .red: return .red; case .blue: return .cyan; case .yellow: return .yellow; case .green: return .green }
}

struct ResonanceChamber: View {
    let injector: OpticalInjector
    let now: Date
    let nodes: CGRect
    var body: some View {
        GeometryReader { geometry in
            let centre = CGPoint(x: geometry.size.width / 2, y: geometry.size.height * 0.46)
            let t = OpticalColorant.transmission(injector.formingChannels)
            let color = Color(red: t.x, green: t.y, blue: t.z)
            let p = injector.fraction
            let age = injector.completedAt.map { now.timeIntervalSince($0) }
            let visible = age.map { $0 < OpticalInjector.passDuration } ?? (!injector.held.isEmpty || p > 0.001)
            if visible {
                DigitalFilterPlane(fraction: p, color: color, age: age, viewport: geometry.size)
                    .position(centre)
            }
        }.allowsHitTesting(false)
    }
}

private struct DigitalFilterPlane: View {
    let fraction: Double
    let color: Color
    let age: Double?
    let viewport: CGSize
    private var approach: Double { guard let age, age >= 0 else { return 0 }; return min(1, age / OpticalInjector.passDuration) }
    var body: some View {
        let q = approach * approach * (3 - 2 * approach)
        let gridFade = age.map { max(0, 1-$0/0.08) } ?? 1
        // Perspective projection of a constant-size plane moving in depth. No aspect-ratio stretch.
        let scale = 1 / max(0.012, 1 - q)
        VStack(spacing: 12) {
            Canvas { ctx, size in
                let columns = 12, rows = 8
                for y in 0..<rows { for x in 0..<columns {
                    let threshold = Double(x) / Double(columns)
                    let formed = fraction >= 1 ? 1 : max(0, min(1, (fraction - threshold) * 14))
                    guard formed > 0 else { continue }
                    let cell = CGRect(x: Double(x) * size.width / Double(columns), y: Double(y) * size.height / Double(rows),
                        width: size.width / Double(columns), height: size.height / Double(rows))
                    ctx.fill(Path(cell.insetBy(dx: gridFade*0.5, dy: gridFade*0.5)), with: .color(color.opacity(formed * 0.36)))
                }}
                let frame = CGRect(origin: .zero, size: size).insetBy(dx: 0.5, dy: 0.5)
                ctx.stroke(Path(roundedRect: frame, cornerRadius: 4), with: .color(color.opacity(0.6*(1-q))), lineWidth: 1)
                if fraction < 1 {
                    var line = Path(); let x = size.width * fraction
                    line.move(to: CGPoint(x: x, y: 0)); line.addLine(to: CGPoint(x: x, y: size.height))
                    ctx.stroke(line, with: .color(.white.opacity(0.8)), lineWidth: 1)
                }
            }.frame(width: 148, height: 104).scaleEffect(scale)
            if approach == 0 {
                Text(String(format: "フィルター形成 %.0f%%", fraction * 100)).font(.caption.monospaced()).foregroundStyle(.white)
            }
        }
    }
}
