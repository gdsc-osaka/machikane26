using UnityEngine;

public class GamePhaseManager
{
    private readonly GameManagerScript gameManager;

    public GamePhaseManager(GameManagerScript gameManagerScript)
    {
        gameManager = gameManagerScript;

        if (gameManager != null)
        {
            gameManager.InterferenceRemovalPresented += OnLocalInterferenceRemovalPresented;
            gameManager.FinalPuzzleCompleted += OnLocalFinalPuzzleCompleted;
        }
    }

    #region Inbound Event Handlers (From Game Server)

    /// <summary>
    /// CLIENT_HELLO_RESULT 受信時
    /// </summary>
    public void OnClientHelloResult(bool ok, string sessionId, string teamId)
    {
        if (ok && gameManager != null)
        {
            gameManager.ResetForNewSession(sessionId, teamId);
        }
    }

    /// <summary>
    /// STATE_SYNC 受信時: サーバーの最新スナップショットを反映
    /// </summary>
    public void OnStateSync(GameState.ArGameState syncState)
    {
        gameManager?.ApplyState(syncState);
    }

    /// <summary>
    /// INTERFERENCE_STARTED 受信時: 未知信号・ノイズ開始
    /// </summary>
    public void OnInterferenceStarted()
    {
        gameManager?.StartInterference();
    }

    /// <summary>
    /// INTERFERENCE_CLEARED 受信時: 中謎クリア・ノイズ除去演出開始
    /// </summary>
    public void OnInterferenceCleared()
    {
        gameManager?.ClearInterference();
    }

    /// <summary>
    /// INTERFERENCE_REMOVAL_PRESENTED_RESULT 受信時: 大謎解放
    /// </summary>
    public void OnInterferenceRemovalPresentedResult(bool ok, bool finalPuzzleUnlocked)
    {
        if (ok)
        {
            gameManager?.SetFinalPuzzleUnlocked(finalPuzzleUnlocked);
        }
    }

    /// <summary>
    /// FINAL_PUZZLE_STEP_SET 受信時: Staff による進捗強制変更
    /// </summary>
    public void OnFinalPuzzleStepSet(int step, GameState.Coordinates? coordinates, string overrideRequestId)
    {
        gameManager?.SetFinalPuzzleStep(step, coordinates, overrideRequestId);
    }

    /// <summary>
    /// FINAL_PUZZLE_COMPLETED_RESULT 受信時: 正解座標の受信
    /// </summary>
    public void OnFinalPuzzleCompletedResult(bool accepted, GameState.Coordinates coordinates)
    {
        if (accepted)
        {
            gameManager?.RevealCoordinates(coordinates);
        }
    }

    /// <summary>
    /// FINAL_TRANSMISSION_STARTED 受信時:
    /// Staff が最終送信画面へ遷移した通知。AR は phase を FINAL_TRANSMISSION にし、停止波演出の待機・準備状態へ入る。
    /// この時点では停止波演出を開始しない。
    /// </summary>
    public void OnFinalTransmissionStarted()
    {
        gameManager?.PrepareFinalTransmission();
    }

    /// <summary>
    /// STOP_WAVE_EFFECT_STARTED 受信時:
    /// Staff が全体演出を開始した通知。Server 指定の共通絶対時刻 startedAt / endsAt に基づいて待機・シーク・復元を制御する。
    /// </summary>
    public void OnStopWaveEffectStarted(bool started, string startedAt, string endsAt)
    {
        if (started)
        {
            gameManager?.ScheduleStopWave(startedAt, endsAt);
        }
    }

    #endregion

    #region Outbound Event Triggers (To Game Server)

    private void OnLocalInterferenceRemovalPresented()
    {
        // TODO: WebSocket 送信 (INTERFERENCE_REMOVAL_PRESENTED)
    }

    private void OnLocalFinalPuzzleCompleted()
    {
        // TODO: WebSocket 送信 (FINAL_PUZZLE_COMPLETED)
    }

    #endregion
}
