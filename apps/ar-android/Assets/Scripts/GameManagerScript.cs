using System;
using System.Collections.Generic;
using UnityEngine;
using GameState;
using Tracking;

public class GameManagerScript : MonoBehaviour
{
    [SerializeField]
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
    public GamePhaseManager PhaseManager => gamePhaseManager;

    // イベント
    public event Action InterferenceRemovalPresented;
    public event Action FinalPuzzleCompleted;
    public event Action FinalTransmissionPrepared;
    public event Action<DateTimeOffset> StopWaveScheduled;
    public event Action<double> StopWaveStarted;
    public event Action StopWaveCompleted;
    public event Action<string, MarkerMode, MarkerEventType> MarkerStateChanged;
    public event Action<ArGameState> StateChanged;

    private Coroutine stopWaveWaitCoroutine;
    private Coroutine interferenceStartCoroutine;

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

        if (gamePhaseManager == null)
        {
            gamePhaseManager = FindAnyObjectByType<GamePhaseManager>();
            if (gamePhaseManager == null)
            {
                gamePhaseManager = gameObject.AddComponent<GamePhaseManager>();
            }
        }

        if (gamePhaseManager != null)
        {
            gamePhaseManager.Init(this);
        }

        if (buttonGamePhaseManager != null)
        {
            buttonGamePhaseManager.Init(this);
        }

        // 初期状態を適用
        ApplyState(currentState);
    }

    [Header("Preloaded Coordinates (Fixed RA/DEC per Team)")]
    [Tooltip("チームごとの固定座標（ARアプリ事前保持用）")]
    [SerializeField]
    private List<TeamCoordinateEntry> preloadedCoordinates = new()
    {
        new() { teamId = "A", coordinates = new Coordinates(12.5f, 35.0f) },
        new() { teamId = "B", coordinates = new Coordinates(15.2f, -10.4f) },
        new() { teamId = "C", coordinates = new Coordinates(18.0f, 42.1f) },
        new() { teamId = "D", coordinates = new Coordinates(21.3f, -25.6f) },
    };

    [Serializable]
    public class TeamCoordinateEntry
    {
        public string teamId;
        public Coordinates coordinates;
    }

    public Coordinates GetPreloadedCoordinates(string teamId)
    {
        if (string.IsNullOrEmpty(teamId)) return preloadedCoordinates[0].coordinates;

        for (int i = 0; i < preloadedCoordinates.Count; i++)
        {
            if (preloadedCoordinates[i].teamId.Equals(teamId, StringComparison.OrdinalIgnoreCase))
            {
                return preloadedCoordinates[i].coordinates;
            }
        }
        return preloadedCoordinates[0].coordinates;
    }

    /// <summary>
    /// 目標状態を受け取り、差分を計算して各システムへ反映する（冪等設計）
    /// </summary>
    public void ApplyState(ArGameState target)
    {
        if (target == null) return;

        ArGameState prev = currentState;
        currentState = target.Clone();

        // 固定座標の契約: CoordinatesRevealed が true の場合、保持済みの固定座標をセット
        if (currentState.CoordinatesRevealed)
        {
            currentState.RevealedCoordinates = GetPreloadedCoordinates(currentState.TeamId);
        }
        else
        {
            currentState.RevealedCoordinates = null;
        }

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

        // 停止波演出の同期と復元
        if (currentState.StopWaveEffectStarted)
        {
            HandleStopWaveState(currentState);
        }
        else if (stopWaveWaitCoroutine != null)
        {
            StopCoroutine(stopWaveWaitCoroutine);
            stopWaveWaitCoroutine = null;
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
        target.CurrentFilter = MarkerFilter.None;
        target.InterferenceCleared = false;
        target.InterferenceRemovalPresented = false;
        ApplyState(target);
    }

    /// <summary>
    /// Server 共通の開始時刻 effectAt にノイズ表示を始め、LED の警告点灯・警告音とそろえる。
    /// 過ぎてから届いたとき、または effectAt を読めないときはすぐに始める。
    /// </summary>
    public void ScheduleInterferenceStart(string effectAt)
    {
        CancelInterferenceStart();
        if (DateTimeOffset.TryParse(effectAt, out var startAt) && Network.ServerClock.Shared.UtcNow < startAt)
        {
            interferenceStartCoroutine = StartCoroutine(WaitAndStartInterference(startAt));
            return;
        }
        StartInterference();
    }

    private System.Collections.IEnumerator WaitAndStartInterference(DateTimeOffset startAt)
    {
        // 待つのは準備猶予の 500ms 程度なので、フレームごとに確かめる
        while (Network.ServerClock.Shared.UtcNow < startAt)
        {
            yield return null;
        }
        interferenceStartCoroutine = null;
        StartInterference();
    }

    private void CancelInterferenceStart()
    {
        if (interferenceStartCoroutine != null)
        {
            StopCoroutine(interferenceStartCoroutine);
            interferenceStartCoroutine = null;
        }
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

    public void SetFinalPuzzleStep(int step, string overrideRequestId = null)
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
        }

        ApplyState(target);

        // 通常進行で Step 3 に達した場合に完了イベントを通知
        if (string.IsNullOrEmpty(overrideRequestId) && target.FinalPuzzleStep == 3)
        {
            FinalPuzzleCompleted?.Invoke();
        }
    }

    // 後方互換性オーバーロード
    public void SetFinalPuzzleStep(int step, Coordinates? coords, string overrideRequestId = null)
    {
        SetFinalPuzzleStep(step, overrideRequestId);
    }

    /// <summary>
    /// 大謎完了時、保持済みの固定座標の表示を解禁する
    /// </summary>
    public void RevealCoordinates()
    {
        var target = currentState.Clone();
        target.CoordinatesRevealed = true;
        ApplyState(target);
    }

    // 後方互換性オーバーロード
    public void RevealCoordinates(Coordinates coords)
    {
        RevealCoordinates();
    }

    public void PrepareFinalTransmission()
    {
        var target = currentState.Clone();
        target.Phase = GamePhase.FinalTransmission;
        ApplyState(target);
        FinalTransmissionPrepared?.Invoke();
    }

    public void ScheduleStopWave(string startedAt, string endsAt)
    {
        var target = currentState.Clone();
        target.StopWaveEffectStarted = true;
        target.StopWaveEffectStartedAt = startedAt;
        target.StopWaveEffectEndsAt = endsAt;
        ApplyState(target);
    }

    public void StartStopWave(string startedAt, string endsAt) => ScheduleStopWave(startedAt, endsAt);

    private void HandleStopWaveState(ArGameState state)
    {
        var now = Network.ServerClock.Shared.UtcNow;
        var status = state.GetStopWaveStatus(now, out double seekSeconds);

        if (status == StopWaveStatus.Pending)
        {
            if (DateTimeOffset.TryParse(state.StopWaveEffectStartedAt, out var startedAt))
            {
                if (stopWaveWaitCoroutine != null)
                {
                    StopCoroutine(stopWaveWaitCoroutine);
                }
                stopWaveWaitCoroutine = StartCoroutine(WaitAndPlayStopWave(startedAt, state.StopWaveEffectEndsAt));
                StopWaveScheduled?.Invoke(startedAt);
            }
        }
        else if (status == StopWaveStatus.Playing)
        {
            if (stopWaveWaitCoroutine != null)
            {
                StopCoroutine(stopWaveWaitCoroutine);
                stopWaveWaitCoroutine = null;
            }
            StopWaveStarted?.Invoke(seekSeconds);
        }
        else if (status == StopWaveStatus.Completed)
        {
            if (stopWaveWaitCoroutine != null)
            {
                StopCoroutine(stopWaveWaitCoroutine);
                stopWaveWaitCoroutine = null;
            }
            StopWaveCompleted?.Invoke();
        }
    }

    private System.Collections.IEnumerator WaitAndPlayStopWave(DateTimeOffset startedAt, string endsAtStr)
    {
        while (Network.ServerClock.Shared.UtcNow < startedAt)
        {
            double remainingSeconds = (startedAt - Network.ServerClock.Shared.UtcNow).TotalSeconds;
            if (remainingSeconds > 0.05)
            {
                yield return new WaitForSecondsRealtime((float)Mathf.Clamp((float)remainingSeconds, 0.01f, 0.5f));
            }
            else
            {
                yield return null;
            }
        }

        stopWaveWaitCoroutine = null;
        StopWaveStarted?.Invoke(0.0);

        if (DateTimeOffset.TryParse(endsAtStr, out var endsAt))
        {
            while (Network.ServerClock.Shared.UtcNow < endsAt)
            {
                yield return new WaitForSecondsRealtime(0.1f);
            }
            StopWaveCompleted?.Invoke();
        }
    }

    public void ResetForNewSession(string sessionId, string teamId)
    {
        CancelInterferenceStart();
        if (stopWaveWaitCoroutine != null)
        {
            StopCoroutine(stopWaveWaitCoroutine);
            stopWaveWaitCoroutine = null;
        }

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

    public void SetFilter(MarkerFilter filter)
    {
        var target = currentState.Clone();
        target.CurrentFilter = filter;
        ApplyState(target);
    }

    public void OnMarkerStateChanged(string imageName, MarkerMode mode, MarkerEventType eventType)
    {
        // 物理フィルターカード認識 (RedFilter / BlueFilter / PurpleFilter)
        if (mode == MarkerMode.Visible || eventType == MarkerEventType.BecameVisible || eventType == MarkerEventType.Discovered)
        {
            string lower = imageName.ToLowerInvariant();
            if (lower.Contains("red")) SetFilter(MarkerFilter.Red);
            else if (lower.Contains("blue")) SetFilter(MarkerFilter.Blue);
            else if (lower.Contains("purple")) SetFilter(MarkerFilter.Purple);
        }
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
    public void OnFinalTransmission() => PrepareFinalTransmission();
    public void OnSessionReset() => ResetForNewSession("", "");
    public void OnObservationPointObserved() { }
    public void OnSectionObserved() { }

    #endregion
}
