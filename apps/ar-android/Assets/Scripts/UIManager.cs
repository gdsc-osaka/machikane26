using System;
using System.Collections;
using UnityEngine;
using UnityEngine.UI;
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

    [Header("Progress HUD (E23)")]
    [SerializeField]
    private RectTransform progressFillRect;

    [SerializeField]
    private Image progressFillImage;

    [SerializeField]
    private RectTransform progressGhostRect;

    [SerializeField]
    private Image progressGhostImage;

    [SerializeField]
    private TextMeshProUGUI progressLabelText;

    // スリップゲージ補間アニメーション制御
    private float currentDisplayProgress = 0f;
    private float peakProgress = 0f;
    private int lastHandledStep = -1;
    private Coroutine progressAnimCoroutine = null;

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

        // シーン内のメインテキスト（StatusTextPanel）を自動バインド
        if (statusText == null)
        {
            var statusObj = GameObject.Find("StatusTextPanel");
            if (statusObj != null)
            {
                statusText = statusObj.GetComponent<TextMeshProUGUI>();
            }
        }

        // ProgressHUD 要素の自動バインド
        EnsureProgressElementsBound();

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
        EnsureProgressElementsBound();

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
                sb.AppendLine("Point camera at observation hole (Floor marker).");
                sb.AppendLine("<size=85%><color=#CCCCCC>床面の観測孔マーカー（Floor）にカメラを向けてください。</color></size>");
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
                            sb.AppendLine("<size=85%><color=#FFAA44>※ 床面の観測孔マーカー（Floor）を映すと角度が計測されます。</color></size>");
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
            sb.AppendLine($"<color=#44FFFF><b>TARGET COORDS: RA {coords.RightAscension}° / DEC {coords.Declination}°</b></color>");
            sb.AppendLine($"<size=85%><color=#44FFFF>★ 目標星間座標: 赤経 {coords.RightAscension}° / 赤緯 {coords.Declination}°</color></size>");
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
        string holeStatus = isHoleTracked ? "<color=#44FF44>TRACKED (Floor)</color>" : "<color=#FFAA44>SEARCHING (Scan Floor marker)</color>";
        sb.AppendLine($"Hole Status  : {holeStatus}");

        // 4. フィルター装着状態
        string filterStr = state.CurrentFilter switch
        {
            MarkerFilter.Red => "<color=#FF4444>RED (赤)</color>",
            MarkerFilter.Blue => "<color=#4488FF>BLUE (青)</color>",
            MarkerFilter.Purple => "<color=#CC44FF>PURPLE (紫: 赤+青)</color>",
            MarkerFilter.Yellow => "<color=#FFDD44>YELLOW (黄)</color>",
            MarkerFilter.Green => "<color=#44FF88>GREEN (緑)</color>",
            MarkerFilter.Orange => "<color=#FF8833>ORANGE (橙: 赤+黄)</color>",
            MarkerFilter.Cyan => "<color=#22DDFF>CYAN (青緑: 青+緑)</color>",
            MarkerFilter.YellowGreen => "<color=#AAFF33>YELLOW-GREEN (黄緑: 黄+緑)</color>",
            MarkerFilter.Olive => "<color=#BBAA33>OLIVE (オリーブ: 赤+緑)</color>",
            MarkerFilter.BlueYellow => "<color=#44DDAA>BLUE-YELLOW (青+黄)</color>",
            _ => "<color=#AAAAAA>NONE (未装着)</color>"
        };
        sb.AppendLine($"Filter State : {filterStr}");

        statusText.text = sb.ToString();

        // 5. 採用演出の進捗ゲージ ＆ スリップ表示 (E23: 0 -> 35 -> 31 -> 65 -> 61 -> 100%)
        UpdateProgressState(state);
    }

    private void EnsureProgressElementsBound()
    {
        if (progressFillRect == null)
        {
            var barObj = GameObject.Find("BarFill");
            if (barObj != null)
            {
                progressFillRect = barObj.GetComponent<RectTransform>();
                progressFillImage = barObj.GetComponent<Image>();
            }
        }
        else if (progressFillImage == null)
        {
            progressFillImage = progressFillRect.GetComponent<Image>();
        }

        if (progressGhostRect == null)
        {
            var ghostObj = GameObject.Find("BarGhost");
            if (ghostObj != null)
            {
                progressGhostRect = ghostObj.GetComponent<RectTransform>();
                progressGhostImage = ghostObj.GetComponent<Image>();
            }
            else if (progressFillRect != null && progressFillRect.parent != null)
            {
                var existingGhost = progressFillRect.parent.Find("BarGhost");
                if (existingGhost != null)
                {
                    progressGhostRect = existingGhost.GetComponent<RectTransform>();
                    progressGhostImage = existingGhost.GetComponent<Image>();
                }
                else
                {
                    // BarGhost（スリップ時の残像・損失領域表示）を自動生成
                    var newGhostObj = new GameObject("BarGhost");
                    newGhostObj.transform.SetParent(progressFillRect.parent, false);
                    newGhostObj.transform.SetSiblingIndex(progressFillRect.GetSiblingIndex());
                    progressGhostRect = newGhostObj.AddComponent<RectTransform>();
                    progressGhostRect.anchorMin = new Vector2(0, 0);
                    progressGhostRect.anchorMax = new Vector2(0, 1);
                    progressGhostRect.offsetMin = new Vector2(2, 2);
                    progressGhostRect.offsetMax = new Vector2(-2, -2);
                    progressGhostImage = newGhostObj.AddComponent<Image>();
                    progressGhostImage.color = new Color(0.97f, 0.43f, 0.47f, 0.35f); // #f76d7955
                    progressGhostImage.raycastTarget = false;
                    newGhostObj.SetActive(false);
                }
            }
        }

        if (progressLabelText == null)
        {
            var labelObj = GameObject.Find("ProgressLabel");
            if (labelObj != null) progressLabelText = labelObj.GetComponent<TextMeshProUGUI>();
        }
    }

    private void UpdateProgressState(ArGameState state)
    {
        EnsureProgressElementsBound();

        if (state.CoordinatesRevealed || state.FinalPuzzleStep >= 3)
        {
            if (lastHandledStep < 3)
            {
                // Step 3 への到達アニメーション
                lastHandledStep = 3;
                if (progressAnimCoroutine != null) StopCoroutine(progressAnimCoroutine);
                float startVal = currentDisplayProgress > 0 ? currentDisplayProgress : 61f;
                progressAnimCoroutine = StartCoroutine(CoAnimateProgress(3, startVal, 100f, 100f));
            }
            else if (progressAnimCoroutine == null)
            {
                currentDisplayProgress = 100f;
                peakProgress = 100f;
                UpdateProgressUI(100f, 100f, isSlipping: false, "ANALYSIS PROGRESS: 100% [COMPLETE]");
            }
            return;
        }

        if (!state.FinalPuzzleUnlocked)
        {
            if (progressAnimCoroutine != null)
            {
                StopCoroutine(progressAnimCoroutine);
                progressAnimCoroutine = null;
            }
            lastHandledStep = 0;
            currentDisplayProgress = 0f;
            peakProgress = 0f;
            UpdateProgressUI(0f, 0f, isSlipping: false, "ANALYSIS PROGRESS: 0%");
            return;
        }

        int currentStep = state.FinalPuzzleStep;

        if (lastHandledStep == -1)
        {
            // 初回バインド時: アニメーションせずに現在の進捗状態をセット
            lastHandledStep = currentStep;
            float initVal = currentStep switch
            {
                1 => 31f,
                2 => 61f,
                _ => 0f
            };
            currentDisplayProgress = initVal;
            peakProgress = currentStep switch
            {
                1 => 35f,
                2 => 65f,
                _ => 0f
            };
            UpdateProgressUI(currentDisplayProgress, peakProgress, isSlipping: (peakProgress > currentDisplayProgress));
            return;
        }

        if (currentStep > lastHandledStep)
        {
            // 正解スキャンによる Step 前進！滑らかな上昇およびスリップ補間を再生 (E22/E23)
            int step = currentStep;
            lastHandledStep = currentStep;

            float startVal = currentDisplayProgress;
            float peakVal = step switch
            {
                1 => 35f,
                2 => 65f,
                _ => 100f
            };
            float slipVal = step switch
            {
                1 => 31f,
                2 => 61f,
                _ => 100f
            };

            if (progressAnimCoroutine != null) StopCoroutine(progressAnimCoroutine);
            progressAnimCoroutine = StartCoroutine(CoAnimateProgress(step, startVal, peakVal, slipVal));
        }
        else if (currentStep < lastHandledStep)
        {
            // 巻き戻し・リセット
            if (progressAnimCoroutine != null)
            {
                StopCoroutine(progressAnimCoroutine);
                progressAnimCoroutine = null;
            }
            lastHandledStep = currentStep;
            float resetVal = currentStep switch
            {
                1 => 31f,
                2 => 61f,
                _ => 0f
            };
            currentDisplayProgress = resetVal;
            peakProgress = resetVal;
            UpdateProgressUI(currentDisplayProgress, peakProgress, isSlipping: false);
        }
    }

    private IEnumerator CoAnimateProgress(int step, float startVal, float peakVal, float slipVal)
    {
        // 1. 上昇フェーズ (約2.0秒)
        float riseDuration = step == 3 ? UnknownSubstancePresenter.FinalScanDuration : 2.0f;
        float elapsed = 0f;
        while (elapsed < riseDuration)
        {
            elapsed += Time.deltaTime;
            float t = Mathf.Clamp01(elapsed / riseDuration);
            float smoothT = Mathf.SmoothStep(0f, 1f, t);
            currentDisplayProgress = Mathf.Lerp(startVal, peakVal, smoothT);
            peakProgress = currentDisplayProgress;

            UpdateProgressUI(currentDisplayProgress, peakProgress, isSlipping: false, $"ANALYSIS PROGRESS: {currentDisplayProgress:F1}% [SCANNING]");
            yield return null;
        }

        currentDisplayProgress = peakVal;
        peakProgress = peakVal;
        UpdateProgressUI(currentDisplayProgress, peakProgress, isSlipping: false, $"ANALYSIS PROGRESS: {currentDisplayProgress:F0}% [LOCKED]");

        // 2. ピーク安定時間 (0.6秒)
        yield return new WaitForSeconds(0.6f);

        // 3. スリップフェーズ (Step 1, 2: 35%->31%, 65%->61% へ約4秒かけて一時低下)
        if (slipVal < peakVal)
        {
            float slipDuration = 4.0f;
            elapsed = 0f;
            while (elapsed < slipDuration)
            {
                elapsed += Time.deltaTime;
                float t = Mathf.Clamp01(elapsed / slipDuration);
                float smoothT = Mathf.SmoothStep(0f, 1f, t);
                currentDisplayProgress = Mathf.Lerp(peakVal, slipVal, smoothT);

                float loss = peakProgress - currentDisplayProgress;
                UpdateProgressUI(currentDisplayProgress, peakProgress, isSlipping: true, $"ANALYSIS PROGRESS: {currentDisplayProgress:F1}% [SLIP -{loss:F1}%]");
                yield return null;
            }

            currentDisplayProgress = slipVal;
            float finalLoss = peakProgress - currentDisplayProgress;
            UpdateProgressUI(currentDisplayProgress, peakProgress, isSlipping: true, $"ANALYSIS PROGRESS: {currentDisplayProgress:F0}% [ALIGN NEXT VECTOR]");
        }
        else
        {
            // Step 3 完了
            UpdateProgressUI(100f, 100f, isSlipping: false, "ANALYSIS PROGRESS: 100% [ALL LAYERS ACQUIRED]");
        }

        progressAnimCoroutine = null;
    }

    private void UpdateProgressUI(float val, float peak, bool isSlipping, string customLabel = null)
    {
        if (progressFillRect != null)
        {
            progressFillRect.anchorMax = new Vector2(Mathf.Clamp01(val / 100f), 1f);
        }

        if (progressFillImage != null)
        {
            if (val >= 99.9f)
            {
                progressFillImage.color = new Color(0.77f, 1.0f, 0.95f, 0.95f); // #C4FFF1 (Mint)
            }
            else if (isSlipping)
            {
                progressFillImage.color = new Color(1.0f, 0.65f, 0.55f, 0.90f); // #FFA68D (Coral Slip)
            }
            else
            {
                progressFillImage.color = new Color(0.0f, 0.94f, 1.0f, 0.85f); // #00F0FF (Cyan)
            }
        }

        if (progressGhostRect != null)
        {
            float loss = Mathf.Max(0f, peak - val);
            if (loss > 0.1f)
            {
                progressGhostRect.gameObject.SetActive(true);
                progressGhostRect.anchorMin = new Vector2(Mathf.Clamp01(val / 100f), 0f);
                progressGhostRect.anchorMax = new Vector2(Mathf.Clamp01(peak / 100f), 1f);
            }
            else
            {
                progressGhostRect.gameObject.SetActive(false);
            }
        }

        if (progressLabelText != null)
        {
            if (!string.IsNullOrEmpty(customLabel))
            {
                progressLabelText.text = customLabel;
            }
            else
            {
                if (val >= 99.9f)
                {
                    progressLabelText.text = "ANALYSIS PROGRESS: 100% [COMPLETE]";
                }
                else if (isSlipping && (peak - val) > 0.1f)
                {
                    progressLabelText.text = $"ANALYSIS PROGRESS: {val:F1}% [SLIP -{(peak - val):F1}%]";
                }
                else
                {
                    progressLabelText.text = $"ANALYSIS PROGRESS: {val:F0}%";
                }
            }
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
        EnsureProgressElementsBound();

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
