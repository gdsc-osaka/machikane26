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

namespace Network
{
    public enum WebSocketConnectionState
    {
        Disconnected,
        Connecting,
        Connected,
        Authenticated,
        Error
    }

    public class GameServerClient : IDisposable
    {
        private ClientWebSocket webSocket;
        private CancellationTokenSource cts;
        private readonly ConcurrentQueue<Action> mainThreadActions = new();

        public WebSocketConnectionState State { get; private set; } = WebSocketConnectionState.Disconnected;
        public string AssignedSessionId { get; private set; }
        public string AssignedTeamId { get; private set; }
        public string SessionId => AssignedSessionId ?? currentSessionId;
        public string TeamId => AssignedTeamId ?? currentTeamId;
        public int LastStateVersion { get; private set; } = -1;

        // イベント（メインスレッドで発火）
        public event Action<WebSocketConnectionState> ConnectionStateChanged;
        public event Action<bool, string, string> ClientHelloResultReceived;
        public event Action<StateSyncPayload, int> StateSyncReceived;
        public event Action<ParticipantJoinQrPayload> ParticipantJoinQrReceived;
        public event Action InterferenceStartedReceived;
        public event Action InterferenceClearedReceived;
        public event Action<bool, bool> InterferenceRemovalPresentedResultReceived;
        public event Action<int, string> FinalPuzzleStepSetReceived;
        public event Action<bool> FinalPuzzleCompletedResultReceived;
        public event Action FinalTransmissionStartedReceived;
        public event Action<bool, string, string> StopWaveEffectStartedReceived;
        public event Action<string> GameClearedReceived;
        public event Action<string, string, bool> ErrorReceived;
        public event Action TeamResetReceived;

        private string currentSessionId;
        private string currentTeamId;
        private string clientId;
        private string clientVersion;
        private string deviceToken;
        private string currentServerBaseUrl;
        private int connectionGeneration;
        private bool initialSyncReceived;
        private bool reconnectEnabled;
        private int reconnectAttempt;
        private DateTime reconnectAt = DateTime.MaxValue;
        private readonly SemaphoreSlim sendGate = new SemaphoreSlim(1, 1);

#if AR_NETWORK_FIXTURE
        internal Func<string, Task> FixtureSend;
        internal Action<string, string, string, string, string, string> FixtureConnect;
        internal void FixtureAuthenticate(string session, string team)
        {
            EndConnection();
            PrepareSession(session, team);
            currentSessionId = AssignedSessionId = session;
            currentTeamId = AssignedTeamId = team;
            SetState(WebSocketConnectionState.Authenticated);
        }
        internal void FixtureReceive(string json) => ProcessIncomingMessage(json);
        internal void FixtureQueueReceive(string json)
        {
            int generation = connectionGeneration;
            EnqueueForConnection(generation, () => ProcessIncomingMessage(json));
        }
#endif

        private class PendingNotice
        {
            public string requestId;
            public string sessionId;
            public string teamId;
            public int sentGeneration = -1;
            public DateTime retryAt;
        }
        private PendingNotice pendingFinalPuzzleNotice;
        private PendingNotice pendingInterferenceRemovalNotice;

        /// <summary>
        /// Game Server に WebSocket 接続し、CLIENT_HELLO を送信する
        /// </summary>
        public async Task ConnectAsync(string serverBaseUrl, string sessionId, string teamId, string clientId, string clientVersion, string deviceToken)
        {
            if (State == WebSocketConnectionState.Connecting || State == WebSocketConnectionState.Connected || State == WebSocketConnectionState.Authenticated)
            {
                Debug.LogWarning("[GameServerClient] Already connected or connecting.");
                return;
            }

            EndConnection();
            PrepareSession(sessionId, teamId);
            reconnectEnabled = true;
            reconnectAt = DateTime.MaxValue;

            this.currentServerBaseUrl = serverBaseUrl;
            this.clientId = clientId;
            this.clientVersion = clientVersion;
            this.deviceToken = deviceToken;
            AssignedSessionId = sessionId;
            AssignedTeamId = teamId;

#if AR_NETWORK_FIXTURE
            if (FixtureConnect != null)
            {
                FixtureConnect(serverBaseUrl, sessionId, teamId, clientId, clientVersion, deviceToken);
                return;
            }
#endif
            cts = new CancellationTokenSource();
            webSocket = new ClientWebSocket();
            var socket = webSocket;
            var token = cts.Token;
            int generation = connectionGeneration;

            // 既存のURLクエリの有無に関わらず、新しいsessionIdとteamIdで構造的に置換・構築 (PR #64 コメント[5]対応)
            string wsUrl = BuildConnectionUrl(serverBaseUrl, sessionId, teamId);

            SetState(WebSocketConnectionState.Connecting);
            Debug.Log($"[GameServerClient] Connecting to: {wsUrl} (sessionId={sessionId}, teamId={teamId})");

            try
            {
                await socket.ConnectAsync(new Uri(wsUrl), token);
                if (generation != connectionGeneration || token.IsCancellationRequested) return;
                SetState(WebSocketConnectionState.Connected);
                Debug.Log("[GameServerClient] WebSocket connection established.");

                // 受信ループを開始
                _ = ReceiveLoopAsync(socket, generation, token);

                // 接続後10秒以内に CLIENT_HELLO を送信
                await SendClientHelloAsync(clientId, clientVersion, deviceToken);
            }
            catch (Exception ex)
            {
                if (generation != connectionGeneration || token.IsCancellationRequested) return;
                Debug.LogError($"[GameServerClient] Connection failed: {ex.Message}");
                SetState(WebSocketConnectionState.Error);
                socket.Dispose();
                ScheduleReconnect();
            }
        }

        /// <summary>
        /// ベースURLまたは既存URLから、sessionId と teamId クエリパラメータを構造的に更新・置換したURLを構築します。
        /// 既存のURLに古い sessionId / teamId が存在していても、新しい値で確実に置き換えます。
        /// </summary>
        public static string BuildConnectionUrl(string baseUrl, string sessionId, string teamId)
        {
            if (string.IsNullOrWhiteSpace(baseUrl)) return baseUrl;

            // クエリ部分とベース部分を安全に分離
            int questionIndex = baseUrl.IndexOf('?');
            string basePath = questionIndex >= 0 ? baseUrl.Substring(0, questionIndex) : baseUrl;
            string existingQuery = questionIndex >= 0 ? baseUrl.Substring(questionIndex + 1) : "";

            var queryMap = new System.Collections.Generic.Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

            if (!string.IsNullOrEmpty(existingQuery))
            {
                string[] pairs = existingQuery.Split('&');
                foreach (var pair in pairs)
                {
                    if (string.IsNullOrWhiteSpace(pair)) continue;
                    int eqIndex = pair.IndexOf('=');
                    if (eqIndex >= 0)
                    {
                        string k = Uri.UnescapeDataString(pair.Substring(0, eqIndex));
                        string v = Uri.UnescapeDataString(pair.Substring(eqIndex + 1));
                        queryMap[k] = v;
                    }
                    else
                    {
                        queryMap[Uri.UnescapeDataString(pair)] = "";
                    }
                }
            }

            // 新しい sessionId / teamId で上書き・置換
            if (!string.IsNullOrEmpty(sessionId))
            {
                queryMap["sessionId"] = sessionId;
            }
            else
            {
                queryMap.Remove("sessionId");
            }

            if (!string.IsNullOrEmpty(teamId))
            {
                queryMap["teamId"] = teamId;
            }
            else
            {
                queryMap.Remove("teamId");
            }

            if (queryMap.Count == 0)
            {
                return basePath;
            }

            var sb = new StringBuilder();
            sb.Append(basePath);
            sb.Append('?');
            bool first = true;
            foreach (var kvp in queryMap)
            {
                if (!first) sb.Append('&');
                sb.Append(Uri.EscapeDataString(kvp.Key));
                sb.Append('=');
                sb.Append(Uri.EscapeDataString(kvp.Value));
                first = false;
            }

            return sb.ToString();
        }

                /// <summary>
        /// 管理接続からの指示により、新しい SessionId と TeamId でゲーム接続を切り替える (PR #34, #36)
        /// </summary>
        public async void SwitchSession(string newSessionId, string newTeamId)
        {
            await SwitchSessionAsync(newSessionId, newTeamId);
        }

        public async Task SwitchSessionAsync(string newSessionId, string newTeamId)
        {
            Debug.Log($"[GameServerClient] Switching Session to: {newSessionId}, Team: {newTeamId}");
            await DisconnectAsync();
            if (!string.IsNullOrEmpty(currentServerBaseUrl))
            {
                await ConnectAsync(currentServerBaseUrl, newSessionId, newTeamId, clientId, clientVersion, deviceToken);
            }
        }

        public async Task ReconnectWithSettingsAsync(string serverBaseUrl, string newSessionId, string newTeamId, string newClientId, string newClientVersion, string newDeviceToken)
        {
            Debug.Log($"[GameServerClient] Reconnecting with manual settings: Session={newSessionId}, Team={newTeamId}, Client={newClientId}, Url={serverBaseUrl}");
            await DisconnectAsync();

            clientId = newClientId;
            clientVersion = newClientVersion;
            deviceToken = newDeviceToken;
            currentServerBaseUrl = serverBaseUrl;

            await ConnectAsync(serverBaseUrl, newSessionId, newTeamId, newClientId, newClientVersion, newDeviceToken);
        }

        public Task DisconnectAsync()
        {
            reconnectEnabled = false;
            reconnectAt = DateTime.MaxValue;
            EndConnection();
            SetState(WebSocketConnectionState.Disconnected);
            return Task.CompletedTask;
        }

        public Task DisconnectAndForgetSessionAsync()
        {
            DisconnectAsync();
            PrepareSession(null, null);
            pendingFinalPuzzleNotice = null;
            pendingInterferenceRemovalNotice = null;
            LastStateVersion = -1;
            AssignedSessionId = null;
            AssignedTeamId = null;
            return Task.CompletedTask;
        }

        private void SetState(WebSocketConnectionState newState)
        {
            if (State != newState)
            {
                State = newState;
                int generation = connectionGeneration;
                EnqueueForConnection(generation, () => ConnectionStateChanged?.Invoke(newState));
            }
        }

        private void EndConnection()
        {
            connectionGeneration++;
            initialSyncReceived = false;
            cts?.Cancel();
            cts?.Dispose();
            cts = null;
            webSocket?.Dispose();
            webSocket = null;
        }

        private void EnqueueForConnection(int generation, Action action)
        {
            mainThreadActions.Enqueue(() => { if (generation == connectionGeneration) action(); });
        }

        private void PrepareSession(string session, string team)
        {
            if (currentSessionId != session || currentTeamId != team)
            {
                LastStateVersion = -1;
                pendingFinalPuzzleNotice = null;
                pendingInterferenceRemovalNotice = null;
            }
            currentSessionId = session;
            currentTeamId = team;
        }

        /// <summary>
        /// Unity の Update() などのメインスレッドから毎フレーム呼び出す
        /// </summary>
        public void Tick()
        {
            while (mainThreadActions.TryDequeue(out var action))
            {
                action?.Invoke();
            }
            _ = FlushPendingNoticesAsync();
            if (reconnectEnabled && DateTime.UtcNow >= reconnectAt &&
                (State == WebSocketConnectionState.Disconnected || State == WebSocketConnectionState.Error))
            {
                reconnectAt = DateTime.MaxValue;
                _ = ConnectAsync(currentServerBaseUrl, SessionId, TeamId, clientId, clientVersion, deviceToken);
            }
        }

        private void ScheduleReconnect()
        {
            initialSyncReceived = false;
            if (reconnectEnabled)
                reconnectAt = DateTime.UtcNow.AddSeconds(Math.Min(30, Math.Pow(2, Math.Min(++reconnectAttempt, 5))));
        }

        #region Outbound Send Methods

        public async Task SendClientHelloAsync(string clientId, string clientVersion, string deviceToken)
        {
            string reqId = Guid.NewGuid().ToString();
            var hello = new ClientHelloEnvelope
            {
                protocolVersion = "0.1",
                type = "CLIENT_HELLO",
                requestId = reqId,
                sessionId = null,
                teamId = null,
                timestamp = DateTime.UtcNow.ToString("o"),
                payload = new ClientHelloPayload
                {
                    role = "AR",
                    clientId = clientId,
                    clientVersion = clientVersion,
                    deviceToken = deviceToken
                }
            };

            if (string.IsNullOrWhiteSpace(deviceToken))
            {
                Debug.LogWarning("[GameServerClient] deviceToken is empty. Note: Server will return INVALID_MESSAGE if deviceToken is empty string.");
            }

            string json = JsonConvert.SerializeObject(hello);
            Debug.Log($"[GameServerClient] Sending CLIENT_HELLO (reqId: {reqId}, clientId: {clientId})");
            await SendRawStringAsync(json);
        }

        public async Task SendStateSyncRequestedAsync()
        {
            if (State != WebSocketConnectionState.Authenticated)
            {
                Debug.LogWarning("[GameServerClient] Cannot send STATE_SYNC_REQUESTED when not connected.");
                return;
            }

            string reqId = Guid.NewGuid().ToString();
            var req = new StandardEnvelope<EmptyPayload>
            {
                protocolVersion = "0.1",
                type = "STATE_SYNC_REQUESTED",
                requestId = reqId,
                sessionId = AssignedSessionId,
                teamId = AssignedTeamId,
                timestamp = DateTime.UtcNow.ToString("o"),
                payload = new EmptyPayload()
            };

            string json = JsonConvert.SerializeObject(req);
            Debug.Log($"[GameServerClient] Sending STATE_SYNC_REQUESTED (reqId: {reqId})");
            await SendRawStringAsync(json);
        }

        public Task RequestStateSyncAsync() => SendStateSyncRequestedAsync();

        public Task SendInterferenceRemovalPresentedAsync()
        {
            pendingInterferenceRemovalNotice = pendingInterferenceRemovalNotice ?? CreateNotice();
            return FlushPendingNoticesAsync();
        }

        public Task SendFinalPuzzleCompletedAsync(string existingRequestId = null)
        {
            // One logical operation retains its ID until acknowledged or explicitly reset.
            pendingFinalPuzzleNotice = pendingFinalPuzzleNotice ?? CreateNotice(existingRequestId);
            return FlushPendingNoticesAsync();
        }

        private PendingNotice CreateNotice(string requestId = null)
        {
            return new PendingNotice {
                requestId = requestId ?? Guid.NewGuid().ToString(),
                sessionId = SessionId, teamId = TeamId
            };
        }

        public async Task FlushPendingNoticesAsync()
        {
            // HELLO alone cannot authorize replay: first reconcile the authoritative snapshot.
            if (State != WebSocketConnectionState.Authenticated || !initialSyncReceived) return;
            await SendPendingNoticeAsync(pendingInterferenceRemovalNotice, "INTERFERENCE_REMOVAL_PRESENTED");
            await SendPendingNoticeAsync(pendingFinalPuzzleNotice, "FINAL_PUZZLE_COMPLETED");
        }

        private async Task SendPendingNoticeAsync(PendingNotice notice, string type)
        {
            if (notice == null || notice.sessionId != SessionId || notice.teamId != TeamId) return;
            int generation = connectionGeneration;
            if (notice.sentGeneration == generation && DateTime.UtcNow < notice.retryAt) return;
            notice.sentGeneration = generation;
            notice.retryAt = DateTime.UtcNow.AddSeconds(10);
            var req = new StandardEnvelope<EmptyPayload> {
                protocolVersion = "0.1", type = type, requestId = notice.requestId,
                sessionId = notice.sessionId, teamId = notice.teamId,
                timestamp = DateTime.UtcNow.ToString("o"), payload = new EmptyPayload()
            };
            try
            {
                await SendRawStringAsync(JsonConvert.SerializeObject(req), () =>
                    initialSyncReceived && (ReferenceEquals(notice, pendingFinalPuzzleNotice) ||
                    ReferenceEquals(notice, pendingInterferenceRemovalNotice)));
            }
            catch (Exception)
            {
                // Keep the operation for a later Tick or a reconciled reconnection. Never log tokens.
                Debug.LogWarning($"[GameServerClient] {type} send failed; notice remains pending.");
            }
        }

        private async Task SendRawStringAsync(string json, Func<bool> stillPending = null)
        {
            int generation = connectionGeneration;
            var socket = webSocket;
            var token = cts?.Token ?? CancellationToken.None;
            await sendGate.WaitAsync(token);
            try
            {
                if (generation != connectionGeneration) throw new OperationCanceledException();
                if (stillPending != null && !stillPending()) return;
#if AR_NETWORK_FIXTURE
                if (FixtureSend != null) { await FixtureSend(json); return; }
#endif
                if (socket == null || socket.State != WebSocketState.Open)
                    throw new InvalidOperationException("WebSocket is not open.");
                byte[] bytes = Encoding.UTF8.GetBytes(json);
                await socket.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, token);
            }
            finally { sendGate.Release(); }
        }

        #endregion

        #region Inbound Receive Loop

        private async Task ReceiveLoopAsync(ClientWebSocket socket, int generation, CancellationToken token)
        {
            byte[] buffer = new byte[8192];
            using var ms = new MemoryStream();

            try
            {
                while (!token.IsCancellationRequested && socket.State == WebSocketState.Open)
                {
                    ms.SetLength(0);
                    WebSocketReceiveResult result;

                    do
                    {
                        result = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), token);
                        if (result.MessageType == WebSocketMessageType.Close)
                        {
                            if (generation != connectionGeneration) return;
                            int code = (int)(result.CloseStatus ?? WebSocketCloseStatus.NormalClosure);
                            if (code == 1008 || code == 4000 || code == 4001 || code == 4003)
                                reconnectEnabled = false;
                            Debug.Log($"[GameServerClient] Server initiated close: {result.CloseStatus} - {result.CloseStatusDescription}");
                            return;
                        }
                        ms.Write(buffer, 0, result.Count);
                    } while (!result.EndOfMessage);

                    string json = Encoding.UTF8.GetString(ms.ToArray());
                    EnqueueForConnection(generation, () => ProcessIncomingMessage(json));
                }
            }
            catch (OperationCanceledException)
            {
                // 正常終了
            }
            catch (Exception)
            {
                if (generation == connectionGeneration && !token.IsCancellationRequested)
                    Debug.LogWarning("[GameServerClient] Receive failed.");
            }
            finally
            {
                if (generation == connectionGeneration && !token.IsCancellationRequested)
                {
                    SetState(WebSocketConnectionState.Disconnected);
                    ScheduleReconnect();
                }
            }
        }

        private void ProcessIncomingMessage(string json)
        {
            try
            {
                var jObj = JObject.Parse(json);
                string type = jObj.Value<string>("type");
                string reqId = jObj.Value<string>("requestId");
                string sId = jObj.Value<string>("sessionId");
                string tId = jObj.Value<string>("teamId");
                int? sVer = jObj.Value<int?>("stateVersion");

                Debug.Log($"[GameServerClient] Received: {type} (req: {reqId}, ses: {sId}, team: {tId}, ver: {sVer})");

                if (type != "CLIENT_HELLO_RESULT" &&
                    ((!string.IsNullOrEmpty(sId) && sId != SessionId) ||
                     (!string.IsNullOrEmpty(tId) && tId != TeamId))) return;

                // 古い通知で表示を巻き戻さない（protocol-integration.md §3）
                // stateVersion を持つメッセージで手元より古いものは無視する
                bool pendingResult =
                    (type == "FINAL_PUZZLE_COMPLETED_RESULT" && pendingFinalPuzzleNotice?.requestId == reqId) ||
                    (type == "INTERFERENCE_REMOVAL_PRESENTED_RESULT" && pendingInterferenceRemovalNotice?.requestId == reqId) ||
                    (type == "ERROR" && (pendingFinalPuzzleNotice?.requestId == reqId || pendingInterferenceRemovalNotice?.requestId == reqId));
                if (sVer.HasValue && LastStateVersion >= 0 && sVer.Value < LastStateVersion && !pendingResult)
                {
                    Debug.LogWarning($"[GameServerClient] Stale message ignored: type={type}, msgVer={sVer.Value}, currentVer={LastStateVersion}");
                    return;
                }

                if (sVer.HasValue && sVer.Value > LastStateVersion)
                {
                    LastStateVersion = sVer.Value;
                }

                switch (type)
                {
                    case "CLIENT_HELLO_RESULT":
                        var helloResult = JsonConvert.DeserializeObject<ClientHelloResultMessage>(json);
                        if (helloResult?.payload != null)
                        {
                            bool accepted = helloResult.payload.accepted;
                            if (accepted)
                            {
                                AssignedSessionId = helloResult.payload.assignedSessionId ?? sId;
                                AssignedTeamId = helloResult.payload.assignedTeamId ?? tId;
                                SetState(WebSocketConnectionState.Authenticated);
                            }
                            else
                            {
                                reconnectEnabled = false;
                                reconnectAt = DateTime.MaxValue;
                            }
                            EnqueueForConnection(connectionGeneration, () => ClientHelloResultReceived?.Invoke(accepted, AssignedSessionId, AssignedTeamId));
                        }
                        break;

                    case "STATE_SYNC":
                        var stateSync = JsonConvert.DeserializeObject<StateSyncMessage>(json);
                        if (stateSync?.payload != null)
                        {
                            int ver = stateSync.stateVersion ?? sVer ?? 0;
                            if (ver >= LastStateVersion)
                            {
                                LastStateVersion = ver;
                                EnqueueForConnection(connectionGeneration, () => StateSyncReceived?.Invoke(stateSync.payload, ver));

                                if (stateSync.payload.participantJoinQR != null)
                                {
                                    EnqueueForConnection(connectionGeneration, () => ParticipantJoinQrReceived?.Invoke(stateSync.payload.participantJoinQR));
                                }

                                if (stateSync.payload.finalPuzzleUnlocked)
                                {
                                    pendingInterferenceRemovalNotice = null;
                                }
                                else if (pendingInterferenceRemovalNotice != null && !stateSync.payload.interferenceCleared)
                                {
                                    pendingInterferenceRemovalNotice = null;
                                }

                                if (stateSync.payload.coordinatesRevealed)
                                {
                                    pendingFinalPuzzleNotice = null;
                                }
                                else if (!stateSync.payload.finalPuzzleUnlocked)
                                {
                                    pendingFinalPuzzleNotice = null;
                                }
                                initialSyncReceived = true;
                                reconnectAttempt = 0;
                                _ = FlushPendingNoticesAsync();
                            }
                        }
                        break;

                    case "PARTICIPANT_JOIN_QR_SET":
                        var qrMsg = JsonConvert.DeserializeObject<ParticipantJoinQrSetMessage>(json);
                        if (qrMsg?.payload != null)
                        {
                            EnqueueForConnection(connectionGeneration, () => ParticipantJoinQrReceived?.Invoke(qrMsg.payload));
                        }
                        break;

                    case "INTERFERENCE_STARTED":
                        EnqueueForConnection(connectionGeneration, () => InterferenceStartedReceived?.Invoke());
                        break;

                    case "INTERFERENCE_CLEARED":
                        EnqueueForConnection(connectionGeneration, () => InterferenceClearedReceived?.Invoke());
                        break;

                    case "INTERFERENCE_REMOVAL_PRESENTED_RESULT":
                        var irResult = JsonConvert.DeserializeObject<InterferenceRemovalPresentedResultMessage>(json);
                        if (irResult?.payload != null && pendingInterferenceRemovalNotice?.requestId == reqId)
                        {
                            if (irResult.payload.IsSuccess)
                            {
                                pendingInterferenceRemovalNotice = null;
                            }
                            // サーバーが ok または accepted のどちらを返してきても安全に判定
                            EnqueueForConnection(connectionGeneration, () => InterferenceRemovalPresentedResultReceived?.Invoke(irResult.payload.IsSuccess, irResult.payload.finalPuzzleUnlocked));
                        }
                        break;

                    case "FINAL_PUZZLE_STEP_SET":
                        var stepSet = JsonConvert.DeserializeObject<FinalPuzzleStepSetMessage>(json);
                        if (stepSet?.payload != null)
                        {
                            EnqueueForConnection(connectionGeneration, () => FinalPuzzleStepSetReceived?.Invoke(stepSet.payload.step, stepSet.payload.overrideRequestId));
                        }
                        break;

                    case "FINAL_PUZZLE_COMPLETED_RESULT":
                        var compResult = JsonConvert.DeserializeObject<FinalPuzzleCompletedResultMessage>(json);
                        if (compResult?.payload != null && pendingFinalPuzzleNotice?.requestId == reqId)
                        {
                            bool accepted = compResult.payload.accepted;
                            if (accepted)
                            {
                                pendingFinalPuzzleNotice = null;
                            }
                            else
                            {
                                Debug.LogWarning("[GameServerClient] FINAL_PUZZLE_COMPLETED was rejected by server. Clearing pending notice for retry.");
                                pendingFinalPuzzleNotice = null;
                            }
                            EnqueueForConnection(connectionGeneration, () => FinalPuzzleCompletedResultReceived?.Invoke(accepted));
                        }
                        break;

                    case "FINAL_TRANSMISSION_STARTED":
                        EnqueueForConnection(connectionGeneration, () => FinalTransmissionStartedReceived?.Invoke());
                        break;

                    case "STOP_WAVE_EFFECT_STARTED":
                        var stopWave = JsonConvert.DeserializeObject<StopWaveEffectStartedMessage>(json);
                        if (stopWave?.payload != null)
                        {
                            EnqueueForConnection(connectionGeneration, () => StopWaveEffectStartedReceived?.Invoke(stopWave.payload.started, stopWave.payload.startedAt, stopWave.payload.endsAt));
                        }
                        break;
                    case "GAME_CLEARED":
                        var clearedMsg = JsonConvert.DeserializeObject<GameClearedMessage>(json);
                        if (clearedMsg?.payload != null)
                        {
                            EnqueueForConnection(connectionGeneration, () => GameClearedReceived?.Invoke(clearedMsg.payload.clearedAt));
                        }
                        break;

                    case "TEAM_RESET":
                        string resetTeamId = jObj["payload"]?["teamId"]?.ToString();
                        string myTeamId = AssignedTeamId ?? currentTeamId;
                        if (!string.IsNullOrEmpty(resetTeamId) && string.Equals(resetTeamId, myTeamId, StringComparison.OrdinalIgnoreCase))
                        {
                            Debug.Log($"[GameServerClient] Received TEAM_RESET for our team ({resetTeamId}). Resetting local state.");
                            LastStateVersion = -1;
                            pendingFinalPuzzleNotice = null;
                            pendingInterferenceRemovalNotice = null;
                            EnqueueForConnection(connectionGeneration, () =>
                            {
                                TeamResetReceived?.Invoke();
                            });
                        }
                        else
                        {
                            Debug.Log($"[GameServerClient] Received TEAM_RESET for different team ({resetTeamId}), ignoring (our team: {myTeamId}).");
                        }
                        break;

                    case "ERROR":
                        var err = JsonConvert.DeserializeObject<ErrorMessage>(json);
                        if (err?.payload != null)
                        {
                            if (!err.payload.retryable)
                            {
                                if (pendingInterferenceRemovalNotice?.requestId == reqId) pendingInterferenceRemovalNotice = null;
                                if (pendingFinalPuzzleNotice?.requestId == reqId)
                                {
                                    pendingFinalPuzzleNotice = null;
                                    EnqueueForConnection(connectionGeneration, () => FinalPuzzleCompletedResultReceived?.Invoke(false));
                                }
                            }
                            Debug.LogError($"[GameServerClient] Server error: [{err.payload.code}] {err.payload.message} (retryable={err.payload.retryable})");
                            EnqueueForConnection(connectionGeneration, () => ErrorReceived?.Invoke(err.payload.code, err.payload.message, err.payload.retryable));
                        }
                        break;

                    default:
                        Debug.LogWarning($"[GameServerClient] Unhandled message type: {type}");
                        break;
                }
            }
            catch (Exception)
            {
                Debug.LogError("[GameServerClient] Failed to process incoming message.");
            }
        }

        #endregion

        public void Dispose()
        {
            _ = DisconnectAsync();
        }
    }
}
