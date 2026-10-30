using UnityEngine;
using UnityEngine.UI;
using GameState;
using TMPro;

public class ButtonGamePhaseManager : MonoBehaviour
{
    private GameManagerScript gameManager;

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

    public void Init(GameManagerScript gameManagerScript)
    {
        gameManager = gameManagerScript;

        // シーン内の未アサインボタンの自動バインド
        if (nextStepButton == null)
        {
            var btn = GetComponentInChildren<Button>();
            if (btn == null) btn = FindAnyObjectByType<Button>();
            if (btn != null)
            {
                nextStepButton = btn;
            }
        }

        if (nextStepButton != null)
        {
            nextStepButton.onClick.RemoveListener(OnNextStepClicked);
            nextStepButton.onClick.AddListener(OnNextStepClicked);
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
            clearInterferenceButton.onClick.AddListener(OnClearInterferenceClicked);
        }

        if (toggleLogButton != null)
        {
            toggleLogButton.onClick.AddListener(OnToggleLogClicked);
        }

        if (resetButton != null)
        {
            resetButton.onClick.AddListener(OnResetClicked);
        }

        if (syncButton != null)
        {
            syncButton.onClick.AddListener(OnSyncClicked);
        }

        UpdateButtonLabel();
        UpdateFilterButtonLabel();
    }

    private void Update()
    {
        // 大謎進行中に画面タップされた場合、UI要素以外のタップならSCAN判定を実行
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
        gameManager?.PhaseManager?.RequestStateSync();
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
                    // デバッグ用として Staff 強制遷移 (FINAL_PUZZLE_STEP_SET) をシミュレート
                    gameManager.SetFinalPuzzleStep(state.FinalPuzzleStep + 1);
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
                gameManager.ResetForNewSession("test-session", "A");
                break;
        }

        UpdateButtonLabel();
        UpdateFilterButtonLabel();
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
        gameManager?.ResetForNewSession("test-session", "A");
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
        if (nextStepButton != null)
        {
            nextStepButton.onClick.RemoveListener(OnNextStepClicked);
        }
        if (toggleFilterButton != null)
        {
            toggleFilterButton.onClick.RemoveListener(OnToggleFilterClicked);
        }
        if (scanButton != null)
        {
            scanButton.onClick.RemoveListener(OnScanClicked);
        }
    }
}
