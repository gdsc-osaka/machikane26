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
    private Button clearInterferenceButton;

    [SerializeField]
    private Button toggleLogButton;

    [SerializeField]
    private Button resetButton;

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

            var text = nextStepButton.GetComponentInChildren<TextMeshProUGUI>();
            if (text != null)
            {
                text.text = "Next Phase/Step";
            }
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
    }

    /// <summary>
    /// メインデバッグボタン: 押すたびに状態を前進させる
    /// None -> Observation -> Interference (Noise) -> InterferenceCleared -> FinalPuzzle (Step 1 -> 2 -> 3) -> Reset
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
                    gameManager.ClearInterference();
                }
                else
                {
                    gameManager.SetPhase(GamePhase.FinalTransmission);
                    gameManager.SetFinalPuzzleUnlocked(true);
                    gameManager.SetFinalPuzzleStep(1);
                }
                break;

            case GamePhase.FinalTransmission:
                if (state.FinalPuzzleStep < 3)
                {
                    gameManager.SetFinalPuzzleStep(state.FinalPuzzleStep + 1);
                }
                else
                {
                    gameManager.RevealCoordinates(new Coordinates(180.5f, 45.2f));
                    gameManager.SetPhase(GamePhase.Finished);
                }
                break;

            case GamePhase.Finished:
                gameManager.ResetForNewSession("test-session", "A");
                break;
        }

        UpdateButtonLabel();
    }

    public void OnClearInterferenceClicked()
    {
        gameManager?.ClearInterference();
        UpdateButtonLabel();
    }

    public void OnToggleLogClicked()
    {
        var ui = FindAnyObjectByType<UIManager>();
        ui?.ToggleLogging();
    }

    public void OnResetClicked()
    {
        gameManager?.ResetForNewSession("test-session", "A");
        UpdateButtonLabel();
    }

    private void UpdateButtonLabel()
    {
        if (nextStepButton == null || gameManager == null) return;
        var text = nextStepButton.GetComponentInChildren<TextMeshProUGUI>();
        if (text == null) return;

        var state = gameManager.CurrentState;
        text.text = $"[Next] Current: {state.Phase}" +
                    (state.Phase == GamePhase.Interference ? (state.InterferenceCleared ? " (Cleared)" : " (Noise)") : "") +
                    (state.FinalPuzzleUnlocked ? $" Step:{state.FinalPuzzleStep}" : "");
    }

    private void OnDestroy()
    {
        if (nextStepButton != null)
        {
            nextStepButton.onClick.RemoveListener(OnNextStepClicked);
        }
    }
}
