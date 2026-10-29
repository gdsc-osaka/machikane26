import Foundation

/// PR #20 正本およびスキーマ仕様に基づくテスト用 JSON Fixture
public enum TestFixtures {
    /// real-ar-integration.md 3.2: CLIENT_HELLO_RESULT
    public static let pr20HelloResultJson = """
    {
      "protocolVersion": "0.1",
      "type": "CLIENT_HELLO_RESULT",
      "requestId": "b9bfc855-1c2f-4abe-a736-bb5b7d086062",
      "sessionId": "ar-integration-001",
      "teamId": "A",
      "timestamp": "2026-10-17T03:00:00.100Z",
      "payload": {
        "accepted": true,
        "role": "AR",
        "clientId": "ar-ios-001",
        "assignedSessionId": "ar-integration-001",
        "assignedTeamId": "A"
      }
    }
    """

    /// real-ar-integration.md 3.3: STATE_SYNC (assigned: true)
    public static let pr20StateSyncInitialJson = """
    {
      "protocolVersion": "0.1",
      "type": "STATE_SYNC",
      "sessionId": "ar-integration-001",
      "teamId": "A",
      "timestamp": "2026-10-17T03:00:00.200Z",
      "stateVersion": 0,
      "payload": {
        "role": "AR",
        "assigned": true,
        "phase": "OBSERVATION",
        "interferenceCleared": false,
        "finalPuzzleUnlocked": false,
        "coordinatesRevealed": false,
        "stopWaveEffectStarted": false,
        "stopWaveEffectStartedAt": null,
        "stopWaveEffectEndsAt": null,
        "gameClearedAt": null
      }
    }
    """

    /// real-ar-integration.md: CLIENT_HELLO_RESULT (unassigned)
    public static let pr20HelloResultUnassignedJson = """
    {
      "protocolVersion": "0.1",
      "type": "CLIENT_HELLO_RESULT",
      "requestId": "b9bfc855-1c2f-4abe-a736-bb5b7d086062",
      "sessionId": null,
      "teamId": null,
      "timestamp": "2026-10-17T03:00:00.100Z",
      "payload": {
        "accepted": true,
        "role": "AR",
        "clientId": "ar-ios-001",
        "assignedSessionId": null,
        "assignedTeamId": null
      }
    }
    """

    /// connection.schema.json: unassignedArStateSyncPayload (assigned: false)
    public static let pr20StateSyncUnassignedJson = """
    {
      "protocolVersion": "0.1",
      "type": "STATE_SYNC",
      "sessionId": null,
      "teamId": null,
      "timestamp": "2026-10-17T03:00:00.250Z",
      "stateVersion": 1,
      "payload": {
        "role": "AR",
        "assigned": false,
        "phase": null,
        "interferenceCleared": null,
        "finalPuzzleUnlocked": null,
        "coordinatesRevealed": null,
        "stopWaveEffectStarted": null,
        "stopWaveEffectStartedAt": null,
        "stopWaveEffectEndsAt": null,
        "gameClearedAt": null
      }
    }
    """

    /// real-ar-integration.md 3.5: ERROR
    public static let pr20ErrorJson = """
    {
      "protocolVersion": "0.1",
      "type": "ERROR",
      "requestId": "cc5f0c30-8427-43da-b458-ddb376129fe2",
      "sessionId": "ar-integration-001",
      "teamId": "A",
      "timestamp": "2026-10-17T03:00:01.100Z",
      "payload": {
        "code": "INVALID_MESSAGE",
        "message": "The message does not match the protocol schema.",
        "retryable": false
      }
    }
    """
}
