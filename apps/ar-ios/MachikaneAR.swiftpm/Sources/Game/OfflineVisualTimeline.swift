import Foundation

public struct OfflineVisualSample: Equatable, Codable {
    public var mode: Int = 0
    public var elapsed: Double = 0
    public var chartTime: Double = -1
    public var contamination: Double = 0
    public var cleanRadius: Double = -0.04
    public var resonanceDistance: Double = 0
    public var resonanceStrength: Double = 0
    /// Negative when no final SCAN is in progress; 0...1 follows 65...100%.
    public var finalScanProgress: Double = -1
    public init() {}
}

/// Seconds from the adopted opening/finale timelines; independent of AR camera movement.
public enum OfflineVisualTimeline {
    /// Keep the identification annotations just long enough to hand over to the
    /// opening HUD, then stop the chart rather than rendering it behind the HUD.
    public static func identificationOpacity(mode: Int, elapsed: Double) -> Double {
        guard mode == 5 else { return 1 }
        guard elapsed.isFinite else { return 0 }
        let p = max(0, min(1, elapsed / 0.32))
        return 1 - p * p * (3 - 2 * p)
    }
    public static func projectsIdentification(mode: Int) -> Bool { mode == 4 }
    /// Star reveal follows the visible 65–100% progress; it is visual only.
    public static func finalScanStars(step: Int?, progress: Double) -> Double {
        guard step == 3, progress.isFinite else { return 0 }
        return max(0,min(1,(progress-65)/35))
    }
    public static func sample(cue: OfflineCue, elapsed: Double) -> OfflineVisualSample {
        var s = OfflineVisualSample()
        s.elapsed = elapsed.isFinite ? max(0,min(16,elapsed)) : 0
        func smooth(_ x: Double) -> Double { let p=max(0,min(1,x)); return p*p*(3-2*p) }
        switch cue {
        case .interference:
            s.mode=1; s.contamination=smooth(s.elapsed/1.3)
        case .removal:
            s.mode=2; let clear=smooth((s.elapsed-0.65)/2.85)
            s.cleanRadius = -0.04+0.40*clear; s.contamination=1-clear
        case .resonance:
            s.mode=3
            for start in [2.0,4.5] {
                let p=(s.elapsed-start)/1.9
                if p>0 && p<1 { s.resonanceDistance = -0.015+0.18*p; s.resonanceStrength=pow(sin(.pi*p),2) }
            }
        case .identified:
            s.mode=4; s.chartTime=s.elapsed*1000+700
        case .stopWave:
            s.mode=5; s.chartTime=6650
        default: s.elapsed=0
        }
        return s
    }
    public static func positiveYaw(_ yaw: Float) -> Float {
        guard yaw.isFinite else { return 0 }
        return (yaw.truncatingRemainder(dividingBy:360)+360).truncatingRemainder(dividingBy:360)
    }
    public static func yawReadout(_ yaw: Float) -> String {
        guard yaw.isFinite else { return "—" }
        return String(format:"%03d°",Int(positiveYaw(yaw).rounded())%360)
    }
    public static func elevationReadout(_ elevation: Float) -> String {
        guard elevation.isFinite, (0...90).contains(elevation) else { return "範囲外" }
        return String(format:"%02d°",Int(elevation.rounded()))
    }
    /// The unpeeled default Step 1 and the explicit initial-observation cue both
    /// expose the small-puzzle visual. Later phases remain outside this cue.
    public static func smallPuzzleCueEnabled(cue: OfflineCue, completedSteps: Int) -> Bool {
        return completedSteps == 0 && (cue == .observation || cue == .step1)
    }
    /// Presentation only. RED and azimuth 210° in the small-puzzle cue; never completes SCAN.
    /// Elevation must be a valid measurement, but does not change the glow strength.
    public static func smallPuzzleGlow(yaw: Float, elevation: Float, red: Bool, enabled: Bool) -> Float {
        guard enabled, red, yaw.isFinite, elevation.isFinite else { return 0 }
        let bearing=positiveYaw(yaw),delta=abs(bearing-210),az=min(delta,360-delta)
        func envelope(_ error: Float) -> Float {
            let p=max(0,min(1,(error-4)/8)); return 1-p*p*(3-2*p)
        }
        return envelope(az)
    }
    public static func smoothedGlow(current:Float,target:Float,delta:Double)->Float {
        guard target.isFinite,current.isFinite,delta.isFinite else { return 0 }
        let goal=max(0,min(1,target)),dt=max(0,min(0.1,delta)),tau=goal>current ? 0.18 : 0.35
        return current+(goal-current)*Float(1-exp(-dt/tau))
    }
}
