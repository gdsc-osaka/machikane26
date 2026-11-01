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

    [Serializable]
    public struct ObservationPoseData
    {
        public float YawDegrees;
        public float ElevationDegrees;
        public float DistanceMeters;
    }

    public ObservationPoseData CurrentObservationPose { get; private set; }
    public bool IsObservationPoseValid { get; private set; }

    [SerializeField]
    private UnknownSubstancePresenter substancePresenter;
    private MarkerTracker markerTracker;

    public ArGameState CurrentState => currentState.Clone();
    public TrackingImagesManager TrackingImages => trackingImagesManager;
    public ARContentsManager ContentsManager => arContentsManager;
    public GamePhaseManager PhaseManager => gamePhaseManager;

    public void SetOpticalFilm(MarkerFilter? target, float halfExtent, float filledFraction)
    {
        if (substancePresenter == null)
            substancePresenter = FindAnyObjectByType<UnknownSubstancePresenter>(FindObjectsInactive.Include);
        substancePresenter?.SetOpticalFilm(target, halfExtent, filledFraction);
    }

    // イベント
    public event Action InterferenceRemovalPresented;
    public event Action FinalPuzzleCompleted;
    public event Action FinalTransmissionPrepared;
    public event Action<DateTimeOffset> StopWaveScheduled;
    public event Action<double> StopWaveStarted;
    public event Action StopWaveCompleted;
    public event Action<string> GameCleared;
    public event Action<string, MarkerMode, MarkerEventType> MarkerStateChanged;
    public event Action<ArGameState> StateChanged;
    public event Action<ScanResult> ScanEvaluated;
    public event Action SessionReset;

    private Coroutine stopWaveWaitCoroutine;
    private StopWavePresenter stopWavePresenter;
    private FinaleResultPresenter finaleResultPresenter;
    private bool hasSentFinalPuzzleCompletion = false;

    private void Awake()
    {
        if (trackingImagesManager == null) trackingImagesManager = GetComponent<TrackingImagesManager>();
        if (uiManager == null) uiManager = GetComponent<UIManager>();
#if UNITY_EDITOR
        if (arContentsManager == null)
        {
            arContentsManager = UnityEditor.AssetDatabase.LoadAssetAtPath<ARContentsManager>("Assets/Scripts/ARContentsManager.asset");
        }
#endif
        if (buttonGamePhaseManager == null) buttonGamePhaseManager = GetComponent<ButtonGamePhaseManager>();
        LoadConfiguredCoordinates();
    }

    public void InitReferences(
        TrackingImagesManager tim = null,
        UIManager uim = null,
        ARContentsManager acm = null,
        ButtonGamePhaseManager bgm = null)
    {
        if (tim != null) trackingImagesManager = tim;
        if (uim != null) uiManager = uim;
        if (acm != null) arContentsManager = acm;
        if (bgm != null) buttonGamePhaseManager = bgm;
    }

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

        stopWavePresenter = FindAnyObjectByType<StopWavePresenter>(FindObjectsInactive.Include);
        if (stopWavePresenter != null)
        {
            stopWavePresenter.Init(this);
        }

        var interferencePresenter = FindAnyObjectByType<InterferencePresenter>(FindObjectsInactive.Include);
        if (interferencePresenter != null)
        {
            interferencePresenter.Init(this);
        }

        var injectorPresenter = FindAnyObjectByType<ResonanceInjectorPresenter>(FindObjectsInactive.Include);
        if (injectorPresenter != null)
        {
            injectorPresenter.Init(this);
        }

        finaleResultPresenter = FindAnyObjectByType<FinaleResultPresenter>(FindObjectsInactive.Include);
        if (finaleResultPresenter != null)
        {
            finaleResultPresenter.Init(this);
        }

        // 初期状態を適用
        ApplyState(currentState);
    }

    private void Update()
    {
        if (substancePresenter == null)
        {
            substancePresenter = FindAnyObjectByType<UnknownSubstancePresenter>(FindObjectsInactive.Include);
        }

        if (markerTracker == null && trackingImagesManager != null)
        {
            markerTracker = trackingImagesManager.GetTracker(TrackingImagesManager.PrimaryObservationHoleImageName);
        }

        bool measured = TryGetAngleMeasurement(out var measurement);
        if (measured)
        {
            CurrentObservationPose = new ObservationPoseData
            {
                YawDegrees = measurement.AzimuthDeg,
                ElevationDegrees = measurement.ElevationDeg,
                DistanceMeters = measurement.Distance
            };
            IsObservationPoseValid = true;
        }
        else
        {
            IsObservationPoseValid = false;
        }

        if (substancePresenter != null)
        {
            bool isTrackingNormal = (markerTracker != null && markerTracker.IsTrackingNormal) || (trackingImagesManager != null && trackingImagesManager.IsObservationHoleTracked);
            substancePresenter.SetObservationAngles(
                CurrentObservationPose.YawDegrees,
                CurrentObservationPose.ElevationDegrees,
                IsObservationPoseValid && isTrackingNormal
            );
            if (IsObservationPoseValid && isTrackingNormal)
            {
                // The adopted projection measures from the floor marker, not
                // from the mineral centre below it (as in the iOS renderer).
                substancePresenter.SetObservationDistance(CurrentObservationPose.DistanceMeters);
            }
        }
    }

    [Header("Preloaded Coordinates (Fixed RA/DEC in Degrees per Team - PR #37, PR #64)")]
    [Tooltip("チームごとの固定座標（正解座標 RA 217°, DEC -62° に全チーム統一）")]
    [SerializeField]
    private List<TeamCoordinateEntry> preloadedCoordinates = new()
    {
        new() { teamId = "A", coordinates = new Coordinates(217, -62) },
        new() { teamId = "B", coordinates = new Coordinates(217, -62) },
        new() { teamId = "C", coordinates = new Coordinates(217, -62) },
        new() { teamId = "D", coordinates = new Coordinates(217, -62) },
    };

    [Serializable]
    public class TeamCoordinateEntry
    {
        public string teamId;
        public Coordinates coordinates;
    }

    public Coordinates GetPreloadedCoordinates(string teamId)
    {
        var defaultCoords = new Coordinates(217, -62);
        if (preloadedCoordinates == null || preloadedCoordinates.Count == 0) return defaultCoords;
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

    private void LoadConfiguredCoordinates()
    {
        if (PlayerPrefs.HasKey("production.coordinates.ra") && PlayerPrefs.HasKey("production.coordinates.dec"))
        {
            int ra = PlayerPrefs.GetInt("production.coordinates.ra");
            int dec = PlayerPrefs.GetInt("production.coordinates.dec");
            ApplyConfiguredCoordinates(ra, dec);
        }
    }

    public bool SetConfiguredCoordinates(int ra, int dec)
    {
        if (ra < 0 || ra > 359 || dec < -90 || dec > 90)
        {
            Debug.LogWarning($"[GameManagerScript] Invalid coordinates: RA {ra}, DEC {dec}");
            return false;
        }

        PlayerPrefs.SetInt("production.coordinates.ra", ra);
        PlayerPrefs.SetInt("production.coordinates.dec", dec);
        PlayerPrefs.Save();

        ApplyConfiguredCoordinates(ra, dec);
        return true;
    }

    private void ApplyConfiguredCoordinates(int ra, int dec)
    {
        var coords = new Coordinates(ra, dec);
        if (preloadedCoordinates != null)
        {
            foreach (var entry in preloadedCoordinates)
            {
                entry.coordinates = coords;
            }
        }
        if (currentState != null && currentState.CoordinatesRevealed)
        {
            currentState.RevealedCoordinates = coords;
            StateChanged?.Invoke(currentState);
        }
        Debug.Log($"[GameManagerScript] Configured coordinates updated to: RA {ra}°, DEC {dec}°");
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
            stopWavePresenter?.ResetVisuals();
            finaleResultPresenter?.ResetVisuals();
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
        else
        {
            if (stopWaveWaitCoroutine != null)
            {
                StopCoroutine(stopWaveWaitCoroutine);
                stopWaveWaitCoroutine = null;
            }
            stopWavePresenter?.ResetVisuals();
        }

        if (finaleResultPresenter != null)
        {
            finaleResultPresenter.ApplyState(currentState);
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

        // スタッフ強制オーバーライドで Step 3 が指定された場合は Server 指示として即時座標解禁
        if (!string.IsNullOrEmpty(overrideRequestId) && target.FinalPuzzleStep == 3)
        {
            target.CoordinatesRevealed = true;
        }
        // 通常の SCAN 進行で Step 3 に達した場合は、ローカルで先行解禁しない (PR #64 コメント[11]対応)
        // Server からの FINAL_PUZZLE_COMPLETED_RESULT または STATE_SYNC を待って RevealCoordinates() で解禁する

        ApplyState(target);

        // 通常進行で Step 3 に達した場合に完了イベントを通知
        if (string.IsNullOrEmpty(overrideRequestId) && target.FinalPuzzleStep == 3 && (!hasSentFinalPuzzleCompletion || !target.CoordinatesRevealed))
        {
            hasSentFinalPuzzleCompletion = true;
            FinalPuzzleCompleted?.Invoke();
        }
    }

    // 後方互換性オーバーロード
    public void SetFinalPuzzleStep(int step, Coordinates? coords, string overrideRequestId = null)
    {
        SetFinalPuzzleStep(step, overrideRequestId);
    }

    [Serializable]
    public struct ScanResult
    {
        public bool Success;
        public int TargetStep;
        public string Message;
        public MarkerFilter RequiredFilter;
        public MarkerFilter CurrentFilter;
        public float CurrentYaw;
        public float TargetYaw;
        public float CurrentElevation;
        public float TargetElevation;
        public bool AngleMatched;
        public bool FilterMatched;
    }

    /// <summary>
    /// 現在のカメラと観測孔マーカーから相対角度を計測する
    /// </summary>
    public bool TryGetAngleMeasurement(out RelativeAngleCalculator.AngleMeasurement measurement, Camera targetCamera = null)
    {
        measurement = default;
        if (trackingImagesManager == null || !trackingImagesManager.IsObservationHoleTracked)
        {
            return false;
        }

        Transform markerTrans = trackingImagesManager.ObservationHoleTransform;
        if (markerTrans == null) return false;

        Camera cam = targetCamera != null ? targetCamera : Camera.main;
        if (cam == null)
        {
            cam = FindAnyObjectByType<Camera>();
        }
        if (cam == null) return false;

        measurement = RelativeAngleCalculator.Measure(markerTrans, cam.transform.position);
        return true;
    }

    /// <summary>
    /// 大謎の現在の Step に対する SCAN（正誤判定）を実行する
    /// 正解なら Step を前進させ、結果を ScanEvaluated イベントで通知する
    /// </summary>
    public ScanResult TryScanFinalPuzzle(Camera targetCamera = null)
    {
        var result = new ScanResult
        {
            Success = false,
            TargetStep = currentState.FinalPuzzleStep <= 0 ? 1 : (currentState.FinalPuzzleStep < 3 ? currentState.FinalPuzzleStep + 1 : 3),
            CurrentFilter = currentState.CurrentFilter
        };

        if (currentState.Phase != GamePhase.Interference || !currentState.FinalPuzzleUnlocked)
        {
            result.Message = "大謎フェーズではありません（未解放または干渉未解除）。";
            ScanEvaluated?.Invoke(result);
            return result;
        }

        if (substancePresenter != null && (!substancePresenter.IsOpeningComplete || substancePresenter.IsPeeling))
        {
            result.Message = "演出が終わるまでお待ちください。";
            ScanEvaluated?.Invoke(result);
            return result;
        }

        if (currentState.FinalPuzzleStep >= 3)
        {
            if (!currentState.CoordinatesRevealed)
            {
                result.Message = "Step 3 完了通知をサーバーへ再送信しています。承認をお待ちください...";
                result.Success = true;
                // 指摘3対応: 未受理通知を再送
                FinalPuzzleCompleted?.Invoke();
            }
            else
            {
                result.Message = "大謎はすでに完了しています（Step 3 達成・座標解禁済み）。";
                result.Success = true;
            }
            ScanEvaluated?.Invoke(result);
            return result;
        }

        // 次に進むべき目標 Step (1, 2, 3)
        int targetStep = currentState.FinalPuzzleStep + 1;
        result.TargetStep = targetStep;

        MarkerFilter requiredFilter;
        float targetYaw;
        float targetElevation = 45f;
        float yawTolerance = 15f;
        float elevationTolerance = 12f;

        switch (targetStep)
        {
            case 1:
                requiredFilter = MarkerFilter.Blue;
                targetYaw = 90f;
                break;
            case 2:
                requiredFilter = MarkerFilter.Red;
                targetYaw = 135f;
                break;
            case 3:
                requiredFilter = MarkerFilter.Purple;
                targetYaw = 210f;
                break;
            default:
                result.Message = "無効な Step です。";
                ScanEvaluated?.Invoke(result);
                return result;
        }

        result.RequiredFilter = requiredFilter;
        result.TargetYaw = targetYaw;
        result.TargetElevation = targetElevation;
        result.FilterMatched = (currentState.CurrentFilter == requiredFilter);

        if (!TryGetAngleMeasurement(out var measurement, targetCamera))
        {
            result.Message = "床面の観測孔マーカー（Earth）が認識されていません。マーカーを映してください。";
            ScanEvaluated?.Invoke(result);
            return result;
        }

        result.CurrentYaw = measurement.AzimuthDeg;
        result.CurrentElevation = measurement.ElevationDeg;
        result.AngleMatched = RelativeAngleCalculator.IsAngleWithinTolerance(measurement, targetYaw, yawTolerance, targetElevation, elevationTolerance);

        if (!result.FilterMatched && !result.AngleMatched)
        {
            result.Message = $"フィルターと角度の両方が一致しません。\n必要: {requiredFilter} / Yaw {targetYaw:F0}° (現在: {currentState.CurrentFilter} / Yaw {measurement.AzimuthDeg:F1}°)";
        }
        else if (!result.FilterMatched)
        {
            result.Message = $"フィルターが一致しません。\n必要: {requiredFilter} (現在: {currentState.CurrentFilter})";
        }
        else if (!result.AngleMatched)
        {
            result.Message = $"観測角度が一致しません。\n目標: Yaw {targetYaw:F0}° / Elev {targetElevation:F0}° (現在: Yaw {measurement.AzimuthDeg:F1}° / Elev {measurement.ElevationDeg:F1}°)";
        }
        else
        {
            // 正解！Step を進める
            result.Success = true;
            result.Message = $"Step {targetStep} SCAN 成功！";
            SetFinalPuzzleStep(targetStep);
        }

        ScanEvaluated?.Invoke(result);
        return result;
    }

    /// <summary>
    /// 大謎完了時、保持済みの固定座標の表示を解禁する
    /// </summary>
    public void RevealCoordinates()
    {
        hasSentFinalPuzzleCompletion = true;
        var target = currentState.Clone();
        target.CoordinatesRevealed = true;
        ApplyState(target);
    }

    /// <summary>
    /// サーバーから大謎完了が拒否された場合、送信フラグを解除して再スキャン・再送を可能にする
    /// </summary>
    public void OnFinalPuzzleCompletionRejected()
    {
        hasSentFinalPuzzleCompletion = false;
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

    public void CompleteStopWave()
    {
        StopWaveCompleted?.Invoke();
        SetGameCleared(DateTimeOffset.UtcNow.ToString("o"));
    }

    public void SetGameCleared(string clearedAt = null)
    {
        string timestamp = !string.IsNullOrEmpty(clearedAt) ? clearedAt : DateTimeOffset.UtcNow.ToString("o");
        var target = currentState.Clone();
        target.Phase = GamePhase.Finished;
        target.GameClearedAt = timestamp;
        ApplyState(target);
        GameCleared?.Invoke(timestamp);
    }

    private void HandleStopWaveState(ArGameState state)
    {
        var now = DateTimeOffset.UtcNow;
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
            if (state.Phase != GamePhase.Finished)
            {
                CompleteStopWave();
            }
        }
    }

    private System.Collections.IEnumerator WaitAndPlayStopWave(DateTimeOffset startedAt, string endsAtStr)
    {
        while (DateTimeOffset.UtcNow < startedAt)
        {
            double remainingSeconds = (startedAt - DateTimeOffset.UtcNow).TotalSeconds;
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
            while (DateTimeOffset.UtcNow < endsAt)
            {
                yield return new WaitForSecondsRealtime(0.1f);
            }
            CompleteStopWave();
        }
        else
        {
            CompleteStopWave();
        }
    }

    public void ResetToInitialSessionState()
    {
        appliedOverrideIds.Clear();
        hasSentFinalPuzzleCompletion = false;
        if (stopWaveWaitCoroutine != null)
        {
            StopCoroutine(stopWaveWaitCoroutine);
            stopWaveWaitCoroutine = null;
        }
        stopWavePresenter?.ResetVisuals();
        finaleResultPresenter?.ResetVisuals();
        if (trackingImagesManager != null)
        {
            trackingImagesManager.ResetAll();
        }

        var target = new ArGameState
        {
            Assigned = currentState.Assigned,
            SessionId = currentState.SessionId,
            TeamId = currentState.TeamId,
            Phase = GamePhase.None
        };
        ApplyState(target);
        buttonGamePhaseManager?.OnSessionReset();
        SessionReset?.Invoke();
    }

    public void ResetForNewSession(string sessionId, string teamId)
    {
        if (stopWaveWaitCoroutine != null)
        {
            StopCoroutine(stopWaveWaitCoroutine);
            stopWaveWaitCoroutine = null;
        }
        hasSentFinalPuzzleCompletion = false;

        stopWavePresenter?.ResetVisuals();
        finaleResultPresenter?.ResetVisuals();

        var target = new ArGameState
        {
            Assigned = true,
            SessionId = sessionId,
            TeamId = teamId,
            Phase = GamePhase.None
        };
        ApplyState(target);
        buttonGamePhaseManager?.OnSessionReset();
        SessionReset?.Invoke();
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
