import Foundation

// MARK: - Assertion Utilities

var totalTests = 0
var passedTests = 0
var failedTests = 0

func assertTest(_ condition: Bool, _ name: String, file: String = #file, line: Int = #line) {
    totalTests += 1
    if condition {
        passedTests += 1
        print("  [PASS] \(name)")
    } else {
        failedTests += 1
        print("  [FAIL] \(name) at \(file):\(line)")
    }
}

func assertEqual<T: Equatable>(_ a: T, _ b: T, _ name: String, file: String = #file, line: Int = #line) {
    totalTests += 1
    if a == b {
        passedTests += 1
        print("  [PASS] \(name)")
    } else {
        failedTests += 1
        print("  [FAIL] \(name): expected [\(b)], got [\(a)] at \(file):\(line)")
    }
}

// MARK: - Test Cases

print("=== Running ServerARConnection Tests ===")

// 1. CLIENT_HELLO JSON エンコードの検査
func testClientHelloEncoding() {
    print("\n--- 1. ClientHello Envelope Encoding ---")
    let payload = ClientHelloPayload(role: "AR", clientId: "ar-ios-001", clientVersion: "0.1.0", deviceToken: "dummy-secret-token")
    let envelope = ClientHelloEnvelope(requestId: "b9bfc855-1c2f-4abe-a736-bb5b7d086062", timestamp: "2026-10-17T03:00:00.000Z", payload: payload)

    guard let data = try? JSONEncoder().encode(envelope),
          let jsonObject = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
        assertTest(false, "ClientHello JSON should be serializable")
        return
    }

    assertEqual(jsonObject["protocolVersion"] as? String, "0.1", "protocolVersion is '0.1'")
    assertEqual(jsonObject["type"] as? String, "CLIENT_HELLO", "type is 'CLIENT_HELLO'")
    assertEqual(jsonObject["requestId"] as? String, "b9bfc855-1c2f-4abe-a736-bb5b7d086062", "requestId matches")
    assertEqual(jsonObject["timestamp"] as? String, "2026-10-17T03:00:00.000Z", "timestamp matches")

    // 重要: sessionId と teamId が明示的な JSON null であること
    assertTest(jsonObject.keys.contains("sessionId"), "sessionId key must be present in JSON")
    assertTest(jsonObject["sessionId"] is NSNull, "sessionId must be null in JSON")
    assertTest(jsonObject.keys.contains("teamId"), "teamId key must be present in JSON")
    assertTest(jsonObject["teamId"] is NSNull, "teamId must be null in JSON")

    // 重要: stateVersion は絶対に存在しないこと
    assertTest(!jsonObject.keys.contains("stateVersion"), "stateVersion must NOT be in CLIENT_HELLO")

    // payload 検査
    guard let payloadDict = jsonObject["payload"] as? [String: Any] else {
        assertTest(false, "payload dictionary exists")
        return
    }
    assertEqual(payloadDict["role"] as? String, "AR", "payload.role is 'AR'")
    assertEqual(payloadDict["clientId"] as? String, "ar-ios-001", "payload.clientId matches")
    assertEqual(payloadDict["clientVersion"] as? String, "0.1.0", "payload.clientVersion matches")
    assertEqual(payloadDict["deviceToken"] as? String, "dummy-secret-token", "payload.deviceToken matches")
}

// 2. STATE_SYNC_REQUESTED JSON エンコードの検査
func testStateSyncRequestedEncoding() {
    print("\n--- 2. StateSyncRequested Envelope Encoding ---")
    let envelope = StateSyncRequestedEnvelope(requestId: "cc5f0c30-8427-43da-b458-ddb376129fe2", sessionId: "ar-integration-001", teamId: "A", timestamp: "2026-10-17T03:00:01.000Z")

    guard let data = try? JSONEncoder().encode(envelope),
          let jsonObject = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
        assertTest(false, "StateSyncRequested JSON should be serializable")
        return
    }

    assertEqual(jsonObject["protocolVersion"] as? String, "0.1", "protocolVersion is '0.1'")
    assertEqual(jsonObject["type"] as? String, "STATE_SYNC_REQUESTED", "type is 'STATE_SYNC_REQUESTED'")
    assertEqual(jsonObject["requestId"] as? String, "cc5f0c30-8427-43da-b458-ddb376129fe2", "requestId matches")
    assertEqual(jsonObject["sessionId"] as? String, "ar-integration-001", "sessionId matches")
    assertEqual(jsonObject["teamId"] as? String, "A", "teamId matches")

    // 重要: stateVersion は絶対に存在しないこと
    assertTest(!jsonObject.keys.contains("stateVersion"), "stateVersion must NOT be in STATE_SYNC_REQUESTED")

    // payload は空のオブジェクト {} であること
    guard let payloadDict = jsonObject["payload"] as? [String: Any] else {
        assertTest(false, "payload dictionary exists")
        return
    }
    assertEqual(payloadDict.count, 0, "payload is empty object {}")
}

// 3. URL バリデーションの検査
func testURLValidator() {
    print("\n--- 3. URL Validator ---")

    // 正常URL
    let validUrl = "wss://machikane26-game-server.gdsc-osaka.workers.dev/ws?sessionId=ar-integration-001&teamId=A"
    switch URLValidator.validate(urlString: validUrl) {
    case .success(let endpoint):
        assertEqual(endpoint.sessionId, "ar-integration-001", "Valid URL extracts sessionId")
        assertEqual(endpoint.teamId, "A", "Valid URL extracts teamId")
    case .failure(let err):
        assertTest(false, "Valid URL should succeed, failed with: \(err.safeDescription)")
    }

    // teamId = B, C, D も正常
    for t in ["B", "C", "D"] {
        let u = "wss://example.com/ws?sessionId=sess_123&teamId=\(t)"
        switch URLValidator.validate(urlString: u) {
        case .success(let endpoint):
            assertEqual(endpoint.teamId, t, "Team \(t) is accepted")
        case .failure:
            assertTest(false, "Team \(t) should be accepted")
        }
    }

    // 拒否ケース 1: スキームが不正 (ws, https, http)
    assertTest(URLValidator.validate(urlString: "ws://example.com/ws?sessionId=s1&teamId=A") == .failure(.invalidScheme(actualScheme: "ws")), "Reject ws://")
    assertTest(URLValidator.validate(urlString: "https://example.com/ws?sessionId=s1&teamId=A") == .failure(.invalidScheme(actualScheme: "https")), "Reject https://")
    assertTest(URLValidator.validate(urlString: "http://example.com/ws?sessionId=s1&teamId=A") == .failure(.invalidScheme(actualScheme: "http")), "Reject http://")

    // 拒否ケース 2: パスが不正
    assertTest(URLValidator.validate(urlString: "wss://example.com/websocket?sessionId=s1&teamId=A") == .failure(.invalidPath(actualPath: "/websocket")), "Reject /websocket path")
    assertTest(URLValidator.validate(urlString: "wss://example.com/?sessionId=s1&teamId=A") == .failure(.invalidPath(actualPath: "/")), "Reject / path")

    // 拒否ケース 3: userinfo 拒否
    assertTest(URLValidator.validate(urlString: "wss://user:pass@example.com/ws?sessionId=s1&teamId=A") == .failure(.disallowedUserInfo), "Reject userinfo in URL")

    // 拒否ケース 4: fragment 拒否
    assertTest(URLValidator.validate(urlString: "wss://example.com/ws?sessionId=s1&teamId=A#frag") == .failure(.disallowedFragment), "Reject fragment in URL")

    // 拒否ケース 5: sessionId 欠落 / 形式不正
    assertTest(URLValidator.validate(urlString: "wss://example.com/ws?teamId=A") == .failure(.missingSessionId), "Reject missing sessionId")
    assertTest(URLValidator.validate(urlString: "wss://example.com/ws?sessionId=invalid@char!&teamId=A") == .failure(.invalidSessionIdFormat), "Reject special characters in sessionId")

    // 拒否ケース 6: teamId 欠落 / 不正チーム
    assertTest(URLValidator.validate(urlString: "wss://example.com/ws?sessionId=s1") == .failure(.missingTeamId), "Reject missing teamId")
    assertTest(URLValidator.validate(urlString: "wss://example.com/ws?sessionId=s1&teamId=E") == .failure(.invalidTeamId(actualTeam: "E")), "Reject teamId E")
    assertTest(URLValidator.validate(urlString: "wss://example.com/ws?sessionId=s1&teamId=a") == .failure(.invalidTeamId(actualTeam: "a")), "Reject lowercase teamId a")

    // 拒否ケース 7: 禁止クエリ (role, token, 未知クエリ)
    assertTest(URLValidator.validate(urlString: "wss://example.com/ws?sessionId=s1&teamId=A&role=AR") == .failure(.disallowedQueryParameter(key: "role")), "Reject role query")
    assertTest(URLValidator.validate(urlString: "wss://example.com/ws?sessionId=s1&teamId=A&token=secret") == .failure(.disallowedQueryParameter(key: "token")), "Reject token query")
    assertTest(URLValidator.validate(urlString: "wss://example.com/ws?sessionId=s1&teamId=A&deviceToken=secret") == .failure(.disallowedQueryParameter(key: "deviceToken")), "Reject deviceToken query")
    assertTest(URLValidator.validate(urlString: "wss://example.com/ws?sessionId=s1&teamId=A&unknown=true") == .failure(.disallowedQueryParameter(key: "unknown")), "Reject unknown query")

    // 拒否ケース 8: 重複クエリ (duplicate query)
    assertTest(URLValidator.validate(urlString: "wss://example.com/ws?sessionId=s1&teamId=A&sessionId=s2") == .failure(.duplicateQueryParameter(key: "sessionId")), "Reject duplicate sessionId query")
    assertTest(URLValidator.validate(urlString: "wss://example.com/ws?sessionId=s1&teamId=A&teamId=B") == .failure(.duplicateQueryParameter(key: "teamId")), "Reject duplicate teamId query")
}

// 4. CLIENT_HELLO_RESULT Fixture パースと検証
func testHelloResultFixtureAndValidation() {
    print("\n--- 4. CLIENT_HELLO_RESULT Fixture & Validation ---")
    guard let data = TestFixtures.pr20HelloResultJson.data(using: .utf8),
          let envelope = try? JSONDecoder().decode(ClientHelloResultEnvelope.self, from: data) else {
        assertTest(false, "Pr20 CLIENT_HELLO_RESULT fixture must be decodable")
        return
    }

    assertEqual(envelope.protocolVersion, "0.1", "Fixture protocolVersion is 0.1")
    assertEqual(envelope.type, "CLIENT_HELLO_RESULT", "Fixture type matches")
    assertEqual(envelope.requestId, "b9bfc855-1c2f-4abe-a736-bb5b7d086062", "Fixture requestId matches")
    assertEqual(envelope.sessionId, "ar-integration-001", "Fixture sessionId matches")
    assertEqual(envelope.teamId, "A", "Fixture teamId matches")
    assertEqual(envelope.payload.accepted, true, "payload.accepted is true")
    assertEqual(envelope.payload.role, "AR", "payload.role is AR")
    assertEqual(envelope.payload.clientId, "ar-ios-001", "payload.clientId matches")
    assertEqual(envelope.payload.assignedSessionId, "ar-integration-001", "payload.assignedSessionId matches")
    assertEqual(envelope.payload.assignedTeamId, "A", "payload.assignedTeamId matches")

    // 状態マシンでの照合テスト
    let sm = ConnectionStateMachine()
    let endpoint = ValidConnectionEndpoint(url: URL(string: "wss://example.com/ws?sessionId=ar-integration-001&teamId=A")!, sessionId: "ar-integration-001", teamId: "A")
    _ = sm.startConnection(endpoint: endpoint, clientId: "ar-ios-001", clientVersion: "0.1.0", deviceToken: "dummy")
    let gen = sm.currentGeneration

    // 不正な requestId を渡すとプロトコル違反として切断されること
    let badReqEnvelope = ClientHelloResultEnvelope(
        protocolVersion: "0.1",
        type: "CLIENT_HELLO_RESULT",
        requestId: "wrong-uuid",
        sessionId: "ar-integration-001",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.100Z",
        payload: ClientHelloResultPayload(accepted: true, role: "AR", clientId: "ar-ios-001", assignedSessionId: "ar-integration-001", assignedTeamId: "A")
    )
    let badActions = sm.handleHelloResult(envelope: badReqEnvelope, generation: gen)
    assertTest(badActions.contains(where: {
        if case .notifyStatusChange(.disconnected(reason: .protocolViolation(let code))) = $0 {
            return code == "REQUEST_ID_MISMATCH"
        }
        return false
    }), "Reject RESULT with mismatched requestId")
}

// 5. STATE_SYNC Fixture パースと同一 stateVersion 許容テスト
func testStateSyncFixtureAndHandling() {
    print("\n--- 5. STATE_SYNC Fixture & Version Handling ---")
    guard let data = TestFixtures.pr20StateSyncInitialJson.data(using: .utf8),
          let envelope = try? JSONDecoder().decode(StateSyncEnvelope.self, from: data) else {
        assertTest(false, "Pr20 STATE_SYNC initial fixture must be decodable")
        return
    }

    assertEqual(envelope.protocolVersion, "0.1", "STATE_SYNC protocolVersion is 0.1")
    assertEqual(envelope.type, "STATE_SYNC", "STATE_SYNC type matches")
    assertEqual(envelope.sessionId, "ar-integration-001", "STATE_SYNC sessionId matches")
    assertEqual(envelope.teamId, "A", "STATE_SYNC teamId matches")
    assertEqual(envelope.stateVersion, 0, "Initial stateVersion is 0")
    assertEqual(envelope.payload.assigned, true, "payload.assigned is true")
    assertEqual(envelope.payload.phase, "OBSERVATION", "payload.phase is OBSERVATION")
    assertEqual(envelope.payload.interferenceCleared, false, "interferenceCleared is false")
    assertEqual(envelope.payload.coordinatesRevealed, false, "coordinatesRevealed is false")

    // requestId が存在しないことの検証（EnvelopeHeader で requestId == nil）
    let header = try? JSONDecoder().decode(EnvelopeHeader.self, from: data)
    assertEqual(header?.requestId, nil, "STATE_SYNC has NO requestId")

    // 状態マシンの初回および追加同期処理
    let sm = ConnectionStateMachine()
    let endpoint = ValidConnectionEndpoint(url: URL(string: "wss://example.com/ws?sessionId=ar-integration-001&teamId=A")!, sessionId: "ar-integration-001", teamId: "A")
    _ = sm.startConnection(endpoint: endpoint, clientId: "ar-ios-001", clientVersion: "0.1.0", deviceToken: "dummy")
    let gen = sm.currentGeneration

    // HELLO_RESULT を適用
    guard let helloData = TestFixtures.pr20HelloResultJson.data(using: .utf8),
          let _ = try? JSONDecoder().decode(ClientHelloResultEnvelope.self, from: helloData) else {
        return
    }
    // sm の requestId と合わせるために sm の状態に合わせて作成
    if case .awaitingHelloResult(_, let reqId, _) = sm.currentState {
        let matchingHello = ClientHelloResultEnvelope(
            protocolVersion: "0.1",
            type: "CLIENT_HELLO_RESULT",
            requestId: reqId,
            sessionId: "ar-integration-001",
            teamId: "A",
            timestamp: "2026-10-17T03:00:00.100Z",
            payload: ClientHelloResultPayload(accepted: true, role: "AR", clientId: "ar-ios-001", assignedSessionId: "ar-integration-001", assignedTeamId: "A")
        )
        _ = sm.handleHelloResult(envelope: matchingHello, generation: gen)
    }

    // 初回 STATE_SYNC
    let initialActions = sm.handleStateSync(envelope: envelope, generation: gen)
    assertTest(initialActions.contains(where: {
        if case .updateSyncData(_, let isInitial) = $0 { return isInitial == true }
        return false
    }), "Initial STATE_SYNC triggers updateSyncData(isInitial: true)")
    assertEqual(sm.initialSyncCount, 1, "initialSyncCount incremented to 1")

    // 再同期要求
    let reqActions = sm.requestSync(generation: gen)
    assertTest(reqActions.contains(where: {
        if case .startTimer(let timer, _) = $0 { return timer == .additionalSync }
        return false
    }), "requestSync starts additionalSync timer")

    // 同じ stateVersion = 0 の追加 STATE_SYNC を受信しても正常処理されること
    let additionalActions = sm.handleStateSync(envelope: envelope, generation: gen)
    assertTest(additionalActions.contains(where: {
        if case .updateSyncData(_, let isInitial) = $0 { return isInitial == false }
        return false
    }), "Same stateVersion in additional STATE_SYNC is handled normally")
    assertEqual(sm.additionalSyncCount, 1, "additionalSyncCount incremented to 1")
}

// 6. unassigned null の STATE_SYNC デコード検査
func testUnassignedStateSync() {
    print("\n--- 6. Unassigned STATE_SYNC (null fields) ---")
    guard let data = TestFixtures.pr20StateSyncUnassignedJson.data(using: .utf8),
          let envelope = try? JSONDecoder().decode(StateSyncEnvelope.self, from: data) else {
        assertTest(false, "Unassigned STATE_SYNC fixture must be decodable")
        return
    }

    assertEqual(envelope.sessionId, nil, "envelope.sessionId is null")
    assertEqual(envelope.teamId, nil, "envelope.teamId is null")
    assertEqual(envelope.payload.assigned, false, "payload.assigned is false")
    assertEqual(envelope.payload.phase, nil, "phase is null")
    assertEqual(envelope.payload.interferenceCleared, nil, "interferenceCleared is null")
    assertEqual(envelope.payload.coordinatesRevealed, nil, "coordinatesRevealed is null")
    assertEqual(envelope.payload.stopWaveEffectStarted, nil, "stopWaveEffectStarted is null")
}

// 7. ERROR Fixture パースと検査
func testErrorFixture() {
    print("\n--- 7. ERROR Fixture ---")
    guard let data = TestFixtures.pr20ErrorJson.data(using: .utf8),
          let envelope = try? JSONDecoder().decode(ErrorEnvelope.self, from: data) else {
        assertTest(false, "ERROR fixture must be decodable")
        return
    }

    assertEqual(envelope.protocolVersion, "0.1", "ERROR protocolVersion is 0.1")
    assertEqual(envelope.type, "ERROR", "ERROR type is ERROR")
    assertEqual(envelope.payload.code, "INVALID_MESSAGE", "ERROR code matches")
    assertEqual(envelope.payload.retryable, false, "ERROR retryable matches")

    // 状態マシンでの処理
    let sm = ConnectionStateMachine()
    let endpoint = ValidConnectionEndpoint(url: URL(string: "wss://example.com/ws?sessionId=s1&teamId=A")!, sessionId: "s1", teamId: "A")
    _ = sm.startConnection(endpoint: endpoint, clientId: "c1", clientVersion: "1.0", deviceToken: "tok")
    let gen = sm.currentGeneration

    let actions = sm.handleError(envelope: envelope, generation: gen)
    assertTest(actions.contains(where: {
        if case .notifyStatusChange(.error(let code, let retry)) = $0 {
            return code == "INVALID_MESSAGE" && retry == false
        }
        return false
    }), "handleError transitions to .error status with code and retryable")
}

// 8. generation 隔離による旧接続イベント無視テスト
func testGenerationIsolation() {
    print("\n--- 8. Generation Isolation ---")
    let sm = ConnectionStateMachine()
    let endpoint = ValidConnectionEndpoint(url: URL(string: "wss://example.com/ws?sessionId=s1&teamId=A")!, sessionId: "s1", teamId: "A")
    _ = sm.startConnection(endpoint: endpoint, clientId: "c1", clientVersion: "1.0", deviceToken: "tok")
    let oldGen = sm.currentGeneration

    // 新しい接続を開始（generation が更新される）
    _ = sm.startConnection(endpoint: endpoint, clientId: "c1", clientVersion: "1.0", deviceToken: "tok")
    let newGen = sm.currentGeneration
    assertTest(oldGen != newGen, "New connection creates distinct generation UUID")

    // 古い generation で HELLO_RESULT を渡しても無視されること
    let dummyResult = ClientHelloResultEnvelope(
        protocolVersion: "0.1",
        type: "CLIENT_HELLO_RESULT",
        requestId: "dummy",
        sessionId: "s1",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.000Z",
        payload: ClientHelloResultPayload(accepted: true, role: "AR", clientId: "c1", assignedSessionId: "s1", assignedTeamId: "A")
    )
    let staleActions = sm.handleHelloResult(envelope: dummyResult, generation: oldGen)
    assertEqual(staleActions, [.log(event: "STALE_TASK_IGNORED", details: "event=HELLO_RESULT")], "Stale generation events are ignored")
}

// 9. 正しい synced -> requestSync -> timeout のタイムアウト切断テスト
func testAdditionalSyncTimeout() {
    print("\n--- 9. Additional Sync Timeout Handling (synced -> requestSync -> timeout) ---")
    let sm = ConnectionStateMachine()
    let endpoint = ValidConnectionEndpoint(url: URL(string: "wss://example.com/ws?sessionId=s1&teamId=A")!, sessionId: "s1", teamId: "A")
    _ = sm.startConnection(endpoint: endpoint, clientId: "c1", clientVersion: "1.0", deviceToken: "tok")
    let gen = sm.currentGeneration

    guard case .awaitingHelloResult(_, let reqId, _) = sm.currentState else {
        assertTest(false, "Should be awaitingHelloResult")
        return
    }

    // HELLO_RESULT 受信
    let helloRes = ClientHelloResultEnvelope(
        protocolVersion: "0.1",
        type: "CLIENT_HELLO_RESULT",
        requestId: reqId,
        sessionId: "s1",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.100Z",
        payload: ClientHelloResultPayload(accepted: true, role: "AR", clientId: "c1", assignedSessionId: "s1", assignedTeamId: "A")
    )
    _ = sm.handleHelloResult(envelope: helloRes, generation: gen)

    // 初回 STATE_SYNC 受信 -> synced 状態へ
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

    // 再同期要求 -> isSyncing == true
    _ = sm.requestSync(generation: gen)

    // additionalSync タイムアウト発火
    let timeoutActions = sm.handleTimeout(timerType: .additionalSync, generation: gen)
    assertTest(timeoutActions.contains(where: {
        if case .notifyStatusChange(.disconnected(reason: .additionalSyncTimeout)) = $0 { return true }
        return false
    }), "Active additionalSync timeout transitions to disconnected(.additionalSyncTimeout)")
}

// 10. 未知の message type に対する安全な継続テスト（秘密漏洩防止）
func testUnknownMessageType() {
    print("\n--- 10. Unknown Message Type Handling ---")
    let sm = ConnectionStateMachine()
    let gen = sm.currentGeneration
    let actions = sm.handleUnknownType(typeName: "UNKNOWN_TYPE_WITH_SECRET_TOKEN_abc123", generation: gen)
    assertEqual(actions, [.log(event: "UNKNOWN_TYPE_IGNORED", details: "type=UNKNOWN_TYPE")], "Unknown type is safely recorded as fixed UNKNOWN_TYPE without echoing input")
}

// 11. プロトコルバージョン違い (protocolVersion != "0.1") の拒否テスト
func testProtocolVersionMismatch() {
    print("\n--- 11. Protocol Version Mismatch ---")
    let sm = ConnectionStateMachine()
    let endpoint = ValidConnectionEndpoint(url: URL(string: "wss://example.com/ws?sessionId=s1&teamId=A")!, sessionId: "s1", teamId: "A")
    _ = sm.startConnection(endpoint: endpoint, clientId: "c1", clientVersion: "1.0", deviceToken: "tok")
    let gen = sm.currentGeneration

    guard case .awaitingHelloResult(_, let reqId, _) = sm.currentState else { return }

    // protocolVersion が "0.2" の HELLO_RESULT は拒否されること
    let badHello = ClientHelloResultEnvelope(
        protocolVersion: "0.2",
        type: "CLIENT_HELLO_RESULT",
        requestId: reqId,
        sessionId: "s1",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.100Z",
        payload: ClientHelloResultPayload(accepted: true, role: "AR", clientId: "c1", assignedSessionId: "s1", assignedTeamId: "A")
    )
    let actions = sm.handleHelloResult(envelope: badHello, generation: gen)
    assertTest(actions.contains(where: {
        if case .notifyStatusChange(.disconnected(reason: .protocolViolation(let code))) = $0 {
            return code == "PROTOCOL_VERSION_MISMATCH"
        }
        return false
    }), "Reject HELLO_RESULT with protocolVersion != 0.1")
}

// 12. 割当 envelope 違い (envelope session/team と payload assignment 不一致) テスト
func testAssignmentEnvelopeMismatch() {
    print("\n--- 12. Assignment Envelope Mismatch ---")
    let sm = ConnectionStateMachine()
    let endpoint = ValidConnectionEndpoint(url: URL(string: "wss://example.com/ws?sessionId=s1&teamId=A")!, sessionId: "s1", teamId: "A")
    _ = sm.startConnection(endpoint: endpoint, clientId: "c1", clientVersion: "1.0", deviceToken: "tok")
    let gen = sm.currentGeneration

    guard case .awaitingHelloResult(_, let reqId, _) = sm.currentState else { return }

    // envelope の sessionId と payload の assignedSessionId が不一致
    let mismatchedEnvelope = ClientHelloResultEnvelope(
        protocolVersion: "0.1",
        type: "CLIENT_HELLO_RESULT",
        requestId: reqId,
        sessionId: "s1",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.100Z",
        payload: ClientHelloResultPayload(accepted: true, role: "AR", clientId: "c1", assignedSessionId: "s2", assignedTeamId: "A")
    )
    let actions = sm.handleHelloResult(envelope: mismatchedEnvelope, generation: gen)
    assertTest(actions.contains(where: {
        if case .notifyStatusChange(.disconnected(reason: .protocolViolation(let code))) = $0 {
            return code == "ASSIGNMENT_MISMATCH"
        }
        return false
    }), "Reject HELLO_RESULT when envelope sessionId differs from payload assignedSessionId")
}

// 13. assigned: true の欠損・未知 phase 拒否テスト
func testAssignedMissingFieldsAndInvalidPhase() {
    print("\n--- 13. Assigned Missing Fields & Invalid Phase ---")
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

    // 未知 phase ("UNKNOWN_PHASE") は拒否
    let badPhaseSync = StateSyncEnvelope(
        protocolVersion: "0.1",
        type: "STATE_SYNC",
        sessionId: "s1",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.200Z",
        stateVersion: 0,
        payload: ARStateSyncPayload(role: "AR", assigned: true, phase: "UNKNOWN_PHASE", interferenceCleared: false, finalPuzzleUnlocked: false, coordinatesRevealed: false, stopWaveEffectStarted: false, stopWaveEffectStartedAt: nil, stopWaveEffectEndsAt: nil, gameClearedAt: nil)
    )
    let badPhaseActions = sm.handleStateSync(envelope: badPhaseSync, generation: gen)
    assertTest(badPhaseActions.contains(where: {
        if case .notifyStatusChange(.disconnected(reason: .protocolViolation(let code))) = $0 {
            return code == "INVALID_PHASE"
        }
        return false
    }), "Reject STATE_SYNC with unknown phase")

    // bool 欠損 (coordinatesRevealed が nil) は拒否
    let missingFieldSync = StateSyncEnvelope(
        protocolVersion: "0.1",
        type: "STATE_SYNC",
        sessionId: "s1",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.200Z",
        stateVersion: 0,
        payload: ARStateSyncPayload(role: "AR", assigned: true, phase: "OBSERVATION", interferenceCleared: false, finalPuzzleUnlocked: false, coordinatesRevealed: nil, stopWaveEffectStarted: false, stopWaveEffectStartedAt: nil, stopWaveEffectEndsAt: nil, gameClearedAt: nil)
    )
    let missingFieldActions = sm.handleStateSync(envelope: missingFieldSync, generation: gen)
    assertTest(missingFieldActions.contains(where: {
        if case .notifyStatusChange(.disconnected(reason: .protocolViolation(let code))) = $0 {
            return code == "MISSING_ASSIGNED_FIELDS"
        }
        return false
    }), "Reject STATE_SYNC with missing assigned boolean fields")
}

// 14. エラーログに秘密が含まれないことの検証
func testErrorLogContainsNoSecrets() {
    print("\n--- 14. Error Log Contains No Secrets ---")
    let sm = ConnectionStateMachine()
    let endpoint = ValidConnectionEndpoint(url: URL(string: "wss://example.com/ws?sessionId=s1&teamId=A")!, sessionId: "s1", teamId: "A")
    _ = sm.startConnection(endpoint: endpoint, clientId: "c1", clientVersion: "1.0", deviceToken: "tok")
    let gen = sm.currentGeneration

    // スキーマ外の機密入りエラーコード "SECRET_TOKEN_XYZ_FAILED"
    let secretErrorEnvelope = ErrorEnvelope(
        protocolVersion: "0.1",
        type: "ERROR",
        requestId: "r1",
        sessionId: "s1",
        teamId: "A",
        timestamp: "2026-10-17T03:00:00.300Z",
        payload: ErrorPayload(code: "SECRET_TOKEN_XYZ_FAILED", message: "super secret token value leak", retryable: false, details: nil)
    )
    let actions = sm.handleError(envelope: secretErrorEnvelope, generation: gen)
    assertTest(actions.contains(where: {
        if case .notifyStatusChange(.error(let code, _)) = $0 {
            return code == "UNKNOWN_ERROR"
        }
        return false
    }), "Unknown error code replaced with UNKNOWN_ERROR")
    assertTest(!actions.contains(where: {
        if case .log(_, let details) = $0 {
            return details.contains("SECRET_TOKEN_XYZ_FAILED") || details.contains("super secret")
        }
        return false
    }), "Error log does not contain raw error code or message")

    // URLValidationError の safeDescription に未検証入力が含まれないこと
    let schemeErr = URLValidationError.invalidScheme(actualScheme: "http://malicious-secret.com")
    assertEqual(schemeErr.safeDescription, "スキームが不正です (wss限定)。", "safeDescription has fixed text for invalidScheme")
}

// 15. 無効な状態でのタイムアウト無視テスト
func testInvalidTimeoutIgnored() {
    print("\n--- 15. Invalid Timeout Ignored ---")
    let sm = ConnectionStateMachine()
    let endpoint = ValidConnectionEndpoint(url: URL(string: "wss://example.com/ws?sessionId=s1&teamId=A")!, sessionId: "s1", teamId: "A")
    _ = sm.startConnection(endpoint: endpoint, clientId: "c1", clientVersion: "1.0", deviceToken: "tok")
    let gen = sm.currentGeneration

    // awaitingHelloResult 状態で additionalSync タイムアウトが発火しても無視されること
    let actions = sm.handleTimeout(timerType: .additionalSync, generation: gen)
    assertEqual(actions, [.log(event: "STALE_TIMER_IGNORED", details: "timer=additionalSync")], "Ignored additionalSync timeout when awaitingHelloResult")

    // 正常に synced まで進める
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

    // isSyncing == false の状態で additionalSync タイムアウトが届いても切断されないこと
    let staleActions = sm.handleTimeout(timerType: .additionalSync, generation: gen)
    assertEqual(staleActions, [.log(event: "STALE_TIMER_IGNORED", details: "timer=additionalSync")], "Ignored additionalSync timeout when not syncing")
    if case .synced = sm.currentState {
        assertTest(true, "StateMachine remains synced")
    } else {
        assertTest(false, "StateMachine should remain synced")
    }
}

// 16. unassigned null pair (result -> sync -> resync) 一連フローのテスト
func testUnassignedFlow() {
    print("\n--- 16. Unassigned Full Flow (null result -> sync -> resync) ---")
    let sm = ConnectionStateMachine()
    let endpoint = ValidConnectionEndpoint(url: URL(string: "wss://example.com/ws?sessionId=s1&teamId=A")!, sessionId: "s1", teamId: "A")
    _ = sm.startConnection(endpoint: endpoint, clientId: "c1", clientVersion: "1.0", deviceToken: "tok")
    let gen = sm.currentGeneration

    guard case .awaitingHelloResult(_, let reqId, _) = sm.currentState else { return }

    // unassigned HELLO_RESULT (sessionId / teamId / assignedSessionId / assignedTeamId は全て null)
    let nullHello = ClientHelloResultEnvelope(
        protocolVersion: "0.1",
        type: "CLIENT_HELLO_RESULT",
        requestId: reqId,
        sessionId: nil,
        teamId: nil,
        timestamp: "2026-10-17T03:00:00.100Z",
        payload: ClientHelloResultPayload(accepted: true, role: "AR", clientId: "c1", assignedSessionId: nil, assignedTeamId: nil)
    )
    let helloActions = sm.handleHelloResult(envelope: nullHello, generation: gen)
    assertTest(helloActions.contains(where: {
        if case .notifyStatusChange(.awaitingInitialSync) = $0 { return true }
        return false
    }), "Unassigned HELLO_RESULT accepted and transitions to awaitingInitialSync")

    // unassigned STATE_SYNC (assigned: false, sessionId: null, teamId: null, payload 全て null)
    let nullSync = StateSyncEnvelope(
        protocolVersion: "0.1",
        type: "STATE_SYNC",
        sessionId: nil,
        teamId: nil,
        timestamp: "2026-10-17T03:00:00.200Z",
        stateVersion: 1,
        payload: ARStateSyncPayload(role: "AR", assigned: false, phase: nil, interferenceCleared: nil, finalPuzzleUnlocked: nil, coordinatesRevealed: nil, stopWaveEffectStarted: nil, stopWaveEffectStartedAt: nil, stopWaveEffectEndsAt: nil, gameClearedAt: nil)
    )
    let syncActions = sm.handleStateSync(envelope: nullSync, generation: gen)
    assertTest(syncActions.contains(where: {
        if case .updateSyncData(let data, let isInitial) = $0 {
            return isInitial == true && data.assigned == false && data.sessionId == nil
        }
        return false
    }), "Unassigned initial STATE_SYNC accepted")
    assertEqual(sm.initialSyncCount, 1, "Unassigned initialSyncCount is 1")

    // 再同期要求
    let resyncActions = sm.requestSync(generation: gen)
    assertTest(resyncActions.contains(where: {
        if case .sendHello(_, let data) = $0 {
            if let str = String(data: data, encoding: .utf8) {
                // sessionId と teamId が null pair として明示エンコードされていること
                return str.contains("\"sessionId\":null") && str.contains("\"teamId\":null")
            }
        }
        return false
    }), "Unassigned requestSync encodes null pair for sessionId and teamId")

    // 追加 unassigned STATE_SYNC
    let addSyncActions = sm.handleStateSync(envelope: nullSync, generation: gen)
    assertTest(addSyncActions.contains(where: {
        if case .updateSyncData(let data, let isInitial) = $0 {
            return isInitial == false && data.assigned == false
        }
        return false
    }), "Unassigned additional STATE_SYNC accepted")
    assertEqual(sm.additionalSyncCount, 1, "Unassigned additionalSyncCount is 1")
}

// MARK: - Execute All

// PR #20 common.schema.json / connection.schema.json at 15b2172.
func testPinnedSchemaEnumsAndIDs() {
    assertEqual(ProtocolConstants.knownGamePhases,
                Set(["OBSERVATION", "ANALYSIS", "INTERFERENCE", "FINAL_TRANSMISSION", "FINISHED"]),
                "Phase values match the pinned PR20 schema")
    assertEqual(ProtocolConstants.allowedErrorCodes,
                Set(["INVALID_JSON", "INVALID_MESSAGE", "UNSUPPORTED_VERSION", "UNKNOWN_TYPE",
                     "UNAUTHENTICATED", "FORBIDDEN", "SESSION_NOT_FOUND", "TEAM_NOT_FOUND",
                     "INVALID_STATE", "CONFLICT", "INTERNAL_ERROR"]),
                "Error codes match the pinned PR20 schema")
    assertTest(!ConnectionStateMachine.isValidClientId("ar-id\n"), "Reject trailing newline in client ID")
    assertTest(URLValidator.validate(urlString: "wss://example.com/ws?sessionId=s1%0A&teamId=A")
               == .failure(.invalidSessionIdFormat), "Reject encoded newline in session ID")
}

testPinnedSchemaEnumsAndIDs()

testClientHelloEncoding()
testStateSyncRequestedEncoding()
testURLValidator()
testHelloResultFixtureAndValidation()
testStateSyncFixtureAndHandling()
testUnassignedStateSync()
testErrorFixture()
testGenerationIsolation()
testAdditionalSyncTimeout()
testUnknownMessageType()
testProtocolVersionMismatch()
testAssignmentEnvelopeMismatch()
testAssignedMissingFieldsAndInvalidPhase()
testErrorLogContainsNoSecrets()
testInvalidTimeoutIgnored()
testUnassignedFlow()

// Export the actual production encoder output for independent JSON Schema validation.
func exportARNoticeWireFixtures() {
    guard let directory = ProcessInfo.processInfo.environment["AR_POC_WIRE_EXPORT_DIR"] else { return }
    do {
        try FileManager.default.createDirectory(atPath: directory, withIntermediateDirectories: true)
        for type in ["INTERFERENCE_REMOVAL_PRESENTED", "FINAL_PUZZLE_COMPLETED"] {
            let notice = AROutgoingNotice(type: type,
                requestId: "11111111-1111-4111-8111-111111111111", sessionId: "fixture-session", teamId: "A")
            let data = try notice.encodedData(timestamp: Date(timeIntervalSince1970: 1_792_200_000))
            try data.write(to: URL(fileURLWithPath: directory).appendingPathComponent(type + ".json"))
        }
        assertTest(true, "Production notice encoders exported for canonical Schema verification")
    } catch {
        assertTest(false, "Production notice encoder export failed")
    }
}
exportARNoticeWireFixtures()
runGameplayTests()
runTransportPolicyTests()
runReviewRegressionTests()
runProductionTransportTests()
runDeviceControlPolicyTests()
runTimeSyncTests()

print("\n==========================================")
print("TEST SUMMARY: \(passedTests) / \(totalTests) passed, \(failedTests) failed.")
print("==========================================")

if failedTests > 0 {
    exit(1)
} else {
    exit(0)
}
