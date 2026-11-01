using System;
using Newtonsoft.Json;

namespace Network
{
    // ==========================================
    // Outbound Messages (AR -> Server)
    // ==========================================

    [Serializable]
    public class ClientHelloEnvelope
    {
        [JsonProperty("protocolVersion")]
        public string protocolVersion = "0.1";

        [JsonProperty("type")]
        public string type = "CLIENT_HELLO";

        [JsonProperty("requestId")]
        public string requestId;

        // HELLO 本体の sessionId, teamId は両方 null (NullValueHandling.Include で確実に JSON null を出力)
        [JsonProperty("sessionId", NullValueHandling = NullValueHandling.Include)]
        public string sessionId = null;

        [JsonProperty("teamId", NullValueHandling = NullValueHandling.Include)]
        public string teamId = null;

        [JsonProperty("timestamp")]
        public string timestamp;

        [JsonProperty("payload")]
        public ClientHelloPayload payload;
    }

    [Serializable]
    public class ClientHelloPayload
    {
        [JsonProperty("role")]
        public string role = "AR";

        [JsonProperty("clientId")]
        public string clientId;

        [JsonProperty("clientVersion")]
        public string clientVersion = "0.1.0";

        [JsonProperty("deviceToken")]
        public string deviceToken;
    }

    [Serializable]
    public class StandardEnvelope<T>
    {
        [JsonProperty("protocolVersion")]
        public string protocolVersion = "0.1";

        [JsonProperty("type")]
        public string type;

        [JsonProperty("requestId")]
        public string requestId;

        [JsonProperty("sessionId")]
        public string sessionId;

        [JsonProperty("teamId")]
        public string teamId;

        [JsonProperty("timestamp")]
        public string timestamp;

        [JsonProperty("payload")]
        public T payload;
    }

    [Serializable]
    public class EmptyPayload
    {
    }

    // ==========================================
    // Inbound Messages (Server -> AR)
    // ==========================================

    [Serializable]
    public class BaseMessage
    {
        [JsonProperty("protocolVersion")]
        public string protocolVersion;

        [JsonProperty("type")]
        public string type;

        [JsonProperty("requestId")]
        public string requestId;

        [JsonProperty("sessionId")]
        public string sessionId;

        [JsonProperty("teamId")]
        public string teamId;

        [JsonProperty("timestamp")]
        public string timestamp;

        [JsonProperty("stateVersion")]
        public int? stateVersion;

        public bool ShouldSerializestateVersion() => false;
    }

    [Serializable]
    public class ClientHelloResultMessage : BaseMessage
    {
        [JsonProperty("payload")]
        public ClientHelloResultPayload payload;
    }

    [Serializable]
    public class ClientHelloResultPayload
    {
        [JsonProperty("accepted")]
        public bool accepted;

        [JsonProperty("role")]
        public string role;

        [JsonProperty("clientId")]
        public string clientId;

        [JsonProperty("assignedSessionId")]
        public string assignedSessionId;

        [JsonProperty("assignedTeamId")]
        public string assignedTeamId;
    }

    [Serializable]
    public class StateSyncMessage : BaseMessage
    {
        [JsonProperty("payload")]
        public StateSyncPayload payload;
    }

    [Serializable]
    public class StateSyncPayload
    {
        [JsonProperty("role")]
        public string role;

        [JsonProperty("assigned")]
        public bool assigned;

        [JsonProperty("phase")]
        public string phase;

        [JsonProperty("interferenceCleared")]
        public bool interferenceCleared;

        [JsonProperty("finalPuzzleUnlocked")]
        public bool finalPuzzleUnlocked;

        [JsonProperty("coordinatesRevealed")]
        public bool coordinatesRevealed;

        [JsonProperty("stopWaveEffectStarted")]
        public bool stopWaveEffectStarted;

        [JsonProperty("stopWaveEffectStartedAt")]
        public string stopWaveEffectStartedAt;

        [JsonProperty("stopWaveEffectEndsAt")]
        public string stopWaveEffectEndsAt;

        [JsonProperty("gameClearedAt")]
        public string gameClearedAt;

        [JsonProperty("participantJoinQR")]
        public ParticipantJoinQrPayload participantJoinQR;
    }

    [Serializable]
    public class ParticipantJoinQrPayload
    {
        [JsonProperty("joinUrl")]
        public string joinUrl;

        [JsonProperty("expiresAt")]
        public string expiresAt;

        [JsonProperty("issueRequestId")]
        public string issueRequestId;
    }

    [Serializable]
    public class ParticipantJoinQrSetMessage : BaseMessage
    {
        [JsonProperty("payload")]
        public ParticipantJoinQrPayload payload;
    }

    [Serializable]
    public class ErrorMessage : BaseMessage
    {
        [JsonProperty("payload")]
        public ErrorPayload payload;
    }

    [Serializable]
    public class ErrorPayload
    {
        [JsonProperty("code")]
        public string code;

        [JsonProperty("message")]
        public string message;

        [JsonProperty("retryable")]
        public bool retryable;
    }

    [Serializable]
    public class InterferenceRemovalPresentedResultMessage : BaseMessage
    {
        [JsonProperty("payload")]
        public InterferenceRemovalPresentedResultPayload payload;
    }

    [Serializable]
    public class InterferenceRemovalPresentedResultPayload
    {
        [JsonProperty("ok")]
        public bool ok;

        [JsonProperty("accepted")]
        public bool accepted;

        /// <summary>
        /// サーバー側が ok または accepted のどちらを返してきても安全に受理できるようにする
        /// （Schema では ok: true が必須定義）
        /// </summary>
        [JsonIgnore]
        public bool IsSuccess => ok || accepted;

        [JsonProperty("finalPuzzleUnlocked")]
        public bool finalPuzzleUnlocked;
    }

    [Serializable]
    public class FinalPuzzleStepSetMessage : BaseMessage
    {
        [JsonProperty("payload")]
        public FinalPuzzleStepSetPayload payload;
    }

    [Serializable]
    public class FinalPuzzleStepSetPayload
    {
        [JsonProperty("overrideRequestId")]
        public string overrideRequestId;

        [JsonProperty("step")]
        public int step;
    }

    [Serializable]
    public class FinalPuzzleCompletedResultMessage : BaseMessage
    {
        [JsonProperty("payload")]
        public FinalPuzzleCompletedResultPayload payload;
    }

    [Serializable]
    public class FinalPuzzleCompletedResultPayload
    {
        [JsonProperty("accepted")]
        public bool accepted;
    }

    [Serializable]
    public class StopWaveEffectStartedMessage : BaseMessage
    {
        [JsonProperty("payload")]
        public StopWaveEffectStartedPayload payload;
    }

    [Serializable]
    public class StopWaveEffectStartedPayload
    {
        [JsonProperty("started")]
        public bool started;

        [JsonProperty("startedAt")]
        public string startedAt;

        [JsonProperty("endsAt")]
        public string endsAt;
    }

    [Serializable]
    public class GameClearedMessage : BaseMessage
    {
        [JsonProperty("payload")]
        public GameClearedPayload payload;
    }

    [Serializable]
    public class GameClearedPayload
    {
        [JsonProperty("clearedAt")]
        public string clearedAt;
    }

    // ==========================================
    // 管理用接続 (/ws/device-control) メッセージ (PR #34, #36)
    // ==========================================

    [Serializable]
    public class DeviceControlHelloEnvelope
    {
        [JsonProperty("protocolVersion")]
        public string protocolVersion = "0.1";

        [JsonProperty("type")]
        public string type = "HELLO";

        [JsonProperty("deviceToken")]
        public string deviceToken;

        [JsonProperty("clientId")]
        public string clientId;

        [JsonProperty("slot")]
        public string slot; // "A"〜"D"

        [JsonProperty("requestId")]
        public string requestId;

        [JsonProperty("timestamp")]
        public string timestamp;
    }

    [Serializable]
    public class ArSessionAssignmentSetMessage : BaseMessage
    {
        [JsonProperty("payload")]
        public ArSessionAssignmentSetPayload payload;
    }

    [Serializable]
    public class ArSessionAssignmentSetPayload
    {
        [JsonProperty("switchId")]
        public string switchId;

        [JsonProperty("assignmentVersion")]
        public int assignmentVersion;

        [JsonProperty("sessionId")]
        public string sessionId;

        [JsonProperty("teamId")]
        public string teamId;

        [JsonProperty("generation")]
        public int generation;

        [JsonProperty("assignedAt")]
        public string assignedAt;
    }

    [Serializable]
    public class ArSessionSwitchStatusEnvelope
    {
        [JsonProperty("protocolVersion")]
        public string protocolVersion = "0.1";

        [JsonProperty("type")]
        public string type = "AR_SESSION_SWITCH_STATUS";

        [JsonProperty("requestId")]
        public string requestId;

        // Envelope の sessionId, teamId は null 必須
        [JsonProperty("sessionId", NullValueHandling = NullValueHandling.Include)]
        public string sessionId = null;

        [JsonProperty("teamId", NullValueHandling = NullValueHandling.Include)]
        public string teamId = null;

        [JsonProperty("timestamp")]
        public string timestamp;

        [JsonProperty("payload")]
        public ArSessionSwitchStatusPayload payload;
    }

    [Serializable]
    public class ArSessionSwitchStatusPayload
    {
        [JsonProperty("switchId")]
        public string switchId;

        [JsonProperty("assignmentVersion")]
        public int assignmentVersion;

        [JsonProperty("status")]
        public string status; // "CONNECTED" | "READY" | "FAILED"

        [JsonProperty("issueRequestId", NullValueHandling = NullValueHandling.Include)]
        public string issueRequestId;

        [JsonProperty("errorCode", NullValueHandling = NullValueHandling.Ignore)]
        public string errorCode;

        [JsonProperty("retryable", NullValueHandling = NullValueHandling.Ignore)]
        public bool? retryable;
    }

    [Serializable]
    public class ArSessionSwitchStatusResultMessage : BaseMessage
    {
        [JsonProperty("payload")]
        public ArSessionSwitchStatusResultPayload payload;
    }

    [Serializable]
    public class ArSessionSwitchStatusResultPayload
    {
        [JsonProperty("ok")]
        public bool ok;

        [JsonProperty("switchId")]
        public string switchId;

        [JsonProperty("assignmentVersion")]
        public int assignmentVersion;
    }
}
