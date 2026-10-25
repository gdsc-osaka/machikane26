import SwiftUI

/// The callout follows the real projected mineral centre, not a fixed browser camera.
struct ProductionIdentificationView: View {
    @ObservedObject var tracking: GameState
    let completed: Bool
    let accepted: Bool
    let coordinates: CelestialCoordinates?
    var body: some View {
        GeometryReader { geometry in
            if completed, tracking.isObservationPoseValid, let p = tracking.productionScreenCentre,
               p.x >= 0, p.x <= 1, p.y >= 0, p.y <= 1 {
                let centre = CGPoint(x: Double(p.x)*geometry.size.width, y: Double(p.y)*geometry.size.height)
                let x = min(geometry.size.width-150,max(150,centre.x))
                let y = min(geometry.size.height-190,max(100,centre.y-120))
                Canvas { ctx, _ in
                    let ring = CGRect(x: centre.x-26,y: centre.y-26,width:52,height:52)
                    ctx.stroke(Path(ellipseIn:ring),with:.color(.cyan.opacity(accepted ? 0.65 : 0.25)),lineWidth:1)
                    var line = Path();line.move(to:CGPoint(x:centre.x,y:centre.y-28));line.addLine(to:CGPoint(x:x,y:y+35))
                    ctx.stroke(line,with:.color(.cyan.opacity(0.25)),lineWidth:0.7)
                }
                VStack(spacing:5) {
                    Text(accepted ? "CENTAURUS · 発信源同定" : "星図を照合しています")
                        .font(.caption.weight(.medium))
                    if accepted, let coordinates {
                        Text("RA \(coordinates.ra)h / DEC +\(coordinates.dec)°").font(.caption.monospaced())
                    } else if accepted { Text("座標情報を確認中").font(.caption2) }
                }.padding(12).background(.ultraThinMaterial,in:RoundedRectangle(cornerRadius:5))
                    .overlay(RoundedRectangle(cornerRadius:5).stroke(.cyan.opacity(0.35),lineWidth:0.7))
                    .position(x:x,y:y)
            }
        }.ignoresSafeArea().allowsHitTesting(false)
    }
}
