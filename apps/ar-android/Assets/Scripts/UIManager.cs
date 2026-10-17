using UnityEngine;
using TMPro;
using GameState;
using Tracking;
using Diagnostics;

public class UIManager : MonoBehaviour
{
    private GameManagerScript gameManager;

    [Header("UI Elements")]
    [SerializeField]
    private TextMeshProUGUI statusText;

    [SerializeField]
    private TextMeshProUGUI debugInfoText;

    [Header("Diagnostics")]
    [SerializeField]
    private DiagnosticsHUD diagnosticsHUD;

    [SerializeField]
    private DiagnosticsLogger diagnosticsLogger;

    public DiagnosticsHUD HUD => diagnosticsHUD;
    public DiagnosticsLogger Logger => diagnosticsLogger;

    public void Init(GameManagerScript gameManagerScript)
    {
        gameManager = gameManagerScript;

        if (diagnosticsHUD == null)
        {
            diagnosticsHUD = gameObject.AddComponent<DiagnosticsHUD>();
            if (debugInfoText != null)
            {
                diagnosticsHUD.SetTargetText(debugInfoText);
            }
        }

        if (diagnosticsLogger == null)
        {
            diagnosticsLogger = gameObject.AddComponent<DiagnosticsLogger>();
        }

        // デバッグテキストが見つからない場合のフォールバック（シーン内の Text (TMP) を探す）
        if (debugInfoText == null)
        {
            var allTexts = FindObjectsByType<TextMeshProUGUI>(FindObjectsInactive.Include);
            for (int i = 0; i < allTexts.Length; i++)
            {
                if (allTexts[i].gameObject.name.Contains("Text") || allTexts[i].gameObject.name.Contains("TMP"))
                {
                    debugInfoText = allTexts[i];
                    diagnosticsHUD.SetTargetText(debugInfoText);
                    break;
                }
            }
        }
    }

    /// <summary>
    /// ゲーム状態の変更を表示に反映する
    /// </summary>
    public void ApplyState(ArGameState state)
    {
        if (statusText == null || state == null) return;

        string info = $"Phase: {state.Phase} | Team: {state.TeamId}\n";
        if (state.Phase == GamePhase.Interference)
        {
            info += state.InterferenceCleared ? "[Interference Cleared]\n" : "[Interference Active!]\n";
        }
        else if (state.Phase == GamePhase.FinalTransmission)
        {
            var status = state.GetStopWaveStatus(System.DateTimeOffset.UtcNow, out double seekSec);
            switch (status)
            {
                case StopWaveStatus.Pending:
                    info += "[Final Transmission: Waiting for StopWave start]\n";
                    break;
                case StopWaveStatus.Playing:
                    info += $"[StopWave Active: {seekSec:F1}s]\n";
                    break;
                case StopWaveStatus.Completed:
                    info += "[StopWave Completed]\n";
                    break;
                default:
                    info += "[Final Transmission: Standby]\n";
                    break;
            }
        }
        else if (state.FinalPuzzleUnlocked)
        {
            info += $"Final Puzzle Step: {state.FinalPuzzleStep}/3\n";
        }

        if (state.CoordinatesRevealed && state.RevealedCoordinates.HasValue)
        {
            info += $"Coordinates: {state.RevealedCoordinates.Value}\n";
        }

        statusText.text = info;
    }

    public void OnMarkerStateChanged(string imageName, MarkerMode mode, MarkerEventType eventType)
    {
        // マーカーイベント時のUI表示処理
    }

    /// <summary>
    /// 診断ログ記録の開始/停止を切り替える
    /// </summary>
    public void ToggleLogging()
    {
        if (diagnosticsLogger != null)
        {
            diagnosticsLogger.ToggleRecording();
        }
    }
}
