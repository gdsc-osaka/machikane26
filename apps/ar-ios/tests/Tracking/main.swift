import Foundation

var total = 0
func check(_ condition: @autoclosure () -> Bool, _ label: String) {
    total += 1
    guard condition() else { print("FAIL: \(label)"); exit(1) }
}
func near(_ a: Float, _ b: Float) -> Bool { abs(a-b) < 0.000001 }

// The production badge uses this same counter and resets it on inactive/background.
var prizmTaps = PrizmTapSequence()
for i in 0..<6 { check(!prizmTaps.record(at: Double(i) * 0.1), "first six Prizm taps do not open debug") }
check(prizmTaps.record(at: 0.6), "seventh Prizm tap opens debug")
check(!prizmTaps.record(at: 0.7), "opening resets the counter")
prizmTaps.reset()
for i in 0..<6 { check(!prizmTaps.record(at: 10 + Double(i) * 0.1), "timeout sequence below threshold") }
check(!prizmTaps.record(at: 12.5), "two-second gap restarts instead of opening")
for i in 1...5 { check(!prizmTaps.record(at: 12.5 + Double(i) * 0.1), "restarted sequence below threshold") }
check(prizmTaps.record(at: 13.1), "new seventh tap opens after timeout")
for i in 0..<6 { check(!prizmTaps.record(at: 20 + Double(i) * 0.1), "lifecycle sequence below threshold") }
prizmTaps.reset() // Production view calls this for every non-active scene phase.
check(!prizmTaps.record(at: 20.6), "inactive reset prevents seventh tap from opening")
check(!prizmTaps.record(at: .nan), "invalid time resets rather than opening")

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

// This policy is used by the real coordinator for ARKit interruption callbacks,
// inactive/foreground notifications and explicit reset (no timer-driven restart).
var interruption = ARInterruptionGate()
check(!interruption.begin(phase: .detached), "late detached interruption ignored")
check(!interruption.begin(phase: .paused), "late paused interruption ignored")
check(interruption.begin(phase: .running), "running session may be interrupted")
check(!interruption.begin(phase: .running), "duplicate interruption is idempotent")
check(interruption.isInterrupted, "inactive and foreground must wait while interrupted")
check(interruption.deferResetIfInterrupted(), "explicit reset deferred during interruption")
check(!interruption.consumeResetIfReady(isActive: true), "foreground cannot reset before interruption ends")
check(interruption.end(), "accepted interruption can end")
check(!interruption.end(), "duplicate interruption end is ignored")
check(!interruption.isInterrupted, "ARKit interruption end opens recovery")
check(!interruption.consumeResetIfReady(isActive: false), "reset waits in background")
check(interruption.deferResetIfInterrupted(), "additional reset stays deferred until foreground")
check(interruption.consumeResetIfReady(isActive: true), "one reset is consumed after foreground")
check(!interruption.consumeResetIfReady(isActive: true), "reset is not duplicated")
check(!interruption.deferResetIfInterrupted(), "ordinary reset is immediate")
check(interruption.begin(phase: .running), "second interruption accepted")
interruption.end()
check(!interruption.consumeResetIfReady(isActive: true), "ordinary automatic recovery never resets tracking")
check(interruption.begin(phase: .running), "third interruption accepted")
check(interruption.deferResetIfInterrupted(), "third interruption queues reset")
interruption.clear()
check(!interruption.isInterrupted && !interruption.hasDeferredReset, "detach or fatal error clears pending work")
check(!interruption.end(), "late end after fatal error cannot request a restart")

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
