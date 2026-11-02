import Foundation

/// Advances the opening only while AR has a valid observation pose.
struct OpeningProgressClock {
    private(set) var elapsed: TimeInterval = 0
    private var previousFrame: TimeInterval?

    /// A restored puzzle or finale must not replay the first observation.
    static func shouldSkip(finalPuzzleStep: Int, visualMode: Int) -> Bool {
        finalPuzzleStep > 0 || visualMode >= 4
    }

    mutating func update(timestamp: TimeInterval, tracking: Bool, skip: Bool = false) -> TimeInterval {
        if skip {
            elapsed = 6.5
            previousFrame = nil
        } else if tracking && timestamp.isFinite {
            if let previous = previousFrame, timestamp >= previous {
                elapsed = min(6.5, elapsed + timestamp - previous)
            }
            previousFrame = timestamp
        } else {
            previousFrame = nil
        }
        return elapsed
    }

    mutating func reset() {
        elapsed = 0
        previousFrame = nil
    }
}

/// Local presentation only; never changes server progress or puzzle state.
/// While the prism is disrupted, hide its contents until the existing
/// noise-clearing effect has completed, then replay the opening once.
struct InterferencePrismPresentation {
    private enum Phase { case normal, hidden, revealed }
    private var phase: Phase = .normal
    static let clearDuration: Double = 3.6

    static func hidesContents(mode: Int, elapsed: Double) -> Bool {
        mode == 1 || (mode == 2 && (!elapsed.isFinite || elapsed < clearDuration))
    }

    mutating func update(mode: Int, elapsed: Double, finalPuzzleStep: Int) -> (hidden: Bool, replayOpening: Bool) {
        if mode == 1 { phase = .hidden; return (true, false) }
        if mode == 2 {
            if phase == .normal { phase = .hidden }
            if Self.hidesContents(mode: mode, elapsed: elapsed) { return (true, false) }
            if phase == .hidden {
                phase = .revealed
                return (false, finalPuzzleStep == 0)
            }
            return (false, false)
        }
        let replay = phase == .hidden && finalPuzzleStep == 0 && mode < 4
        phase = .normal
        return (false, replay)
    }

    mutating func reset() { phase = .normal }
}
