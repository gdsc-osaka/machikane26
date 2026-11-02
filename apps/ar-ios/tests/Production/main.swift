import Foundation
var total = 0
func check(_ condition: @autoclosure () -> Bool, _ label: String) {
    total += 1
    guard condition() else { print("FAIL: \(label)"); exit(1) }
}
func selected(_ channels: [OpticalChannel]) -> OpticalSelection {
    var s = OpticalSelection(); for c in channels { s.toggle(c) }; return s
}
func scan(_ step: Int, _ colors: [OpticalChannel], _ yaw: Float, _ el: Float = 45,
          age: Double? = 0.1, tracking: Bool = true, floor: Bool = true,
          online: Bool = true, unlocked: Bool = true, busy: Bool = false) -> ProductionScanDecision {
    let pressedAt = Date(timeIntervalSince1970:10000)
    return ProductionScanGate.evaluate(step: step, selection: selected(colors), yaw: yaw, elevation: el,
        observedAt: age.map { pressedAt.addingTimeInterval(-$0) }, pressedAt: pressedAt,
        tracking: tracking, floorAvailable: floor, online: online, unlocked: unlocked, animating: busy)
}
check(selected([]).filter == MarkerFilter.none, "empty is OFF")
check(selected([.red,.blue]).filter == .purple, "red+blue purple")
for mask in 0..<16 {
 let channels = OpticalChannel.allCases.enumerated().compactMap { mask & (1 << $0.offset) != 0 ? $0.element : nil }
 let valid = channels.count <= 1 || Set(channels) == Set([OpticalChannel.red,.blue])
 check((selected(channels).filter != nil) == valid, "all 16 mixtures \(mask)")
}
for (step,colors,yaw) in [(0,[OpticalChannel.blue],Float(90)),(1,[.red],135),(2,[.red,.blue],135)] {
 check(scan(step,colors,yaw) == .accepted(step: step+1), "centre \(step)")
 for dy: Float in [-15,15] { for de: Float in [-12,12] {
   check(scan(step,colors,yaw+dy,45+de) == .accepted(step: step+1), "inclusive tolerance \(step)")
 }}
 check(scan(step,colors,yaw+15.01) == .wrongAngle, "outside yaw")
 check(scan(step,colors,yaw,57.01) == .wrongAngle, "outside elevation")
}
check(scan(2,[.red,.blue],135) == .accepted(step:3), "purple 135° is accepted")
check(scan(2,[.red,.blue],210) == .wrongAngle, "previous purple 210° is rejected")
check(scan(0,[.blue],90,age:0.5) == .accepted(step:1), "500ms inclusive")
for age: Double in [-0.001,0.5001,.infinity,.nan] { check(scan(0,[.blue],90,age:age) == .staleTracking, "stale/future/nonfinite") }
check(scan(0,[.blue],.nan) == .staleTracking,"nonfinite yaw")
check(scan(0,[.blue],90,age:nil) == .staleTracking,"no observation")
check(scan(0,[.blue],90,tracking:false) == .staleTracking,"lost tracking")
check(scan(0,[.blue],90,floor:false) == .staleTracking,"no floor")
check(scan(0,[.blue],90,online:false) == .offline,"offline")
check(scan(0,[.blue],90,unlocked:false) == .locked,"locked")
check(scan(0,[.blue],90,busy:true) == .busy,"duplicate scan")
check(scan(0,[.red,.green],90) == .invalidMixture,"invalid mixture")
check(scan(0,[],90) == .wrongFilter,"OFF cannot pass")
check(scan(3,[.blue],90) == .completed,"completed guard")
let oldUITick = Date(timeIntervalSince1970:10000)
let nextARFrame = oldUITick.addingTimeInterval(0.015)
let buttonEvent = oldUITick.addingTimeInterval(0.020)
check(ProductionScanGate.evaluate(step:0,selection:selected([.blue]),yaw:90,elevation:45,
    observedAt:nextARFrame,pressedAt:buttonEvent,tracking:true,floorAvailable:true,online:true,unlocked:true,animating:false) == .accepted(step:1),
    "AR frame newer than UI clock is fresh at the actual button event")
check(ProductionScanGate.evaluate(step:0,selection:selected([.blue]),yaw:90,elevation:45,
    observedAt:buttonEvent.addingTimeInterval(0.01),pressedAt:buttonEvent,tracking:true,floorAvailable:true,online:true,unlocked:true,animating:false) == .staleTracking,
    "genuinely future observation still rejected")
let t = Date(timeIntervalSince1970:1000)
var injection = OpticalInjector()
injection.setHeld([.red],at:t)
check(injection.tick(at:t.addingTimeInterval(1.0)) == nil,"no early apply")
injection.setHeld([],at:t.addingTimeInterval(1.0))
check(injection.tick(at:t.addingTimeInterval(1.31)) == nil && injection.fraction == 0,"early release drains")
injection.setHeld([.red],at:t.addingTimeInterval(2))
check(injection.tick(at:t.addingTimeInterval(3.36)) == nil,"formed plane has not crossed camera yet")
check(injection.tick(at:t.addingTimeInterval(3.84))?.filter == .red,"plane crossing auto applies red")
check(injection.tick(at:t.addingTimeInterval(4)) == nil,"100 percent commits once")
injection.setHeld([],at:t.addingTimeInterval(4))
injection.setHeld([.blue],at:t.addingTimeInterval(5))
check(injection.fraction == 0,"every new gesture begins at zero")
check(injection.tick(at:t.addingTimeInterval(6.36)) == nil,"blue forming")
check(injection.tick(at:t.addingTimeInterval(6.84))?.filter == .blue,"blue never inherits applied red")
injection.setHeld([],at:t.addingTimeInterval(7))
injection.setHeld([.red],at:t.addingTimeInterval(8))
_ = injection.tick(at:t.addingTimeInterval(9.3))
injection.setHeld([.red,.blue],at:t.addingTimeInterval(9.3))
check(injection.fraction == 0,"chord change cannot steal nearly completed single color")
check(injection.tick(at:t.addingTimeInterval(9.5)) == nil,"chord must be held for full duration")
check(injection.tick(at:t.addingTimeInterval(10.66)) == nil,"purple forms before passing")
check(injection.tick(at:t.addingTimeInterval(11.14))?.filter == .purple,"two-finger hold applies purple after crossing")
injection.setHeld([.blue],at:t.addingTimeInterval(11.2))
check(injection.tick(at:t.addingTimeInterval(13)) == nil,"first finger release cannot reapply remaining blue")
injection.cancel()
check(injection.held.isEmpty && injection.fraction == 0,"background/reset cancels hold")
let redTransmission = OpticalColorant.transmission(.red)
let blueTransmission = OpticalColorant.transmission(.blue)
let purpleTransmission = OpticalColorant.transmission(Set([OpticalChannel.red,.blue]))
check(purpleTransmission == redTransmission * blueTransmission,"subtractive product")
check(purpleTransmission.x <= redTransmission.x && purpleTransmission.z <= blueTransmission.z,"mix does not add light")
check(purpleTransmission.x > purpleTransmission.y && purpleTransmission.z > purpleTransmission.y,"virtual colorant overlap is purple")
let blueCue = OpticalColorant.displayColor([.blue]), redCue = OpticalColorant.displayColor([.red])
check(blueCue.z > blueCue.y && blueCue.y > blueCue.x*3,"blue assembly must read blue rather than violet")
check(redCue.x > redCue.y*3 && redCue.x > redCue.z*3,"red assembly must read red rather than pink")
check(OpticalFilmMotion.filledFraction(0.1) == 0,"first packet arrives before any film is deposited")
check(OpticalFilmMotion.filledFraction(1) == 1,"upward deposition still completes within the 1.35 second hold")
check(OpticalFilmMotion.filledFraction(.nan) == 0,"nonfinite progress cannot form a screen filter")
let quarterFilm = OpticalFilterPass(target: .blue, formedFraction: 0.25).normalizedRegion(at: t)!
check(abs(quarterFilm.x-0.37)<0.00001 && abs(quarterFilm.z-0.63)<0.00001,"formed film keeps its horizontal aperture")
check(abs(quarterFilm.y-0.525)<0.00001 && abs(quarterFilm.w-0.59)<0.00001,"only the bottom quarter receives the new filter")
check(OpticalFilterPass(target: .blue,formedFraction: 0).normalizedRegion(at: t) == nil,"zero deposition has no dark window or filter region")
let crossing = OpticalFilterPass(target: .blue, completedAt: t)
check(crossing.halfExtent(at: t.addingTimeInterval(-0.01)) == nil,"future pass cannot affect the scene")
let covered = crossing.normalizedRegion(at: t.addingTimeInterval(0.4))!
check(covered.x <= 0 && covered.y <= 0 && covered.z >= 1 && covered.w >= 1,"new color covers the whole viewport before logical commit")
check(crossing.halfExtent(at: t.addingTimeInterval(0.51)) == 1,"a newer AR frame cannot expire the new color back to the old color")
let ticket = ProductionPeelTicket(generation:2,sessionId:"s",teamId:"A",step:2,startedAt:t,fromProgress:31)
check(ticket.fraction(at:t.addingTimeInterval(0.44)) == 0,"lead-in")
check(abs(ticket.fraction(at:t.addingTimeInterval(1.85))-0.5)<0.00001,"peel halfway")
check(ticket.progress(at:t.addingTimeInterval(4)) == 65,"peel final progress")
check(ticket.isCurrent(generation:2,sessionId:"s",teamId:"A",completedStep:1),"current ticket")
check(!ticket.isCurrent(generation:3,sessionId:"s",teamId:"A",completedStep:1),"reset invalidates")
check(!ticket.isCurrent(generation:2,sessionId:"s",teamId:"B",completedStep:1),"team invalidates")
check(!ticket.isCurrent(generation:2,sessionId:"s",teamId:"A",completedStep:2),"staff advance invalidates")
func continuing(_ phase: String, online: Bool = true, unlocked: Bool = true) -> Bool {
    ProductionScanGate.canContinuePeel(ticket,generation:2,sessionId:"s",teamId:"A",completedStep:1,
        online:online,unlocked:unlocked,phase:phase)
}
check(continuing("INTERFERENCE"),"same active puzzle may finish its peel")
check(!continuing("FINAL_TRANSMISSION"),"transmission transition cancels old peel completion")
check(!continuing("FINISHED"),"finished phase cannot commit old peel")
check(!continuing("INTERFERENCE",online:false),"disconnect cancels old peel completion")
check(!continuing("INTERFERENCE",unlocked:false),"server relock cancels old peel completion")
check(!ProductionScanGate.canContinuePeel(ticket,generation:2,sessionId:"s",teamId:"A",completedStep:1,
    online:true,unlocked:true,phase:"INTERFERENCE",tracking:false),"tracking loss cancels old peel completion")
check(!ProductionScanGate.canContinuePeel(ticket,generation:2,sessionId:"s",teamId:"A",completedStep:1,
    online:true,unlocked:true,phase:"INTERFERENCE",floorAvailable:false),"lost floor cancels old peel completion")
check(!ProductionScanGate.canContinuePeel(ticket,generation:2,sessionId:"s",teamId:"A",completedStep:1,
    online:true,unlocked:true,phase:"INTERFERENCE",observedAt:t,now:t.addingTimeInterval(0.51)),"stale observation cancels old peel completion")
check(ProductionScanGate.canContinuePeel(ticket,generation:2,sessionId:"s",teamId:"A",completedStep:1,
    online:true,unlocked:true,phase:"INTERFERENCE",observedAt:t,now:t.addingTimeInterval(0.5)),"freshness boundary permits peel")
let callback = ProductionPresentationToken(generation:2,sessionId:"s",teamId:"A")
check(!callback.isCurrent(generation:3,sessionId:"s",teamId:"A"),"old rendered callback invalidated")
check(ProductionFloorConfiguration().widthMeters == 0.20,"confirmed 20cm width is the default")
check(!ProductionFloorConfiguration().isReady,"default does not assume a floor point")
check(!ProductionFloorConfiguration(widthMeters:.nan,pointId:"A-1").isReady,"bad width")
check(ProductionFloorConfiguration(widthMeters:0.3,pointId:"A-4").isReady,"explicit config")
let floorSuiteName = "production-floor-test-" + UUID().uuidString
let floorDefaults = UserDefaults(suiteName: floorSuiteName)!
floorDefaults.removePersistentDomain(forName: floorSuiteName)
check(ProductionFloorStore.load(defaults: floorDefaults) == nil,"new installation does not assume a floor point")
let automaticFloor = ProductionFloorStore.loadOrDefault(defaults: floorDefaults)
check(automaticFloor.isReady && automaticFloor.widthMeters == 0.20 && automaticFloor.pointId == "A-1" && automaticFloor.yawOffsetDegrees == 0,
    "new installation starts with the 20cm A-1 floor configuration")
let confirmedFloor = ProductionFloorConfiguration(widthMeters:0.24,pointId:"A-3",yawOffsetDegrees:90)
check(ProductionFloorStore.save(confirmedFloor,defaults:floorDefaults),"save confirmed floor")
check(ProductionFloorStore.load(defaults:floorDefaults) == confirmedFloor,"restore the exact confirmed size, point and direction")
check(ProductionFloorStore.loadOrDefault(defaults:floorDefaults) == confirmedFloor,"explicit floor settings override the automatic default")
let badFloor = ProductionFloorConfiguration(widthMeters:0,pointId:"A-1")
check(!ProductionFloorStore.save(badFloor,defaults:floorDefaults),"reject invalid saved width")
check(ProductionFloorStore.load(defaults:floorDefaults) == confirmedFloor,"invalid save does not overwrite confirmed floor")
floorDefaults.set(Data("not-json".utf8),forKey:ProductionFloorStore.key)
check(ProductionFloorStore.load(defaults:floorDefaults) == nil,"ignore corrupt floor data")
check(ProductionFloorStore.loadOrDefault(defaults:floorDefaults) == automaticFloor,"corrupt floor data falls back to the automatic default")
let missingPoint = ProductionFloorConfiguration(widthMeters:0.20,pointId:nil)
floorDefaults.set(try! JSONEncoder().encode(missingPoint),forKey:ProductionFloorStore.key)
check(ProductionFloorStore.load(defaults:floorDefaults) == nil,"ignore unconfirmed saved floor point")
floorDefaults.removePersistentDomain(forName: floorSuiteName)
let a = "2026-10-26T00:00:00.000Z", b = "2026-10-26T00:00:15.000Z", start = ProtocolDateFormatter.date(from:a)!
check(ProductionStopWaveClock.state(start:a,end:b,now:start.addingTimeInterval(-1)) == .waiting,"future stop wave")
check(ProductionStopWaveClock.state(start:a,end:b,now:start.addingTimeInterval(7)) == .playing(elapsed:7,duration:15),"resume position")
check(ProductionStopWaveClock.state(start:a,end:b,now:start.addingTimeInterval(15)) == .ended,"no replay after end")
check(ProductionStopWaveClock.state(start:nil,end:nil,now:start) == .idle,"transmission alone not playback")
print("Production logic: \(total)/\(total) passed")
