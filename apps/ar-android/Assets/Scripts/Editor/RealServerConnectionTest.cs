using System;
using System.Threading.Tasks;
using UnityEngine;
using UnityEditor;
using Network;
using GameState;

namespace EditorTests
{
    public static class RealServerConnectionTest
    {
        [MenuItem("Assets/MachikaneAR/Run Real Server Connection Test")]
        public static async void RunTest()
        {
            Debug.Log("=== [テスト開始] 実サーバー（Cloudflare Workers）結合疎通テスト (real-ar-integration.md R-3準拠) ===");

            // 1. 設定情報の取得（SampleScene または GamePhaseManager から優先取得）
            string serverBaseUrl = "wss://machi26.gdgoc-osaka.jp/ws?sessionId=ar-integration-20261028-run-01&teamId=A";
            string sessionId = "ar-integration-20261028-run-01";
            string teamId = "A";
            string clientId = "ipad-test-20261030-01";
            string clientVersion = "0.1.0";
            string deviceToken = "";

            var phaseManager = UnityEngine.Object.FindAnyObjectByType<GamePhaseManager>();
            var gameManager = UnityEngine.Object.FindAnyObjectByType<GameManagerScript>();

            if (phaseManager != null)
            {
                var sUrlField = typeof(GamePhaseManager).GetField("serverBaseUrl", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
                var sIdField = typeof(GamePhaseManager).GetField("sessionId", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
                var tIdField = typeof(GamePhaseManager).GetField("teamId", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
                var cIdField = typeof(GamePhaseManager).GetField("clientId", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);

                if (sUrlField?.GetValue(phaseManager) is string u && !string.IsNullOrWhiteSpace(u)) serverBaseUrl = u;
                if (sIdField?.GetValue(phaseManager) is string s && !string.IsNullOrWhiteSpace(s)) sessionId = s;
                if (tIdField?.GetValue(phaseManager) is string t && !string.IsNullOrWhiteSpace(t)) teamId = t;
                if (cIdField?.GetValue(phaseManager) is string c && !string.IsNullOrWhiteSpace(c)) clientId = c;
            }

            var secrets = SecretConfigLoader.LoadConfig(true);
            if (secrets != null && !string.IsNullOrWhiteSpace(secrets.deviceToken))
            {
                deviceToken = secrets.deviceToken.Trim();
            }

            Debug.Log($"[1. 接続先設定確認] URL: {serverBaseUrl}, Session: {sessionId}, Team: {teamId}, ClientId: {clientId}");
            if (string.IsNullOrWhiteSpace(deviceToken))
            {
                Debug.LogError("[ASSERT FAILED] secrets.json に deviceToken が設定されていません。");
                return;
            }

            var client = new GameServerClient();
            var tcsHelloResult = new TaskCompletionSource<(bool accepted, string sId, string tId)>();
            var tcsInitialSync = new TaskCompletionSource<(StateSyncPayload payload, int ver)>();
            var tcsRequestedSync = new TaskCompletionSource<(StateSyncPayload payload, int ver)>();
            int syncCount = 0;

            client.ClientHelloResultReceived += (ok, sId, tId) =>
            {
                tcsHelloResult.TrySetResult((ok, sId, tId));
            };

            client.StateSyncReceived += (payload, ver) =>
            {
                syncCount++;
                if (syncCount == 1)
                {
                    tcsInitialSync.TrySetResult((payload, ver));
                }
                else
                {
                    tcsRequestedSync.TrySetResult((payload, ver));
                }
            };

            client.ErrorReceived += (code, msg, retryable) =>
            {
                Debug.LogError($"[Server Error] code={code}, msg={msg}, retryable={retryable}");
            };

            // エディタのメインスレッドで Tick() を実行するフック
            EditorApplication.CallbackFunction updateHook = () => client.Tick();
            EditorApplication.update += updateHook;

            try
            {
                // 2. WebSocket 接続 & CLIENT_HELLO 送信
                Debug.Log("[2. 接続開始] サーバーへ WebSocket 接続試行中...");
                await client.ConnectAsync(serverBaseUrl, sessionId, teamId, clientId, clientVersion, deviceToken);

                // 3. CLIENT_HELLO_RESULT 受信待ち (タイムアウト 10秒)
                var helloTask = tcsHelloResult.Task;
                if (await Task.WhenAny(helloTask, Task.Delay(10000)) != helloTask)
                {
                    throw new TimeoutException("CLIENT_HELLO_RESULT の受信がタイムアウトしました (10秒)。");
                }
                var helloRes = await helloTask;
                if (!helloRes.accepted)
                {
                    throw new Exception($"CLIENT_HELLO が拒絶されました: accepted=false");
                }
                Debug.Log($"[PASS] 3. CLIENT_HELLO_RESULT 受信成功! (accepted=true, assignedSession={helloRes.sId}, assignedTeam={helloRes.tId})");

                // 4. 初回 STATE_SYNC 受信待ち (タイムアウト 5秒)
                var syncTask1 = tcsInitialSync.Task;
                if (await Task.WhenAny(syncTask1, Task.Delay(5000)) != syncTask1)
                {
                    throw new TimeoutException("初回 STATE_SYNC の受信がタイムアウトしました (5秒)。");
                }
                var sync1 = await syncTask1;
                Debug.Log($"[PASS] 4. 初回 STATE_SYNC 受信成功! (ver={sync1.ver}, phase={sync1.payload.phase}, interferenceCleared={sync1.payload.interferenceCleared}, finalPuzzleUnlocked={sync1.payload.finalPuzzleUnlocked}, coordinatesRevealed={sync1.payload.coordinatesRevealed})");

                // 5. STATE_SYNC_REQUESTED 送信 & 追加 STATE_SYNC 受信確認
                Debug.Log("[5. 再同期要求] STATE_SYNC_REQUESTED を送信中...");
                await client.SendStateSyncRequestedAsync();

                var syncTask2 = tcsRequestedSync.Task;
                if (await Task.WhenAny(syncTask2, Task.Delay(5000)) != syncTask2)
                {
                    throw new TimeoutException("再同期 STATE_SYNC の受信がタイムアウトしました (5秒)。");
                }
                var sync2 = await syncTask2;
                Debug.Log($"[PASS] 5. 再同期 STATE_SYNC 受信成功! (ver={sync2.ver}, phase={sync2.payload.phase})");

                // 6. 受信状態の GameManager への適用検証
                if (gameManager != null)
                {
                    var syncState = new ArGameState
                    {
                        Assigned = sync1.payload.assigned,
                        SessionId = client.AssignedSessionId,
                        TeamId = client.AssignedTeamId,
                        Phase = sync1.payload.phase == "FINISHED" ? GamePhase.Finished : GamePhase.Observation,
                        InterferenceCleared = sync1.payload.interferenceCleared,
                        FinalPuzzleUnlocked = sync1.payload.finalPuzzleUnlocked,
                        CoordinatesRevealed = sync1.payload.coordinatesRevealed,
                        StopWaveEffectStarted = sync1.payload.stopWaveEffectStarted,
                        StopWaveEffectStartedAt = sync1.payload.stopWaveEffectStartedAt,
                        StopWaveEffectEndsAt = sync1.payload.stopWaveEffectEndsAt,
                        GameClearedAt = sync1.payload.gameClearedAt,
                        FinalPuzzleStep = sync1.payload.coordinatesRevealed ? 3 : 0
                    };
                    gameManager.ApplyState(syncState);
                    Debug.Log($"[PASS] 6. GameManager への実状態適用成功! (Phase={gameManager.CurrentState.Phase}, CoordinatesRevealed={gameManager.CurrentState.CoordinatesRevealed})");
                }

                // 7. real-ar-integration.md R-3 形式レポート出力
                Debug.Log("================================================================================");
                Debug.Log("【実サーバー結合確認チェックリスト (real-ar-integration.md R-3) 合格レポート】");
                Debug.Log($"確認日時（タイムゾーン付き）: {DateTimeOffset.Now:yyyy-MM-ddTHH:mm:sszzz}");
                Debug.Log($"端末 / OS: Unity Editor 6000.6.3f1 ({SystemInfo.operatingSystem})");
                Debug.Log($"接続URL: {serverBaseUrl}");
                Debug.Log($"clientId: {clientId} (clientVersion: {clientVersion})");
                Debug.Log($"CLIENT_HELLO_RESULT: accepted={helloRes.accepted}, assignedSession={helloRes.sId}, assignedTeam={helloRes.tId}");
                Debug.Log($"初回STATE_SYNC: phase={sync1.payload.phase}, stateVersion={sync1.ver}");
                Debug.Log($"再同期STATE_SYNC: phase={sync2.payload.phase}, stateVersion={sync2.ver}");
                Debug.Log("総合判定: 【合格 (PASSED)】");
                Debug.Log("================================================================================");
            }
            catch (Exception ex)
            {
                Debug.LogError($"[TEST FAILED] 実サーバー結合テスト失敗: {ex.Message}\n{ex.StackTrace}");
            }
            finally
            {
                EditorApplication.update -= updateHook;
                await client.DisconnectAsync();
                client.Dispose();
                Debug.Log("[クリーンアップ完了] WebSocket 接続を切断・リソース解放しました。");
            }
        }
    }
}
