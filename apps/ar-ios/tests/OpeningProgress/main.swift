import Foundation

func check(_ value: Double, _ expected: Double, _ message: String) {
    precondition(abs(value - expected) < 0.0001, message)
}

var clock = OpeningProgressClock()
precondition(!OpeningProgressClock.shouldSkip(finalPuzzleStep: 0, visualMode: 0), "initial observation plays the scan")
precondition(OpeningProgressClock.shouldSkip(finalPuzzleStep: 1, visualMode: 0), "restored puzzle step skips the scan")
precondition(OpeningProgressClock.shouldSkip(finalPuzzleStep: 0, visualMode: 4), "restored identification skips the scan")
check(clock.update(timestamp: 10, tracking: true), 0, "first frame starts the clock")
check(clock.update(timestamp: 11, tracking: true), 1, "tracked frames advance the opening")
check(clock.update(timestamp: 12, tracking: false), 1, "tracking loss pauses the opening")
check(clock.update(timestamp: 20, tracking: true), 1, "resuming does not count lost time")
check(clock.update(timestamp: 21, tracking: true), 2, "resumed frames advance the opening")
check(clock.update(timestamp: .nan, tracking: true), 2, "invalid time pauses the opening")
check(clock.update(timestamp: 100, tracking: true), 2, "invalid time cannot cause a jump")
check(clock.update(timestamp: 101, tracking: true, skip: true), 6.5, "later stages skip the opening")
clock.reset()
check(clock.update(timestamp: 200, tracking: true), 0, "new placement resets the opening")
check(clock.update(timestamp: 210, tracking: true), 6.5, "opening duration is capped")
print("PASS: opening tracking clock")
