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
                    // 中謎正解・ノイズ除去演出開始
                    gameManager.ClearInterference();
                }
                else if (!state.FinalPuzzleUnlocked)
                {
                    // ノイズ除去完了通知・大謎解放・Step 1 開始
                    gameManager.NotifyInterferenceRemovalPresented();
                    gameManager.SetFinalPuzzleUnlocked(true);
                    gameManager.SetFinalPuzzleStep(1);
                }
                else if (state.FinalPuzzleStep < 3)
                {
                    // 大謎 Step 進行 (Step 2, Step 3)
                    // Step 3 到達時は自動的に初めから保持している固定座標の表示が解禁される
                    gameManager.SetFinalPuzzleStep(state.FinalPuzzleStep + 1);
                }
                else
                {
                    // 大謎完了・全チーム準備完了後に Staff が最終送信へ切り替え
                    gameManager.PrepareFinalTransmission();
                }
                break;

            case GamePhase.FinalTransmission:
                if (!state.StopWaveEffectStarted)
                {
                    // Staff が全体演出を開始: 1秒後を開始時刻とする共通タイムラインで予約
                    var now = Network.ServerClock.Shared.UtcNow;
                    gameManager.ScheduleStopWave(
                        now.AddSeconds(1.0).ToString("o"),
                        now.AddSeconds(6.0).ToString("o")
                    );
                }
                else
                {
                    // 演出終了後、クリア画面へ遷移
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
    /// フィルターのトグル切り替え（物理カードなしでのテスト用）
    /// None -> Red -> Blue -> Purple -> None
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
            MarkerFilter.Purple => MarkerFilter.None,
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
        string detail = "";

        if (state.Phase == GamePhase.Interference)
        {
            if (!state.InterferenceCleared) detail = " (Noise)";
            else if (!state.FinalPuzzleUnlocked) detail = " (Noise Cleared)";
            else detail = $" (Step {state.FinalPuzzleStep})";
        }
        else if (state.Phase == GamePhase.FinalTransmission)
        {
            detail = state.StopWaveEffectStarted ? " (StopWave Active)" : " (Waiting StopWave)";
        }

        text.text = $"[Next] {state.Phase}{detail}";
    }

    public void UpdateFilterButtonLabel()
    {
        if (toggleFilterButton == null || gameManager == null) return;
        var text = toggleFilterButton.GetComponentInChildren<TextMeshProUGUI>();
        if (text == null) return;
        text.text = $"[Filter] {gameManager.CurrentState.CurrentFilter}";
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
    }
}
