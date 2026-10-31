using System;
using UnityEngine;
using GameState;
using Network;

public class GamePhaseManager : MonoBehaviour
{
    [Header("Server Connection Settings (real-ar-integration.md)")]
    [Tooltip("WebSocket 接続先ベース URL（クエリパラメータ不要）")]
    [SerializeField]
    private string serverBaseUrl = "wss://machikane26-game-server.gdsc-osaka.workers.dev/ws";

    [Tooltip("セッション ID（実行時手動変更または自動生成・secrets.json）")]
    [SerializeField]
    private string sessionId = "";

    [Tooltip("チーム ID（URL クエリ暫定用: A〜D）")]
    [SerializeField]
    private string teamId = "A";

    [Tooltip("クライアント識別子（実行時手動変更または自動生成・secrets.json）")]
    [SerializeField]
    private string clientId = "";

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

    public bool IsPresentationPreview { get; private set; }
    public GameServerClient Client => client;
    public WebSocketConnectionState ConnectionState => client.State;
    public string ServerBaseUrl => serverBaseUrl;
    public string SessionId => sessionId;
    public string TeamId => teamId;
    public string ClientId => clientId;
    public string ClientVersion => clientVersion;
    public string DeviceToken => deviceToken;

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
        LoadConnectionSettings();
    }

    /// <summary>
    /// 実機向け設定の読み込み（優先順位: 1. 手動設定PlayerPrefs > 2. secrets.json > 3. Inspector既定値 > 4. 動的自動生成）
    /// </summary>
    public void LoadConnectionSettings()
    {
        // 1. Inspector のベース URL をクリーンアップ (クエリパラメータ除去)
        serverBaseUrl = CleanUrl(serverBaseUrl);

        // 2. secrets.json からの設定反映
        var secretConfig = SecretConfigLoader.LoadConfig();
        if (secretConfig != null)
        {
            if (!string.IsNullOrWhiteSpace(secretConfig.deviceToken))
            {
                deviceToken = secretConfig.deviceToken.Trim();
            }
            if (!string.IsNullOrWhiteSpace(secretConfig.serverBaseUrl))
            {
                serverBaseUrl = CleanUrl(secretConfig.serverBaseUrl.Trim());
            }
            if (!string.IsNullOrWhiteSpace(secretConfig.clientId))
            {
                clientId = secretConfig.clientId.Trim();
            }
            if (!string.IsNullOrWhiteSpace(secretConfig.sessionId))
            {
                sessionId = secretConfig.sessionId.Trim();
            }
            if (!string.IsNullOrWhiteSpace(secretConfig.slot) || !string.IsNullOrWhiteSpace(secretConfig.teamId))
            {
                teamId = (!string.IsNullOrWhiteSpace(secretConfig.teamId) ? secretConfig.teamId : secretConfig.slot).Trim();
            }
        }

        // 3. PlayerPrefs (実機・実行時の手動入力設定) の反映 (最優先)
        if (PlayerPrefs.GetInt("gameServer.manualConfigured", 0) == 1)
        {
            string savedSession = PlayerPrefs.GetString("gameServer.sessionId", "");
            if (!string.IsNullOrWhiteSpace(savedSession)) sessionId = savedSession;

            string savedClient = PlayerPrefs.GetString("gameServer.clientId", "");
            if (!string.IsNullOrWhiteSpace(savedClient)) clientId = savedClient;

            string savedTeam = PlayerPrefs.GetString("gameServer.teamId", "");
            if (!string.IsNullOrWhiteSpace(savedTeam)) teamId = savedTeam;

            string savedUrl = PlayerPrefs.GetString("gameServer.serverBaseUrl", "");
            if (!string.IsNullOrWhiteSpace(savedUrl)) serverBaseUrl = CleanUrl(savedUrl);

            string savedToken = PlayerPrefs.GetString("gameServer.deviceToken", "");
            if (!string.IsNullOrWhiteSpace(savedToken)) deviceToken = savedToken;
        }

        // 4. 動的フォールバック生成 (未設定の場合)
        if (string.IsNullOrWhiteSpace(clientId))
        {
            string uniqueSuffix = SystemInfo.deviceUniqueIdentifier;
            if (string.IsNullOrWhiteSpace(uniqueSuffix) || uniqueSuffix == SystemInfo.unsupportedIdentifier)
            {
                uniqueSuffix = Guid.NewGuid().ToString("N").Substring(0, 8);
            }
            else if (uniqueSuffix.Length > 8)
            {
                uniqueSuffix = uniqueSuffix.Substring(0, 8);
            }
            clientId = $"ar-android-{uniqueSuffix}";
        }

        if (string.IsNullOrWhiteSpace(sessionId))
        {
            sessionId = $"session-{Guid.NewGuid():N}".Substring(0, 16);
        }

        if (string.IsNullOrWhiteSpace(serverBaseUrl))
        {
            serverBaseUrl = "wss://machikane26-game-server.gdsc-osaka.workers.dev/ws";
        }
    }

    /// <summary>
    /// 実機・実行時に手動で接続設定を更新・保存し、必要に応じて再接続またはセッション切替を行います。
    /// </summary>
    public void ApplyManualSettings(string newSessionId, string newClientId, string newTeamId = null, string newServerUrl = null, string newDeviceToken = null, bool reconnect = true)
    {
        if (!string.IsNullOrWhiteSpace(newSessionId)) sessionId = newSessionId.Trim();
        if (!string.IsNullOrWhiteSpace(newClientId)) clientId = newClientId.Trim();
        if (!string.IsNullOrWhiteSpace(newTeamId)) teamId = newTeamId.Trim();
        if (!string.IsNullOrWhiteSpace(newServerUrl)) serverBaseUrl = CleanUrl(newServerUrl.Trim());
        if (newDeviceToken != null) deviceToken = newDeviceToken.Trim();

        // PlayerPrefs に保存
        PlayerPrefs.SetString("gameServer.sessionId", sessionId);
        PlayerPrefs.SetString("gameServer.clientId", clientId);
        PlayerPrefs.SetString("gameServer.teamId", teamId);
        PlayerPrefs.SetString("gameServer.serverBaseUrl", serverBaseUrl);
        if (!string.IsNullOrWhiteSpace(deviceToken))
        {
            PlayerPrefs.SetString("gameServer.deviceToken", deviceToken);
        }
        PlayerPrefs.SetInt("gameServer.manualConfigured", 1);
        PlayerPrefs.Save();

        Debug.Log($"[GamePhaseManager] Applied manual connection settings: Session={sessionId}, Client={clientId}, Team={teamId}, URL={serverBaseUrl}");

        if (reconnect)
        {
            IsPresentationPreview = false;
            FindAnyObjectByType<DeviceControlClient>()?.SetPresentationPreview(false);
            // PR #64 指摘1対応: 通常の完了状態 Authenticated や既存接続が残っている場合でも、
            // 既存ソケットを切断し、更新された全設定（URL, clientId, token, session, team）で完全再接続を行う
            _ = client.ReconnectWithSettingsAsync(serverBaseUrl, sessionId, teamId, clientId, clientVersion, deviceToken);
        }
    }

    public static string CleanUrl(string url)
    {
        if (string.IsNullOrWhiteSpace(url)) return url;
        int queryIdx = url.IndexOf('?');
        if (queryIdx >= 0)
        {
            return url.Substring(0, queryIdx);
        }
        return url;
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
        IsPresentationPreview = false;
        FindAnyObjectByType<DeviceControlClient>()?.SetPresentationPreview(false);
        if (string.IsNullOrWhiteSpace(deviceToken))
        {
            LoadConnectionSettings();
        }

        if (string.IsNullOrWhiteSpace(deviceToken))
        {
            Debug.LogWarning("[GamePhaseManager] deviceToken is empty. Please set deviceToken in secrets.json (or Settings Modal) before connecting.");
        }
        _ = client.ConnectAsync(serverBaseUrl, sessionId, teamId, clientId, clientVersion, deviceToken);
    }

    public void Disconnect()
    {
        _ = client.DisconnectAsync();
    }

    public void BeginPresentationPreview()
    {
        if (IsPresentationPreview) return;
        IsPresentationPreview = true;
        _ = client.DisconnectAsync();
        FindAnyObjectByType<DeviceControlClient>()?.SetPresentationPreview(true);
    }

    public void RequestStateSync()
    {
        if (IsPresentationPreview) { Connect(); return; }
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
        client.TeamResetReceived += OnTeamReset;
    }

    #region Inbound Event Handlers (From Game Server)

    private void OnClientHelloResult(bool ok, string assignedSessionId, string assignedTeamId)
    {
        if (ok && gameManager != null)
        {
            sessionId = assignedSessionId;
            teamId = assignedTeamId;
            var current = gameManager.CurrentState;
            bool isSameSessionAndTeam = current != null &&
                                        current.Assigned &&
                                        current.SessionId == assignedSessionId &&
                                        current.TeamId == assignedTeamId;

            if (isSameSessionAndTeam)
            {
                // PR #64 指摘4対応: 同じセッション・チームへの再接続・復帰時は、ローカルの途中進捗（Step 1/2等）をリセットせず保持
                Debug.Log($"[GamePhaseManager] Reconnected to same session ({assignedSessionId}) and team ({assignedTeamId}). Preserving local progress (Step: {current.FinalPuzzleStep}). Requesting StateSync...");
                _ = client.SendStateSyncRequestedAsync();
            }
            else
            {
                // 新しいセッションまたはチーム変更時のみリセット
                gameManager.ResetForNewSession(assignedSessionId, assignedTeamId);
            }
        }
    }

    private void OnStateSync(StateSyncPayload payload, int stateVersion)
    {
        if (gameManager == null || payload == null) return;

        var local = gameManager.CurrentState;
        bool preserveLocal = payload.assigned && local.SessionId == client.AssignedSessionId &&
                             local.TeamId == client.AssignedTeamId;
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
            FinalPuzzleStep = payload.coordinatesRevealed ? 3 : (preserveLocal ? local.FinalPuzzleStep : 0),
            CurrentFilter = preserveLocal ? local.CurrentFilter : MarkerFilter.None,
            InterferenceRemovalPresented = preserveLocal && local.InterferenceRemovalPresented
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
        else
        {
            Debug.LogWarning("[GamePhaseManager] FINAL_PUZZLE_COMPLETED rejected by server. Resetting completion lock for retry.");
            gameManager?.OnFinalPuzzleCompletionRejected();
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

    private void OnTeamReset()
    {
        Debug.Log("[GamePhaseManager] Processing TEAM_RESET: resetting local session state and requesting StateSync");
        gameManager?.ResetToInitialSessionState();
        var qrModal = FindAnyObjectByType<DeviceJoinQRModal>(FindObjectsInactive.Include);
        if (qrModal != null)
        {
            qrModal.HideQR();
        }
        _ = client.SendStateSyncRequestedAsync();
    }

    #endregion

    #region Outbound Event Handlers (From Local GameManager)

    private void OnLocalInterferenceRemovalPresented()
    {
        if (!IsPresentationPreview) _ = client.SendInterferenceRemovalPresentedAsync();
    }

    private void OnLocalFinalPuzzleCompleted()
    {
        if (!IsPresentationPreview) _ = client.SendFinalPuzzleCompletedAsync();
    }

    #endregion
}
