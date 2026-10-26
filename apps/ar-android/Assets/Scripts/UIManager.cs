using System;
using UnityEngine;
using TMPro;
using GameState;
using Tracking;

public class UIManager : MonoBehaviour
{
    private GameManagerScript gameManager;

    [Header("UI Elements")]
    [Tooltip("参加者向けメイン状態表示テキスト")]
    [SerializeField]
    private TextMeshProUGUI statusText;

    private bool isHoleTracked = false;
    private string scanFeedbackMessage = "";
    private float scanFeedbackTimer = 0f;
    private float angleUpdateTimer = 0f;

    [Header("Progress HUD")]
    [SerializeField]
    private RectTransform progressFillRect;

    [SerializeField]
    private TextMeshProUGUI progressLabelText;

    public void Init(GameManagerScript gameManagerScript)
    {
        gameManager = gameManagerScript;

        if (gameManager != null)
        {
            gameManager.StateChanged -= ApplyState;
            gameManager.StateChanged += ApplyState;
            gameManager.ScanEvaluated -= OnScanEvaluated;
            gameManager.ScanEvaluated += OnScanEvaluated;
        }

        // シーン内のメインテキストを自動バインド
        if (statusText == null)
        {
            var allTexts = FindObjectsByType<TextMeshProUGUI>(FindObjectsInactive.Include);
            for (int i = 0; i < allTexts.Length; i++)
            {
                if (allTexts[i].gameObject.name.Contains("Text") || allTexts[i].gameObject.name.Contains("TMP"))
                {
                    statusText = allTexts[i];
                    break;
                }
            }
        }

        // 初期表示を反映
        // ProgressHUD 要素の自動バインド
        if (progressFillRect == null)
        {
            var barObj = GameObject.Find("BarFill");
            if (barObj != null) progressFillRect = barObj.GetComponent<RectTransform>();
        }
        if (progressLabelText == null)
        {
            var labelObj = GameObject.Find("ProgressLabel");
            if (labelObj != null) progressLabelText = labelObj.GetComponent<TextMeshProUGUI>();
        }

        if (gameManager != null)
        {
            ApplyState(gameManager.CurrentState);
        }
    }

    private void Update()
    {
        bool needRefresh = false;

        // 観測孔（Earthマーカー）のトラッキング状態を確認
        if (gameManager != null && gameManager.TrackingImages != null)
        {
            bool currentHoleTracked = gameManager.TrackingImages.IsObservationHoleTracked;
            if (currentHoleTracked != isHoleTracked)
            {
                isHoleTracked = currentHoleTracked;
                needRefresh = true;
            }
        }

        // スキャンフィードバックタイマーの減算
        if (scanFeedbackTimer > 0f)
        {
            scanFeedbackTimer -= Time.deltaTime;
            if (scanFeedbackTimer <= 0f)
            {
                scanFeedbackMessage = "";
                needRefresh = true;
            }
        }

        // 大謎進行中かつ観測孔トラッキング中は、角度表示のため定期的にリフレッシュ
        if (gameManager != null && isHoleTracked && gameManager.CurrentState.Phase == GamePhase.Interference && gameManager.CurrentState.FinalPuzzleUnlocked && gameManager.CurrentState.FinalPuzzleStep < 3)
        {
            angleUpdateTimer += Time.deltaTime;
            if (angleUpdateTimer >= 0.15f)
            {
                angleUpdateTimer = 0f;
                needRefresh = true;
            }
        }

        if (needRefresh && gameManager != null)
        {
            ApplyState(gameManager.CurrentState);
        }
    }

    private void OnScanEvaluated(GameManagerScript.ScanResult result)
    {
        string color = result.Success ? "#44FF44" : "#FFAA44";
        scanFeedbackMessage = $"<color={color}><b>[SCAN RESULT] {result.Message}</b></color>";
        scanFeedbackTimer = 4.0f;
        // ProgressHUD 要素の自動バインド
        if (progressFillRect == null)
        {
            var barObj = GameObject.Find("BarFill");
            if (barObj != null) progressFillRect = barObj.GetComponent<RectTransform>();
        }
        if (progressLabelText == null)
        {
            var labelObj = GameObject.Find("ProgressLabel");
            if (labelObj != null) progressLabelText = labelObj.GetComponent<TextMeshProUGUI>();
        }

        if (gameManager != null)
        {
            ApplyState(gameManager.CurrentState);
        }
    }

    /// <summary>
    /// ゲーム状態の変更を参加者向け本番UIに反映する（内部デバッグ情報は除外）
    /// </summary>
    public void ApplyState(ArGameState state)
    {
        if (statusText == null || state == null) return;

        var sb = new System.Text.StringBuilder(512);

        // 1. フェーズおよび状況テキスト
        switch (state.Phase)
        {
            case GamePhase.None:
            case GamePhase.Observation:
                sb.AppendLine("<size=120%><b>[PHASE: OBSERVATION] 観測フェーズ</b></size>");
                sb.AppendLine("Point camera at observation hole (Earth marker).");
                sb.AppendLine("<size=85%><color=#CCCCCC>床面の観測孔マーカー（Earth）にカメラを向けてください。</color></size>");
                break;

            case GamePhase.Analysis:
                sb.AppendLine("<size=120%><b>[PHASE: ANALYSIS] 分析フェーズ</b></size>");
                sb.AppendLine("Analyzing unknown matter inside observation hole...");
                sb.AppendLine("<size=85%><color=#CCCCCC>観測孔内部の未知物質データを解析中...</color></size>");
                break;

            case GamePhase.Interference:
                if (!state.InterferenceCleared)
                {
                    sb.AppendLine("<size=120%><color=#FF4444><b>[WARNING] INTERFERENCE DETECTED!</b></color></size>");
                    sb.AppendLine("<color=#FFAAAA>Strong noise jamming observation feed.</color>");
                    sb.AppendLine("<size=85%><color=#FFAAAA>【警告】未知信号干渉中！暗号を解きノイズを除去してください。</color></size>");
                }
                else if (!state.FinalPuzzleUnlocked)
                {
                    sb.AppendLine("<size=120%><color=#44FF44><b>[CLEARED] NOISE REMOVED</b></color></size>");
                    sb.AppendLine("Observation feed restored. Ready for spectrum analysis.");
                    sb.AppendLine("<size=85%><color=#CCCCCC>【干渉解除】ノイズ除去完了。大謎分析を開始できます。</color></size>");
                }
                else
                {
                    // 大謎 Step 進行中
                    int completed = state.FinalPuzzleStep;
                    int targetStep = completed < 3 ? completed + 1 : 3;

                    if (completed >= 3)
                    {
                        sb.AppendLine("<size=120%><color=#44FF44><b>[FINAL PUZZLE COMPLETED]</b></color></size>");
                        sb.AppendLine("All 3 spectrum sections decoded! Target coordinates unlocked.");
                        sb.AppendLine("<size=85%><color=#44FF44>大謎全3ステップ解読完了！星間目標座標を解放しました。</color></size>");
                    }
                    else
                    {
                        sb.AppendLine($"<size=120%><b>[FINAL PUZZLE] 挑戦中: Step {targetStep}/3</b> (完了: {completed}/3)</size>");
                        string reqFilter = GetRequiredFilterText(targetStep);
                        float reqYaw = targetStep switch { 1 => 90f, 2 => 135f, 3 => 210f, _ => 0f };
                        sb.AppendLine($"必要フィルター: <b>{reqFilter}</b>");
                        sb.AppendLine($"目標観測角度  : <b>Yaw {reqYaw:F0}° (±15°) / Elev 45° (±12°)</b>");

                        // リアルタイム角度表示
                        if (isHoleTracked && gameManager.TryGetAngleMeasurement(out var angle))
                        {
                            bool yawOk = Mathf.Abs(Mathf.DeltaAngle(angle.AzimuthDeg, reqYaw)) <= 15f;
                            bool elevOk = Mathf.Abs(angle.ElevationDeg - 45f) <= 12f;
                            bool filterOk = state.CurrentFilter == (targetStep switch { 1 => MarkerFilter.Blue, 2 => MarkerFilter.Red, 3 => MarkerFilter.Purple, _ => MarkerFilter.None });

                            string yawCol = yawOk ? "#44FF44" : "#FF6666";
                            string elevCol = elevOk ? "#44FF44" : "#FF6666";
                            string filterStatus = filterOk ? "<color=#44FF44>[Filter OK]</color>" : "<color=#FF6666>[Filter NG]</color>";
                            string angleStatus = (yawOk && elevOk) ? "<color=#44FF44>[Angle OK]</color>" : "<color=#FF6666>[Angle NG]</color>";

                            sb.AppendLine($"現在角度: Yaw <color={yawCol}>{angle.AzimuthDeg:F1}°</color>, Elev <color={elevCol}>{angle.ElevationDeg:F1}°</color> {angleStatus} {filterStatus}");
                            sb.AppendLine("<size=85%><color=#44FFFF>★ フィルターと角度を合わせ、[SCAN] ボタンを押して観測してください。</color></size>");
                        }
                        else
                        {
                            sb.AppendLine("<size=85%><color=#FFAA44>※ 床面の観測孔マーカー（Earth）を映すと角度が計測されます。</color></size>");
                        }
                    }
                }
                break;

            case GamePhase.FinalTransmission:
                var status = state.GetStopWaveStatus(DateTimeOffset.UtcNow, out double seekSec);
                sb.AppendLine("<size=120%><b>[FINAL TRANSMISSION] 停止波発信</b></size>");
                switch (status)
                {
                    case StopWaveStatus.Pending:
                        sb.AppendLine("Syncing all teams... Waiting for transmission start.");
                        sb.AppendLine("<size=85%><color=#CCCCCC>全チーム同期中... 停止波発信開始を待機しています。</color></size>");
                        break;
                    case StopWaveStatus.Playing:
                        sb.AppendLine($"<color=#44AAFF>Stop Wave Transmitting: {seekSec:F1}s elapsed</color>");
                        sb.AppendLine($"<size=85%><color=#44AAFF>停止波発信中: {seekSec:F1}秒経過</color></size>");
                        break;
                    case StopWaveStatus.Completed:
                        sb.AppendLine("<color=#44FF44>Stop Wave Transmission Completed!</color>");
                        sb.AppendLine("<size=85%><color=#44FF44>停止波発信シーケンス完了！</color></size>");
                        break;
                    default:
                        sb.AppendLine("Stop Wave Transmission Standby...");
                        break;
                }
                break;

            case GamePhase.Finished:
                sb.AppendLine("<size=130%><color=#44FF44><b>MISSION COMPLETE</b></color></size>");
                sb.AppendLine("Neutralization and observation successful!");
                sb.AppendLine("<size=85%><color=#44FF44>未知物質の無力化と観測任務に成功しました！</color></size>");
                break;
        }

        // 2. 解禁された星間座標（Step 3 または完了時）
        if (state.CoordinatesRevealed && state.RevealedCoordinates.HasValue)
        {
            var coords = state.RevealedCoordinates.Value;
            sb.AppendLine();
            sb.AppendLine($"<color=#44FFFF><b>TARGET COORDS: RA {coords.RightAscension:F2}h / DEC {coords.Declination:F2} deg</b></color>");
            sb.AppendLine($"<size=85%><color=#44FFFF>★ 目標星間座標: 赤経 {coords.RightAscension:F2}h / 赤緯 {coords.Declination:F2}°</color></size>");
        }

        // スキャン成否メッセージの表示
        if (!string.IsNullOrEmpty(scanFeedbackMessage))
        {
            sb.AppendLine();
            sb.AppendLine(scanFeedbackMessage);
        }

        sb.AppendLine();
        sb.AppendLine("----------------------------------------");

        // 3. 観測孔（ARマーカー）認識状態
        string holeStatus = isHoleTracked ? "<color=#44FF44>TRACKED (Earth)</color>" : "<color=#FFAA44>SEARCHING (Scan Earth marker)</color>";
        sb.AppendLine($"Hole Status  : {holeStatus}");

        // 4. フィルター装着状態
        string filterStr = state.CurrentFilter switch
        {
            MarkerFilter.Red => "<color=#FF4444>RED (赤)</color>",
            MarkerFilter.Blue => "<color=#4488FF>BLUE (青)</color>",
            MarkerFilter.Purple => "<color=#CC44FF>PURPLE (紫)</color>",
            _ => "<color=#AAAAAA>NONE (未装着)</color>"
        };
        sb.AppendLine($"Filter State : {filterStr}");

        statusText.text = sb.ToString();

        // 5. 採用演出の進捗ゲージ ＆ スリップ表示 (E23: 0 -> 35 -> 31 -> 65 -> 61 -> 100%)
        float displayProgress = 0f;
        if (state.CoordinatesRevealed || state.FinalPuzzleStep >= 3)
        {
            displayProgress = 100f;
        }
        else if (state.FinalPuzzleUnlocked)
        {
            if (state.FinalPuzzleStep == 0) displayProgress = 0f;
            else if (state.FinalPuzzleStep == 1) displayProgress = 31f; // Step 1 完了後のスリップ探索中
            else if (state.FinalPuzzleStep == 2) displayProgress = 61f; // Step 2 完了後のスリップ探索中
        }

        if (progressFillRect != null)
        {
            progressFillRect.anchorMax = new Vector2(displayProgress / 100f, 1f);
        }
        if (progressLabelText != null)
        {
            progressLabelText.text = $"ANALYSIS PROGRESS: {displayProgress:F0}%";
        }
    }

    private string GetRequiredFilterText(int step)
    {
        return step switch
        {
            1 => "<color=#4488FF>BLUE (青)</color>",
            2 => "<color=#FF4444>RED (赤)</color>",
            3 => "<color=#CC44FF>PURPLE (紫)</color>",
            _ => "NONE"
        };
    }

    public void OnMarkerStateChanged(string imageName, MarkerMode mode, MarkerEventType eventType)
    {
        // ProgressHUD 要素の自動バインド
        if (progressFillRect == null)
        {
            var barObj = GameObject.Find("BarFill");
            if (barObj != null) progressFillRect = barObj.GetComponent<RectTransform>();
        }
        if (progressLabelText == null)
        {
            var labelObj = GameObject.Find("ProgressLabel");
            if (labelObj != null) progressLabelText = labelObj.GetComponent<TextMeshProUGUI>();
        }

        if (gameManager != null)
        {
            ApplyState(gameManager.CurrentState);
        }
    }

    private void OnDestroy()
    {
        if (gameManager != null)
        {
            gameManager.StateChanged -= ApplyState;
            gameManager.ScanEvaluated -= OnScanEvaluated;
        }
    }
}
