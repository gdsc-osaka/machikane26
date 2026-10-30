using System;
using UnityEngine;
using GameState;
using Network;

public class GamePhaseManager : MonoBehaviour
{
    [Header("Server Connection Settings (real-ar-integration.md)")]
    [Tooltip("WebSocket 接続先ベース URL")]
    [SerializeField]
    private string serverBaseUrl = "wss://machikane26-game-server.gdsc-osaka.workers.dev/ws";

    [Tooltip("セッション ID（URL クエリ暫定用）")]
    [SerializeField]
    private string sessionId = "ar-integration-001";

    [Tooltip("チーム ID（URL クエリ暫定用: A〜D）")]
    [SerializeField]
    private string teamId = "A";

    [Tooltip("クライアント識別子")]
    [SerializeField]
    private string clientId = "ar-android-001";

    [Tooltip("クライアントバージョン")]
    [SerializeField]
    private string clientVersion = "0.1.0";

    [Tooltip("サーバー担当から個別共有されたデバイストークン（Git・ログ・PR には出力しない）")]
    [SerializeField]
    private string deviceToken = "";

    [Tooltip("起動時に自動的に接続を開始するか")]
    [SerializeField]
    private bool autoConnect = true;

    [Header("References")]
    [SerializeField]
    private GameManagerScript gameManager;

    private readonly GameServerClient client = new();

    public GameServerClient Client => client;
    public WebSocketConnectionState ConnectionState => client.State;

    public void Init(GameManagerScript gameManagerScript)
    {
        gameManager = gameManagerScript;
        BindGameManagerEvents();
    }

    private void Awake()
    {
        if (gameManager == null)
        {
            gameManager = FindAnyObjectByType<GameManagerScript>();
        }
        RegisterClientEvents();
        LoadLocalSecrets();
    }

    private void LoadLocalSecrets()
    {
        var secretConfig = SecretConfigLoader.LoadConfig();
        if (secretConfig != null)
        {
            if (!string.IsNullOrWhiteSpace(secretConfig.deviceToken))
            {
                deviceToken = secretConfig.deviceToken.Trim();
            }
            // Inspector で空の場合のみ secrets.json を適用（Inspector のカスタム入力を優先）
            if (string.IsNullOrWhiteSpace(serverBaseUrl) && !string.IsNullOrWhiteSpace(secretConfig.serverBaseUrl))
            {
                serverBaseUrl = secretConfig.serverBaseUrl.Trim();
            }
            if (string.IsNullOrWhiteSpace(clientId) && !string.IsNullOrWhiteSpace(secretConfig.clientId))
            {
                clientId = secretConfig.clientId.Trim();
            }
        }
    }

    private void Start()
    {
        BindGameManagerEvents();

        if (autoConnect && !string.IsNullOrEmpty(serverBaseUrl))
        {
            Connect();
        }
    }

    private void Update()
    {
        client.Tick();
    }

    private void OnDestroy()
    {
        UnbindGameManagerEvents();
        client.Dispose();
    }

    public void Connect()
    {
        if (string.IsNullOrWhiteSpace(deviceToken))
        {
            LoadLocalSecrets();
        }

        if (string.IsNullOrWhiteSpace(deviceToken))
        {
            Debug.LogWarning("[GamePhaseManager] deviceToken is empty. Please set deviceToken in secrets.json (or Inspector) before connecting.");
        }
        _ = client.ConnectAsync(serverBaseUrl, sessionId, teamId, clientId, clientVersion, deviceToken);
    }

    public void Disconnect()
    {
        _ = client.DisconnectAsync();
    }

    public void RequestStateSync()
    {
        _ = client.SendStateSyncRequestedAsync();
    }

    private void BindGameManagerEvents()
    {
        if (gameManager != null)
        {
            gameManager.InterferenceRemovalPresented -= OnLocalInterferenceRemovalPresented;
            gameManager.InterferenceRemovalPresented += OnLocalInterferenceRemovalPresented;

            gameManager.FinalPuzzleCompleted -= OnLocalFinalPuzzleCompleted;
            gameManager.FinalPuzzleCompleted += OnLocalFinalPuzzleCompleted;
        }
    }

    private void UnbindGameManagerEvents()
    {
        if (gameManager != null)
        {
            gameManager.InterferenceRemovalPresented -= OnLocalInterferenceRemovalPresented;
            gameManager.FinalPuzzleCompleted -= OnLocalFinalPuzzleCompleted;
        }
    }

    private void RegisterClientEvents()
    {
        client.ClientHelloResultReceived += OnClientHelloResult;
        client.StateSyncReceived += OnStateSync;
        client.InterferenceStartedReceived += OnInterferenceStarted;
        client.InterferenceClearedReceived += OnInterferenceCleared;
        client.InterferenceRemovalPresentedResultReceived += OnInterferenceRemovalPresentedResult;
        client.FinalPuzzleStepSetReceived += OnFinalPuzzleStepSet;
        client.FinalPuzzleCompletedResultReceived += OnFinalPuzzleCompletedResult;
        client.FinalTransmissionStartedReceived += OnFinalTransmissionStarted;
        client.StopWaveEffectStartedReceived += OnStopWaveEffectStarted;
        client.GameClearedReceived += OnGameCleared;
        client.ErrorReceived += OnErrorReceived;
    }

    #region Inbound Event Handlers (From Game Server)

    private void OnClientHelloResult(bool ok, string assignedSessionId, string assignedTeamId)
    {
        if (ok && gameManager != null)
        {
            gameManager.ResetForNewSession(assignedSessionId, assignedTeamId);
        }
    }

    private void OnStateSync(StateSyncPayload payload, int stateVersion)
    {
        if (gameManager == null || payload == null) return;

        var syncState = new ArGameState
        {
            Assigned = payload.assigned,
            SessionId = client.AssignedSessionId,
            TeamId = client.AssignedTeamId,
            Phase = ParseGamePhase(payload.phase),
            InterferenceCleared = payload.interferenceCleared,
            FinalPuzzleUnlocked = payload.finalPuzzleUnlocked,
            CoordinatesRevealed = payload.coordinatesRevealed,
            StopWaveEffectStarted = payload.stopWaveEffectStarted,
            StopWaveEffectStartedAt = payload.stopWaveEffectStartedAt,
            StopWaveEffectEndsAt = payload.stopWaveEffectEndsAt,
            GameClearedAt = payload.gameClearedAt,

            // 大謎が未完了の場合は、メモリ内の途中 Step を維持（protocol-integration.md §3）
            FinalPuzzleStep = payload.coordinatesRevealed ? 3 : gameManager.CurrentState.FinalPuzzleStep
        };

        gameManager.ApplyState(syncState);
    }

    private static GamePhase ParseGamePhase(string phaseStr)
    {
        if (string.IsNullOrEmpty(phaseStr)) return GamePhase.None;

        return phaseStr.ToUpperInvariant() switch
        {
            "OBSERVATION" => GamePhase.Observation,
            "ANALYSIS" => GamePhase.Analysis,
            "INTERFERENCE" => GamePhase.Interference,
            "FINAL_TRANSMISSION" => GamePhase.FinalTransmission,
            "FINISHED" => GamePhase.Finished,
            _ => GamePhase.None
        };
    }

    private void OnInterferenceStarted()
    {
        gameManager?.StartInterference();
    }

    private void OnInterferenceCleared()
    {
        gameManager?.ClearInterference();
    }

    private void OnInterferenceRemovalPresentedResult(bool ok, bool finalPuzzleUnlocked)
    {
        if (ok)
        {
            gameManager?.SetFinalPuzzleUnlocked(finalPuzzleUnlocked);
        }
    }

    private void OnFinalPuzzleStepSet(int step, string overrideRequestId)
    {
        gameManager?.SetFinalPuzzleStep(step, overrideRequestId);
    }

    private void OnFinalPuzzleCompletedResult(bool accepted)
    {
        if (accepted)
        {
            gameManager?.RevealCoordinates();
        }
    }

    private void OnFinalTransmissionStarted()
    {
        gameManager?.PrepareFinalTransmission();
    }

    private void OnStopWaveEffectStarted(bool started, string startedAt, string endsAt)
    {
        if (started)
        {
            gameManager?.ScheduleStopWave(startedAt, endsAt);
        }
    }

    private void OnGameCleared(string clearedAt)
    {
        gameManager?.SetGameCleared(clearedAt);
    }

    private void OnErrorReceived(string code, string message, bool retryable)
    {
        Debug.LogWarning($"[GamePhaseManager] Received Server Error: {code} - {message} (retryable={retryable})");
    }

    #endregion

    #region Outbound Event Handlers (From Local GameManager)

    private void OnLocalInterferenceRemovalPresented()
    {
        _ = client.SendInterferenceRemovalPresentedAsync();
    }

    private void OnLocalFinalPuzzleCompleted()
    {
        _ = client.SendFinalPuzzleCompletedAsync();
    }

    #endregion
}
