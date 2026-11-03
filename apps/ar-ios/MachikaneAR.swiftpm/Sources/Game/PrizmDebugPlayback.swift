import Foundation

/// Local preview cues. These never represent changes to the real Server.
public enum PrizmDebugCue: String, CaseIterable, Identifiable {
    public var id: String { rawValue }
    case observation, interference, removal, resonance, step1, step2, step3, identified, stopWave
    public var title: String {
        switch self {
        case .observation: return "初期表示・フィルター"
        case .interference: return "干渉開始"
        case .removal: return "干渉解除 → 解析解禁"
        case .resonance: return "星座の共鳴パルス"
        case .step1: return "Step 1 / BLUE 90°"
        case .step2: return "Step 2 / RED 135°"
        case .step3: return "Step 3 / PURPLE 135°"
        case .identified: return "発信源の同定"
        case .stopWave: return "停止波HUDを再生"
        }
    }
}

/// Isolated local-only state; effects are acknowledged locally and never sent to Server.
public struct PrizmDebugPlayback {
    public private(set) var state = ARCommunicationState()
    public private(set) var cue: PrizmDebugCue = .step1
    private var version = 0
    public init(now: Date = Date()) { select(.step1, now: now) }

    public mutating func select(_ cue: PrizmDebugCue, now: Date = Date(), stopWaveElapsed: Double = 0) {
        self.cue = cue; version += 1
        let unlocked = [PrizmDebugCue.resonance,.step1,.step2,.step3,.identified,.stopWave].contains(cue)
        let identified = cue == .identified || cue == .stopWave
        let stop = cue == .stopWave
        let elapsed = stopWaveElapsed.isFinite ? max(0,min(14.99,stopWaveElapsed)) : 0
        let start = now.addingTimeInterval(-elapsed)
        _ = state.applySnapshot(.init(assigned: true,
            phase: stop ? "FINAL_TRANSMISSION" : cue == .interference || cue == .removal ? "INTERFERENCE" : "OBSERVATION",
            interferenceCleared: cue == .removal || unlocked, finalPuzzleUnlocked: unlocked,
            coordinatesRevealed: identified, stopWaveEffectStarted: stop,
            stopWaveEffectStartedAt: stop ? ProtocolDateFormatter.string(from: start) : nil,
            stopWaveEffectEndsAt: stop ? ProtocolDateFormatter.string(from: start.addingTimeInterval(15)) : nil,
            gameClearedAt: nil, stateVersion: version,
            sessionId: "offline-" + UUID().uuidString, teamId: "A",
            timestamp: ProtocolDateFormatter.string(from: now)))
        state.setConnectionReady(true)
        if cue == .step2 || cue == .step3 {
            receive(type: "FINAL_PUZZLE_STEP_SET", payload: .finalPuzzleStepSet(
                overrideRequestId: UUID().uuidString, step: cue == .step2 ? 1 : 2), now: now)
        }
    }

    public mutating func finishNoisePresentation(now: Date = Date()) {
        let effects = state.finishNoisePresentation()
        acknowledge(effects, now: now)
    }
    public mutating func commitValidatedScan(step: Int, now: Date = Date()) {
        let effects = state.commitValidatedScan(step: step)
        acknowledge(effects, now: now)
    }
    private mutating func acknowledge(_ effects: [ARCommunicationEffect], now: Date) {
        for effect in effects {
            guard case .sendNotice(let notice) = effect else { continue }
            if notice.type == "INTERFERENCE_REMOVAL_PRESENTED" {
                receive(type: "INTERFERENCE_REMOVAL_PRESENTED_RESULT", requestId: notice.requestId,
                    payload: .interferenceRemovalPresentedResult(ok: true,finalPuzzleUnlocked: true), now: now)
            } else if notice.type == "FINAL_PUZZLE_COMPLETED" {
                receive(type: "FINAL_PUZZLE_COMPLETED_RESULT", requestId: notice.requestId,
                    payload: .finalPuzzleCompletedResult(accepted: true), now: now)
            }
        }
    }
    private mutating func receive(type: String, requestId: String? = nil, payload: ARGameplayPayload, now: Date) {
        guard let session = state.assignedSessionId else { return }
        version += 1
        _ = state.receive(.init(protocolVersion: "0.1",type: type,requestId: requestId,
            sessionId: session,teamId: "A",timestamp: ProtocolDateFormatter.string(from: now),
            stateVersion: version,payload: payload))
    }
}
