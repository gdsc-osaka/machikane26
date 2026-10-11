using System;
using System.Collections.Generic;
using UnityEngine;
using GameState;
using Tracking;

public class GameManagerScript : MonoBehaviour
{
    private GamePhaseManager gamePhaseManager;

    [SerializeField]
    private ButtonGamePhaseManager buttonGamePhaseManager;

    [SerializeField]
    private ARContentsManager arContentsManager;

    [SerializeField]
    private TrackingImagesManager trackingImagesManager;

    [SerializeField]
    private UIManager uiManager;

    // ゲーム状態
    private ArGameState currentState = new();
    private readonly HashSet<string> appliedOverrideIds = new();

    public ArGameState CurrentState => currentState.Clone();
    public TrackingImagesManager TrackingImages => trackingImagesManager;
    public ARContentsManager ContentsManager => arContentsManager;

    // イベント
    public event Action InterferenceRemovalPresented;
    public event Action FinalPuzzleCompleted;
    public event Action<string, MarkerMode, MarkerEventType> MarkerStateChanged;
    public event Action<ArGameState> StateChanged;

    private void Start()
    {
        // 階層関係に従った初期化
        if (uiManager != null)
        {
            uiManager.Init(this);
        }

        if (arContentsManager != null)
        {
            arContentsManager.Init(this, trackingImagesManager);
        }

        if (buttonGamePhaseManager != null)
        {
            buttonGamePhaseManager.Init(this);
        }

        // 通信マネージャー（通信機能を除く最初のテストではオプション）
        // gamePhaseManager = new GamePhaseManager(this);

        // 初期状態を適用
        ApplyState(currentState);
    }

    /// <summary>
    /// 目標状態を受け取り、差分を計算して各システムへ反映する（冪等設計）
    /// </summary>
    public void ApplyState(ArGameState target)
    {
        if (target == null) return;

        ArGameState prev = currentState;
        currentState = target.Clone();

        // セッションまたはチームの変更時はローカル状態をリセット
        if (prev.SessionId != currentState.SessionId || prev.TeamId != currentState.TeamId)
        {
            appliedOverrideIds.Clear();
            if (trackingImagesManager != null)
            {
                trackingImagesManager.ResetAll();
            }
        }

        // 表示の反映
        if (arContentsManager != null)
        {
            arContentsManager.ApplyPresentation(currentState);
        }

        if (uiManager != null)
        {
            uiManager.ApplyState(currentState);
        }

        StateChanged?.Invoke(currentState);
    }

    #region Game Flow Operations

    public void SetPhase(GamePhase newPhase)
    {
        var target = currentState.Clone();
        target.Phase = newPhase;
        ApplyState(target);
    }

    public void StartInterference()
    {
        var target = currentState.Clone();
        target.Phase = GamePhase.Interference;
        target.InterferenceCleared = false;
        target.InterferenceRemovalPresented = false;
        ApplyState(target);
    }

    public void ClearInterference()
    {
        var target = currentState.Clone();
        target.InterferenceCleared = true;
        ApplyState(target);
    }

    public void NotifyInterferenceRemovalPresented()
    {
        currentState.InterferenceRemovalPresented = true;
        InterferenceRemovalPresented?.Invoke();
    }

    public void SetFinalPuzzleUnlocked(bool unlocked)
    {
        var target = currentState.Clone();
        target.FinalPuzzleUnlocked = unlocked;
        ApplyState(target);
    }

    public void SetFinalPuzzleStep(int step, Coordinates? coords = null, string overrideRequestId = null)
    {
        if (!string.IsNullOrEmpty(overrideRequestId))
        {
            if (appliedOverrideIds.Contains(overrideRequestId)) return;
            appliedOverrideIds.Add(overrideRequestId);
        }

        var target = currentState.Clone();
        target.FinalPuzzleStep = Mathf.Clamp(step, 0, 3);

        if (target.FinalPuzzleStep == 3)
        {
            target.CoordinatesRevealed = true;
            if (coords.HasValue)
            {
                target.RevealedCoordinates = coords.Value;
            }
        }

        ApplyState(target);

        // 通常進行で Step 3 に達した場合に完了イベントを通知
        if (string.IsNullOrEmpty(overrideRequestId) && target.FinalPuzzleStep == 3)
        {
            FinalPuzzleCompleted?.Invoke();
        }
    }

    public void RevealCoordinates(Coordinates coords)
    {
        var target = currentState.Clone();
        target.CoordinatesRevealed = true;
        target.RevealedCoordinates = coords;
        ApplyState(target);
    }

    public void StartStopWave(string startedAt, string endsAt)
    {
        var target = currentState.Clone();
        target.StopWaveEffectStarted = true;
        target.StopWaveStartedAt = startedAt;
        target.StopWaveEndsAt = endsAt;
        ApplyState(target);
    }

    public void ResetForNewSession(string sessionId, string teamId)
    {
        var target = new ArGameState
        {
            Assigned = true,
            SessionId = sessionId,
            TeamId = teamId,
            Phase = GamePhase.None
        };
        ApplyState(target);
    }

    #endregion

    public void OnMarkerStateChanged(string imageName, MarkerMode mode, MarkerEventType eventType)
    {
        MarkerStateChanged?.Invoke(imageName, mode, eventType);
        if (uiManager != null)
        {
            uiManager.OnMarkerStateChanged(imageName, mode, eventType);
        }
    }

    #region Legacy / Compatibility Callbacks

    public void OnUnknownSignalReceived() { }
    public void OnInterferenceCleared() => ClearInterference();
    public void OnSectionIncorrect() { }
    public void OnSectionCorrect() { }
    public void OnFinalTransmission() => SetPhase(GamePhase.FinalTransmission);
    public void OnSessionReset() => ResetForNewSession("", "");
    public void OnObservationPointObserved() { }
    public void OnSectionObserved() { }

    #endregion
}
