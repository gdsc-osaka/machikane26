import Foundation

/// GameplayProtocol および GameplayState の自動検証テスト群
public func runGameplayTests() {
    print("=== Running GameplayProtocol & GameplayState Tests ===")

    testExactPublicAPI()
    testOutgoingNoticeEncodingAndRestrictions()
    testGameplayEnvelopeDecodingSuccess()
    testGameplayEnvelopeValidationFailures()
    testStateSnapshotRestoreAndAssignmentChange()
    testGameplayActionProgressAndOutgoings()
    testResultCorrelationAndDeduplication()
    testStaffOverrideBehavior()
    testStateVersionOrderingAndGaps()
    testStopWaveTimelineCalculations()
    testInterferenceEffectAt()
    testErrorHandlingAndSecretMasking()

    print("=== Finished GameplayProtocol & GameplayState Tests ===")
}

// MARK: - 1. Exact Public API Test

private func testExactPublicAPI() {
    print("\n--- 1. Exact Public API Verification ---")

    // ARDebugAction enum cases
    let expectedActions: Set<ARDebugAction> = [.removalPresented, .advanceFinalPuzzleStep, .retryPendingNotices]
    assertEqual(Set(ARDebugAction.allCases), expectedActions, "ARDebugAction has exactly 3 cases")

    // ARGameplayEnvelope supported types
    let expectedTypes: Set<String> = [
        "INTERFERENCE_STARTED",
        "INTERFERENCE_CLEARED",
        "INTERFERENCE_REMOVAL_PRESENTED_RESULT",
        "FINAL_PUZZLE_COMPLETED_RESULT",
        "FINAL_PUZZLE_STEP_SET",
        "FINAL_TRANSMISSION_STARTED",
        "STOP_WAVE_EFFECT_STARTED", "PARTICIPANT_JOIN_QR_SET", "PARTICIPANT_JOINED", "TEAM_RESET"
    ]
    assertEqual(ARGameplayEnvelope.supportedTypes, expectedTypes, "ARGameplayEnvelope includes QR, participant join and team reset")

    // ARCommunicationState initial properties
    let state = ARCommunicationState()
    assertEqual(state.assignedSessionId, nil, "initial assignedSessionId is nil")
    assertEqual(state.assignedTeamId, nil, "initial assignedTeamId is nil")
    assertEqual(state.phase, nil, "initial phase is nil")
    assertEqual(state.interferenceCleared, false, "initial interferenceCleared is false")
    assertEqual(state.finalPuzzleUnlocked, false, "initial finalPuzzleUnlocked is false")
    assertEqual(state.coordinatesRevealed, false, "initial coordinatesRevealed is false")
    assertEqual(state.completedSteps, 0, "initial completedSteps is 0")
    assertEqual(state.noiseVisible, false, "initial noiseVisible is false")
    assertEqual(state.lastStateVersion, nil, "initial lastStateVersion is nil")
    assertEqual(state.stopWaveStartedAt, nil, "initial stopWaveStartedAt is nil")
    assertEqual(state.stopWaveEndsAt, nil, "initial stopWaveEndsAt is nil")
    assertEqual(state.lastErrorCode, nil, "initial lastErrorCode is nil")
    assertEqual(state.pendingNotices.count, 0, "initial pendingNotices is empty")
}

// MARK: - 2. Outgoing Notice Encoding & Restrictions

private func testOutgoingNoticeEncodingAndRestrictions() {
    print("\n--- 2. AROutgoingNotice Encoding & Restrictions ---")

    let reqId = "123e4567-e89b-42d3-a456-426614174000"
    let testDate = ProtocolDateFormatter.date(from: "2026-10-17T03:00:00.000Z")!

    // INTERFERENCE_REMOVAL_PRESENTED encoding
    let notice1 = AROutgoingNotice(
        type: "INTERFERENCE_REMOVAL_PRESENTED",
        requestId: reqId,
        sessionId: "session-001",
        teamId: "A"
    )
    guard let data1 = try? notice1.encodedData(timestamp: testDate),
          let json1 = try? JSONSerialization.jsonObject(with: data1) as? [String: Any] else {
        assertTest(false, "notice1 must encode to valid JSON")
        return
    }

    assertEqual(json1["protocolVersion"] as? String, "0.1", "notice protocolVersion is 0.1")
    assertEqual(json1["type"] as? String, "INTERFERENCE_REMOVAL_PRESENTED", "notice type matches")
    assertEqual(json1["requestId"] as? String, reqId, "notice requestId matches")
    assertEqual(json1["sessionId"] as? String, "session-001", "notice sessionId matches")
    assertEqual(json1["teamId"] as? String, "A", "notice teamId matches")
    assertEqual(json1["timestamp"] as? String, "2026-10-17T03:00:00.000Z", "notice timestamp matches")
    assertTest(json1.keys.contains("payload"), "notice payload exists")
    assertTest((json1["payload"] as? [String: Any])?.isEmpty == true, "notice payload is empty object")
    assertTest(!json1.keys.contains("stateVersion"), "notice MUST NOT contain stateVersion")

    // FINAL_PUZZLE_COMPLETED encoding
    let notice2 = AROutgoingNotice(
        type: "FINAL_PUZZLE_COMPLETED",
        requestId: reqId,
        sessionId: "session-001",
        teamId: "B"
    )
    guard let data2 = try? notice2.encodedData(timestamp: testDate),
          let json2 = try? JSONSerialization.jsonObject(with: data2) as? [String: Any] else {
        assertTest(false, "notice2 must encode to valid JSON")
        return
    }
    assertEqual(json2["type"] as? String, "FINAL_PUZZLE_COMPLETED", "notice2 type matches")
    assertTest(!json2.keys.contains("stateVersion"), "notice2 MUST NOT contain stateVersion")

    // 拒否ケース: 不正な type
    let disallowedNotice = AROutgoingNotice(
        type: "CLIENT_HELLO",
        requestId: reqId,
        sessionId: "session-001",
        teamId: "A"
    )
    var threwDisallowed = false
    do {
        _ = try disallowedNotice.encodedData(timestamp: testDate)
    } catch let err as AROutgoingNoticeError {
        threwDisallowed = (err == .disallowedType)
    } catch {
        threwDisallowed = false
    }
    assertTest(threwDisallowed, "Disallowed notice type throws .disallowedType")

    // 拒否ケース: 不正な requestId (not UUID)
    let badReqNotice = AROutgoingNotice(
        type: "FINAL_PUZZLE_COMPLETED",
        requestId: "invalid-not-uuid",
        sessionId: "session-001",
        teamId: "A"
    )
    var threwBadReq = false
    do {
        _ = try badReqNotice.encodedData(timestamp: testDate)
    } catch let err as AROutgoingNoticeError {
        threwBadReq = (err == .invalidRequestId)
    } catch {
        threwBadReq = false
    }
    assertTest(threwBadReq, "Invalid requestId throws .invalidRequestId")

    // 拒否ケース: 不正な teamId ("E")
    let badTeamNotice = AROutgoingNotice(
        type: "FINAL_PUZZLE_COMPLETED",
        requestId: reqId,
        sessionId: "session-001",
        teamId: "E"
    )
    var threwBadTeam = false
    do {
        _ = try badTeamNotice.encodedData(timestamp: testDate)
    } catch let err as AROutgoingNoticeError {
        threwBadTeam = (err == .invalidTeamId)
    } catch {
        threwBadTeam = false
    }
    assertTest(threwBadTeam, "Invalid teamId throws .invalidTeamId")
}

// MARK: - 3. Inbound Envelope Decoding Success

private func testGameplayEnvelopeDecodingSuccess() {
    print("\n--- 3. Inbound Gameplay Envelope Decoding Success ---")

    // 1. INTERFERENCE_STARTED
    let json1 = """
    {
      "protocolVersion": "0.1",
      "type": "INTERFERENCE_STARTED",
      "sessionId": "session-001",
      "teamId": null,
      "timestamp": "2026-10-17T03:00:00.000Z",
      "stateVersion": 1,
      "payload": { "phase": "INTERFERENCE", "effectAt": "2026-10-17T03:00:00.500Z" }
    }
    """
    if let env1 = try? ARGameplayEnvelope.decode(Data(json1.utf8)) {
        assertEqual(env1.type, "INTERFERENCE_STARTED", "env1 type matches")
        assertEqual(env1.teamId, nil, "env1 teamId is nil")
        assertEqual(env1.stateVersion, 1, "env1 stateVersion is 1")
        assertEqual(env1.payload, .interferenceStarted(phase: "INTERFERENCE", effectAt: "2026-10-17T03:00:00.500Z"), "env1 payload matches")
    } else {
        assertTest(false, "env1 should decode successfully")
    }

    // 2. INTERFERENCE_CLEARED
    let json2 = """
    {
      "protocolVersion": "0.1",
      "type": "INTERFERENCE_CLEARED",
      "sessionId": "session-001",
      "teamId": "A",
      "timestamp": "2026-10-17T03:01:00.000Z",
      "stateVersion": 2,
      "payload": { "cleared": true }
    }
    """
    if let env2 = try? ARGameplayEnvelope.decode(Data(json2.utf8)) {
        assertEqual(env2.type, "INTERFERENCE_CLEARED", "env2 type matches")
        assertEqual(env2.teamId, "A", "env2 teamId is A")
        assertEqual(env2.payload, .interferenceCleared(cleared: true), "env2 payload matches")
    } else {
        assertTest(false, "env2 should decode successfully")
    }

    // 3. INTERFERENCE_REMOVAL_PRESENTED_RESULT
    let json3 = """
    {
      "protocolVersion": "0.1",
      "type": "INTERFERENCE_REMOVAL_PRESENTED_RESULT",
      "requestId": "123e4567-e89b-42d3-a456-426614174000",
      "sessionId": "session-001",
      "teamId": "A",
      "timestamp": "2026-10-17T03:01:06.000Z",
      "stateVersion": 3,
      "payload": { "ok": true, "finalPuzzleUnlocked": true }
    }
    """
    if let env3 = try? ARGameplayEnvelope.decode(Data(json3.utf8)) {
        assertEqual(env3.requestId, "123e4567-e89b-42d3-a456-426614174000", "env3 requestId matches")
        assertEqual(env3.payload, .interferenceRemovalPresentedResult(ok: true, finalPuzzleUnlocked: true), "env3 payload matches")
    } else {
        assertTest(false, "env3 should decode successfully")
    }

    // 4. FINAL_PUZZLE_COMPLETED_RESULT
    let json4 = """
    {
      "protocolVersion": "0.1",
      "type": "FINAL_PUZZLE_COMPLETED_RESULT",
      "requestId": "123e4567-e89b-42d3-a456-426614174001",
      "sessionId": "session-001",
      "teamId": "A",
      "timestamp": "2026-10-17T03:05:01.000Z",
      "stateVersion": 4,
      "payload": { "accepted": true }
    }
    """
    if let env4 = try? ARGameplayEnvelope.decode(Data(json4.utf8)) {
        assertEqual(env4.payload, .finalPuzzleCompletedResult(accepted: true), "env4 payload matches")
    } else {
        assertTest(false, "env4 should decode successfully")
    }

    // 5. FINAL_PUZZLE_STEP_SET
    let json5 = """
    {
      "protocolVersion": "0.1",
      "type": "FINAL_PUZZLE_STEP_SET",
      "sessionId": "session-001",
      "teamId": "A",
      "timestamp": "2026-10-17T03:03:00.000Z",
      "stateVersion": 5,
      "payload": {
        "overrideRequestId": "123e4567-e89b-42d3-a456-426614174002",
        "step": 2
      }
    }
    """
    if let env5 = try? ARGameplayEnvelope.decode(Data(json5.utf8)) {
        assertEqual(env5.payload, .finalPuzzleStepSet(overrideRequestId: "123e4567-e89b-42d3-a456-426614174002", step: 2), "env5 payload matches")
    } else {
        assertTest(false, "env5 should decode successfully")
    }

    // 6. FINAL_TRANSMISSION_STARTED
    let json6 = """
    {
      "protocolVersion": "0.1",
      "type": "FINAL_TRANSMISSION_STARTED",
      "sessionId": "session-001",
      "teamId": null,
      "timestamp": "2026-10-17T03:10:00.000Z",
      "stateVersion": 6,
      "payload": { "phase": "FINAL_TRANSMISSION" }
    }
    """
    if let env6 = try? ARGameplayEnvelope.decode(Data(json6.utf8)) {
        assertEqual(env6.payload, .finalTransmissionStarted(phase: "FINAL_TRANSMISSION"), "env6 payload matches")
    } else {
        assertTest(false, "env6 should decode successfully")
    }

    // 7. STOP_WAVE_EFFECT_STARTED
    let json7 = """
    {
      "protocolVersion": "0.1",
      "type": "STOP_WAVE_EFFECT_STARTED",
      "sessionId": "session-001",
      "teamId": null,
      "timestamp": "2026-10-17T03:12:00.000Z",
      "stateVersion": 7,
      "payload": {
        "started": true,
        "startedAt": "2026-10-17T03:12:05.000Z",
        "endsAt": "2026-10-17T03:12:20.000Z"
      }
    }
    """
    if let env7 = try? ARGameplayEnvelope.decode(Data(json7.utf8)) {
        assertEqual(env7.payload, .stopWaveEffectStarted(started: true, startedAt: "2026-10-17T03:12:05.000Z", endsAt: "2026-10-17T03:12:20.000Z"), "env7 payload matches")
    } else {
        assertTest(false, "env7 should decode successfully")
    }
}

// MARK: - 4. Inbound Envelope Validation Failures

private func testGameplayEnvelopeValidationFailures() {
    print("\n--- 4. Inbound Gameplay Envelope Validation Failures ---")

    // 拒否ケース 1: Web / Hardware メッセージの拒否 (OBSERVATION_SUBMITTED)
    let webMsg = """
    {
      "protocolVersion": "0.1",
      "type": "OBSERVATION_SUBMITTED",
      "sessionId": "session-001",
      "teamId": "A",
      "timestamp": "2026-10-17T03:00:00.000Z",
      "stateVersion": 1,
      "payload": { "pointId": "A-1" }
    }
    """
    var threwUnsupported = false
    do {
        _ = try ARGameplayEnvelope.decode(Data(webMsg.utf8))
    } catch let err as ARGameplayDecodeError {
        threwUnsupported = (err == .unsupportedType)
    } catch {
        threwUnsupported = false
    }
    assertTest(threwUnsupported, "Reject non-AR Web message as unsupportedType")

    // 拒否ケース 2: イベントメッセージに requestId が含まれる (events forbidden)
    let badEventMsg = """
    {
      "protocolVersion": "0.1",
      "type": "INTERFERENCE_STARTED",
      "requestId": "123e4567-e89b-42d3-a456-426614174000",
      "sessionId": "session-001",
      "teamId": null,
      "timestamp": "2026-10-17T03:00:00.000Z",
      "stateVersion": 1,
      "payload": { "phase": "INTERFERENCE", "effectAt": "2026-10-17T03:00:00.500Z" }
    }
    """
    var threwForbidden = false
    do {
        _ = try ARGameplayEnvelope.decode(Data(badEventMsg.utf8))
    } catch let err as ARGameplayDecodeError {
        threwForbidden = (err == .forbiddenField)
    } catch {
        threwForbidden = false
    }
    assertTest(threwForbidden, "Reject event envelope with forbidden requestId")

    // 拒否ケース 3: 結果メッセージに requestId が欠落 (result requestId required)
    let missingReqResultMsg = """
    {
      "protocolVersion": "0.1",
      "type": "FINAL_PUZZLE_COMPLETED_RESULT",
      "sessionId": "session-001",
      "teamId": "A",
      "timestamp": "2026-10-17T03:05:01.000Z",
      "stateVersion": 4,
      "payload": { "accepted": true }
    }
    """
    var threwMissingReq = false
    do {
        _ = try ARGameplayEnvelope.decode(Data(missingReqResultMsg.utf8))
    } catch let err as ARGameplayDecodeError {
        threwMissingReq = (err == .missingRequiredField)
    } catch {
        threwMissingReq = false
    }
    assertTest(threwMissingReq, "Reject result envelope with missing requestId")

    // 拒否ケース 4: teamId スコープ違反 (INTERFERENCE_STARTED なのに teamId != null)
    let badTeamScopeMsg = """
    {
      "protocolVersion": "0.1",
      "type": "INTERFERENCE_STARTED",
      "sessionId": "session-001",
      "teamId": "A",
      "timestamp": "2026-10-17T03:00:00.000Z",
      "stateVersion": 1,
      "payload": { "phase": "INTERFERENCE", "effectAt": "2026-10-17T03:00:00.500Z" }
    }
    """
    var threwBadTeam = false
    do {
        _ = try ARGameplayEnvelope.decode(Data(badTeamScopeMsg.utf8))
    } catch let err as ARGameplayDecodeError {
        threwBadTeam = (err == .invalidTeamId)
    } catch {
        threwBadTeam = false
    }
    assertTest(threwBadTeam, "Reject INTERFERENCE_STARTED with non-null teamId")

    // 拒否ケース 5: stateVersion 負数
    let negativeVersionMsg = """
    {
      "protocolVersion": "0.1",
      "type": "INTERFERENCE_CLEARED",
      "sessionId": "session-001",
      "teamId": "A",
      "timestamp": "2026-10-17T03:01:00.000Z",
      "stateVersion": -1,
      "payload": { "cleared": true }
    }
    """
    var threwBadVersion = false
    do {
        _ = try ARGameplayEnvelope.decode(Data(negativeVersionMsg.utf8))
    } catch let err as ARGameplayDecodeError {
        threwBadVersion = (err == .invalidStateVersion)
    } catch {
        threwBadVersion = false
    }
    assertTest(threwBadVersion, "Reject envelope with negative stateVersion")

    // 拒否ケース 6: payload に余分なフィールド (additionalProperties: false)
    let extraPayloadMsg = """
    {
      "protocolVersion": "0.1",
      "type": "INTERFERENCE_CLEARED",
      "sessionId": "session-001",
      "teamId": "A",
      "timestamp": "2026-10-17T03:01:00.000Z",
      "stateVersion": 2,
      "payload": { "cleared": true, "extraField": "disallowed" }
    }
    """
    var threwExtraPayload = false
    do {
        _ = try ARGameplayEnvelope.decode(Data(extraPayloadMsg.utf8))
    } catch let err as ARGameplayDecodeError {
        threwExtraPayload = (err == .invalidPayload)
    } catch {
        threwExtraPayload = false
    }
    assertTest(threwExtraPayload, "Reject payload with extra field")

    // 拒否ケース 7: STEP_SET step 範囲外 (step: 4)
    let badStepMsg = """
    {
      "protocolVersion": "0.1",
      "type": "FINAL_PUZZLE_STEP_SET",
      "sessionId": "session-001",
      "teamId": "A",
      "timestamp": "2026-10-17T03:03:00.000Z",
      "stateVersion": 5,
      "payload": {
        "overrideRequestId": "123e4567-e89b-42d3-a456-426614174002",
        "step": 4
      }
    }
    """
    var threwBadStep = false
    do {
        _ = try ARGameplayEnvelope.decode(Data(badStepMsg.utf8))
    } catch let err as ARGameplayDecodeError {
        threwBadStep = (err == .invalidPayload)
    } catch {
        threwBadStep = false
    }
    assertTest(threwBadStep, "Reject STEP_SET payload with step > 3")
}

// MARK: - 5. Snapshot Restore & Assignment Change

private func testStateSnapshotRestoreAndAssignmentChange() {
    print("\n--- 5. Snapshot Restore & Assignment Change ---")

    var state = ARCommunicationState()
    state.setConnectionReady(true)

    // 初回スナップショット適用
    let snapshot1 = ARStateSyncData(
        assigned: true,
        phase: "OBSERVATION",
        interferenceCleared: false,
        finalPuzzleUnlocked: false,
        coordinatesRevealed: false,
        stopWaveEffectStarted: false,
        stopWaveEffectStartedAt: nil,
        stopWaveEffectEndsAt: nil,
        gameClearedAt: nil,
        stateVersion: 1,
        sessionId: "session-001",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.000Z"
    )
    _ = state.applySnapshot(snapshot1)
    assertEqual(state.assignedSessionId, "session-001", "assignedSessionId is set")
    assertEqual(state.assignedTeamId, "A", "assignedTeamId is set")
    assertEqual(state.phase, "OBSERVATION", "phase is set")
    assertEqual(state.completedSteps, 0, "completedSteps starts at 0")

    // 中謎クリアと大謎解禁スナップショット
    let snapshot2 = ARStateSyncData(
        assigned: true,
        phase: "INTERFERENCE",
        interferenceCleared: true,
        finalPuzzleUnlocked: true,
        coordinatesRevealed: false,
        stopWaveEffectStarted: false,
        stopWaveEffectStartedAt: nil,
        stopWaveEffectEndsAt: nil,
        gameClearedAt: nil,
        stateVersion: 2,
        sessionId: "session-001",
        teamId: "A",
        timestamp: "2026-10-17T03:01:00.000Z"
    )
    _ = state.applySnapshot(snapshot2)
    assertEqual(state.finalPuzzleUnlocked, true, "finalPuzzleUnlocked restored to true")

    // ローカルで途中 Step を 2 まで進める
    _ = state.perform(.advanceFinalPuzzleStep)
    _ = state.perform(.advanceFinalPuzzleStep)
    assertEqual(state.completedSteps, 2, "completedSteps advanced to 2")

    // 同一 assignment (session-001 / A) の再接続スナップショット受信: 途中進行は維持されること！
    _ = state.applySnapshot(snapshot2)
    assertEqual(state.completedSteps, 2, "Unfinished completedSteps preserved on same session/team reconnect")

    // 割り当て変更 (session-002 / B) のスナップショット受信: 途中進行はリセットされること！
    let snapshotChanged = ARStateSyncData(
        assigned: true,
        phase: "OBSERVATION",
        interferenceCleared: false,
        finalPuzzleUnlocked: false,
        coordinatesRevealed: false,
        stopWaveEffectStarted: false,
        stopWaveEffectStartedAt: nil,
        stopWaveEffectEndsAt: nil,
        gameClearedAt: nil,
        stateVersion: 10,
        sessionId: "session-002",
        teamId: "B",
        timestamp: "2026-10-17T03:10:00.000Z"
    )
    _ = state.applySnapshot(snapshotChanged)
    assertEqual(state.assignedSessionId, "session-002", "assignedSessionId updated")
    assertEqual(state.assignedTeamId, "B", "assignedTeamId updated")
    assertEqual(state.completedSteps, 0, "completedSteps reset to 0 on assignment change")
    assertEqual(state.pendingNotices.count, 0, "pendingNotices cleared on assignment change")

    // unassigned スナップショット受信
    let snapshotUnassigned = ARStateSyncData(
        assigned: false,
        phase: nil,
        interferenceCleared: nil,
        finalPuzzleUnlocked: nil,
        coordinatesRevealed: nil,
        stopWaveEffectStarted: nil,
        stopWaveEffectStartedAt: nil,
        stopWaveEffectEndsAt: nil,
        gameClearedAt: nil,
        stateVersion: 11,
        sessionId: nil,
        teamId: nil,
        timestamp: "2026-10-17T03:11:00.000Z"
    )
    _ = state.applySnapshot(snapshotUnassigned)
    assertEqual(state.assignedSessionId, nil, "assignedSessionId is nil for unassigned")
    assertEqual(state.assignedTeamId, nil, "assignedTeamId is nil for unassigned")
    assertEqual(state.phase, nil, "phase is nil for unassigned")
    assertEqual(state.noiseVisible, false, "noiseVisible is false for unassigned")
}

// MARK: - 6. Gameplay Action Progress & Outgoings

private func testGameplayActionProgressAndOutgoings() {
    print("\n--- 6. Gameplay Action Progress & Outgoings ---")

    var state = ARCommunicationState()

    // 接続未準備時は canPerform がすべて false
    state.setConnectionReady(false)
    assertTest(!state.canPerform(.removalPresented), "Cannot perform removalPresented when not ready")
    assertTest(!state.canPerform(.advanceFinalPuzzleStep), "Cannot perform advanceFinalPuzzleStep when not ready")
    assertTest(!state.canPerform(.retryPendingNotices), "Cannot perform retryPendingNotices when not ready")

    state.setConnectionReady(true)

    // スナップショットで session-001 / A に設定
    let snapshot = ARStateSyncData(
        assigned: true,
        phase: "INTERFERENCE",
        interferenceCleared: false,
        finalPuzzleUnlocked: false,
        coordinatesRevealed: false,
        stopWaveEffectStarted: false,
        stopWaveEffectStartedAt: nil,
        stopWaveEffectEndsAt: nil,
        gameClearedAt: nil,
        stateVersion: 1,
        sessionId: "session-001",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.000Z"
    )
    _ = state.applySnapshot(snapshot)

    // interferenceCleared 前は removalPresented 不可
    assertTest(!state.canPerform(.removalPresented), "Cannot perform removalPresented before interferenceCleared")

    // INTERFERENCE_CLEARED 受信
    let clearedEnv = ARGameplayEnvelope(
        protocolVersion: "0.1",
        type: "INTERFERENCE_CLEARED",
        requestId: nil,
        sessionId: "session-001",
        teamId: "A",
        timestamp: "2026-10-17T03:01:00.000Z",
        stateVersion: 2,
        payload: .interferenceCleared(cleared: true)
    )
    _ = state.receive(clearedEnv)
    assertEqual(state.interferenceCleared, true, "interferenceCleared is true")
    assertTest(state.canPerform(.removalPresented), "Can perform removalPresented after cleared")

    // removalPresented を実行
    let removalEffects = state.perform(.removalPresented)
    assertEqual(state.pendingNotices.count, 1, "pendingNotices has 1 notice")
    assertEqual(state.pendingNotices.first?.type, "INTERFERENCE_REMOVAL_PRESENTED", "pending notice is INTERFERENCE_REMOVAL_PRESENTED")
    assertTest(removalEffects.contains(where: {
        if case .sendNotice(let n) = $0 { return n.type == "INTERFERENCE_REMOVAL_PRESENTED" }
        return false
    }), "perform(.removalPresented) emits .sendNotice effect")

    // 重複送信防止: 再度の canPerform(.removalPresented) は false
    assertTest(!state.canPerform(.removalPresented), "Cannot re-perform removalPresented while pending")

    // 大謎解禁前は advanceFinalPuzzleStep 不可
    assertTest(!state.canPerform(.advanceFinalPuzzleStep), "Cannot advance final puzzle step before unlocked")

    // INTERFERENCE_REMOVAL_PRESENTED_RESULT 受信
    let reqId = state.pendingNotices.first!.requestId
    let unlockedEnv = ARGameplayEnvelope(
        protocolVersion: "0.1",
        type: "INTERFERENCE_REMOVAL_PRESENTED_RESULT",
        requestId: reqId,
        sessionId: "session-001",
        teamId: "A",
        timestamp: "2026-10-17T03:01:05.000Z",
        stateVersion: 3,
        payload: .interferenceRemovalPresentedResult(ok: true, finalPuzzleUnlocked: true)
    )
    _ = state.receive(unlockedEnv)
    assertEqual(state.finalPuzzleUnlocked, true, "finalPuzzleUnlocked is true")
    assertEqual(state.pendingNotices.count, 0, "pendingNotice removed after matching result")

    // 大謎 Step 1 進行 (送信なし)
    assertTest(state.canPerform(.advanceFinalPuzzleStep), "Can advance final puzzle step")
    let step1Effects = state.perform(.advanceFinalPuzzleStep)
    assertEqual(state.completedSteps, 1, "completedSteps is 1")
    assertTest(!step1Effects.contains(where: {
        if case .sendNotice = $0 { return true }
        return false
    }), "Step 1 does NOT emit sendNotice")

    // 大謎 Step 2 進行 (送信なし)
    let step2Effects = state.perform(.advanceFinalPuzzleStep)
    assertEqual(state.completedSteps, 2, "completedSteps is 2")
    assertTest(!step2Effects.contains(where: {
        if case .sendNotice = $0 { return true }
        return false
    }), "Step 2 does NOT emit sendNotice")

    // 大謎 Step 3 進行 (FINAL_PUZZLE_COMPLETED 送信)
    let step3Effects = state.perform(.advanceFinalPuzzleStep)
    assertEqual(state.completedSteps, 3, "completedSteps is 3")
    assertEqual(state.coordinatesRevealed, false, "coordinatesRevealed remains false before server result")
    assertEqual(state.pendingNotices.count, 1, "pendingNotices has 1 notice")
    assertEqual(state.pendingNotices.first?.type, "FINAL_PUZZLE_COMPLETED", "pending notice is FINAL_PUZZLE_COMPLETED")
    assertTest(step3Effects.contains(where: {
        if case .sendNotice(let n) = $0 { return n.type == "FINAL_PUZZLE_COMPLETED" }
        return false
    }), "Step 3 emits .sendNotice(FINAL_PUZZLE_COMPLETED)")

    // retryPendingNotices のテスト
    assertTest(state.canPerform(.retryPendingNotices), "canPerform retryPendingNotices is true")
    let retryEffects = state.perform(.retryPendingNotices)
    assertTest(retryEffects.contains(where: {
        if case .sendNotice(let n) = $0 {
            return n.type == "FINAL_PUZZLE_COMPLETED" && n.requestId == state.pendingNotices.first?.requestId
        }
        return false
    }), "retryPendingNotices emits sendNotice with original requestId")
}

// MARK: - 7. Result Correlation & Deduplication

private func testResultCorrelationAndDeduplication() {
    print("\n--- 7. Result Correlation & Deduplication ---")

    var state = ARCommunicationState()
    state.setConnectionReady(true)

    let snapshot = ARStateSyncData(
        assigned: true,
        phase: "INTERFERENCE",
        interferenceCleared: true,
        finalPuzzleUnlocked: true,
        coordinatesRevealed: false,
        stopWaveEffectStarted: false,
        stopWaveEffectStartedAt: nil,
        stopWaveEffectEndsAt: nil,
        gameClearedAt: nil,
        stateVersion: 1,
        sessionId: "session-001",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.000Z"
    )
    _ = state.applySnapshot(snapshot)

    // Step 3 まで進めて FINAL_PUZZLE_COMPLETED を送信状態にする
    _ = state.perform(.advanceFinalPuzzleStep)
    _ = state.perform(.advanceFinalPuzzleStep)
    _ = state.perform(.advanceFinalPuzzleStep)
    let myReqId = state.pendingNotices.first!.requestId

    // 無関係な requestId の RESULT を受信 -> 無視されること
    let wrongResult = ARGameplayEnvelope(
        protocolVersion: "0.1",
        type: "FINAL_PUZZLE_COMPLETED_RESULT",
        requestId: "wrong-uuid-00000000-0000-0000-0000-000000000000",
        sessionId: "session-001",
        teamId: "A",
        timestamp: "2026-10-17T03:05:01.000Z",
        stateVersion: 2,
        payload: .finalPuzzleCompletedResult(accepted: true)
    )
    let wrongEffects = state.receive(wrongResult)
    assertEqual(state.coordinatesRevealed, false, "coordinates remain unrevealed on mismatched requestId")
    assertEqual(state.pendingNotices.count, 1, "pendingNotices still contains pending notice")
    assertTest(wrongEffects.contains(where: {
        if case .log(let ev, _) = $0 { return ev == "RESULT_IGNORED" }
        return false
    }), "Mismatched result emits RESULT_IGNORED log")

    // 正しい requestId の RESULT を受信 -> 受理されて coordinatesRevealed = true になる
    let correctResult = ARGameplayEnvelope(
        protocolVersion: "0.1",
        type: "FINAL_PUZZLE_COMPLETED_RESULT",
        requestId: myReqId,
        sessionId: "session-001",
        teamId: "A",
        timestamp: "2026-10-17T03:05:02.000Z",
        stateVersion: 3,
        payload: .finalPuzzleCompletedResult(accepted: true)
    )
    let correctEffects = state.receive(correctResult)
    assertEqual(state.coordinatesRevealed, true, "coordinatesRevealed is true on matching result")
    assertEqual(state.pendingNotices.count, 0, "pendingNotices is cleared on matching result")
    assertTest(correctEffects.contains(where: {
        if case .log(let ev, _) = $0 { return ev == "RESULT_ACCEPTED" }
        return false
    }), "Matching result emits RESULT_ACCEPTED log")

    // 重複した RESULT を再度受信 -> 無視されること
    let dupEffects = state.receive(correctResult)
    assertTest(dupEffects.contains(where: {
        if case .log(let ev, _) = $0 { return ev == "RESULT_IGNORED" }
        return false
    }), "Duplicate result is ignored")
}

// MARK: - 8. Staff Override Behavior

private func testStaffOverrideBehavior() {
    print("\n--- 8. Staff Override Deduplication & Lower Step Handling ---")

    var state = ARCommunicationState()
    state.setConnectionReady(true)

    let snapshot = ARStateSyncData(
        assigned: true,
        phase: "INTERFERENCE",
        interferenceCleared: true,
        finalPuzzleUnlocked: true,
        coordinatesRevealed: false,
        stopWaveEffectStarted: false,
        stopWaveEffectStartedAt: nil,
        stopWaveEffectEndsAt: nil,
        gameClearedAt: nil,
        stateVersion: 1,
        sessionId: "session-001",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.000Z"
    )
    _ = state.applySnapshot(snapshot)

    // Staff 強制指示 1 (overrideRequestId: "req-ov-1", step: 2)
    let override1 = ARGameplayEnvelope(
        protocolVersion: "0.1",
        type: "FINAL_PUZZLE_STEP_SET",
        requestId: nil,
        sessionId: "session-001",
        teamId: "A",
        timestamp: "2026-10-17T03:02:00.000Z",
        stateVersion: 2,
        payload: .finalPuzzleStepSet(overrideRequestId: "11111111-1111-1111-1111-111111111111", step: 2)
    )
    _ = state.receive(override1)
    assertEqual(state.completedSteps, 2, "completedSteps set to 2 by staff override")

    // ユーザーがローカルで Step 3 に進める
    _ = state.perform(.advanceFinalPuzzleStep)
    assertEqual(state.completedSteps, 3, "completedSteps advanced locally to 3")

    // 同一 overrideRequestId の重複指示を受信: 進行を巻き戻してはならない！
    let dupOverride = ARGameplayEnvelope(
        protocolVersion: "0.1",
        type: "FINAL_PUZZLE_STEP_SET",
        requestId: nil,
        sessionId: "session-001",
        teamId: "A",
        timestamp: "2026-10-17T03:03:00.000Z",
        stateVersion: 3,
        payload: .finalPuzzleStepSet(overrideRequestId: "11111111-1111-1111-1111-111111111111", step: 2)
    )
    let dupActions = state.receive(dupOverride)
    assertEqual(state.completedSteps, 3, "Duplicate override NEVER rolls back later local progress")
    assertTest(dupActions.contains(where: {
        if case .log(let ev, _) = $0 { return ev == "OVERRIDE_IGNORED_DUPLICATE" }
        return false
    }), "Duplicate override emits OVERRIDE_IGNORED_DUPLICATE")

    // 新規 overrideRequestId で lower step (step: 1) の指示を受信: 新規指示なので受理される！
    let newLowerOverride = ARGameplayEnvelope(
        protocolVersion: "0.1",
        type: "FINAL_PUZZLE_STEP_SET",
        requestId: nil,
        sessionId: "session-001",
        teamId: "A",
        timestamp: "2026-10-17T03:04:00.000Z",
        stateVersion: 4,
        payload: .finalPuzzleStepSet(overrideRequestId: "22222222-2222-2222-2222-222222222222", step: 1)
    )
    _ = state.receive(newLowerOverride)
    assertEqual(state.completedSteps, 1, "NEW staff override may set lower step")

    // 新規 overrideRequestId で step 3 を受信: 座標表示解禁
    let step3Override = ARGameplayEnvelope(
        protocolVersion: "0.1",
        type: "FINAL_PUZZLE_STEP_SET",
        requestId: nil,
        sessionId: "session-001",
        teamId: "A",
        timestamp: "2026-10-17T03:05:00.000Z",
        stateVersion: 5,
        payload: .finalPuzzleStepSet(overrideRequestId: "33333333-3333-3333-3333-333333333333", step: 3)
    )
    _ = state.receive(step3Override)
    assertEqual(state.completedSteps, 3, "completedSteps set to 3")
    assertEqual(state.coordinatesRevealed, true, "coordinatesRevealed unlocked by step 3 override")
}

// MARK: - 9. State Version Ordering & Gaps

private func testStateVersionOrderingAndGaps() {
    print("\n--- 9. State Version Ordering & Gaps ---")

    var state = ARCommunicationState()
    state.setConnectionReady(true)

    let snapshot = ARStateSyncData(
        assigned: true,
        phase: "OBSERVATION",
        interferenceCleared: false,
        finalPuzzleUnlocked: false,
        coordinatesRevealed: false,
        stopWaveEffectStarted: false,
        stopWaveEffectStartedAt: nil,
        stopWaveEffectEndsAt: nil,
        gameClearedAt: nil,
        stateVersion: 5,
        sessionId: "session-001",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.000Z"
    )
    _ = state.applySnapshot(snapshot)
    assertEqual(state.lastStateVersion, 5, "lastStateVersion is 5")

    // 同一 stateVersion: 5 の別メッセージは正常処理されること
    let sameVerMsg = ARGameplayEnvelope(
        protocolVersion: "0.1",
        type: "INTERFERENCE_STARTED",
        requestId: nil,
        sessionId: "session-001",
        teamId: nil,
        timestamp: "2026-10-17T03:01:00.000Z",
        stateVersion: 5,
        payload: .interferenceStarted(phase: "INTERFERENCE", effectAt: "2026-10-17T03:00:00.500Z")
    )
    let sameVerEffects = state.receive(sameVerMsg)
    assertEqual(state.phase, "INTERFERENCE", "Same-version message is accepted")
    assertTest(!sameVerEffects.contains(where: {
        if case .log(let ev, _) = $0 { return ev == "STALE_STATE_VERSION_IGNORED" }
        return false
    }), "Same version is NOT marked as stale")

    // 古い stateVersion: 4 のメッセージはロールバックせずに拒否されること
    let staleMsg = ARGameplayEnvelope(
        protocolVersion: "0.1",
        type: "INTERFERENCE_STARTED",
        requestId: nil,
        sessionId: "session-001",
        teamId: nil,
        timestamp: "2026-10-17T03:00:30.000Z",
        stateVersion: 4,
        payload: .interferenceStarted(phase: "OBSERVATION", effectAt: "2026-10-17T03:00:00.500Z")
    )
    let staleEffects = state.receive(staleMsg)
    assertEqual(state.phase, "INTERFERENCE", "Phase not rolled back by stale message")
    assertTest(staleEffects.contains(where: {
        if case .log(let ev, _) = $0 { return ev == "STALE_STATE_VERSION_IGNORED" }
        return false
    }), "Stale message emits STALE_STATE_VERSION_IGNORED")

    // バージョンギャップ検知 (current: 5 -> msg: 8): .requestSync エフェクトが発行されること
    let gapMsg = ARGameplayEnvelope(
        protocolVersion: "0.1",
        type: "FINAL_TRANSMISSION_STARTED",
        requestId: nil,
        sessionId: "session-001",
        teamId: nil,
        timestamp: "2026-10-17T03:05:00.000Z",
        stateVersion: 8,
        payload: .finalTransmissionStarted(phase: "FINAL_TRANSMISSION")
    )
    let gapEffects = state.receive(gapMsg)
    assertEqual(state.lastStateVersion, 8, "lastStateVersion updated to 8")
    assertTest(gapEffects.contains(where: {
        if case .requestSync = $0 { return true }
        return false
    }), "Version gap emits .requestSync effect")
}

// MARK: - 10b. Interference Shared Start Time

private func testInterferenceEffectAt() {
    print("\n--- 10b. Interference Shared Start Time ---")

    func decodeStarted(_ payload: String) -> ARGameplayDecodeError? {
        let json = """
        {
          "protocolVersion": "0.1",
          "type": "INTERFERENCE_STARTED",
          "sessionId": "session-001",
          "teamId": null,
          "timestamp": "2026-10-17T03:00:00.000Z",
          "stateVersion": 1,
          "payload": \(payload)
        }
        """
        do { _ = try ARGameplayEnvelope.decode(Data(json.utf8)); return nil }
        catch let error as ARGameplayDecodeError { return error }
        catch { return .invalidJson }
    }
    assertEqual(decodeStarted(#"{ "phase": "INTERFERENCE" }"#), nil, "Older Server without effectAt is accepted")
    assertEqual(decodeStarted(#"{ "phase": "INTERFERENCE", "effectAt": "soon" }"#), .invalidPayload, "A non-ISO effectAt is rejected")
    assertEqual(decodeStarted(#"{ "phase": "INTERFERENCE", "effectAt": null }"#), .invalidPayload, "Null effectAt is rejected")
    assertEqual(decodeStarted(#"{ "phase": "INTERFERENCE", "effectAt": "2026-10-17T03:00:00.500Z" }"#), nil, "effectAt with milliseconds decodes")

    var state = ARCommunicationState()
    state.setConnectionReady(true)
    let snapshot = ARStateSyncData(
        assigned: true, phase: "ANALYSIS", interferenceCleared: false, finalPuzzleUnlocked: false,
        coordinatesRevealed: false, stopWaveEffectStarted: false, stopWaveEffectStartedAt: nil,
        stopWaveEffectEndsAt: nil, gameClearedAt: nil, stateVersion: 1, sessionId: "session-001",
        teamId: "A", timestamp: "2026-10-17T03:00:00.000Z")
    _ = state.applySnapshot(snapshot)
    let effectAt = ProtocolDateFormatter.date(from: "2026-10-17T03:00:00.500Z")!
    _ = state.receive(ARGameplayEnvelope(
        protocolVersion: "0.1", type: "INTERFERENCE_STARTED", requestId: nil, sessionId: "session-001",
        teamId: nil, timestamp: "2026-10-17T03:00:00.000Z", stateVersion: 2,
        payload: .interferenceStarted(phase: "INTERFERENCE", effectAt: "2026-10-17T03:00:00.500Z")))
    assertTest(state.noiseVisible, "Interference is recorded on receipt")
    assertTest(!state.isNoiseShown(at: effectAt.addingTimeInterval(-0.1)), "Noise waits for effectAt")
    assertTest(state.isNoiseShown(at: effectAt), "Noise starts at effectAt")

    // A same-version snapshot must not cause a known reservation to start early.
    _ = state.applySnapshot(ARStateSyncData(
        assigned: true, phase: "INTERFERENCE", interferenceCleared: false, finalPuzzleUnlocked: false,
        coordinatesRevealed: false, stopWaveEffectStarted: false, stopWaveEffectStartedAt: nil,
        stopWaveEffectEndsAt: nil, gameClearedAt: nil, stateVersion: 2, sessionId: "session-001",
        teamId: "A", timestamp: "2026-10-17T03:00:00.000Z"))
    assertEqual(state.noiseEffectAt, "2026-10-17T03:00:00.500Z", "Same-version snapshot preserves the reservation")
    assertTest(!state.isNoiseShown(at: effectAt.addingTimeInterval(-10)), "Snapshot does not start noise early")
    _ = state.applySnapshot(ARStateSyncData(
        assigned: true, phase: "INTERFERENCE", interferenceCleared: false, finalPuzzleUnlocked: false,
        coordinatesRevealed: false, stopWaveEffectStarted: false, stopWaveEffectStartedAt: nil,
        stopWaveEffectEndsAt: nil, gameClearedAt: nil, stateVersion: 3, sessionId: "session-001",
        teamId: "A", timestamp: "2026-10-17T03:00:01.000Z"))
    assertEqual(state.noiseEffectAt, nil, "Newer snapshot clears the old reservation")
    assertTest(state.isNoiseShown(at: effectAt.addingTimeInterval(-10)), "Unknown snapshot start shows at once")
    _ = state.receive(ARGameplayEnvelope(
        protocolVersion: "0.1", type: "INTERFERENCE_STARTED", requestId: nil, sessionId: "session-001",
        teamId: nil, timestamp: "2026-10-17T03:00:02.000Z", stateVersion: 4,
        payload: .interferenceStarted(phase: "INTERFERENCE", effectAt: nil)))
    assertTest(state.isNoiseShown(at: effectAt.addingTimeInterval(-10)), "Legacy start without effectAt shows at once")
}

// MARK: - 10. Stop Wave Timeline Calculations

private func testStopWaveTimelineCalculations() {
    print("\n--- 10. Stop Wave Timeline Calculations ---")

    var state = ARCommunicationState()

    // 未設定時
    assertEqual(state.stopWaveStatus(), "未開始", "Default stopWaveStatus is '未開始'")
    assertEqual(state.stopWaveProgress(), 0.0, "Default stopWaveProgress is 0.0")

    // FINAL_TRANSMISSION フェーズで予約待ち
    let transEnv = ARGameplayEnvelope(
        protocolVersion: "0.1",
        type: "FINAL_TRANSMISSION_STARTED",
        requestId: nil,
        sessionId: "session-001",
        teamId: nil,
        timestamp: "2026-10-17T03:00:00.000Z",
        stateVersion: 1,
        payload: .finalTransmissionStarted(phase: "FINAL_TRANSMISSION")
    )
    state.setConnectionReady(true)
    let snapshot = ARStateSyncData(
        assigned: true,
        phase: "INTERFERENCE",
        interferenceCleared: true,
        finalPuzzleUnlocked: true,
        coordinatesRevealed: true,
        stopWaveEffectStarted: false,
        stopWaveEffectStartedAt: nil,
        stopWaveEffectEndsAt: nil,
        gameClearedAt: nil,
        stateVersion: 1,
        sessionId: "session-001",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.000Z"
    )
    _ = state.applySnapshot(snapshot)
    _ = state.receive(transEnv)
    assertEqual(state.stopWaveStatus(), "停止波演出待機中（開始予約待ち）", "Waiting reservation status description")

    // STOP_WAVE_EFFECT_STARTED (10:00:10 ~ 10:00:20 の10秒間)
    let startStr = "2026-10-17T10:00:10.000Z"
    let endStr = "2026-10-17T10:00:20.000Z"
    let stopWaveEnv = ARGameplayEnvelope(
        protocolVersion: "0.1",
        type: "STOP_WAVE_EFFECT_STARTED",
        requestId: nil,
        sessionId: "session-001",
        teamId: nil,
        timestamp: "2026-10-17T10:00:05.000Z",
        stateVersion: 2,
        payload: .stopWaveEffectStarted(started: true, startedAt: startStr, endsAt: endStr)
    )
    _ = state.receive(stopWaveEnv)

    // 1. 開始前 (10:00:06, あと4秒)
    let dateBefore = ProtocolDateFormatter.date(from: "2026-10-17T10:00:06.000Z")!
    assertEqual(state.stopWaveStatus(at: dateBefore), "開始待機中 (あと4秒)", "Status before start")
    assertEqual(state.stopWaveProgress(at: dateBefore), 0.0, "Progress before start is 0.0")

    // 2. 実行中 (10:00:15, 5秒経過 / 10秒 = 50%)
    let dateRunning = ProtocolDateFormatter.date(from: "2026-10-17T10:00:15.000Z")!
    assertEqual(state.stopWaveStatus(at: dateRunning), "停止波演出中 (50%)", "Status during running")
    assertEqual(state.stopWaveProgress(at: dateRunning), 0.5, "Progress during running is 0.5")

    // 3. 完了後 (10:00:25)
    let dateEnded = ProtocolDateFormatter.date(from: "2026-10-17T10:00:25.000Z")!
    assertEqual(state.stopWaveStatus(at: dateEnded), "停止波演出完了", "Status after ended")
    assertEqual(state.stopWaveProgress(at: dateEnded), 1.0, "Progress after ended is 1.0")
}

// MARK: - 11. Error Handling & Secret Masking

private func testErrorHandlingAndSecretMasking() {
    print("\n--- 11. Error Handling & Secret Masking ---")

    var state = ARCommunicationState()
    state.setConnectionReady(true)

    let snapshot = ARStateSyncData(
        assigned: true,
        phase: "INTERFERENCE",
        interferenceCleared: true,
        finalPuzzleUnlocked: false,
        coordinatesRevealed: false,
        stopWaveEffectStarted: false,
        stopWaveEffectStartedAt: nil,
        stopWaveEffectEndsAt: nil,
        gameClearedAt: nil,
        stateVersion: 1,
        sessionId: "session-001",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.000Z"
    )
    _ = state.applySnapshot(snapshot)

    _ = state.perform(.removalPresented)
    let reqId = state.pendingNotices.first!.requestId

    // retryable: false のエラー受信 -> pendingNotices から削除されて無限リトライ防止
    let errEffects = state.handleError(requestId: reqId, code: "INVALID_STATE", retryable: false)
    assertEqual(state.lastErrorCode, "INVALID_STATE", "lastErrorCode set to INVALID_STATE")
    assertEqual(state.pendingNotices.count, 0, "Nonretryable error purges pending notice")
    assertTest(errEffects.contains(where: {
        if case .log(let ev, let det) = $0 { return ev == "GAMEPLAY_ERROR" && det.contains("code=INVALID_STATE") }
        return false
    }), "handleError emits safe log")

    // 未知のエラーコード (機密を含む可能性のあるコード) -> UNKNOWN_ERROR に置換
    let secretErrEffects = state.handleError(requestId: nil, code: "SECRET_TOKEN_XYZ_INVALID", retryable: true)
    assertEqual(state.lastErrorCode, "UNKNOWN_ERROR", "Unknown error code replaced with UNKNOWN_ERROR")
    assertTest(!secretErrEffects.contains(where: {
        if case .log(_, let det) = $0 { return det.contains("SECRET_TOKEN_XYZ_INVALID") }
        return false
    }), "Log details do not contain raw secret error code")
}
