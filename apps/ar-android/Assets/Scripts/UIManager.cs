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
    private ProductionHudLayout productionLayout;

    [Header("UI Elements")]
    [Tooltip("参加者向けメイン状態表示テキスト")]
    [SerializeField]
    private TextMeshProUGUI statusText;

    private bool isHoleTracked = false;
    private string scanFeedbackMessage = "";
    private float scanFeedbackTimer = 0f;
    private float angleUpdateTimer = 0f;
    private float nextLayoutRefresh;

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
            gameManager.StopWaveStarted -= OnStopWaveStarted;
            gameManager.StopWaveStarted += OnStopWaveStarted;
            gameManager.StopWaveCompleted -= OnStopWaveCompleted;
            gameManager.StopWaveCompleted += OnStopWaveCompleted;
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

        if (productionLayout == null) productionLayout = gameObject.GetComponent<ProductionHudLayout>();
        if (productionLayout == null) productionLayout = gameObject.AddComponent<ProductionHudLayout>();
        productionLayout.Initialize(gameManager, statusText, progressLabelText);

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

        UpdateProgressSlip(Time.deltaTime);
        if (Time.unscaledTime >= nextLayoutRefresh)
        {
            productionLayout?.Refresh();
            nextLayoutRefresh = Time.unscaledTime + .1f;
        }
    }

    private void UpdateProgressSlip(float deltaTime)
    {
        if (gameManager == null || !isHoleTracked || progressAnimCoroutine != null) return;
        var state = gameManager.CurrentState;
        if (state.Phase != GamePhase.Interference || !state.FinalPuzzleUnlocked ||
            state.FinalPuzzleStep < 1 || state.FinalPuzzleStep > 2 ||
            !gameManager.TryGetAngleMeasurement(out var measurement)) return;

        float targetYaw = state.FinalPuzzleStep == 1 ? 135f : 210f;
        if (RelativeAngleCalculator.IsAngleWithinTolerance(measurement, targetYaw, 15f, 45f, 12f)) return;

        float floor = state.FinalPuzzleStep == 1 ? 31f : 61f;
        currentDisplayProgress = Mathf.Max(floor, currentDisplayProgress - Mathf.Max(0f, deltaTime) * (4f / 6.5f));
        UpdateProgressUI(currentDisplayProgress, peakProgress, isSlipping: peakProgress - currentDisplayProgress > 0.05f);
    }

    private void OnStopWaveStarted(double seekSeconds)
    {
        if (gameManager != null) ApplyState(gameManager.CurrentState);
    }

    private void OnStopWaveCompleted()
    {
        if (gameManager != null) ApplyState(gameManager.CurrentState);
    }

    private void OnScanEvaluated(GameManagerScript.ScanResult result)
    {
        scanFeedbackMessage = result.Message;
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
        string message;
        if (!string.IsNullOrEmpty(scanFeedbackMessage)) message = scanFeedbackMessage;
        else if (state.StopWaveEffectStarted)
        {
            var status = state.GetStopWaveStatus(DateTimeOffset.UtcNow, out _);
            message = status == StopWaveStatus.Completed ? "停止波の送信シーケンスが終了しました" :
                status == StopWaveStatus.Playing ? "停止波を送信しています" : "停止波の送信開始時刻を待っています";
        }
        else if (state.Phase == GamePhase.Finished) message = "観測が完了しました";
        else if (state.CoordinatesRevealed) message = "発信源を同定しました";
        else if (state.FinalPuzzleUnlocked) message = state.FinalPuzzleStep >= 3 ? "解析結果を照合しています" : "色と観測位置を選んで解析してください";
        else if (state.Phase == GamePhase.Interference && !state.InterferenceCleared) message = "干渉信号を検出";
        else if (!isHoleTracked) message = "床マーカーをカメラに映してください";
        else message = "未知物質を観測しています";
        statusText.text = message;
        UpdateProgressState(state);
        productionLayout?.Refresh();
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
        // Match the 0.45s acquisition delay and 2.8s linear peel ticket on iOS.
        float delay = 0f;
        while (delay < 0.45f)
        {
            delay += Time.deltaTime;
            yield return null;
        }
        float riseDuration = UnknownSubstancePresenter.FinalScanDuration;
        float elapsed = 0f;
        while (elapsed < riseDuration)
        {
            elapsed += Time.deltaTime;
            float t = Mathf.Clamp01(elapsed / riseDuration);
            currentDisplayProgress = Mathf.Lerp(startVal, peakVal, t);
            peakProgress = Mathf.Max(peakProgress, currentDisplayProgress);

            UpdateProgressUI(currentDisplayProgress, peakProgress, isSlipping: false, $"ANALYSIS PROGRESS: {currentDisplayProgress:F1}% [SCANNING]");
            yield return null;
        }

        currentDisplayProgress = peakVal;
        peakProgress = peakVal;
        UpdateProgressUI(currentDisplayProgress, peakProgress, isSlipping: false, $"ANALYSIS PROGRESS: {currentDisplayProgress:F0}% [LOCKED]");

        if (slipVal >= peakVal)
        {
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

        if (progressLabelText != null) progressLabelText.text = $"{val:F1}%";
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
            gameManager.StopWaveStarted -= OnStopWaveStarted;
            gameManager.StopWaveCompleted -= OnStopWaveCompleted;
        }
    }
}
