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
