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
        OpticalFilmMotion.scale(at: age ?? 0)
    }
    static func rect(in size: CGSize, age: Double? = nil) -> CGRect {
        let factor = scale(age: age), w = size.width * 0.26 * factor, h = size.height * 0.26 * factor
        return CGRect(x: (size.width-w)/2, y: size.height*0.46-h/2, width: w, height: h)
    }
}

/// While a new plane passes, remove the previous screen tint beneath it, rather than stacking colors.
struct OpticalPassMask: View {
    let presentation: OpticalFilterPass?
    let now: Date
    var incoming = false
    var body: some View {
        GeometryReader { geometry in
            Path { path in
                if !incoming { path.addRect(CGRect(origin: .zero, size: geometry.size)) }
                if let region = presentation?.normalizedRegion(at: now) {
                    path.addRect(CGRect(x: region.x*geometry.size.width,y: region.y*geometry.size.height,
                        width: (region.z-region.x)*geometry.size.width,height: (region.w-region.y)*geometry.size.height))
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
    var body: some View {
        GeometryReader { geometry in
            let rect = OpticalFilmGeometry.rect(in: geometry.size)
            let filled = OpticalFilmMotion.filledFraction(injector.fraction)
            let age = injector.completedAt.map { max(0, now.timeIntervalSince($0)) }
            let passing = age.map { $0 < OpticalInjector.passDuration } ?? false
            let color = opticalColor(injector.formingChannels)
            Canvas { ctx, size in
                if age == nil && panelOpen && !injector.held.isEmpty {
                    OpticalFilmVFX.supply(&ctx, nodes: nodes, rect: rect, held: injector.held,
                        elapsed: injector.fraction*1.35, filled: filled)
                }
                if passing {
                    OpticalFilmVFX.prism(&ctx, rect: OpticalFilmGeometry.rect(in: size,age: age), color: color, age: age ?? 0)
                } else if age == nil && filled > 0 {
                    OpticalFilmVFX.assemble(&ctx, rect: rect, filled: filled, color: color, time: now.timeIntervalSince1970)
                }
            }
            if age == nil && filled > 0 {
                Text(String(format: "%.0f%%",filled*100)).font(.system(size: 11,design: .monospaced))
                    .position(x: rect.maxX+26,y: rect.maxY-6)
            }
        }.allowsHitTesting(false)
    }
}

/// Finite gesture-driven optical effects; no empty window, idle particles, or random telemetry.
private enum OpticalFilmVFX {
    static func line(_ ctx: inout GraphicsContext, _ a: CGPoint, _ b: CGPoint, _ color: Color, _ width: Double = 1) {
        var path = Path(); path.move(to: a); path.addLine(to: b)
        ctx.stroke(path, with: .color(color), lineWidth: width)
    }
    static func assemble(_ ctx: inout GraphicsContext, rect: CGRect, filled: Double, color: Color, time: Double) {
        let top = rect.maxY-rect.height*filled
        var material = ctx
        material.clip(to: Path(CGRect(x: rect.minX,y: top,width: rect.width,height: rect.maxY-top)))
        // Only deposited optical facets are drawn; the real newly filtered AR scene is underneath.
        for row in 0..<18 { for column in 0..<24 {
            let arrival = max(0,min(1,(filled-Double(17-row)/18)*18))
            guard arrival > 0 else { continue }
            let flash = pow(1-arrival,2), w = rect.width/24, h = rect.height/18
            let cell = CGRect(x: rect.minX+Double(column)*w,y: rect.minY+Double(row)*h,width: w,height: h)
            material.fill(Path(cell.insetBy(dx: 0.7,dy: 0.7)), with: .color(color.opacity((0.045+0.28*flash)*arrival)))
            if (row+column)%3 == 0 {
                line(&material,CGPoint(x: cell.minX+2,y: cell.maxY-2),CGPoint(x: cell.maxX-2,y: cell.maxY-2),color.opacity(0.13*arrival),0.65)
            }
        }}
        for y in stride(from: top,to: rect.maxY,by: 3) {
            line(&material,CGPoint(x: rect.minX,y: y),CGPoint(x: rect.maxX,y: y),color.opacity(0.055),0.7)
        }
        var glow = ctx; glow.addFilter(.shadow(color: color.opacity(0.65),radius: 5))
        line(&glow,CGPoint(x: rect.minX,y: top),CGPoint(x: rect.maxX,y: top),color.opacity(0.2),7)
        line(&glow,CGPoint(x: rect.minX,y: top),CGPoint(x: rect.maxX,y: top),color.opacity(0.9),2)
        for i in 0..<4 {
            let width = Double(rect.width)
            let offset = (time*180+Double(i)*width/4).truncatingRemainder(dividingBy: width)
            let x = rect.minX+CGFloat(offset)
            line(&ctx,CGPoint(x: x,y: top),CGPoint(x: min(rect.maxX,x+18),y: top),.white.opacity(0.85),0.8)
        }
        ctx.stroke(Path(CGRect(x: rect.minX,y: top,width: rect.width,height: rect.maxY-top)),with: .color(color.opacity(0.6)),lineWidth: 0.8)
    }
    static func supply(_ ctx: inout GraphicsContext, nodes: CGRect, rect: CGRect, held: Set<OpticalChannel>, elapsed: Double, filled: Double) {
        let front = rect.maxY-rect.height*filled, last = Int(floor(elapsed/0.024))
        for channel in held {
            let index = OpticalChannel.allCases.firstIndex(of: channel) ?? 0
            let from = CGPoint(x: nodes.minX+nodes.width*(Double(index)+0.5)/4,y: nodes.minY+30)
            let color = opticalColor([channel]), pulse = min(1,max(0,elapsed/0.12)), radius = 22+12*pulse
            ctx.stroke(Path(ellipseIn: CGRect(x: from.x-radius,y: from.y-radius,width: radius*2,height: radius*2)),with: .color(color.opacity(0.6*(1-pulse))),lineWidth: 2)
            var glow = ctx; glow.addFilter(.shadow(color: color.opacity(0.5),radius: 4))
            for emission in max(0,last-16)...last {
                let age = elapsed-Double(emission)*0.024, t = age/0.2
                let to = CGPoint(x: rect.minX+rect.width*(0.08+Double((emission*7)%19)/22),y: front)
                let control = CGPoint(x: from.x+(to.x-from.x)*0.55+sin(Double(emission)*1.7)*20,y: from.y-(from.y-to.y)*0.30)
                func point(_ u: Double) -> CGPoint {
                    CGPoint(x: (1-u)*(1-u)*from.x+2*(1-u)*u*control.x+u*u*to.x,
                        y: (1-u)*(1-u)*from.y+2*(1-u)*u*control.y+u*u*to.y)
                }
                if t >= 0 && t <= 1 {
                    line(&glow,point(max(0,t-0.12)),point(t),color.opacity(0.85),2)
                    line(&ctx,point(max(0,t-0.035)),point(t),.white.opacity(0.85),0.85)
                } else if age < 0.34 && filled > 0 {
                    let q = (age-0.2)/0.14, a = (1-q)*0.6, rx = 2+q*10, ry = 1+q*3
                    ctx.stroke(Path(ellipseIn: CGRect(x: to.x-rx,y: to.y-ry,width: rx*2,height: ry*2)),with: .color(color.opacity(a)),lineWidth: 0.7)
                    line(&ctx,CGPoint(x: to.x-q*12,y: to.y-2),CGPoint(x: to.x+q*12,y: to.y-2),color.opacity(a),0.8)
                }
            }
        }
    }
    static func prism(_ ctx: inout GraphicsContext, rect: CGRect, color: Color, age: Double) {
        if age < 0.12 {
            let t = age/0.12, x = rect.minX-rect.width*0.6+t*rect.width*2.2, band = rect.width*0.1, slope = rect.height*0.6
            var glass = ctx; glass.clip(to: Path(rect))
            var glare = Path(); glare.move(to: CGPoint(x: x,y: rect.minY))
            glare.addLine(to: CGPoint(x: x+band,y: rect.minY)); glare.addLine(to: CGPoint(x: x+band-slope,y: rect.maxY))
            glare.addLine(to: CGPoint(x: x-slope,y: rect.maxY)); glare.closeSubpath()
            glass.fill(glare,with: .color(.white.opacity((1-t)*0.09)))
            for i in 1...3 {
                let shrink = Double(i)*6*(1-t)
                ctx.stroke(Path(rect.insetBy(dx: shrink,dy: shrink)),with: .color(color.opacity((1-t)*0.12/Double(i))),lineWidth: 0.7)
            }
        }
        let rims: [(Double,Double,Double)] = [(3,0.16,5),(0,0.85,1.6),(-2,0.6,0.8),(-7,0.15,1)]
        for (pad,alpha,width) in rims {
            ctx.stroke(Path(rect.insetBy(dx: -pad,dy: -pad)),with: .color((pad == -2 ? Color.white : color).opacity(alpha)),lineWidth: width)
        }
        let lock = max(0,1-age/0.13), n = rect.width*0.24
        if lock > 0 {
            var glow = ctx; glow.addFilter(.shadow(color: color.opacity(0.8),radius: 10))
            for x in [rect.minX,rect.maxX] { for y in [rect.minY,rect.maxY] {
                line(&glow,CGPoint(x: x,y: y),CGPoint(x: x+(x == rect.minX ? n : -n),y: y),.white.opacity(lock),2)
            }}
        }
        let tail = 9+40*min(1,age/0.3)
        for x in [rect.minX,rect.maxX] { for y in [rect.minY,rect.maxY] {
            line(&ctx,CGPoint(x: x,y: y),CGPoint(x: x+(x == rect.minX ? tail : -tail)*0.3,y: y+(y == rect.minY ? tail : -tail)),color.opacity(0.35),1)
        }}
    }
}
