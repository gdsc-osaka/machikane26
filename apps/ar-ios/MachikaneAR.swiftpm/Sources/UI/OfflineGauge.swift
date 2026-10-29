import SwiftUI

/// Adopted progress HUD: milestones, current tip and a hatched loss region share one timeline.
struct OfflineGauge: View {
    @ObservedObject var session: ProductionSession
    var body: some View {
        let value=max(0,min(100,session.displayProgress)),loss=max(0,session.peakProgress-value)
        let slipping=loss>0.05 && !session.isPeeling,done=session.communication.completedSteps==3
        let color:Color=slipping ? .orange : done ? Color(red:0.77,green:1,blue:0.95) : .cyan
        VStack(spacing:9) {
            HStack {
                Text(done ? "SCAN COMPLETE" : session.isPeeling ? "スキャン中 · 光粒子を回収" : slipping ? "角度調整中 · 進捗スリップ" : "角度を合わせてスキャン")
                    .font(.system(size:11,weight:.medium)).foregroundStyle(color)
                Spacer()
                Text(String(format:"%.1f%%",value)).font(.system(size:18,weight:.medium,design:.monospaced))
            }
            GeometryReader { g in
                Canvas { c,size in
                    let y=size.height/2,fill=size.width*value/100,peak=size.width*session.peakProgress/100
                    c.fill(Path(CGRect(x:0,y:y-3,width:size.width,height:6)),with:.color(.cyan.opacity(0.12)))
                    c.fill(Path(CGRect(x:0,y:y-3,width:fill,height:6)),with:.linearGradient(.init(colors:[.cyan.opacity(0.35),color,.white]),startPoint:.zero,endPoint:CGPoint(x:max(1,fill),y:0)))
                    if peak>fill {
                        c.fill(Path(CGRect(x:fill,y:y-3,width:peak-fill,height:6)),with:.color(.orange.opacity(0.12)))
                        var stripes=Path();var x=fill
                        while x<peak { stripes.move(to:CGPoint(x:x,y:y+3));stripes.addLine(to:CGPoint(x:min(peak,x+4),y:y-3));x+=6 }
                        c.stroke(stripes,with:.color(.orange.opacity(0.65)),lineWidth:1)
                    }
                    var markers=Path()
                    for percent:CGFloat in [35,65,100] { let x=size.width*percent/100;markers.move(to:CGPoint(x:x,y:y-6));markers.addLine(to:CGPoint(x:x,y:y+6)) }
                    c.stroke(markers,with:.color(.white.opacity(0.5)),lineWidth:0.7)
                    c.fill(Path(CGRect(x:fill-1,y:y-6,width:2,height:12)),with:.color(color))
                }
            }.frame(height:12)
            HStack {
                Text(loss>0.05 ? String(format:"LOSS −%.1f%%",loss) : done ? "ALL LAYERS ACQUIRED" : "VECTOR LOCKED")
                Spacer();Text("35 / 65 / 100")
            }.font(.system(size:9,design:.monospaced)).foregroundStyle(color.opacity(0.7))
        }
    }
}
