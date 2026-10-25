import Foundation

private func reviewSnapshot(_ version: Int, session: String = "review-session", team: String = "A", cleared: Bool = false, unlocked: Bool = false, coordinates: Bool = false) -> ARStateSyncData {
    ARStateSyncData(assigned: true, phase: "INTERFERENCE", interferenceCleared: cleared,
        finalPuzzleUnlocked: unlocked, coordinatesRevealed: coordinates,
        stopWaveEffectStarted: false, stopWaveEffectStartedAt: nil, stopWaveEffectEndsAt: nil,
        gameClearedAt: nil, stateVersion: version, sessionId: session, teamId: team,
        timestamp: "2026-10-17T03:00:00.000Z")
}
private func reviewEvent(_ type: String, version: Int, team: String? = "A", request: String? = nil, payload: ARGameplayPayload) -> ARGameplayEnvelope {
    ARGameplayEnvelope(protocolVersion: "0.1", type: type, requestId: request,
        sessionId: "review-session", teamId: team, timestamp: "2026-10-17T03:00:00.000Z",
        stateVersion: version, payload: payload)
}
public func runReviewRegressionTests() {
    var state = ARCommunicationState()
    state.setConnectionReady(true)
    _ = state.applySnapshot(reviewSnapshot(5))
    let started = reviewEvent("INTERFERENCE_STARTED", version: 6, team: nil, payload: .interferenceStarted(phase: "INTERFERENCE"))
    _ = state.receive(started)
    _ = state.receive(reviewEvent("INTERFERENCE_CLEARED", version: 6, payload: .interferenceCleared(cleared: true)))
    assertTest(state.interferenceCleared, "Same-version distinct events are applied")
    _ = state.receive(started)
    assertTest(state.interferenceCleared && !state.noiseVisible, "Duplicate STARTED cannot restore noise after CLEARED")
    _ = state.applySnapshot(reviewSnapshot(5))
    assertTest(state.interferenceCleared && state.lastStateVersion == 6, "Old snapshot cannot roll back current server flags")
    _ = state.receive(reviewEvent("FINAL_PUZZLE_COMPLETED_RESULT", version: 100, request: UUID().uuidString, payload: .finalPuzzleCompletedResult(accepted: true)))
    assertEqual(state.lastStateVersion, 6, "Unrelated result cannot poison freshness watermark")
    _ = state.perform(.removalPresented)
    guard let removal = state.pendingNotices.first else { assertTest(false, "Removal notice must exist"); return }
    _ = state.receive(reviewEvent("INTERFERENCE_REMOVAL_PRESENTED_RESULT", version: 7, request: removal.requestId, payload: .interferenceRemovalPresentedResult(ok: true, finalPuzzleUnlocked: true)))
    assertTest(state.finalPuzzleUnlocked && state.pendingNotices.isEmpty, "Matching removal result unlocks final puzzle")
    let overrideID = UUID().uuidString
    let override = reviewEvent("FINAL_PUZZLE_STEP_SET", version: 8, payload: .finalPuzzleStepSet(overrideRequestId: overrideID, step: 1))
    _ = state.receive(override)
    _ = state.perform(.advanceFinalPuzzleStep)
    assertEqual(state.completedSteps, 2, "Local step advances after staff rescue")
    _ = state.receive(override)
    assertEqual(state.completedSteps, 2, "Duplicate rescue cannot undo later local progress")
    _ = state.receive(reviewEvent("FINAL_PUZZLE_STEP_SET", version: 8, payload: .finalPuzzleStepSet(overrideRequestId: UUID().uuidString, step: 1)))
    assertEqual(state.completedSteps, 1, "Distinct staff overrides with the same stateVersion are both applied")
    _ = state.perform(.advanceFinalPuzzleStep)
    state.setConnectionReady(false)
    assertTest(!state.canPerform(.advanceFinalPuzzleStep), "Disconnected state blocks debug progress")
    state.setConnectionReady(true)
    _ = state.applySnapshot(reviewSnapshot(9, cleared: true, unlocked: true))
    assertEqual(state.completedSteps, 2, "Reconnect snapshot preserves local unfinished progress")
    _ = state.perform(.advanceFinalPuzzleStep)
    guard let completion = state.pendingNotices.first else { assertTest(false, "Completion notice must exist"); return }
    assertTest(!state.coordinatesRevealed, "Local completion never reveals coordinates before server acceptance")
    _ = state.handleError(requestId: completion.requestId, code: "INVALID_STATE", retryable: false)
    assertTest(state.canPerform(.retryPendingNotices), "Terminal rejection permits a deliberate new completion attempt")
    _ = state.perform(.retryPendingNotices)
    guard let replacement = state.pendingNotices.first else { assertTest(false, "Replacement notice must exist"); return }
    assertTest(replacement.requestId != completion.requestId, "A new action after terminal rejection uses a new UUID")
    _ = state.receive(reviewEvent("FINAL_PUZZLE_COMPLETED_RESULT", version: 10, request: replacement.requestId, payload: .finalPuzzleCompletedResult(accepted: true)))
    assertTest(state.coordinatesRevealed, "Only matching accepted result reveals coordinates")
    _ = state.applySnapshot(reviewSnapshot(9, cleared: true, unlocked: true))
    assertTest(state.coordinatesRevealed, "Older snapshot cannot hide accepted coordinates")
    _ = state.applySnapshot(reviewSnapshot(0, session: "next-session", team: "B"))
    assertTest(state.completedSteps == 0 && !state.coordinatesRevealed && state.pendingNotices.isEmpty, "Assignment change resets local progress even when new version is lower")
    assertTest(!ReconnectPolicy.isRetryable(reason: .transportClosed(code: 1008)), "Policy/auth close does not auto-retry without ERROR frame")
    assertTest(!ReconnectPolicy.isRetryable(reason: .transportClosed(code: 1009)), "Oversize-message close does not auto-retry forever")
    assertTest(!ProtocolDateFormatter.isValidISO8601("2026-10-17T03:00:00.000Z-secret"), "Timestamps cannot smuggle trailing text into logs")

    let syncBytes = Data(TestFixtures.pr20StateSyncInitialJson.utf8)
    assertTest(ConnectionWireValidation.validate(syncBytes, type: "STATE_SYNC"), "Canonical sync passes connection shape validation")
    var syncObject = try! JSONSerialization.jsonObject(with: syncBytes) as! [String: Any]
    syncObject["requestId"] = NSNull()
    assertTest(!ConnectionWireValidation.validate(try! JSONSerialization.data(withJSONObject: syncObject), type: "STATE_SYNC"), "Null requestId is still forbidden on STATE_SYNC")
    syncObject.removeValue(forKey: "requestId")
    var syncPayload = syncObject["payload"] as! [String: Any]
    syncPayload.removeValue(forKey: "gameClearedAt")
    syncObject["payload"] = syncPayload
    assertTest(!ConnectionWireValidation.validate(try! JSONSerialization.data(withJSONObject: syncObject), type: "STATE_SYNC"), "Required nullable snapshot fields cannot be omitted")

    let base: [String: Any] = ["protocolVersion": "0.1", "type": "INTERFERENCE_CLEARED",
        "sessionId": "review-session", "teamId": "A", "timestamp": "2026-10-17T03:00:00Z",
        "stateVersion": 1, "payload": ["cleared": true]]
    func rejected(_ object: [String: Any]) -> Bool {
        guard let bytes = try? JSONSerialization.data(withJSONObject: object) else { return false }
        return (try? ARGameplayEnvelope.decode(bytes)) == nil
    }
    var malformed = base; malformed["stateVersion"] = true
    assertTest(rejected(malformed), "Boolean is not an integer stateVersion")
    malformed = base; malformed["payload"] = ["cleared": 1]
    assertTest(rejected(malformed), "Number 1 is not boolean true")
    malformed = base; malformed["type"] = "FINAL_PUZZLE_STEP_SET"
    malformed["payload"] = ["overrideRequestId": UUID().uuidString, "step": true]
    assertTest(rejected(malformed), "Boolean is not an integer staff step")
    malformed = base; malformed["type"] = "STOP_WAVE_EFFECT_STARTED"; malformed["teamId"] = NSNull()
    malformed["payload"] = ["started": true, "startedAt": "2026-10-17T03:00:02Z", "endsAt": "2026-10-17T03:00:01Z"]
    assertTest(rejected(malformed), "Stop wave must end after its start")
}
