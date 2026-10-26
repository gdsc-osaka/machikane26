import SwiftUI
import UIKit

struct InjectorBarAnchor: PreferenceKey {
    static var defaultValue: Anchor<CGRect>? = nil
    static func reduce(value: inout Anchor<CGRect>?, nextValue: () -> Anchor<CGRect>?) { value = nextValue() ?? value }
}

/// UIKit owns all node touches together, including the release after automatic application.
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
            return OpticalChannel.allCases[min(3, max(0, Int(p.x / bounds.width * 4)))]
        }
        private func update(_ touches: Set<UITouch>, end: Bool) {
            for touch in touches {
                let key = ObjectIdentifier(touch)
                if end { fingers.removeValue(forKey: key) } else { fingers[key] = channel(touch) }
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

func opticalColor(_ channels: Set<OpticalChannel>) -> Color {
    let t = OpticalColorant.displayColor(channels)
    return Color(red: t.x, green: t.y, blue: t.z)
}

enum OpticalFilmGeometry {
    static func scale(age: Double?) -> Double {
        let p = min(1, max(0, (age ?? 0) / OpticalInjector.passDuration))
        return 1 / max(0.012, 1-p*p*(3-2*p))
    }
    static func rect(in size: CGSize, age: Double? = nil) -> CGRect {
        let factor = scale(age: age), w = size.width * 0.26 * factor, h = size.height * 0.26 * factor
        return CGRect(x: (size.width-w)/2, y: size.height*0.46-h/2, width: w, height: h)
    }
}

/// While a new plane passes, remove the previous screen tint beneath it, rather than stacking colors.
struct OpticalPassMask: View {
    let completedAt: Date?
    let now: Date
    var body: some View {
        GeometryReader { geometry in
            Path { path in
                path.addRect(CGRect(origin: .zero, size: geometry.size))
                if let completion = completedAt {
                    let age = now.timeIntervalSince(completion)
                    if age >= 0 && age < OpticalInjector.passDuration {
                        path.addRect(OpticalFilmGeometry.rect(in: geometry.size, age: age))
                    }
                }
            }.fill(.white, style: FillStyle(eoFill: true))
        }
    }
}

/// An open rail, without a surrounding card. Each quadrant retains a full touch target.
struct ResonanceNodeBar: View {
    @ObservedObject var session: ProductionSession
    @State private var reveal = false
    var body: some View {
        HStack(spacing: 0) {
            ForEach(OpticalChannel.allCases) { channel in
                let active = session.injector.held.contains(channel)
                let color = opticalColor([channel])
                VStack(spacing: 8) {
                    ZStack {
                        Circle().stroke(.white.opacity(0.35), lineWidth: 0.7)
                        Circle().stroke(color.opacity(active ? 1 : 0.25), lineWidth: 1).padding(5)
                        Circle().fill(color).frame(width: active ? 16 : 8, height: active ? 16 : 8)
                    }.frame(width: 40, height: 40).scaleEffect(active ? 0.87 : 1)
                    Text(channel.rawValue.uppercased()).font(.system(size: 9, weight: .medium)).tracking(1.2)
                        .foregroundStyle(.white.opacity(active ? 1 : 0.65))
                }.frame(width: 88, height: 80)
                    .opacity(reveal ? 1 : 0).offset(y: reveal ? 0 : 12)
            }
        }.frame(width: 352)
            .overlay(alignment: .top) {
                Rectangle().fill(LinearGradient(colors: [.clear,.white.opacity(0.45),.clear], startPoint: .leading, endPoint: .trailing))
                    .frame(height: 0.7)
                    .scaleEffect(x: reveal ? 1 : 0.02, y: 1)
            }
            .overlay(InjectorTouchSurface(enabled: !session.isPeeling, changed: session.holdChannels))
            .anchorPreference(key: InjectorBarAnchor.self, value: .bounds) { $0 }
            .accessibilityLabel("波長ノード。適用したい色を長押ししてください")
            .onAppear { withAnimation(.easeOut(duration: 0.22)) { reveal = true } }
    }
}

struct ResonanceChamber: View {
    let injector: OpticalInjector
    let now: Date
    let nodes: CGRect
    let panelOpen: Bool
    let openedAt: Date
    @State private var reveal = false
    var body: some View {
        GeometryReader { geometry in
            let rect = OpticalFilmGeometry.rect(in: geometry.size)
            let age = injector.completedAt.map { max(0, now.timeIntervalSince($0)) }
            let visible = age.map { $0 < OpticalInjector.passDuration } ?? (panelOpen || !injector.held.isEmpty || injector.fraction > 0.001)
            if visible {
                Canvas { ctx, size in
                    guard panelOpen, age == nil else { return }
                    var guide = Path()
                    guide.move(to: CGPoint(x: rect.midX, y: nodes.minY)); guide.addLine(to: CGPoint(x: rect.midX, y: rect.maxY+5))
                    ctx.stroke(guide, with: .color(.white.opacity(0.12)), lineWidth: 0.6)
                    guard !injector.held.isEmpty, injector.fraction < 1 else { return }
                    let elapsed = injector.fraction * 1.35
                    for channel in injector.held {
                        let index = OpticalChannel.allCases.firstIndex(of: channel) ?? 0
                        let from = CGPoint(x: nodes.minX + nodes.width*(Double(index)+0.5)/4, y: nodes.minY+30)
                        let first = max(0, Int(floor((elapsed-0.2)/0.04))), last = Int(floor(elapsed/0.04))
                        for emission in first...last {
                            let t = (elapsed-Double(emission)*0.04)/0.2
                            guard t >= 0 && t <= 1 else { continue }
                            let to = CGPoint(x: rect.midX+Double(emission%7-3)*rect.width*0.09, y: rect.maxY)
                            let x = from.x+(to.x-from.x)*t, y = from.y+(to.y-from.y)*t
                            var packet = Path(); packet.move(to: CGPoint(x: x-(to.x-from.x)*0.04, y: y-(to.y-from.y)*0.04))
                            packet.addLine(to: CGPoint(x: x,y: y))
                            ctx.stroke(packet, with: .color(opticalColor([channel]).opacity(0.85)), lineWidth: 1.8)
                        }
                    }
                }
                DigitalFilterPlane(fraction: OpticalFilmMotion.filledFraction(injector.fraction),
                    color: opticalColor(injector.formingChannels), age: age, size: rect.size)
                    .scaleEffect(x: 1, y: reveal ? 1 : 0.03)
                    .opacity(reveal ? 1 : 0)
                    .position(x: rect.midX, y: rect.midY)
            }
        }.allowsHitTesting(false)
            .onAppear { withAnimation(.easeOut(duration: 0.22)) { reveal = panelOpen } }
            .onChange(of: panelOpen) { value in withAnimation(.easeOut(duration: value ? 0.22 : 0.16)) { reveal = value } }
    }
}

private struct DigitalFilterPlane: View {
    let fraction: Double
    let color: Color
    let age: Double?
    let size: CGSize
    var body: some View {
        let scale = OpticalFilmGeometry.scale(age: age)
        let backing = age.map { max(0,1-$0/0.08) } ?? 1
        ZStack(alignment: .bottomTrailing) {
            Canvas { ctx, size in
                let full = CGRect(origin: .zero,size: size), height = size.height*fraction, top = size.height-height
                // Neutral opaque assembly backing prevents the old applied filter contaminating a new color.
                ctx.fill(Path(full), with: .color(Color(red: 8/255, green: 11/255, blue: 16/255).opacity(backing)))
                let formed = CGRect(x: 0,y: top,width: size.width,height: height)
                ctx.fill(Path(formed), with: .color(color.opacity(age == nil ? 0.32 : 0.14)))
                var film = ctx; film.clip(to: Path(formed))
                for row in stride(from: 0.0, to: size.height, by: 3) {
                    film.fill(Path(CGRect(x: 0,y: row,width: size.width,height: 1)), with: .color(color.opacity(0.23*backing)))
                }
                for column in 0..<16 {
                    film.fill(Path(CGRect(x: Double(column)*size.width/16,y: 0,width: 0.5,height: size.height)), with: .color(color.opacity(0.10*backing)))
                }
                let edgeFade = 1-min(1,max(0,(age ?? 0)/OpticalInjector.passDuration))
                ctx.stroke(Path(full.insetBy(dx: 0.5,dy: 0.5)), with: .color(.white.opacity(0.38*edgeFade)), lineWidth: 0.7)
                if fraction > 0 && age == nil {
                    ctx.fill(Path(CGRect(x: 0,y: top,width: size.width,height: 1.5)), with: .color(color.opacity(0.9)))
                    ctx.fill(Path(CGRect(x: size.width*0.34,y: top,width: size.width*0.32,height: 0.65)), with: .color(.white.opacity(0.8)))
                }
            }.frame(width: size.width,height: size.height).scaleEffect(scale)
            if age == nil && fraction > 0 {
                Text(String(format: "%.0f%%",fraction*100)).font(.system(size: 11,design: .monospaced))
                    .offset(x: 42)
            }
        }.frame(width: size.width,height: size.height)
    }
}
