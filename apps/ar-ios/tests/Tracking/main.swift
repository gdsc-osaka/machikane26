import Foundation

var total = 0
func check(_ condition: @autoclosure () -> Bool, _ label: String) {
    total += 1
    guard condition() else { print("FAIL: \(label)"); exit(1) }
}
func near(_ a: Float, _ b: Float) -> Bool { abs(a-b) < 0.000001 }

// Attach, foreground and delayed retries may overlap; only one may run/reset the AR session.
var gate = ARStartGate()
check(gate.request() == nil, "cannot start detached")
gate.attach()
let first = gate.request()!
check(gate.request() == nil, "waiting does not allocate a second start")
check(gate.permits(first), "reserved retry permitted")
gate.pause()
check(!gate.permits(first), "pause cancels delayed retry")
check(!gate.started(first), "stale retry cannot mark running")
let resumed = gate.request()!
gate.failed(first)
check(gate.permits(resumed), "stale failure cannot cancel new reservation")
check(gate.started(resumed), "foreground starts fresh session")
check(gate.request() == nil, "foreground cannot reset running session")
check(!gate.started(resumed), "start reservation is single use")
gate.pause()
let reset = gate.request()!
gate.detach()
check(!gate.permits(reset), "detach cancels pending retry")
check(gate.request() == nil, "detached interruption-end cannot restart")
gate.attach()
let retry = gate.request()!
gate.failed(retry)
check(gate.phase == .idle && gate.request() != nil, "failed start is retryable")

// Screen sleep/wake: a camera that should be live but delivers no frames is restarted after the grace period.
let grace = ARCameraWatchdog.graceSeconds
var dog = ARCameraWatchdog(now: 0)
check(!dog.needsRestart(phase: .running, resumable: true, visible: true, frame: 1, at: 1), "first frame is progress")
check(!dog.needsRestart(phase: .running, resumable: true, visible: true, frame: 2, at: 1+grace*4), "advancing frames never restart")
check(!dog.needsRestart(phase: .running, resumable: true, visible: true, frame: 2, at: 1+grace*5-0.01), "frozen feed waits out grace")
check(dog.needsRestart(phase: .running, resumable: true, visible: true, frame: 2, at: 1+grace*5), "frozen running feed restarts")
check(!dog.needsRestart(phase: .running, resumable: true, visible: true, frame: 2, at: 1+grace*5+1), "restart attempts are rate limited")
dog = ARCameraWatchdog(now: 0)
check(!dog.needsRestart(phase: .paused, resumable: true, visible: false, frame: 2, at: 100), "asleep/inactive never restarts")
check(!dog.needsRestart(phase: .paused, resumable: true, visible: true, frame: 2, at: 101), "wake gets grace for didBecomeActive")
check(dog.needsRestart(phase: .paused, resumable: true, visible: true, frame: 2, at: 100+grace), "missed foreground restart recovered")
dog = ARCameraWatchdog(now: 0)
check(!dog.needsRestart(phase: .paused, resumable: false, visible: true, frame: nil, at: 100), "session error waits for operator")
for phase in [ARStartGate.Phase.detached, .idle, .waiting] {
    check(!dog.needsRestart(phase: phase, resumable: true, visible: true, frame: nil, at: 200), "\(phase) is not watched")
}
dog.restarted(at: 300)
check(!dog.needsRestart(phase: .running, resumable: true, visible: true, frame: nil, at: 300+grace-0.01), "new run gets grace before first frame")
check(dog.needsRestart(phase: .running, resumable: true, visible: true, frame: nil, at: 300+grace), "run that never delivers restarts")

let image = UUID(), world = UUID(), unrelated = UUID(), reacquired = UUID()
var floor = FloorTrackingState()
check(!floor.canCorrect, "no correction before placement")
floor.observeImage(image)
check(!floor.canCorrect, "image only is not world placement")
floor.placedWorld(world)
check(floor.canCorrect, "placed and observed can correct")
check(floor.remove(unrelated) == .unrelated && floor.canCorrect, "other image removal cannot disrupt floor")
check(floor.remove(image) == .imageLost, "current image loss recognized")
check(floor.worldAnchorID == world && !floor.canCorrect, "lost image retains world but stops correction")
floor.observeImage(reacquired)
check(floor.canCorrect, "fresh image observation resumes correction")
check(floor.remove(image) == .unrelated && floor.canCorrect, "late old image removal preserves reacquired image")
check(floor.remove(world) == .worldLost, "world removal recognized")
check(floor.worldAnchorID == nil && floor.usableImageID == nil && !floor.canCorrect, "world loss clears all placement dependencies")
floor.placedWorld(UUID())
check(!floor.canCorrect, "world replacement cannot reuse old image pose")
floor.observeImage(image)
floor.invalidateImage()
check(!floor.canCorrect && floor.worldAnchorID != nil, "limited tracking discards image without deleting world")
floor.clearPlacement()
check(floor.worldAnchorID == nil, "reset clears world")

let zero = SIMD3<Float>(repeating: 0), target = SIMD3<Float>(0.1,0,0)
check(FloorCorrection.next(current: zero,target: target,speed: 0.0399) == zero, "stillness freezes correction")
check(FloorCorrection.next(current: zero,target: target,speed: 0.04) == zero, "POC08 speed boundary is continuous")
check(near(FloorCorrection.next(current: zero,target: SIMD3(0.02,0,0),speed: 0.22).x,0.0012), "POC08 6 percent gain")
check(near(FloorCorrection.next(current: zero,target: SIMD3(0.02,0,0),speed: 0.13).x,0.0006), "POC08 speed-scaled half gain")
check(near(FloorCorrection.next(current: zero,target: target,speed: 5).x,0.003), "fast movement capped at 3mm per frame")
check(FloorCorrection.next(current: zero,target: SIMD3(0.35,0,0),speed: 1) == zero, "35cm outlier rejected inclusive")
check(FloorCorrection.next(current: zero,target: SIMD3(0.3,0.3,0),speed: 1) == zero, "outlier check uses 3D magnitude")
check(FloorCorrection.next(current: zero,target: SIMD3(0.0005,0,0),speed: 1) == zero, "submillimetre jitter ignored")
let diagonal = FloorCorrection.next(current: zero,target: SIMD3(0.1,0,0.1),speed: 1)
check(near(sqrt(diagonal.x*diagonal.x+diagonal.z*diagonal.z),0.003) && near(diagonal.x,diagonal.z), "3mm cap preserves direction")
for bad: Float in [.nan, .infinity, -.infinity] {
    check(FloorCorrection.next(current: zero,target: target,speed: bad) == zero, "nonfinite speed ignored")
    check(FloorCorrection.next(current: zero,target: SIMD3(bad,0,0),speed: 1) == zero, "nonfinite pose ignored")
}
var offset = zero
for _ in 0..<600 { offset = FloorCorrection.next(current: offset,target: target,speed: 0.22) }
check(offset.x <= target.x && abs(target.x-offset.x) <= 0.0005, "correction converges without overshoot")
check(FloorCorrection.next(current: offset,target: SIMD3(-0.1,0,0),speed: 0) == offset, "stopping freezes accumulated correction")
print("PASS: \(total) floor tracking/lifecycle checks")
