using System;
using UnityEngine;
using UnityEngine.UI;
using GameState;
using TMPro;

public class ButtonGamePhaseManager : MonoBehaviour
{
    private GameManagerScript gameManager;

    [Header("Staff Emergency Controls")]
    [Tooltip("スタッフ緊急操作メニューのルートGameObject（通常時は非表示）")]
    [SerializeField]
    private GameObject staffMenuRoot;

    [Tooltip("スタッフメニューを呼び出す不可視タップエリアボタン（画面上部）")]
    [SerializeField]
    private Button secretTapAreaButton;

    [Tooltip("スタッフメニューを閉じるボタン")]
    [SerializeField]
    private Button closeStaffMenuButton;

    [Tooltip("スタッフメニュー内の現在状態・通信状態表示テキスト")]
    [SerializeField]
    private TextMeshProUGUI staffStatusText;

    [Tooltip("画面隅の控えめな通信切断インジケーター（点）")]
    [SerializeField]
    private Image connectionIndicatorDot;

    [Tooltip("画面隅の控えめな通信切断インジケーター（テキスト: OFFLINE 等）")]
    [SerializeField]
    private TextMeshProUGUI connectionIndicatorText;

    [Tooltip("スタッフモード起動カウントダウン通知テキスト")]
    [SerializeField]
    private TextMeshProUGUI secretNoticeText;

    [Header("Debug Control Buttons (Optional)")]
    [SerializeField]
    private Button nextStepButton;

    [SerializeField]
    private Button toggleFilterButton;

    [SerializeField]
    private Button scanButton;

    [SerializeField]
    private Button clearInterferenceButton;

    [SerializeField]
    private Button toggleLogButton;

    [SerializeField]
    private Button resetButton;

    [SerializeField]
    private Button syncButton;

    [SerializeField]
    private Button connectionSettingsButton;

    [SerializeField]
    private Network.ConnectionSettingsModal connectionSettingsModal;

    // タップ判定パラメータ
    public const int RequiredTapCount = 7;
    public const float TapTimeoutSeconds = 3.0f;

    private bool isStaffModeActive = false;
    private int secretTapCount = 0;
    private float lastTapTime = 0f;
    private float noticeTimer = 0f;
    private float indicatorUpdateTimer = 0f;

    public bool IsStaffModeActive => isStaffModeActive;

    public void Init(GameManagerScript gameManagerScript)
    {
        gameManager = gameManagerScript;

        if (gameManager != null)
        {
            gameManager.StateChanged -= OnGameStateChanged;
            gameManager.StateChanged += OnGameStateChanged;
            gameManager.SessionReset -= OnSessionReset;
            gameManager.SessionReset += OnSessionReset;
        }

        // シーン内の未アサインボタンの自動バインド（フォールバック）
        if (nextStepButton == null)
        {
            var btn = GetComponentInChildren<Button>();
            if (btn == null) btn = FindAnyObjectByType<Button>();
            if (btn != null)
            {
                nextStepButton = btn;
            }
        }

        if (secretTapAreaButton == null)
        {
            var allButtons = FindObjectsByType<Button>(FindObjectsInactive.Include);
            foreach (var b in allButtons)
            {
                if (b.name == "StaffSecretTapArea")
                {
                    secretTapAreaButton = b;
                    break;
                }
            }
        }

        if (nextStepButton != null)
        {
            nextStepButton.onClick.RemoveListener(OnNextStepClicked);
            nextStepButton.onClick.AddListener(OnNextStepClicked);
        }

        if (secretTapAreaButton != null)
        {
            var cr = secretTapAreaButton.GetComponent<CanvasRenderer>();
            if (cr != null) cr.cullTransparentMesh = false;
            secretTapAreaButton.transform.SetAsLastSibling();

            secretTapAreaButton.onClick.RemoveListener(OnSecretTapAreaClicked);
            secretTapAreaButton.onClick.AddListener(OnSecretTapAreaClicked);
        }

        if (closeStaffMenuButton != null)
        {
            closeStaffMenuButton.onClick.RemoveListener(OnCloseStaffMenuClicked);
            closeStaffMenuButton.onClick.AddListener(OnCloseStaffMenuClicked);
        }

        if (toggleFilterButton != null)
        {
            toggleFilterButton.onClick.RemoveListener(OnToggleFilterClicked);
            toggleFilterButton.onClick.AddListener(OnToggleFilterClicked);
        }

        if (scanButton != null)
        {
            scanButton.onClick.RemoveListener(OnScanClicked);
            scanButton.onClick.AddListener(OnScanClicked);
        }

        if (clearInterferenceButton != null)
        {
            clearInterferenceButton.onClick.RemoveListener(OnClearInterferenceClicked);
            clearInterferenceButton.onClick.AddListener(OnClearInterferenceClicked);
        }

        if (toggleLogButton != null)
        {
            toggleLogButton.onClick.RemoveListener(OnToggleLogClicked);
            toggleLogButton.onClick.AddListener(OnToggleLogClicked);
        }

        if (resetButton != null)
        {
            resetButton.onClick.RemoveListener(OnResetClicked);
            resetButton.onClick.AddListener(OnResetClicked);
        }

        if (syncButton != null)
        {
            syncButton.onClick.RemoveListener(OnSyncClicked);
            syncButton.onClick.AddListener(OnSyncClicked);
        }

        if (connectionSettingsModal == null)
        {
            connectionSettingsModal = FindAnyObjectByType<Network.ConnectionSettingsModal>(FindObjectsInactive.Include);
        }

        if (connectionSettingsButton != null)
        {
            connectionSettingsButton.onClick.RemoveListener(OnConnectionSettingsClicked);
            connectionSettingsButton.onClick.AddListener(OnConnectionSettingsClicked);
        }

        // 本番安全設計: 初期状態ではスタッフモード（強制進行メニュー）を必ずオフにする
        SetStaffMode(false);

        if (secretNoticeText != null)
        {
            secretNoticeText.gameObject.SetActive(false);
        }

        UpdateButtonLabel();
        UpdateFilterButtonLabel();
        UpdateConnectionIndicator();
    }

    private void Update()
    {
        // スタッフモードがアクティブな場合、演出オーバーレイ等の後発表示に隠されないよう常に最前面（最背面Sibling）を維持
        if (isStaffModeActive && staffMenuRoot != null && staffMenuRoot.transform.parent != null)
        {
            if (staffMenuRoot.transform.GetSiblingIndex() < staffMenuRoot.transform.parent.childCount - 1)
            {
                staffMenuRoot.transform.SetAsLastSibling();
            }
        }
        // 1. 通信インジケーターの定期更新 (5Hz)
        indicatorUpdateTimer += Time.deltaTime;
        if (indicatorUpdateTimer >= 0.2f)
        {
            indicatorUpdateTimer = 0f;
            UpdateConnectionIndicator();
        }

        // 2. スタッフ通知トーストのタイマー制御
        if (noticeTimer > 0f)
        {
            noticeTimer -= Time.deltaTime;
            if (noticeTimer <= 0f && secretNoticeText != null)
            {
                secretNoticeText.gameObject.SetActive(false);
            }
        }

#if UNITY_EDITOR
        // エディタ開発用ショートカット: F1 キーまたはバッククォート/チルダキーでスタッフモード切り替え
        bool f1Pressed = false;
#if ENABLE_INPUT_SYSTEM
        if (UnityEngine.InputSystem.Keyboard.current != null)
        {
            f1Pressed = UnityEngine.InputSystem.Keyboard.current.f1Key.wasPressedThisFrame ||
                        UnityEngine.InputSystem.Keyboard.current.backquoteKey.wasPressedThisFrame;
        }
#endif
#if ENABLE_LEGACY_INPUT_MANAGER
        if (!f1Pressed)
        {
            f1Pressed = Input.GetKeyDown(KeyCode.F1) || Input.GetKeyDown(KeyCode.BackQuote);
        }
#endif
        if (f1Pressed)
        {
            ToggleStaffMode();
        }
#endif

        // 3. 大謎進行中に画面タップされた場合、UI要素以外のタップならSCAN判定を実行
        bool pointerDown = false;
#if ENABLE_INPUT_SYSTEM
        if (UnityEngine.InputSystem.Pointer.current != null)
        {
            pointerDown = UnityEngine.InputSystem.Pointer.current.press.wasPressedThisFrame;
        }
#elif ENABLE_LEGACY_INPUT_MANAGER
        pointerDown = Input.GetMouseButtonDown(0);
#endif

        if (gameManager != null && pointerDown)
        {
            var state = gameManager.CurrentState;
            if (state.Phase == GamePhase.Interference && state.FinalPuzzleUnlocked && state.FinalPuzzleStep < 3)
            {
                // UI上のタップでなければSCAN判定を試行
                if (UnityEngine.EventSystems.EventSystem.current == null || !UnityEngine.EventSystems.EventSystem.current.IsPointerOverGameObject())
                {
                    OnScanClicked();
                }
            }
        }
    }

    #region Staff Emergency Mode Logic

    /// <summary>
    /// スタッフ緊急モードのトグル切り替え（インスペクターメニューおよびエディタショートカット共用）
    /// </summary>
    [ContextMenu("Toggle Staff Emergency Mode")]
    public void ToggleStaffMode()
    {
        SetStaffMode(!isStaffModeActive);
    }

    /// <summary>
    /// 画面特定エリアを短時間（3秒以内）に7回連続タップしたかを判定
    /// Androidの開発者向けオプション有効化と同じUX
    /// </summary>
    public void OnSecretTapAreaClicked()
    {
        float now = Time.unscaledTime;
        if (now - lastTapTime > TapTimeoutSeconds)
        {
            secretTapCount = 0;
        }
        lastTapTime = now;
        secretTapCount++;

        Debug.Log($"[StaffMode] 隠しタップ検出: {secretTapCount} / {RequiredTapCount}");

        if (secretTapCount >= RequiredTapCount)
        {
            secretTapCount = 0;
            SetStaffMode(true);
            ShowNotice("【スタッフ緊急操作モード起動】", 3.0f);
        }
        else
        {
            int remaining = RequiredTapCount - secretTapCount;
            ShowNotice($"スタッフモード起動まで あと {remaining} 回タップ", 1.5f);
        }
    }

    public void OnCloseStaffMenuClicked()
    {
        SetStaffMode(false);
    }

    /// <summary>
    /// スタッフ緊急モードの有効/無効を設定する
    /// </summary>
    public void SetStaffMode(bool active)
    {
        isStaffModeActive = active;
        secretTapCount = 0;

        if (staffMenuRoot != null)
        {
            staffMenuRoot.SetActive(active);
            if (active)
            {
                staffMenuRoot.transform.SetAsLastSibling();
            }
        }
        else if (nextStepButton != null)
        {
            // staffMenuRoot が存在しない場合のフォールバック
            nextStepButton.gameObject.SetActive(active);
        }

        if (active)
        {
            UpdateStaffMenuUI();
            UpdateButtonLabel();
            UpdateFilterButtonLabel();
        }
    }

    /// <summary>
    /// セッションリセット時に呼ばれ、スタッフ緊急操作モードを安全に非表示・オフに戻す
    /// </summary>
    public void OnSessionReset()
    {
        SetStaffMode(false);
        if (secretNoticeText != null)
        {
            secretNoticeText.gameObject.SetActive(false);
        }
        UpdateButtonLabel();
        UpdateFilterButtonLabel();
        UpdateConnectionIndicator();
    }

    private void ShowNotice(string message, float duration)
    {
        if (secretNoticeText != null)
        {
            secretNoticeText.transform.SetAsLastSibling();
            secretNoticeText.text = message;
            secretNoticeText.gameObject.SetActive(true);
            noticeTimer = duration;
        }
    }

    private void UpdateStaffMenuUI()
    {
        if (staffStatusText == null || gameManager == null) return;

        var state = gameManager.CurrentState;
        var gpm = gameManager.PhaseManager;
        string wsState = gpm != null ? (gpm.IsPresentationPreview ? "PRESENTATION PREVIEW / OFFLINE" : gpm.ConnectionState.ToString()) : "N/A";
        string wsColor = (wsState == "Connected" || wsState == "Authenticated") ? "#00FF88" : "#FF4444";

        string phaseDisplay = state.Phase switch
        {
            GamePhase.None => "None (未開始)",
            GamePhase.Observation => "Observation (観測中)",
            GamePhase.Interference => !state.InterferenceCleared
                ? "Interference (中謎ノイズ発生中)"
                : (!state.FinalPuzzleUnlocked
                    ? "Interference (中謎解除・大謎待機)"
                    : $"FinalPuzzle (大謎 Step {state.FinalPuzzleStep}/3)"),
            GamePhase.FinalTransmission => !state.StopWaveEffectStarted
                ? "FinalTransmission (停止波待機)"
                : "StopWave (停止波照射中)",
            GamePhase.Finished => "Finished (ゲームクリア)",
            _ => state.Phase.ToString()
        };

        staffStatusText.text =
            $"<b>[STAFF EMERGENCY OVERRIDE]</b>\n" +
            $"PHASE: <color=#00F0FF>{phaseDisplay}</color>\n" +
            $"NETWORK: <color={wsColor}>{wsState}</color>\n" +
            $"SESSION: {state.SessionId} (TEAM {state.TeamId})\n" +
            $"CLIENT: <color=#AAAAAA>{gpm?.ClientId ?? "N/A"}</color>";
    }

    private void UpdateConnectionIndicator()
    {
        var gpm = gameManager != null ? gameManager.PhaseManager : null;
        var connState = gpm != null ? gpm.ConnectionState : Network.WebSocketConnectionState.Disconnected;
        bool isOnline = (connState == Network.WebSocketConnectionState.Connected || connState == Network.WebSocketConnectionState.Authenticated);

        if (connectionIndicatorDot != null)
        {
            // 接続中は目立たない極薄緑、切断時は赤色で点灯
            connectionIndicatorDot.color = isOnline
                ? new Color(0.0f, 0.9f, 0.5f, 0.15f)
                : new Color(0.95f, 0.2f, 0.2f, 0.85f);
        }

        if (connectionIndicatorText != null)
        {
            connectionIndicatorText.gameObject.SetActive(!isOnline);
            if (!isOnline)
            {
                connectionIndicatorText.text = connState == Network.WebSocketConnectionState.Connecting ? "CONNECTING..." : "OFFLINE";
            }
        }

        if (isStaffModeActive)
        {
            UpdateStaffMenuUI();
        }
    }

    private void OnGameStateChanged(ArGameState state)
    {
        UpdateButtonLabel();
        if (isStaffModeActive)
        {
            UpdateStaffMenuUI();
        }
    }

    #endregion

    /// <summary>
    /// 大謎のSCAN（フィルター＆角度判定）を実行する
    /// </summary>
    public void OnScanClicked()
    {
        if (gameManager == null) return;
        gameManager.TryScanFinalPuzzle();
        UpdateButtonLabel();
    }

    public void OnSyncClicked()
    {
        var gpm = gameManager?.PhaseManager;
        if (gpm != null)
        {
            if (gpm.ConnectionState == Network.WebSocketConnectionState.Disconnected || gpm.ConnectionState == Network.WebSocketConnectionState.Error)
            {
                gpm.Connect();
                ShowNotice("サーバー再接続を試行中...", 2.0f);
            }
            else
            {
                gpm.RequestStateSync();
                ShowNotice("状態同期を要求しました", 2.0f);
            }
        }
    }

    public void OnConnectionSettingsClicked()
    {
        Debug.Log("[StaffMode] 端末設定ボタンがクリックされました");

        if (connectionSettingsModal == null)
        {
            connectionSettingsModal = FindAnyObjectByType<Network.ConnectionSettingsModal>(FindObjectsInactive.Include);
        }

        if (connectionSettingsModal != null)
        {
            connectionSettingsModal.Show();
        }
        else
        {
            ShowNotice("接続設定モーダルが見つかりません", 2.0f);
        }
    }

    /// <summary>
    /// メイン進行ボタン: 押すたびに状態を前進させる
    /// None -> Observation -> Interference (Noise) -> InterferenceCleared (Noise Removed)
    /// -> FinalPuzzle (Step 1 -> 2 -> 3: Coordinates Revealed)
    /// -> FinalTransmission (Prepare/Wait) -> StopWaveEffect (Started/Synced) -> Finished -> Reset
    /// </summary>
    public void OnNextStepClicked()
    {
        if (gameManager == null) return;
        gameManager.PhaseManager?.BeginPresentationPreview();

        var state = gameManager.CurrentState;

        switch (state.Phase)
        {
            case GamePhase.None:
                gameManager.SetPhase(GamePhase.Observation);
                break;

            case GamePhase.Observation:
                gameManager.StartInterference();
                break;

            case GamePhase.Interference:
                if (!state.InterferenceCleared)
                {
                    // 中謎正解・ノイズ除去演出開始 (Server: INTERFERENCE_CLEARED)
                    gameManager.ClearInterference();
                }
                else if (!state.FinalPuzzleUnlocked)
                {
                    // ノイズ除去完了通知 (AR -> Server) および大謎解放 (Server: INTERFERENCE_REMOVAL_PRESENTED_RESULT)
                    gameManager.NotifyInterferenceRemovalPresented();
                    gameManager.SetFinalPuzzleUnlocked(true);
                    gameManager.SetFinalPuzzleStep(0);
                }
                else if (state.FinalPuzzleStep < 3)
                {
                    // 大謎進行中: 通常はフィルターと角度を合わせてSCANすることで進行するが、
                    // デバッグ・スタッフ用として強制遷移 (FINAL_PUZZLE_STEP_SET 相当)
                    string debugOverrideId = "staff-manual-step-" + (state.FinalPuzzleStep + 1);
                    gameManager.SetFinalPuzzleStep(state.FinalPuzzleStep + 1, debugOverrideId);
                }
                else
                {
                    // 大謎完了・全チーム準備完了後に Staff が最終送信へ切り替え (FINAL_TRANSMISSION_STARTED)
                    gameManager.PrepareFinalTransmission();
                }
                break;

            case GamePhase.FinalTransmission:
                if (!state.StopWaveEffectStarted)
                {
                    // Staff が全体演出を開始 (Server: STOP_WAVE_EFFECT_STARTED)
                    // 1秒後を開始時刻とし、15秒間の停止波照射タイムラインで同期
                    var now = System.DateTimeOffset.UtcNow;
                    gameManager.ScheduleStopWave(
                        now.AddSeconds(1.0).ToString("o"),
                        now.AddSeconds(16.0).ToString("o")
                    );
                }
                else
                {
                    // 演出終了後、クリア画面へ遷移 (Server: GAME_CLEARED)
                    gameManager.SetPhase(GamePhase.Finished);
                }
                break;

            case GamePhase.Finished:
                string newSessionFinished = $"session-{System.Guid.NewGuid():N}".Substring(0, 16);
                string currentTeamFinished = gameManager != null && gameManager.CurrentState != null ? gameManager.CurrentState.TeamId : "A";
                gameManager.ResetForNewSession(newSessionFinished, string.IsNullOrEmpty(currentTeamFinished) ? "A" : currentTeamFinished);
                break;
        }

        UpdateButtonLabel();
        UpdateFilterButtonLabel();
        if (isStaffModeActive)
        {
            UpdateStaffMenuUI();
        }
    }

    /// <summary>
    /// フィルターのトグル切り替え（物理カード・長押し形成なしでのテスト用）
    /// 全フィルター（単色・混色）を順次巡回
    /// </summary>
    public void OnToggleFilterClicked()
    {
        if (gameManager == null) return;
        var current = gameManager.CurrentState.CurrentFilter;
        var next = current switch
        {
            MarkerFilter.None => MarkerFilter.Red,
            MarkerFilter.Red => MarkerFilter.Blue,
            MarkerFilter.Blue => MarkerFilter.Purple,
            MarkerFilter.Purple => MarkerFilter.Yellow,
            MarkerFilter.Yellow => MarkerFilter.Green,
            MarkerFilter.Green => MarkerFilter.Orange,
            MarkerFilter.Orange => MarkerFilter.Cyan,
            MarkerFilter.Cyan => MarkerFilter.YellowGreen,
            MarkerFilter.YellowGreen => MarkerFilter.Olive,
            MarkerFilter.Olive => MarkerFilter.BlueYellow,
            MarkerFilter.BlueYellow => MarkerFilter.None,
            _ => MarkerFilter.None
        };
        gameManager.SetFilter(next);
        UpdateFilterButtonLabel();
    }

    public void OnClearInterferenceClicked()
    {
        gameManager?.ClearInterference();
        UpdateButtonLabel();
    }

    public void OnToggleLogClicked()
    {
        // ログ機能
    }

    public void OnResetClicked()
    {
        gameManager?.PhaseManager?.BeginPresentationPreview();
        string newSession = $"session-{System.Guid.NewGuid():N}".Substring(0, 16);
        string currentTeam = gameManager != null && gameManager.CurrentState != null ? gameManager.CurrentState.TeamId : "A";
        gameManager?.ResetForNewSession(newSession, string.IsNullOrEmpty(currentTeam) ? "A" : currentTeam);
        UpdateButtonLabel();
        UpdateFilterButtonLabel();
    }

    public void UpdateButtonLabel()
    {
        if (nextStepButton == null || gameManager == null) return;
        var text = nextStepButton.GetComponentInChildren<TextMeshProUGUI>();
        if (text == null) return;

        var state = gameManager.CurrentState;
        string label = state.Phase switch
        {
            GamePhase.None => "[次へ] 観測開始",
            GamePhase.Observation => "[次へ] 干渉開始 (ノイズ)",
            GamePhase.Interference => !state.InterferenceCleared
                ? "[次へ] 中謎クリア (除去)"
                : (!state.FinalPuzzleUnlocked
                    ? "[次へ] 大謎解放"
                    : (state.FinalPuzzleStep < 3 ? $"[次へ] 大謎強制進行 (Step {state.FinalPuzzleStep}→{state.FinalPuzzleStep + 1})" : "[次へ] 最終送信待機へ")),
            GamePhase.FinalTransmission => !state.StopWaveEffectStarted
                ? "[次へ] 停止波一斉発射"
                : "[次へ] ゲームクリア",
            GamePhase.Finished => "[次へ] リセット",
            _ => $"[Next] {state.Phase}"
        };

        text.text = label;
    }

    public void UpdateFilterButtonLabel()
    {
        if (toggleFilterButton == null || gameManager == null) return;
        var text = toggleFilterButton.GetComponentInChildren<TextMeshProUGUI>();
        if (text == null) return;

        var filter = gameManager.CurrentState.CurrentFilter;
        string filterName = filter switch
        {
            MarkerFilter.Red => "<color=#FF4466>RED (赤)</color>",
            MarkerFilter.Blue => "<color=#00F0FF>BLUE (青)</color>",
            MarkerFilter.Purple => "<color=#CC44FF>PURPLE (紫: 赤+青)</color>",
            MarkerFilter.Yellow => "<color=#FFDD44>YELLOW (黄)</color>",
            MarkerFilter.Green => "<color=#44FF88>GREEN (緑)</color>",
            MarkerFilter.Orange => "<color=#FF8833>ORANGE (橙: 赤+黄)</color>",
            MarkerFilter.Cyan => "<color=#22DDFF>CYAN (青緑: 青+緑)</color>",
            MarkerFilter.YellowGreen => "<color=#AAFF33>YELLOW-GREEN (黄緑: 黄+緑)</color>",
            MarkerFilter.Olive => "<color=#BBAA33>OLIVE (オリーブ: 赤+緑)</color>",
            MarkerFilter.BlueYellow => "<color=#44DDAA>BLUE-YELLOW (青+黄)</color>",
            _ => "<color=#CCCCCC>NONE (なし)</color>"
        };
        text.text = $"[FILTER] {filterName}";

        var img = toggleFilterButton.GetComponent<UnityEngine.UI.Image>();
        if (img != null)
        {
            img.color = filter switch
            {
                MarkerFilter.Red => new Color(0.35f, 0.08f, 0.12f, 0.95f),
                MarkerFilter.Blue => new Color(0.05f, 0.22f, 0.35f, 0.95f),
                MarkerFilter.Purple => new Color(0.25f, 0.08f, 0.35f, 0.95f),
                MarkerFilter.Yellow => new Color(0.35f, 0.30f, 0.05f, 0.95f),
                MarkerFilter.Green => new Color(0.08f, 0.35f, 0.15f, 0.95f),
                MarkerFilter.Orange => new Color(0.38f, 0.18f, 0.05f, 0.95f),
                MarkerFilter.Cyan => new Color(0.05f, 0.28f, 0.32f, 0.95f),
                MarkerFilter.YellowGreen => new Color(0.25f, 0.35f, 0.05f, 0.95f),
                MarkerFilter.Olive => new Color(0.28f, 0.25f, 0.08f, 0.95f),
                MarkerFilter.BlueYellow => new Color(0.10f, 0.30f, 0.25f, 0.95f),
                _ => new Color(0.08f, 0.14f, 0.20f, 0.90f)
            };
        }
    }

    private void OnDestroy()
    {
        if (gameManager != null)
        {
            gameManager.StateChanged -= OnGameStateChanged;
            gameManager.SessionReset -= OnSessionReset;
        }
        if (nextStepButton != null)
        {
            nextStepButton.onClick.RemoveListener(OnNextStepClicked);
        }
        if (secretTapAreaButton != null)
        {
            secretTapAreaButton.onClick.RemoveListener(OnSecretTapAreaClicked);
        }
        if (closeStaffMenuButton != null)
        {
            closeStaffMenuButton.onClick.RemoveListener(OnCloseStaffMenuClicked);
        }
        if (toggleFilterButton != null)
        {
            toggleFilterButton.onClick.RemoveListener(OnToggleFilterClicked);
        }
        if (scanButton != null)
        {
            scanButton.onClick.RemoveListener(OnScanClicked);
        }
        if (syncButton != null)
        {
            syncButton.onClick.RemoveListener(OnSyncClicked);
        }
        if (connectionSettingsButton != null)
        {
            connectionSettingsButton.onClick.RemoveListener(OnConnectionSettingsClicked);
        }
    }
}
