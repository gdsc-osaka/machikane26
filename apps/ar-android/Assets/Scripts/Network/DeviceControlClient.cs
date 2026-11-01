using System;
using System.Collections.Concurrent;
using System.IO;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using GameState;

namespace Network
{
    /// <summary>
    /// PR #34 / #36 仕様に基づく管理用WebSocket (/ws/device-control) クライアント
    /// 端末のライフサイクル全体で常時接続を維持し、セッション切替と QR 描画ステータス (CONNECTED, READY, FAILED) を統括する
    /// </summary>
    public class DeviceControlClient : MonoBehaviour
    {
        [Header("Device Configuration")]
        [Tooltip("管理用WebSocket URL (例: wss://example.com/ws/device-control)")]
        [SerializeField]
        private string managementUrl = "";

        [Tooltip("登録済み端末ClientId")]
        [SerializeField]
        private string clientId = "";

        [Tooltip("端末固定スロット (A〜D)")]
        [SerializeField]
        private string slot = "A";

        [Tooltip("端末固定トークン (Keychain/PlayerPrefs)")]
        [SerializeField]
        private string deviceToken = "";

        [Tooltip("起動時に自動的に管理接続を開始するか")]
        [SerializeField]
        private bool autoConnect = true;

        [Tooltip("切断時に自動再接続を試行するか")]
        [SerializeField]
        private bool autoReconnect = true;

        private bool presentationPreview;
        private int reconnectAttempt = 0;
        private CancellationTokenSource reconnectCts;

        [Header("References")]
        [SerializeField]
        private GameManagerScript gameManager;

        private GameServerClient gameServerClient;

        [SerializeField]
        private DeviceJoinQRModal qrModal;

        // 内部接続状態
        private ClientWebSocket webSocket;
        private CancellationTokenSource cts;
        private bool isConnected = false;
        private bool isConnecting = false;

        // 現在の割当情報
        private ArSessionAssignmentSetPayload currentAssignment;
        private bool reportedConnected = false;
        private string currentQrIssueId = null;

        private readonly SemaphoreSlim sendGate = new SemaphoreSlim(1, 1);
        private int connectionGeneration;
        private bool authenticated = false;
        private string lastHelloRequestId = null;
        private readonly ConcurrentQueue<Action> mainThreadActions = new ConcurrentQueue<Action>();
        private bool wasGameServerAuthenticated = false;
        private DateTime nextStatusSyncAt = DateTime.MinValue;
#if AR_NETWORK_FIXTURE
        internal Func<string, Task> FixtureSend;
#endif

        public bool IsManagementConnected => isConnected;
        public bool IsAuthenticated => authenticated;
        public string CurrentSlot => slot;
        public ArSessionAssignmentSetPayload CurrentAssignment => currentAssignment;
        public string CurrentQrIssueId => currentQrIssueId;

        public event Action<ArSessionAssignmentSetPayload> AssignmentReceived;

        private void Awake()
        {
            if (gameManager == null) gameManager = FindAnyObjectByType<GameManagerScript>();
            if (qrModal == null) qrModal = FindAnyObjectByType<DeviceJoinQRModal>(FindObjectsInactive.Include);
            if (gameServerClient == null && gameManager != null && gameManager.PhaseManager != null)
            {
                gameServerClient = gameManager.PhaseManager.Client;
            }
        }

        private void Start()
        {
            // 保存された設定の読み込み
            LoadDeviceSettings();

            if (qrModal != null)
            {
                qrModal.ReadyReportRequested += OnQRReadyReportRequested;
                qrModal.FailedReportRequested += OnQRFailedReportRequested;
                qrModal.ExperienceEntered += OnQRExperienceEntered;
            }

            if (gameServerClient == null)
            {
                var gpm = FindAnyObjectByType<GamePhaseManager>();
                if (gpm != null)
                {
                    gameServerClient = gpm.Client;
                }
            }

            if (gameServerClient != null)
            {
                gameServerClient.StateSyncReceived += OnGameStateSyncReceived;
                gameServerClient.ParticipantJoinQrReceived += OnParticipantJoinQrReceived;
            }

            // 管理接続の自動起動 (コメント [2] 対応)
            if (autoConnect && !string.IsNullOrWhiteSpace(managementUrl))
            {
                Connect();
            }
        }

        private void Update()
        {
            while (mainThreadActions.TryDequeue(out var action))
            {
                action?.Invoke();
            }

            // ゲームソケットの切断監視（ar-ios DeviceControlService.swift 310-315行目整合）
            if (gameServerClient != null)
            {
                bool isAuth = gameServerClient.State == WebSocketConnectionState.Authenticated;
                if (wasGameServerAuthenticated && !isAuth)
                {
                    reportedConnected = false;
                    if (qrModal != null)
                    {
                        qrModal.HideQR();
                    }
                }
                wasGameServerAuthenticated = isAuth;
                if (authenticated && currentAssignment != null && isAuth && !reportedConnected &&
                    DateTime.UtcNow >= nextStatusSyncAt)
                {
                    nextStatusSyncAt = DateTime.UtcNow.AddSeconds(5);
                    _ = gameServerClient.SendStateSyncRequestedAsync();
                }
            }
        }

        private void OnDestroy()
        {
            Disconnect();
            if (qrModal != null)
            {
                qrModal.ReadyReportRequested -= OnQRReadyReportRequested;
                qrModal.FailedReportRequested -= OnQRFailedReportRequested;
                qrModal.ExperienceEntered -= OnQRExperienceEntered;
            }
            if (gameServerClient != null)
            {
                gameServerClient.StateSyncReceived -= OnGameStateSyncReceived;
                gameServerClient.ParticipantJoinQrReceived -= OnParticipantJoinQrReceived;
            }
        }

        /// <summary>
        /// GameServerClient インスタンスを明示的にバインドし、イベントを購読する
        /// </summary>
        public void BindGameServerClient(GameServerClient client)
        {
            if (gameServerClient == client) return;

            if (gameServerClient != null)
            {
                gameServerClient.StateSyncReceived -= OnGameStateSyncReceived;
                gameServerClient.ParticipantJoinQrReceived -= OnParticipantJoinQrReceived;
            }

            gameServerClient = client;

            if (gameServerClient != null)
            {
                gameServerClient.StateSyncReceived += OnGameStateSyncReceived;
                gameServerClient.ParticipantJoinQrReceived += OnParticipantJoinQrReceived;
            }
        }

        /// <summary>
        /// ベースURLまたはゲームURLから、管理接続用のエンドポイントURL (wss://.../ws/device-control) を導出する
        /// </summary>
        public static string BuildManagementUrl(string baseOrGameUrl)
        {
            if (string.IsNullOrWhiteSpace(baseOrGameUrl)) return "";
            string url = baseOrGameUrl.Trim();

            // クエリパラメータがあれば除去
            int queryIdx = url.IndexOf('?');
            if (queryIdx >= 0)
            {
                url = url.Substring(0, queryIdx);
            }
            url = url.TrimEnd('/');

            // すでに /ws/device-control で終わっていればそのまま返す
            if (url.EndsWith("/ws/device-control", StringComparison.OrdinalIgnoreCase))
            {
                return url;
            }

            // /ws で終わっている場合は /ws/device-control にする
            if (url.EndsWith("/ws", StringComparison.OrdinalIgnoreCase))
            {
                return $"{url}/device-control";
            }

            // それ以外（ホストのみ等）は末尾に /ws/device-control を付加
            return $"{url}/ws/device-control";
        }

        public void Configure(string url, string id, string teamSlot, string token)
        {
            autoReconnect = true;
            string endpoint = BuildManagementUrl(url);
            if (managementUrl != endpoint || clientId != id || slot != teamSlot || deviceToken != token)
            {
                currentAssignment = null;
                currentQrIssueId = null;
                qrModal?.HideQR();
            }
            managementUrl = endpoint;
            clientId = id;
            slot = teamSlot;
            deviceToken = token;

            SaveDeviceSettings();
            Reconnect();
        }

        private void LoadDeviceSettings()
        {
            clientId = PlayerPrefs.GetString("deviceControl.clientId", clientId);
            slot = PlayerPrefs.GetString("deviceControl.slot", slot);
            managementUrl = PlayerPrefs.GetString("deviceControl.url", managementUrl);
            deviceToken = PlayerPrefs.GetString("deviceControl.token", deviceToken);

            // ローカルの secrets.json が存在する場合は優先適用 (Git管理外の開発用シークレット)
            var secretConfig = SecretConfigLoader.LoadConfig();
            if (secretConfig != null)
            {
                if (!string.IsNullOrWhiteSpace(secretConfig.deviceToken))
                {
                    deviceToken = secretConfig.deviceToken.Trim();
                }
                if (!string.IsNullOrWhiteSpace(secretConfig.managementUrl))
                {
                    managementUrl = secretConfig.managementUrl.Trim();
                }
                if (!string.IsNullOrWhiteSpace(secretConfig.clientId))
                {
                    clientId = secretConfig.clientId.Trim();
                }
                if (!string.IsNullOrWhiteSpace(secretConfig.slot))
                {
                    slot = secretConfig.slot.Trim();
                }
            }

            // The manual game setup is the operator's latest choice for both sockets.
            var configuredGame = FindAnyObjectByType<GamePhaseManager>();
            if (configuredGame != null && PlayerPrefs.GetInt("gameServer.manualConfigured", 0) == 1)
            {
                managementUrl = BuildManagementUrl(configuredGame.ServerBaseUrl);
                clientId = configuredGame.ClientId;
                slot = configuredGame.TeamId;
                deviceToken = configuredGame.DeviceToken;
            }
            else if (configuredGame != null && string.IsNullOrWhiteSpace(deviceToken))
            {
                deviceToken = configuredGame.DeviceToken;
            }

            if (string.IsNullOrWhiteSpace(clientId))
            {
                var gpm = FindAnyObjectByType<GamePhaseManager>();
                if (gpm != null && !string.IsNullOrWhiteSpace(gpm.ClientId))
                {
                    clientId = gpm.ClientId;
                }
                else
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
            }

            if (string.IsNullOrWhiteSpace(managementUrl))
            {
                var gpm = FindAnyObjectByType<GamePhaseManager>();
                if (gpm != null && !string.IsNullOrWhiteSpace(gpm.ServerBaseUrl))
                {
                    managementUrl = BuildManagementUrl(gpm.ServerBaseUrl);
                }
                else
                {
                    string savedGameUrl = PlayerPrefs.GetString("gameServer.serverBaseUrl", "");
                    if (!string.IsNullOrWhiteSpace(savedGameUrl))
                    {
                        managementUrl = BuildManagementUrl(savedGameUrl);
                    }
                    else
                    {
                        managementUrl = BuildManagementUrl(GamePhaseManager.DefaultServerBaseUrl);
                    }
                }
            }

            // Legacy device-control settings may be the only saved identity.
            // Keep the operator UI and both connections on that same identity.
            configuredGame?.UseDeviceIdentity(clientId, slot, deviceToken);
        }

        private void SaveDeviceSettings()
        {
            PlayerPrefs.SetString("deviceControl.clientId", clientId);
            PlayerPrefs.SetString("deviceControl.slot", slot);
            PlayerPrefs.SetString("deviceControl.url", managementUrl);
            PlayerPrefs.SetString("deviceControl.token", deviceToken);
            PlayerPrefs.Save();
        }

        public void SetPresentationPreview(bool enabled)
        {
            bool wasPreview = presentationPreview;
            presentationPreview = enabled;
            if (enabled) { Disconnect(); qrModal?.HideQR(); }
            else if (wasPreview && autoConnect) { LoadDeviceSettings(); Connect(); }
        }

        public async void Connect()
        {
            if (presentationPreview) return;
            if (isConnected || isConnecting) return;
            if (string.IsNullOrWhiteSpace(managementUrl) || string.IsNullOrWhiteSpace(clientId) || string.IsNullOrWhiteSpace(deviceToken))
            {
                Debug.LogWarning("[DeviceControlClient] Management connection needs a server URL, registered client ID and device token.");
                return;
            }
            Disconnect();
            isConnecting = true;

            cts = new CancellationTokenSource();
            webSocket = new ClientWebSocket();
            var socket = webSocket;
            var token = cts.Token;
            int generation = connectionGeneration;

            try
            {
                var uri = new Uri(managementUrl);
                await socket.ConnectAsync(uri, token);
                if (generation != connectionGeneration || token.IsCancellationRequested) return;
                isConnected = true;
                isConnecting = false;
                Debug.Log($"[DeviceControlClient] Connected to {managementUrl}");

                // 接続直後に HELLO を送信
                await SendHelloAsync();

                // 受信ループ開始
                _ = ReceiveLoopAsync(socket, generation, token);
            }
            catch (Exception ex)
            {
                if (generation != connectionGeneration || token.IsCancellationRequested) return;
                Debug.LogWarning($"[DeviceControlClient] Connection failed: {ex.Message}");
                isConnected = false;
                isConnecting = false;
                if (autoReconnect && (cts == null || !cts.IsCancellationRequested))
                {
                    ScheduleReconnect();
                }
            }
        }

        public void Disconnect()
        {
            connectionGeneration++;
            reportedConnected = false;
            if (reconnectCts != null)
            {
                reconnectCts.Cancel();
                reconnectCts.Dispose();
                reconnectCts = null;
            }

            if (cts != null)
            {
                cts.Cancel();
                cts.Dispose();
                cts = null;
            }

            if (webSocket != null)
            {
                webSocket.Dispose();
                webSocket = null;
            }

            isConnected = false;
            isConnecting = false;
            authenticated = false;
        }

        public void Reconnect()
        {
            Disconnect();
            Connect();
        }

        private async Task SendHelloAsync()
        {
            lastHelloRequestId = Guid.NewGuid().ToString();
            var hello = new ClientHelloEnvelope
            {
                protocolVersion = "0.1",
                type = "CLIENT_HELLO",
                requestId = lastHelloRequestId,
                sessionId = null,
                teamId = null,
                timestamp = DateTimeOffset.UtcNow.ToString("o"),
                payload = new ClientHelloPayload
                {
                    role = "AR",
                    clientId = clientId,
                    clientVersion = "0.1.0",
                    deviceToken = deviceToken
                }
            };

            var settings = new JsonSerializerSettings
            {
                NullValueHandling = NullValueHandling.Include
            };
            string json = JsonConvert.SerializeObject(hello, settings);
            Debug.Log($"[DeviceControlClient] Sending CLIENT_HELLO (requestId: {lastHelloRequestId}, clientId: {clientId})");
            await SendRawAsync(json);
        }

        private async Task SendRawAsync(string message)
        {
            var socket = webSocket;
            int generation = connectionGeneration;
            var token = cts?.Token ?? CancellationToken.None;
            await sendGate.WaitAsync(token);
            try
            {
                if (generation != connectionGeneration) throw new OperationCanceledException();
#if AR_NETWORK_FIXTURE
                if (FixtureSend != null) { await FixtureSend(message); return; }
#endif
                if (socket == null || socket.State != WebSocketState.Open)
                    throw new InvalidOperationException("Management socket is not open.");
                byte[] bytes = Encoding.UTF8.GetBytes(message);
                await socket.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, token);
            }
            finally { sendGate.Release(); }
        }

        private async Task SendStatusAsync(string json)
        {
            int generation = connectionGeneration;
            try { await SendRawAsync(json); }
            catch (Exception)
            {
                if (generation == connectionGeneration) reportedConnected = false;
                Debug.LogWarning("[DeviceControlClient] Switch status send failed; awaiting resynchronization.");
            }
        }

        private async Task ReceiveLoopAsync(ClientWebSocket socket, int generation, CancellationToken token)
        {
            var buffer = new byte[8192];
            using var ms = new MemoryStream();

            while (!token.IsCancellationRequested && socket.State == WebSocketState.Open)
            {
                try
                {
                    ms.SetLength(0);
                    WebSocketReceiveResult result;
                    do
                    {
                        result = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), token);
                        if (result.MessageType == WebSocketMessageType.Close)
                        {
                            if (generation != connectionGeneration || token.IsCancellationRequested) return;
                            try
                            {
                                await socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "Closing", token);
                            }
                            catch { }

                            int closeCode = (int)(result.CloseStatus ?? WebSocketCloseStatus.NormalClosure);
                            if (result.CloseStatus == WebSocketCloseStatus.PolicyViolation || closeCode == 4000 || closeCode == 4001 || closeCode == 4003)
                            {
                                Debug.LogWarning($"[DeviceControlClient] Closed permanently by server (code={closeCode}). Disabling autoReconnect.");
                                autoReconnect = false;
                            }
                            isConnected = false;
                            break;
                        }
                        ms.Write(buffer, 0, result.Count);
                    }
                    while (!result.EndOfMessage);

                    if (result.MessageType == WebSocketMessageType.Close)
                    {
                        break;
                    }

                    string text = Encoding.UTF8.GetString(ms.ToArray());
                    mainThreadActions.Enqueue(() => { if (generation == connectionGeneration) HandleIncomingMessage(text); });
                }
                catch (Exception ex)
                {
                    if (!token.IsCancellationRequested)
                    {
                        Debug.LogWarning($"[DeviceControlClient] Receive error: {ex.Message}");
                    }
                    break;
                }
            }

            if (generation != connectionGeneration || token.IsCancellationRequested) return;
            isConnected = false;
            authenticated = false;
            if (autoReconnect && !token.IsCancellationRequested)
            {
                ScheduleReconnect();
            }
        }

        private void ScheduleReconnect()
        {
            if (reconnectCts != null)
            {
                reconnectCts.Cancel();
                reconnectCts.Dispose();
            }
            reconnectCts = new CancellationTokenSource();

            reconnectAttempt++;
            float delay = Mathf.Min(30f, Mathf.Pow(2f, Mathf.Min(reconnectAttempt, 5)));
            _ = ReconnectDelayedAsync(delay, reconnectCts.Token);
        }

        private async Task ReconnectDelayedAsync(float delaySeconds, CancellationToken token)
        {
            try
            {
                await Task.Delay((int)(delaySeconds * 1000), token);
                if (!token.IsCancellationRequested && !isConnected && !isConnecting)
                {
                    Debug.Log($"[DeviceControlClient] Attempting auto-reconnect (attempt {reconnectAttempt})...");
                    Connect();
                }
            }
            catch (TaskCanceledException) { }
        }

        private void HandleIncomingMessage(string json)
        {
            try
            {
                var jobj = JObject.Parse(json);
                string type = (string)jobj["type"];

                switch (type)
                {
                    case "AR_SESSION_ASSIGNMENT_SET":
                        var assignMsg = jobj.ToObject<ArSessionAssignmentSetMessage>();
                        if (assignMsg != null && assignMsg.payload != null)
                        {
                            OnSessionAssignmentReceived(assignMsg.payload);
                        }
                        break;

                    case "CLIENT_HELLO_RESULT":
                        var helloResult = jobj.ToObject<ClientHelloResultMessage>();
                        if (helloResult != null && helloResult.payload != null && helloResult.payload.accepted)
                        {
                            authenticated = true;
                            reconnectAttempt = 0;
                            // CONNECTED/READY must be reported again after management reconnection.
                            reportedConnected = false;
                            if (gameServerClient?.State == WebSocketConnectionState.Authenticated)
                                _ = gameServerClient.SendStateSyncRequestedAsync();
                            Debug.Log($"[DeviceControlClient] Management connection authenticated for client {clientId}. Awaiting assignment...");
                        }
                        else
                        {
                            authenticated = false;
                            autoReconnect = false;
                            Debug.LogWarning($"[DeviceControlClient] Management authentication rejected for client {clientId}. Stopping autoReconnect.");
                        }
                        break;

                    case "AR_SESSION_SWITCH_STATUS_RESULT":
                        var statusResult = jobj.ToObject<ArSessionSwitchStatusResultMessage>();
                        if (statusResult != null && statusResult.payload != null && statusResult.payload.ok)
                        {
                            Debug.Log($"[DeviceControlClient] Switch status report accepted: switchId={statusResult.payload.switchId}, version={statusResult.payload.assignmentVersion}");
                        }
                        else
                        {
                            Debug.LogWarning($"[DeviceControlClient] Switch status report rejected or unconfirmed: {json}");
                        }
                        break;
                }
            }
            catch (Exception)
            {
                Debug.LogError("[DeviceControlClient] Failed to parse management message.");
            }
        }

        /// <summary>
        /// 切替指示 AR_SESSION_ASSIGNMENT_SET の受信処理
        /// </summary>
        private void OnSessionAssignmentReceived(ArSessionAssignmentSetPayload payload)
        {
            if (payload == null || string.IsNullOrWhiteSpace(payload.switchId) ||
                string.IsNullOrWhiteSpace(payload.sessionId) || payload.assignmentVersion < 1 ||
                (payload.teamId != "A" && payload.teamId != "B" && payload.teamId != "C" && payload.teamId != "D"))
            {
                Debug.LogWarning("[DeviceControlClient] Ignoring an invalid assignment.");
                return;
            }
            Debug.Log($"[DeviceControlClient] Assignment received: Session={payload.sessionId}, Team={payload.teamId}, SwitchId={payload.switchId}, Version={payload.assignmentVersion}");

            // 1. バージョン検証（古い世代は破棄）
            if (currentAssignment != null)
            {
                if (payload.assignmentVersion < currentAssignment.assignmentVersion)
                {
                    Debug.LogWarning($"[DeviceControlClient] Stale assignment received (v{payload.assignmentVersion} < v{currentAssignment.assignmentVersion}), ignoring.");
                    return;
                }
                if (payload.assignmentVersion == currentAssignment.assignmentVersion)
                {
                    if (payload.switchId == currentAssignment.switchId &&
                        payload.sessionId == currentAssignment.sessionId &&
                        payload.teamId == currentAssignment.teamId)
                    {
                        Debug.Log("[DeviceControlClient] Duplicate identical assignment received.");
                        if (!string.Equals(payload.teamId, slot, StringComparison.OrdinalIgnoreCase))
                        {
                            ReportSwitchStatus("FAILED", null, "ASSIGNMENT_MISMATCH", retryable: false);
                            return;
                        }
                        ReconnectGameIfAssigned();
                        return;
                    }
                    Debug.LogWarning("[DeviceControlClient] Conflicting assignments have the same version; ignoring the later message.");
                    return;
                }
            }

            if (!string.Equals(payload.teamId, slot, StringComparison.OrdinalIgnoreCase))
            {
                currentAssignment = payload;
                reportedConnected = false;
                currentQrIssueId = null;
                qrModal?.HideQR();
                if (gameServerClient != null) _ = gameServerClient.DisconnectAndForgetSessionAsync();
                gameManager?.ApplyState(new ArGameState());
                ReportSwitchStatus("FAILED", null, "ASSIGNMENT_MISMATCH", retryable: false);
                Debug.LogWarning("[DeviceControlClient] Assignment does not match this device's team slot.");
                return;
            }

            // 2. 現在のゲーム接続セッション・チームと比較
            bool isSameSessionAndTeam = (gameServerClient != null &&
                gameServerClient.SessionId == payload.sessionId &&
                gameServerClient.TeamId == payload.teamId);

            currentAssignment = payload;
            reportedConnected = false;
            currentQrIssueId = null;

            if (qrModal != null)
            {
                qrModal.HideQR();
            }

            AssignmentReceived?.Invoke(payload);

            if (gameServerClient != null)
            {
                if (isSameSessionAndTeam && (gameServerClient.State == WebSocketConnectionState.Connecting ||
                    gameServerClient.State == WebSocketConnectionState.Connected || gameServerClient.State == WebSocketConnectionState.Authenticated))
                {
                    // 同一セッション・チームで既に接続中であれば、ゲームを切断・進捗リセットせず接続維持
                    Debug.Log($"[DeviceControlClient] Already connected to assigned session {payload.sessionId} / team {payload.teamId}. Maintaining connection.");
                    if (gameServerClient.State == WebSocketConnectionState.Authenticated)
                        _ = gameServerClient.SendStateSyncRequestedAsync();
                }
                else
                {
                    if (!isSameSessionAndTeam) gameManager?.ApplyState(new ArGameState());
                    ConnectAssignedGame(payload);
                }
            }
        }

        public void ReconnectGameIfAssigned()
        {
            if (presentationPreview || !authenticated || currentAssignment == null || gameServerClient == null ||
                !string.Equals(currentAssignment.teamId, slot, StringComparison.OrdinalIgnoreCase)) return;

            bool isAssignedGame = gameServerClient.SessionId == currentAssignment.sessionId &&
                                  gameServerClient.TeamId == currentAssignment.teamId;
            if (isAssignedGame && gameServerClient.State == WebSocketConnectionState.Authenticated)
            {
                _ = gameServerClient.SendStateSyncRequestedAsync();
            }
            else if (!isAssignedGame || (gameServerClient.State != WebSocketConnectionState.Connecting &&
                     gameServerClient.State != WebSocketConnectionState.Connected))
            {
                ConnectAssignedGame(currentAssignment);
            }
        }

        private void ConnectAssignedGame(ArSessionAssignmentSetPayload assignment)
        {
            var phaseManager = gameManager != null ? gameManager.PhaseManager : FindAnyObjectByType<GamePhaseManager>();
            if (phaseManager != null)
            {
                // Use the identity that authenticated the management socket, even
                // when no game socket has previously been opened.
                _ = gameServerClient.ReconnectWithSettingsAsync(phaseManager.ServerBaseUrl,
                    assignment.sessionId, assignment.teamId, clientId, phaseManager.ClientVersion, deviceToken);
            }
            else
            {
                gameServerClient.SwitchSession(assignment.sessionId, assignment.teamId);
            }
        }

        /// <summary>
        /// ゲーム接続で最初の STATE_SYNC を受信したときの処理
        /// </summary>
        private void OnGameStateSyncReceived(StateSyncPayload stateSync, int stateVersion)
        {
            // 1. CONNECTED 報告 (未報告の場合)
            if (currentAssignment != null && !reportedConnected && authenticated &&
                gameServerClient != null && gameServerClient.SessionId == currentAssignment.sessionId &&
                gameServerClient.TeamId == currentAssignment.teamId)
            {
                reportedConnected = true;
                ReportSwitchStatus("CONNECTED", null);
            }

            // GameServerClient emits ParticipantJoinQrReceived for both snapshot and event.
            // Handle it only there, so one snapshot cannot generate two READY reports.
        }

        /// <summary>
        /// ゲーム接続から PARTICIPANT_JOIN_QR_SET または STATE_SYNC 経由で QR 専用通知を受信したときの処理 (PR #64 コメント[6]対応)
        /// </summary>
        private void OnParticipantJoinQrReceived(ParticipantJoinQrPayload qrData)
        {
            if (qrData == null || string.IsNullOrWhiteSpace(qrData.joinUrl)) return;

            // 既に同一 issueRequestId で表示中の場合は重複処理をスキップ
            if (currentQrIssueId == qrData.issueRequestId && qrModal != null && qrModal.IsShowing)
            {
                if (authenticated) ReportSwitchStatus("READY", currentQrIssueId);
                return;
            }

            currentQrIssueId = qrData.issueRequestId;
            Debug.Log($"[DeviceControlClient] Received PARTICIPANT_JOIN_QR: issueId={qrData.issueRequestId}, team={currentAssignment?.teamId ?? slot}");

            if (qrModal != null)
            {
                qrModal.ShowQR(qrData.joinUrl, qrData.expiresAt, qrData.issueRequestId, currentAssignment?.teamId ?? slot);
            }
            else
            {
                Debug.LogWarning("[DeviceControlClient] qrModal is null, cannot display QR code.");
            }
        }

        /// <summary>
        /// QR描画完了通知を受け、管理接続へ READY を報告
        /// </summary>
        private void OnQRReadyReportRequested(string issueRequestId)
        {
            if (currentAssignment != null && isConnected)
            {
                ReportSwitchStatus("READY", issueRequestId);
            }
        }

        /// <summary>
        /// QR描画失敗または期限切れ通知を受け、管理接続へ FAILED を報告
        /// </summary>
        private void OnQRFailedReportRequested(string issueRequestId, string errorReason)
        {
            if (currentAssignment != null && isConnected)
            {
                ReportSwitchStatus("FAILED", issueRequestId, errorReason, retryable: true);
            }
        }

        /// <summary>
        /// スタッフまたは参加者がQRを閉じて体験画面へ進んだとき
        /// </summary>
        private void OnQRExperienceEntered()
        {
            if (currentQrIssueId != null)
            {
                ReportSwitchStatus("FAILED", currentQrIssueId, errorCode: "QR_UNAVAILABLE", retryable: true);
                currentQrIssueId = null;
            }
        }

        private void ReportSwitchStatus(string status, string issueRequestId, string errorCode = null, bool? retryable = null)
        {
            if (currentAssignment == null || !authenticated) return;

            int version = currentAssignment.assignmentVersion > 0
                ? currentAssignment.assignmentVersion
                : (currentAssignment.generation > 0 ? currentAssignment.generation : 1);

            // CONNECTED のときは issueRequestId は必ず null (Schema要件)
            string reqIdForPayload = status == "CONNECTED" ? null : issueRequestId;

            var envelope = new ArSessionSwitchStatusEnvelope
            {
                protocolVersion = "0.1",
                type = "AR_SESSION_SWITCH_STATUS",
                requestId = Guid.NewGuid().ToString(),
                sessionId = null, // 管理接続Schema: 必ず null
                teamId = null,    // 管理接続Schema: 必ず null
                timestamp = DateTimeOffset.UtcNow.ToString("o"),
                payload = new ArSessionSwitchStatusPayload
                {
                    switchId = currentAssignment.switchId,
                    assignmentVersion = version,
                    status = status,
                    issueRequestId = reqIdForPayload,
                    errorCode = errorCode,
                    retryable = retryable
                }
            };

            var settings = new JsonSerializerSettings
            {
                NullValueHandling = NullValueHandling.Include
            };
            string json = JsonConvert.SerializeObject(envelope, settings);
            _ = SendStatusAsync(json);
            Debug.Log($"[DeviceControlClient] Reported Switch Status: {status} (SwitchId: {currentAssignment.switchId}, Version: {version}, IssueId: {reqIdForPayload}, Error: {errorCode})");
        }
    }
}
