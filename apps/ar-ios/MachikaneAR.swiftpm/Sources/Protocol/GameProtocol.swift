import Foundation

/// Official protocol game phases from packages/protocol/schemas/websocket-message.schema.json
public enum ProtocolPhase: String, Codable, CaseIterable {
    case observation = "OBSERVATION"
    case analysis = "ANALYSIS"
    case interference = "INTERFERENCE"
    case finalTransmission = "FINAL_TRANSMISSION"
    case finished = "FINISHED"
}

/// Target coordinates format according to packages/protocol/schemas/final-puzzle.schema.json
/// RA in degrees 0...359; declination in signed degrees -90...90.
public struct CelestialCoordinates: Codable, Equatable, Hashable {
    public let ra: Int
    public let dec: Int

    public init?(ra: Int, dec: Int) {
        guard (0...359).contains(ra) && (-90...90).contains(dec) else {
            return nil
        }
        self.ra = ra
        self.dec = dec
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let decodedRA = try container.decode(Int.self, forKey: .ra)
        let decodedDec = try container.decode(Int.self, forKey: .dec)

        guard (0...359).contains(decodedRA) && (-90...90).contains(decodedDec) else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(
                    codingPath: decoder.codingPath,
                    debugDescription: "CelestialCoordinates out of valid range: ra=\(decodedRA) (expected 0...359 degrees), dec=\(decodedDec) (expected -90...90 degrees)"
                )
            )
        }

        self.ra = decodedRA
        self.dec = decodedDec
    }

    private enum CodingKeys: String, CodingKey {
        case ra
        case dec
    }
}

/// Outbound events sent by AR client to Game Server.
/// Compliant with protocol schemas: removalPresented and completed payloads are empty objects {}.
public enum ClientEvent: Equatable {
    case stateSyncRequested // Kept for schema completeness; non-goal for standalone vertical slice
    case interferenceRemovalPresented
    case finalPuzzleCompleted

    public var messageType: String {
        switch self {
        case .stateSyncRequested:
            return "STATE_SYNC_REQUESTED"
        case .interferenceRemovalPresented:
            return "INTERFERENCE_REMOVAL_PRESENTED"
        case .finalPuzzleCompleted:
            return "FINAL_PUZZLE_COMPLETED"
        }
    }
}

/// Inbound events received by AR client from Game Server (or Mock).
public enum ServerEvent: Equatable {
    /// STATE_SYNC is kept as a protocol definition stub; active sync implementation is a future milestone.
    case stateSync(
        isAssigned: Bool,
        phase: ProtocolPhase?,
        interferenceCleared: Bool?,
        finalPuzzleUnlocked: Bool?,
        coordinatesRevealed: Bool?,
        revealedCoordinates: CelestialCoordinates?,
        stopWaveEffectStarted: Bool?,
        stopWaveEffectStartedAt: String?,
        stopWaveEffectEndsAt: String?,
        gameClearedAt: String?
    )
    case interferenceStarted(phase: ProtocolPhase)
    case interferenceCleared(cleared: Bool)
    case interferenceRemovalPresentedResult(ok: Bool, finalPuzzleUnlocked: Bool)
    case finalPuzzleCompletedResult(accepted: Bool, coordinates: CelestialCoordinates)
    case finalPuzzleStepSet(overrideRequestId: String, step: Int, coordinates: CelestialCoordinates?)
    case stopWaveEffectStarted(started: Bool, startedAt: String, endsAt: String)
    case gameCleared(clearedAt: String)
    case error(code: String, message: String)

    public var messageType: String {
        switch self {
        case .stateSync:
            return "STATE_SYNC"
        case .interferenceStarted:
            return "INTERFERENCE_STARTED"
        case .interferenceCleared:
            return "INTERFERENCE_CLEARED"
        case .interferenceRemovalPresentedResult:
            return "INTERFERENCE_REMOVAL_PRESENTED_RESULT"
        case .finalPuzzleCompletedResult:
            return "FINAL_PUZZLE_COMPLETED_RESULT"
        case .finalPuzzleStepSet:
            return "FINAL_PUZZLE_STEP_SET"
        case .stopWaveEffectStarted:
            return "STOP_WAVE_EFFECT_STARTED"
        case .gameCleared:
            return "GAME_CLEARED"
        case .error:
            return "ERROR"
        }
    }
}

/// Local transport context envelope pairing an inbound event with target session and team context.
public struct ServerEventEnvelope: Equatable {
    public let sessionId: String
    public let teamId: String
    public let event: ServerEvent

    public init(sessionId: String, teamId: String, event: ServerEvent) {
        self.sessionId = sessionId
        self.teamId = teamId
        self.event = event
    }
}

/// Record of an outbound event logged for inspection in Debug Menu.
public struct ClientEventRecord: Identifiable, Equatable {
    public let id: UUID
    public let timestamp: Date
    public let type: String
    public let payloadSummary: String

    public init(id: UUID = UUID(), timestamp: Date = Date(), type: String, payloadSummary: String) {
        self.id = id
        self.timestamp = timestamp
        self.type = type
        self.payloadSummary = payloadSummary
    }
}
