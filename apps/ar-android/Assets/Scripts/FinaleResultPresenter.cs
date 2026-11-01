using System;
using System.Collections;
using UnityEngine;
using UnityEngine.UI;
using GameState;
using TMPro;

public class FinaleResultPresenter : MonoBehaviour
{
    [Header("Modal & Overlay Root")]
    [SerializeField]
    private RectTransform modalRoot;

    [SerializeField]
    private CanvasGroup canvasGroup;

    [Header("Title & Header")]
    [SerializeField]
    private TextMeshProUGUI titleText;

    [SerializeField]
    private TextMeshProUGUI subTitleText;

    [SerializeField]
    private Image checkmarkIcon;

    [Header("Result Summary Card")]
    [SerializeField]
    private GameObject summaryCard;

    [SerializeField]
    private TextMeshProUGUI targetDetailText;

    [SerializeField]
    private TextMeshProUGUI sessionInfoText;

    [SerializeField]
    private TextMeshProUGUI statusBadgeText;

    [Header("Controls")]
    [SerializeField]
    private Button closeButton;

    [SerializeField]
    private Button reopenButton;

    private GameManagerScript gameManager;
    private Coroutine activeFinaleCoroutine;
    private bool isCardMinimized = false;
    private ArGameState currentState;
    public bool IsCardMinimized => isCardMinimized;
    public ArGameState CurrentState => currentState;

    public void Init(GameManagerScript gm)
    {
        gameManager = gm;
        if (gameManager != null)
        {
            gameManager.GameCleared -= OnGameCleared;
            gameManager.GameCleared += OnGameCleared;
            gameManager.SessionReset -= OnSessionReset;
            gameManager.SessionReset += OnSessionReset;
            gameManager.StateChanged -= OnGameStateChanged;
            gameManager.StateChanged += OnGameStateChanged;
        }

        if (closeButton != null)
        {
            closeButton.onClick.RemoveAllListeners();
            closeButton.onClick.AddListener(OnCloseClicked);
        }

        if (reopenButton != null)
        {
            reopenButton.onClick.RemoveAllListeners();
            reopenButton.onClick.AddListener(OnReopenClicked);
        }

        ResetVisuals();

        // 初期状態で既に Finished の場合は即座にリザルト復元
        if (gameManager != null && gameManager.CurrentState != null)
        {
            ApplyState(gameManager.CurrentState);
        }
    }

    private void OnSessionReset()
    {
        ResetVisuals();
    }

    private void OnGameStateChanged(ArGameState state)
    {
        ApplyState(state);
    }

    public void ResetVisuals()
    {
        if (activeFinaleCoroutine != null)
        {
            StopCoroutine(activeFinaleCoroutine);
            activeFinaleCoroutine = null;
        }

        isCardMinimized = false;
        if (modalRoot != null) modalRoot.gameObject.SetActive(false);
        if (canvasGroup != null)
        {
            canvasGroup.alpha = 0f;
            canvasGroup.interactable = false;
            canvasGroup.blocksRaycasts = false;
        }
        if (reopenButton != null) reopenButton.gameObject.SetActive(false);
    }

    public void ApplyState(ArGameState state)
    {
        if (state == null) return;
        currentState = state;

        if (state.Phase == GamePhase.Finished)
        {
            ShowImmediateResult(state.GameClearedAt, state.TeamId);
        }
        else
        {
            ResetVisuals();
        }
    }

    private void OnGameCleared(string clearedAt)
    {
        if (this == null || !gameObject.activeInHierarchy) return;
        if (activeFinaleCoroutine != null) StopCoroutine(activeFinaleCoroutine);
        activeFinaleCoroutine = StartCoroutine(CoPlayFinaleSequence(clearedAt));
    }

    private IEnumerator CoPlayFinaleSequence(string clearedAt)
    {
        // 停止波完了後、未知物質の鎮静化を見せるため 0.6秒ウェイト
        yield return new WaitForSeconds(0.6f);

        if (modalRoot != null) modalRoot.gameObject.SetActive(true);
        if (summaryCard != null) summaryCard.SetActive(false);
        if (reopenButton != null) reopenButton.gameObject.SetActive(false);

        // Phase 1 (0.0s - 1.8s): UNKNOWN SIGNAL TERMINATED
        if (titleText != null)
        {
            titleText.text = "<color=#00F0FF><b>UNKNOWN SIGNAL TERMINATED</b></color>";
        }
        if (subTitleText != null)
        {
            subTitleText.text = "<size=80%><color=#A0E0FF>ANOMALOUS GRAVITATIONAL FIELD COLLAPSED</color></size>";
        }
        if (checkmarkIcon != null)
        {
            checkmarkIcon.gameObject.SetActive(false);
        }

        // フェードイン (0.4秒)
        float elapsed = 0f;
        while (elapsed < 0.4f)
        {
            elapsed += Time.deltaTime;
            float p = Mathf.Clamp01(elapsed / 0.4f);
            if (canvasGroup != null) canvasGroup.alpha = p;
            yield return null;
        }
        if (canvasGroup != null) canvasGroup.alpha = 1.0f;

        yield return new WaitForSeconds(1.4f);

        // Phase 2 (1.8s - 3.4s): SYSTEM STABILIZED
        if (titleText != null)
        {
            titleText.text = "<color=#44FF88><b>SYSTEM STABILIZED</b></color>";
        }
        if (subTitleText != null)
        {
            subTitleText.text = "<size=80%><color=#88FFAA>ALL CELESTIAL VECTORS SECURED // EQUILIBRIUM ACHIEVED</color></size>";
        }

        yield return new WaitForSeconds(1.4f);

        // Phase 3 (3.4s〜): MISSION COMPLETE 大団円カード展開
        if (titleText != null)
        {
            titleText.text = "<color=#FFFFFF><b>MISSION COMPLETE</b></color>";
        }
        if (subTitleText != null)
        {
            subTitleText.text = "<size=85%><color=#44FF88>UNKNOWN SIGNAL TERMINATED — SYSTEM STABILIZED</color></size>";
        }
        if (checkmarkIcon != null)
        {
            checkmarkIcon.gameObject.SetActive(true);
            checkmarkIcon.color = new Color(0.25f, 1.0f, 0.4f, 1.0f);
        }

        PopulateSummary(clearedAt);
        if (summaryCard != null) summaryCard.SetActive(true);

        if (canvasGroup != null)
        {
            canvasGroup.interactable = true;
            canvasGroup.blocksRaycasts = true;
        }

        activeFinaleCoroutine = null;
    }

    private void ShowImmediateResult(string clearedAt, string teamId)
    {
        if (activeFinaleCoroutine != null)
        {
            StopCoroutine(activeFinaleCoroutine);
            activeFinaleCoroutine = null;
        }

        if (modalRoot != null) modalRoot.gameObject.SetActive(true);
        if (canvasGroup != null)
        {
            canvasGroup.alpha = 1.0f;
            canvasGroup.interactable = true;
            canvasGroup.blocksRaycasts = true;
        }
        if (checkmarkIcon != null)
        {
            checkmarkIcon.gameObject.SetActive(true);
            checkmarkIcon.color = new Color(0.25f, 1.0f, 0.4f, 1.0f);
        }
        if (titleText != null)
        {
            titleText.text = "<color=#FFFFFF><b>MISSION COMPLETE</b></color>";
        }
        if (subTitleText != null)
        {
            subTitleText.text = "<size=85%><color=#44FF88>UNKNOWN SIGNAL TERMINATED — SYSTEM STABILIZED</color></size>";
        }

        PopulateSummary(clearedAt);
        if (summaryCard != null) summaryCard.SetActive(true);
        if (reopenButton != null) reopenButton.gameObject.SetActive(false);
    }

    private void PopulateSummary(string clearedAt)
    {
        string coordsStr = "COORDINATES: RA 217°, DEC -62°";
        var coords = currentState?.RevealedCoordinates ?? gameManager?.CurrentState?.RevealedCoordinates;
        if (coords.HasValue)
        {
            coordsStr = $"COORDINATES: RA {coords.Value.RightAscension}°, DEC {coords.Value.Declination}°";
        }

        if (targetDetailText != null)
        {
            targetDetailText.text = "<b>[TARGET CELESTIAL BODY]</b>\n" +
                                   "<color=#00F0FF>PROXIMA CENTAURI b</color> (HIP 70890)\n" +
                                   $"<size=90%><color=#C0D8E8>{coordsStr}</color></size>";
        }

        if (sessionInfoText != null)
        {
            string team = gameManager != null && gameManager.CurrentState != null ? gameManager.CurrentState.TeamId : "A";
            string timeStr = !string.IsNullOrEmpty(clearedAt) ? clearedAt : DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ");
            sessionInfoText.text = $"<b>OBSERVATION TEAM:</b> {team}\n" +
                                  $"<b>CLEARED AT:</b> <color=#E0E8F0>{timeStr}</color>";
        }

        if (statusBadgeText != null)
        {
            statusBadgeText.text = "<color=#44FF88><b>[FIELD NORMALIZED // EXPERIMENT SUCCESSFUL]</b></color>\n" +
                                  "<size=85%><color=#88FFAA>鎮静化結晶の観測を完了しました。次セッション待機中。</color></size>";
        }
    }

    private void OnCloseClicked()
    {
        isCardMinimized = true;
        if (modalRoot != null) modalRoot.gameObject.SetActive(false);
        if (canvasGroup != null)
        {
            canvasGroup.interactable = false;
            canvasGroup.blocksRaycasts = false;
        }
        if (reopenButton != null) reopenButton.gameObject.SetActive(true);
    }

    private void OnReopenClicked()
    {
        isCardMinimized = false;
        if (modalRoot != null) modalRoot.gameObject.SetActive(true);
        if (canvasGroup != null)
        {
            canvasGroup.alpha = 1.0f;
            canvasGroup.interactable = true;
            canvasGroup.blocksRaycasts = true;
        }
        if (reopenButton != null) reopenButton.gameObject.SetActive(false);
    }

    public void UnbindEvents()
    {
        if (gameManager != null)
        {
            gameManager.GameCleared -= OnGameCleared;
            gameManager.SessionReset -= OnSessionReset;
            gameManager.StateChanged -= OnGameStateChanged;
        }
    }

    private void OnDisable()
    {
        UnbindEvents();
    }

    private void OnDestroy()
    {
        UnbindEvents();
    }
}
