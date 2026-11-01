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

        // HELLO 本体の sessionId, teamId は両方 null
        [JsonProperty("sessionId")]
        public string sessionId = null;

        [JsonProperty("teamId")]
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
    public class InterferenceStartedMessage : BaseMessage
    {
        [JsonProperty("payload")]
        public InterferenceStartedPayload payload;
    }

    [Serializable]
    public class InterferenceStartedPayload
    {
        [JsonProperty("phase")]
        public string phase;

        // ノイズ表示・LED の警告点灯・警告音をそろえる Server 共通の開始時刻
        [JsonProperty("effectAt")]
        public string effectAt;
    }

    [Serializable]
    public class TimeSyncResultMessage : BaseMessage
    {
        [JsonProperty("payload")]
        public TimeSyncResultPayload payload;
    }

    /// <summary>Server が request を受け取った時刻と返した時刻（message-catalog 2.7）</summary>
    [Serializable]
    public class TimeSyncResultPayload
    {
        [JsonProperty("receivedAt")]
        public string receivedAt;

        [JsonProperty("sentAt")]
        public string sentAt;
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
        [JsonProperty("accepted")]
        public bool accepted;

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
}
