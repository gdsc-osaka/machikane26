import Foundation

/// B Transport 固有のポリシー・状態遷移・セキュリティ検証テストスイート
public func runTransportPolicyTests() {
    print("\n=== Running Transport Policy & Reconnect Tests ===")

    testReconnectPolicyBackoff()
    testReconnectPolicyJitter()
    testReconnectPolicyRetryability()
    testURLValidatorTransportOptions()
    testEndpointAssignmentUpdate()
    testStateMachineDynamicAssignment()
    testStateMachineSyncedInvalidStateError()
    testStaleGenerationGuard()

    print("=== Finished Transport Policy & Reconnect Tests ===\n")
}

// 1. 指数バックオフとキャップのテスト
private func testReconnectPolicyBackoff() {
    print("--- TransportTest: Exponential Backoff & Cap ---")
    let policy = ReconnectPolicy(baseDelay: 1.0, maxDelay: 30.0, jitterRatio: 0.1)

    assertEqual(policy.backoffDelay(forAttempt: 0), 1.0, "Attempt 0 delay is 1.0s")
    assertEqual(policy.backoffDelay(forAttempt: 1), 2.0, "Attempt 1 delay is 2.0s")
    assertEqual(policy.backoffDelay(forAttempt: 2), 4.0, "Attempt 2 delay is 4.0s")
    assertEqual(policy.backoffDelay(forAttempt: 3), 8.0, "Attempt 3 delay is 8.0s")
    assertEqual(policy.backoffDelay(forAttempt: 4), 16.0, "Attempt 4 delay is 16.0s")
    assertEqual(policy.backoffDelay(forAttempt: 5), 30.0, "Attempt 5 delay is capped at 30.0s")
    assertEqual(policy.backoffDelay(forAttempt: 10), 30.0, "Attempt 10 delay is capped at 30.0s")
}

// 2. ジッター計算テスト (決定論的ファクター注入)
private func testReconnectPolicyJitter() {
    print("--- TransportTest: Jitter Calculation ---")
    let policy = ReconnectPolicy(baseDelay: 10.0, maxDelay: 30.0, jitterRatio: 0.2)

    // randomFactor = 0.5 (中央値: 1.0倍) -> 10.0s
    let midDelay = policy.delayWithJitter(forAttempt: 0, randomFactor: 0.5)
    assertEqual(midDelay, 10.0, "Middle jitter factor results in nominal delay")

    // randomFactor = 0.0 (下限: 1.0 - 0.2 = 0.8倍) -> 8.0s
    let minDelay = policy.delayWithJitter(forAttempt: 0, randomFactor: 0.0)
    assertEqual(minDelay, 8.0, "Min jitter factor results in 0.8x nominal delay")

    // randomFactor = 1.0 (上限: 1.0 + 0.2 = 1.2倍) -> 12.0s
    let maxDelay = policy.delayWithJitter(forAttempt: 0, randomFactor: 1.0)
    assertEqual(maxDelay, 12.0, "Max jitter factor results in 1.2x nominal delay")

    // 上限キャップがジッター適用後も30.0sを超えないこと
    let cappedDelay = policy.delayWithJitter(forAttempt: 5, randomFactor: 1.0)
    assertEqual(cappedDelay, 30.0, "Jittered delay does not exceed maxDelay cap")
}

// 3. DisconnectReason 及び ErrorCode に基づくリトライ可否判定テスト
private func testReconnectPolicyRetryability() {
    print("--- TransportTest: Retryability Evaluation ---")

    // リトライ不可の理由
    assertTest(!ReconnectPolicy.isRetryable(reason: .userInitiated), "userInitiated is not retryable")
    assertTest(!ReconnectPolicy.isRetryable(reason: .backgroundTransition), "backgroundTransition is not retryable")
    assertTest(!ReconnectPolicy.isRetryable(reason: .unauthenticated), "unauthenticated is not retryable")
    assertTest(!ReconnectPolicy.isRetryable(reason: .protocolViolation(reasonCode: "TEST")), "protocolViolation is not retryable")

    // リトライ可能な理由
    assertTest(ReconnectPolicy.isRetryable(reason: .helloTimeout), "helloTimeout is retryable")
    assertTest(ReconnectPolicy.isRetryable(reason: .initialSyncTimeout), "initialSyncTimeout is retryable")
    assertTest(ReconnectPolicy.isRetryable(reason: .additionalSyncTimeout), "additionalSyncTimeout is retryable")
    assertTest(ReconnectPolicy.isRetryable(reason: .transportClosed(code: 1006)), "transportClosed is retryable")

    // 恒久エラーコード（リトライ不可）
    assertTest(!ReconnectPolicy.isRetryable(reason: .serverError(code: "UNAUTHENTICATED")), "UNAUTHENTICATED is not retryable")
    assertTest(!ReconnectPolicy.isRetryable(reason: .serverError(code: "FORBIDDEN")), "FORBIDDEN is not retryable")
    assertTest(!ReconnectPolicy.isRetryable(reason: .serverError(code: "EMPTY_TOKEN")), "EMPTY_TOKEN is not retryable")
    assertTest(!ReconnectPolicy.isRetryable(reason: .serverError(code: "INVALID_CLIENT_ID")), "INVALID_CLIENT_ID is not retryable")
    assertTest(!ReconnectPolicy.isRetryable(reason: .serverError(code: "SESSION_NOT_FOUND")), "SESSION_NOT_FOUND is not retryable")
    assertTest(!ReconnectPolicy.isRetryable(reason: .serverError(code: "TEAM_NOT_FOUND")), "TEAM_NOT_FOUND is not retryable")

    // 一時的エラーコード（リトライ可能）
    assertTest(ReconnectPolicy.isRetryable(reason: .serverError(code: "INTERNAL_ERROR")), "INTERNAL_ERROR is retryable")
    assertTest(ReconnectPolicy.isRetryable(reason: .serverError(code: "CONFLICT")), "CONFLICT is retryable")
}

// 4. URLValidator の拡張オプションテスト
private func testURLValidatorTransportOptions() {
    print("--- TransportTest: URLValidator Transport Options ---")

    // allowMissingTeam: true の場合、teamId なしでも成功
    let unassignedUrl = "wss://example.com/ws?sessionId=s1"
    switch URLValidator.validate(urlString: unassignedUrl, allowMissingTeam: true) {
    case .success(let endpoint):
        assertEqual(endpoint.sessionId, "s1", "Extracts sessionId")
        assertEqual(endpoint.teamId, nil, "teamId is nil for unassigned AR")
    case .failure(let err):
        assertTest(false, "Should allow missing team when configured: \(err.safeDescription)")
    }

    // allowMissingTeam: true でも不正な teamId は拒否
    let badTeamUrl = "wss://example.com/ws?sessionId=s1&teamId=Z"
    switch URLValidator.validate(urlString: badTeamUrl, allowMissingTeam: true) {
    case .success:
        assertTest(false, "Should still reject invalid teamId Z")
    case .failure(let err):
        assertEqual(err, .invalidTeamId(actualTeam: "Z"), "Rejects invalid teamId Z")
    }

    assertTest(URLValidator.validate(urlString: "ws://example.com/ws?sessionId=s1&teamId=A") == .failure(.invalidScheme(actualScheme: "ws")), "Released transport always rejects insecure ws")

    // allowMissingTeam: true であってもトークンなどの秘密クエリは厳格に拒否
    let secretQueryUrl = "wss://example.com/ws?sessionId=s1&token=secret123"
    switch URLValidator.validate(urlString: secretQueryUrl, allowMissingTeam: true) {
    case .success:
        assertTest(false, "Secret token query must never be allowed")
    case .failure(let err):
        assertEqual(err, .disallowedQueryParameter(key: "token"), "Secret token query rejected")
    }
}

// 5. ValidConnectionEndpoint の割当更新テスト
private func testEndpointAssignmentUpdate() {
    print("--- TransportTest: ValidConnectionEndpoint Assignment Update ---")
    let initialUrl = URL(string: "wss://example.com/ws?sessionId=s1&teamId=A")!
    let endpoint = ValidConnectionEndpoint(url: initialUrl, sessionId: "s1", teamId: "A")

    let updated = endpoint.updatingAssignment(sessionId: "s2", teamId: "B")
    assertEqual(updated.sessionId, "s2", "Endpoint updated sessionId to s2")
    assertEqual(updated.teamId, "B", "Endpoint updated teamId to B")
    assertTest(updated.url.absoluteString.contains("sessionId=s2"), "URL contains updated sessionId")
    assertTest(updated.url.absoluteString.contains("teamId=B"), "URL contains updated teamId")
}

// 6. 接続状態マシンでの動的 assignment 更新テスト
private func testStateMachineDynamicAssignment() {
    print("--- TransportTest: StateMachine Dynamic Assignment Update ---")
    let sm = ConnectionStateMachine()
    let endpoint = ValidConnectionEndpoint(url: URL(string: "wss://example.com/ws?sessionId=s1&teamId=A")!, sessionId: "s1", teamId: "A")
    _ = sm.startConnection(endpoint: endpoint, clientId: "c1", clientVersion: "1.0", deviceToken: "tok")
    let gen = sm.currentGeneration

    guard case .awaitingHelloResult(_, let reqId, _) = sm.currentState else {
        assertTest(false, "Must be awaitingHelloResult")
        return
    }

    let hello = ClientHelloResultEnvelope(
        protocolVersion: "0.1",
        type: "CLIENT_HELLO_RESULT",
        requestId: reqId,
        sessionId: "s1",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.100Z",
        payload: ClientHelloResultPayload(accepted: true, role: "AR", clientId: "c1", assignedSessionId: "s1", assignedTeamId: "A")
    )
    _ = sm.handleHelloResult(envelope: hello, generation: gen)

    let initialSync = StateSyncEnvelope(
        protocolVersion: "0.1",
        type: "STATE_SYNC",
        sessionId: "s1",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.200Z",
        stateVersion: 0,
        payload: ARStateSyncPayload(role: "AR", assigned: true, phase: "OBSERVATION", interferenceCleared: false, finalPuzzleUnlocked: false, coordinatesRevealed: false, stopWaveEffectStarted: false, stopWaveEffectStartedAt: nil, stopWaveEffectEndsAt: nil, gameClearedAt: nil)
    )
    _ = sm.handleStateSync(envelope: initialSync, generation: gen)

    // スタッフ画面等による動的割当変更 (sessionId=s2, teamId=B)
    let updatedSync = StateSyncEnvelope(
        protocolVersion: "0.1",
        type: "STATE_SYNC",
        sessionId: "s2",
        teamId: "B",
        timestamp: "2026-10-17T03:00:05.000Z",
        stateVersion: 1,
        payload: ARStateSyncPayload(role: "AR", assigned: true, phase: "OBSERVATION", interferenceCleared: false, finalPuzzleUnlocked: false, coordinatesRevealed: false, stopWaveEffectStarted: false, stopWaveEffectStartedAt: nil, stopWaveEffectEndsAt: nil, gameClearedAt: nil)
    )

    let actions = sm.handleStateSync(envelope: updatedSync, generation: gen)
    assertTest(actions.contains(where: {
        if case .log(let event, let details) = $0 {
            return event == "STATE_SYNC_ASSIGNMENT_UPDATED" && details.contains("session=s2") && details.contains("team=B")
        }
        return false
    }), "Dynamic assignment update logged and accepted without disconnect")

    if case .synced(let ep, let s, let t, let v, _) = sm.currentState {
        assertEqual(s, "s2", "Assigned session updated to s2")
        assertEqual(t, "B", "Assigned team updated to B")
        assertEqual(v, 1, "State version updated to 1")
        assertEqual(ep.sessionId, "s2", "Endpoint sessionId updated to s2")
        assertEqual(ep.teamId, "B", "Endpoint teamId updated to B")
    } else {
        assertTest(false, "State must remain synced after assignment update")
    }
}

// 7. synced 状態での INVALID_STATE エラー耐性テスト (切断されないこと)
private func testStateMachineSyncedInvalidStateError() {
    print("--- TransportTest: Synced INVALID_STATE Error Resilience ---")
    let sm = ConnectionStateMachine()
    let endpoint = ValidConnectionEndpoint(url: URL(string: "wss://example.com/ws?sessionId=s1&teamId=A")!, sessionId: "s1", teamId: "A")
    _ = sm.startConnection(endpoint: endpoint, clientId: "c1", clientVersion: "1.0", deviceToken: "tok")
    let gen = sm.currentGeneration

    guard case .awaitingHelloResult(_, let reqId, _) = sm.currentState else { return }
    let hello = ClientHelloResultEnvelope(
        protocolVersion: "0.1",
        type: "CLIENT_HELLO_RESULT",
        requestId: reqId,
        sessionId: "s1",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.100Z",
        payload: ClientHelloResultPayload(accepted: true, role: "AR", clientId: "c1", assignedSessionId: "s1", assignedTeamId: "A")
    )
    _ = sm.handleHelloResult(envelope: hello, generation: gen)
    let sync = StateSyncEnvelope(
        protocolVersion: "0.1",
        type: "STATE_SYNC",
        sessionId: "s1",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.200Z",
        stateVersion: 0,
        payload: ARStateSyncPayload(role: "AR", assigned: true, phase: "OBSERVATION", interferenceCleared: false, finalPuzzleUnlocked: false, coordinatesRevealed: false, stopWaveEffectStarted: false, stopWaveEffectStartedAt: nil, stopWaveEffectEndsAt: nil, gameClearedAt: nil)
    )
    _ = sm.handleStateSync(envelope: sync, generation: gen)

    // ゲームプレイ中の INVALID_STATE エラーを受信
    let invalidStateError = ErrorEnvelope(
        protocolVersion: "0.1",
        type: "ERROR",
        requestId: "req-gameplay-01",
        sessionId: "s1",
        teamId: "A",
        timestamp: "2026-10-17T03:00:02.000Z",
        payload: ErrorPayload(code: "INVALID_STATE", message: "Cannot perform action in current phase", retryable: false, details: nil)
    )

    let actions = sm.handleError(envelope: invalidStateError, generation: gen)
    assertTest(!actions.contains(where: {
        if case .closeTransport = $0 { return true }
        return false
    }), "INVALID_STATE in synced state does not close transport")

    if case .synced = sm.currentState {
        assertTest(true, "StateMachine remains synced on INVALID_STATE")
    } else {
        assertTest(false, "StateMachine should remain synced on INVALID_STATE")
    }
}

// 8. generation ガードテスト
private func testStaleGenerationGuard() {
    print("--- TransportTest: Stale Generation Guard ---")
    let sm = ConnectionStateMachine()
    let endpoint = ValidConnectionEndpoint(url: URL(string: "wss://example.com/ws?sessionId=s1&teamId=A")!, sessionId: "s1", teamId: "A")
    _ = sm.startConnection(endpoint: endpoint, clientId: "c1", clientVersion: "1.0", deviceToken: "tok")
    let gen1 = sm.currentGeneration

    _ = sm.startConnection(endpoint: endpoint, clientId: "c1", clientVersion: "1.0", deviceToken: "tok")
    let gen2 = sm.currentGeneration
    assertTest(gen1 != gen2, "Subsequent connection has unique generation")

    let staleActions = sm.disconnect(reason: .transportClosed(code: nil), generation: gen1)
    assertEqual(staleActions, [.log(event: "STALE_TASK_IGNORED", details: "event=DISCONNECT")], "Old generation disconnect action ignored")
}
