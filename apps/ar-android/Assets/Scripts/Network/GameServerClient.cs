using System;
using System.Collections.Concurrent;
using System.Globalization;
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
        /// <summary>返事を待っている TIME_SYNC の送信時刻（ServerClock.Monotonic）</summary>
        private readonly ConcurrentDictionary<string, double> timeSyncSentAt = new();
        private CancellationTokenSource timeSyncCts;
        private readonly SemaphoreSlim sendLock = new(1, 1);

        public WebSocketConnectionState State { get; private set; } = WebSocketConnectionState.Disconnected;
        public string AssignedSessionId { get; private set; }
        public string AssignedTeamId { get; private set; }
        public int LastStateVersion { get; private set; } = -1;

        // イベント（メインスレッドで発火）
        public event Action<WebSocketConnectionState> ConnectionStateChanged;
        public event Action<bool, string, string> ClientHelloResultReceived;
        public event Action<StateSyncPayload, int> StateSyncReceived;
        public event Action<string> InterferenceStartedReceived;
        public event Action InterferenceClearedReceived;
        public event Action<bool, bool> InterferenceRemovalPresentedResultReceived;
        public event Action<int, string> FinalPuzzleStepSetReceived;
        public event Action<bool> FinalPuzzleCompletedResultReceived;
        public event Action FinalTransmissionStartedReceived;
        public event Action<bool, string, string> StopWaveEffectStartedReceived;
        public event Action<string, string, bool> ErrorReceived;

        private string clientId;
        private string clientVersion;
        private string deviceToken;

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

            this.clientId = clientId;
            this.clientVersion = clientVersion;
            this.deviceToken = deviceToken;
            AssignedSessionId = sessionId;
            AssignedTeamId = teamId;

            cts = new CancellationTokenSource();
            webSocket = new ClientWebSocket();

            // real-ar-integration.md §2: Origin/Cookie は付けない
            // .NET ClientWebSocket はデフォルトで Origin を送らない

            string wsUrl = serverBaseUrl;
            if (!string.IsNullOrEmpty(sessionId) || !string.IsNullOrEmpty(teamId))
            {
                string separator = serverBaseUrl.Contains("?") ? "&" : "?";
                wsUrl = $"{serverBaseUrl}{separator}sessionId={Uri.EscapeDataString(sessionId ?? "")}&teamId={Uri.EscapeDataString(teamId ?? "")}";
            }

            SetState(WebSocketConnectionState.Connecting);
            Debug.Log($"[GameServerClient] Connecting to: {serverBaseUrl} (sessionId={sessionId}, teamId={teamId})");

            try
            {
                await webSocket.ConnectAsync(new Uri(wsUrl), cts.Token);
                SetState(WebSocketConnectionState.Connected);
                Debug.Log("[GameServerClient] WebSocket connection established.");

                // 受信ループを開始
                _ = ReceiveLoopAsync(cts.Token);

                // real-ar-integration.md §3: 接続後10秒以内に CLIENT_HELLO を送信
                await SendClientHelloAsync(clientId, clientVersion, deviceToken);
            }
            catch (Exception ex)
            {
                Debug.LogError($"[GameServerClient] Connection failed: {ex.Message}");
                SetState(WebSocketConnectionState.Error);
                Cleanup();
            }
        }

        public async Task DisconnectAsync()
        {
            if (webSocket != null)
            {
                try
                {
                    cts?.Cancel();
                    if (webSocket.State == WebSocketState.Open || webSocket.State == WebSocketState.CloseReceived)
                    {
                        await webSocket.CloseAsync(WebSocketCloseStatus.NormalClosure, "Client disconnecting", CancellationToken.None);
                    }
                }
                catch (Exception ex)
                {
                    Debug.LogWarning($"[GameServerClient] Error while closing: {ex.Message}");
                }
                finally
                {
                    Cleanup();
                    SetState(WebSocketConnectionState.Disconnected);
                }
            }
        }

        private void SetState(WebSocketConnectionState newState)
        {
            if (State != newState)
            {
                State = newState;
                mainThreadActions.Enqueue(() => ConnectionStateChanged?.Invoke(State));
            }
        }

        private void Cleanup()
        {
            StopTimeSync();
            cts?.Dispose();
            cts = null;
            webSocket?.Dispose();
            webSocket = null;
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
                sessionId = null, // HELLO 本体の sessionId/teamId は両方 null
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
            // 安全なログ: token はログに出さない
            Debug.Log($"[GameServerClient] Sending CLIENT_HELLO (reqId: {reqId}, clientId: {clientId})");
            await SendRawStringAsync(json);
        }

        public async Task SendStateSyncRequestedAsync()
        {
            if (State != WebSocketConnectionState.Authenticated && State != WebSocketConnectionState.Connected)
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

        public async Task SendInterferenceRemovalPresentedAsync()
        {
            if (State != WebSocketConnectionState.Authenticated) return;

            string reqId = Guid.NewGuid().ToString();
            var req = new StandardEnvelope<EmptyPayload>
            {
                protocolVersion = "0.1",
                type = "INTERFERENCE_REMOVAL_PRESENTED",
                requestId = reqId,
                sessionId = AssignedSessionId,
                teamId = AssignedTeamId,
                timestamp = DateTime.UtcNow.ToString("o"),
                payload = new EmptyPayload()
            };

            string json = JsonConvert.SerializeObject(req);
            Debug.Log($"[GameServerClient] Sending INTERFERENCE_REMOVAL_PRESENTED (reqId: {reqId})");
            await SendRawStringAsync(json);
        }

        public async Task SendFinalPuzzleCompletedAsync()
        {
            if (State != WebSocketConnectionState.Authenticated) return;

            string reqId = Guid.NewGuid().ToString();
            var req = new StandardEnvelope<EmptyPayload>
            {
                protocolVersion = "0.1",
                type = "FINAL_PUZZLE_COMPLETED",
                requestId = reqId,
                sessionId = AssignedSessionId,
                teamId = AssignedTeamId,
                timestamp = DateTime.UtcNow.ToString("o"),
                payload = new EmptyPayload()
            };

            string json = JsonConvert.SerializeObject(req);
            Debug.Log($"[GameServerClient] Sending FINAL_PUZZLE_COMPLETED (reqId: {reqId})");
            await SendRawStringAsync(json);
        }

        /// <summary>
        /// 認証直後に 100ms おきに8回、その後は 30 秒ごとに3回 TIME_SYNC を送る（message-catalog 2.7）
        /// </summary>
        private void StartTimeSync()
        {
            StopTimeSync();
            timeSyncCts = CancellationTokenSource.CreateLinkedTokenSource(cts?.Token ?? CancellationToken.None);
            _ = TimeSyncLoopAsync(timeSyncCts.Token);
        }

        private void StopTimeSync()
        {
            timeSyncCts?.Cancel();
            timeSyncCts?.Dispose();
            timeSyncCts = null;
            timeSyncSentAt.Clear();
        }

        private async Task TimeSyncLoopAsync(CancellationToken token)
        {
            try
            {
                for (int count = 8; !token.IsCancellationRequested; count = 3)
                {
                    for (int i = 0; i < count && !token.IsCancellationRequested; i++)
                    {
                        await SendTimeSyncRequestAsync();
                        await Task.Delay(100, token);
                    }
                    await Task.Delay(30_000, token);
                }
            }
            catch (OperationCanceledException)
            {
                // 切断・測定の打ち切り
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[GameServerClient] TIME_SYNC stopped: {ex.Message}");
            }
        }

        private async Task SendTimeSyncRequestAsync()
        {
            if (State != WebSocketConnectionState.Authenticated) return;
            string reqId = Guid.NewGuid().ToString();
            // 接続単位の message なので sessionId・teamId は null
            var req = new StandardEnvelope<EmptyPayload>
            {
                protocolVersion = "0.1",
                type = "TIME_SYNC_REQUEST",
                requestId = reqId,
                sessionId = null,
                teamId = null,
                timestamp = DateTime.UtcNow.ToString("o"),
                payload = new EmptyPayload()
            };
            string json = JsonConvert.SerializeObject(req);
            double now = ServerClock.Shared.Monotonic();
            // 返事の来ない request を溜めない。往復の上限を過ぎた返事は使わない
            foreach (var pending in timeSyncSentAt)
            {
                if (now - pending.Value > ServerClock.MaxDelaySeconds) timeSyncSentAt.TryRemove(pending.Key, out _);
            }
            timeSyncSentAt[reqId] = now;
            await SendRawStringAsync(json);
        }

        private void HandleTimeSyncResult(string json, string reqId, double receivedAt)
        {
            // 型付きで読む。JObject 経由だと ISO 時刻が DateTime に変換され、ミリ秒と UTC が落ちる
            var result = JsonConvert.DeserializeObject<TimeSyncResultMessage>(json);
            if (reqId == null || !timeSyncSentAt.TryRemove(reqId, out double sentAt)
                || !TryParseServerTime(result?.payload?.receivedAt, out var serverReceivedAt)
                || !TryParseServerTime(result?.payload?.sentAt, out var serverSentAt))
            {
                return;
            }
            if (ServerClock.Shared.AddSample(sentAt, serverReceivedAt, serverSentAt, receivedAt)
                && ServerClock.Shared.TryEstimate(out double deviceAhead, out double error))
            {
                Debug.Log($"[GameServerClient] TIME_SYNC deviceAheadMs={deviceAhead * 1000:F0} errorMs={error * 1000:F0}");
            }
        }

        private static bool TryParseServerTime(string value, out DateTimeOffset time)
        {
            time = default;
            return value != null && DateTimeOffset.TryParse(value, CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out time);
        }

        private async Task SendRawStringAsync(string json)
        {
            if (webSocket == null || webSocket.State != WebSocketState.Open)
            {
                Debug.LogWarning("[GameServerClient] WebSocket is not open for send.");
                return;
            }

            byte[] bytes = Encoding.UTF8.GetBytes(json);
            // ClientWebSocket は送信の重なりを許さない。TIME_SYNC は別スレッドから定期的に送る
            await sendLock.WaitAsync();
            try
            {
                await webSocket.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, cts?.Token ?? CancellationToken.None);
            }
            finally
            {
                sendLock.Release();
            }
        }

        #endregion

        #region Inbound Receive Loop

        private async Task ReceiveLoopAsync(CancellationToken token)
        {
            byte[] buffer = new byte[8192];
            using var ms = new MemoryStream();

            try
            {
                while (!token.IsCancellationRequested && webSocket.State == WebSocketState.Open)
                {
                    ms.SetLength(0);
                    WebSocketReceiveResult result;

                    do
                    {
                        result = await webSocket.ReceiveAsync(new ArraySegment<byte>(buffer), token);
                        if (result.MessageType == WebSocketMessageType.Close)
                        {
                            Debug.Log($"[GameServerClient] Server initiated close: {result.CloseStatus} - {result.CloseStatusDescription}");
                            SetState(WebSocketConnectionState.Disconnected);
                            return;
                        }
                        ms.Write(buffer, 0, result.Count);
                    } while (!result.EndOfMessage);

                    // 時計差の測定に使うので、解析より前に受信時刻を取る
                    double receivedAt = ServerClock.Shared.Monotonic();
                    string json = Encoding.UTF8.GetString(ms.ToArray());
                    ProcessIncomingMessage(json, receivedAt);
                }
            }
            catch (OperationCanceledException)
            {
                // 正常終了
            }
            catch (Exception ex)
            {
                Debug.LogError($"[GameServerClient] Receive error: {ex.Message}");
                SetState(WebSocketConnectionState.Error);
            }
            finally
            {
                if (State != WebSocketConnectionState.Disconnected)
                {
                    SetState(WebSocketConnectionState.Disconnected);
                }
            }
        }

        private void ProcessIncomingMessage(string json, double receivedAt)
        {
            try
            {
                var jObj = JObject.Parse(json);
                string type = jObj.Value<string>("type");
                string reqId = jObj.Value<string>("requestId");
                string sId = jObj.Value<string>("sessionId");
                string tId = jObj.Value<string>("teamId");
                int? sVer = jObj.Value<int?>("stateVersion");

                // 安全な受信ログ（仕様規定: type, requestId, sessionId, teamId, stateVersion のみ出力）
                Debug.Log($"[GameServerClient] Received: {type} (req: {reqId}, ses: {sId}, team: {tId}, ver: {sVer})");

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
                                StartTimeSync();
                            }
                            mainThreadActions.Enqueue(() => ClientHelloResultReceived?.Invoke(accepted, AssignedSessionId, AssignedTeamId));
                        }
                        break;

                    case "STATE_SYNC":
                        var stateSync = JsonConvert.DeserializeObject<StateSyncMessage>(json);
                        if (stateSync?.payload != null)
                        {
                            int ver = stateSync.stateVersion ?? 0;
                            // 古い stateVersion のメッセージは無視（protocol-integration.md §3）
                            if (ver >= LastStateVersion)
                            {
                                LastStateVersion = ver;
                                mainThreadActions.Enqueue(() => StateSyncReceived?.Invoke(stateSync.payload, ver));
                            }
                        }
                        break;

                    case "INTERFERENCE_STARTED":
                        // 型付きで読む。JObject 経由だと ISO 時刻が DateTime に変換され、ミリ秒と UTC が落ちる
                        var interferenceStarted = JsonConvert.DeserializeObject<InterferenceStartedMessage>(json);
                        string effectAt = interferenceStarted?.payload?.effectAt;
                        mainThreadActions.Enqueue(() => InterferenceStartedReceived?.Invoke(effectAt));
                        break;

                    case "INTERFERENCE_CLEARED":
                        mainThreadActions.Enqueue(() => InterferenceClearedReceived?.Invoke());
                        break;

                    case "INTERFERENCE_REMOVAL_PRESENTED_RESULT":
                        var irResult = JsonConvert.DeserializeObject<InterferenceRemovalPresentedResultMessage>(json);
                        if (irResult?.payload != null)
                        {
                            mainThreadActions.Enqueue(() => InterferenceRemovalPresentedResultReceived?.Invoke(irResult.payload.accepted, irResult.payload.finalPuzzleUnlocked));
                        }
                        break;

                    case "FINAL_PUZZLE_STEP_SET":
                        var stepSet = JsonConvert.DeserializeObject<FinalPuzzleStepSetMessage>(json);
                        if (stepSet?.payload != null)
                        {
                            mainThreadActions.Enqueue(() => FinalPuzzleStepSetReceived?.Invoke(stepSet.payload.step, stepSet.payload.overrideRequestId));
                        }
                        break;

                    case "FINAL_PUZZLE_COMPLETED_RESULT":
                        var compResult = JsonConvert.DeserializeObject<FinalPuzzleCompletedResultMessage>(json);
                        if (compResult?.payload != null)
                        {
                            mainThreadActions.Enqueue(() => FinalPuzzleCompletedResultReceived?.Invoke(compResult.payload.accepted));
                        }
                        break;

                    case "FINAL_TRANSMISSION_STARTED":
                        mainThreadActions.Enqueue(() => FinalTransmissionStartedReceived?.Invoke());
                        break;

                    case "STOP_WAVE_EFFECT_STARTED":
                        var stopWave = JsonConvert.DeserializeObject<StopWaveEffectStartedMessage>(json);
                        if (stopWave?.payload != null)
                        {
                            mainThreadActions.Enqueue(() => StopWaveEffectStartedReceived?.Invoke(stopWave.payload.started, stopWave.payload.startedAt, stopWave.payload.endsAt));
                        }
                        break;

                    case "TIME_SYNC_RESULT":
                        HandleTimeSyncResult(json, reqId, receivedAt);
                        break;

                    case "ERROR":
                        if (reqId != null && timeSyncSentAt.TryRemove(reqId, out _))
                        {
                            // TIME_SYNC を知らない古い Server。測るのをやめ、それまでの測定か OS の時計を使う
                            Debug.LogWarning("[GameServerClient] TIME_SYNC is not supported by the Server.");
                            StopTimeSync();
                            break;
                        }
                        var err = JsonConvert.DeserializeObject<ErrorMessage>(json);
                        if (err?.payload != null)
                        {
                            Debug.LogError($"[GameServerClient] Server error: [{err.payload.code}] {err.payload.message} (retryable={err.payload.retryable})");
                            mainThreadActions.Enqueue(() => ErrorReceived?.Invoke(err.payload.code, err.payload.message, err.payload.retryable));
                        }
                        break;

                    default:
                        Debug.LogWarning($"[GameServerClient] Unhandled message type: {type}");
                        break;
                }
            }
            catch (Exception ex)
            {
                Debug.LogError($"[GameServerClient] Failed to process message: {ex.Message}\nJSON: {json}");
            }
        }

        #endregion

        public void Dispose()
        {
            _ = DisconnectAsync();
        }
    }
}
