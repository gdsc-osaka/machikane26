using System.Collections;
using UnityEngine;
using GameState;

public class UnknownSubstancePresenter : MonoBehaviour
{
    [Header("Renderers & Materials")]
    [SerializeField]
    private MeshRenderer bismuthRenderer;

    [SerializeField]
    private MeshRenderer cavityRenderer;

    [Header("Particles")]
    [SerializeField]
    private ParticleSystem peelParticles;

    [Header("Angle Presets (Default: Production Final Angles)")]
    [Tooltip("Step 1 (青) の投影方位角")]
    public float yawA = 90f;

    [Tooltip("Step 2 (赤) の投影方位角")]
    public float yawB = 135f;

    [Tooltip("Step 3 (紫) の投影方位角")]
    public float yawC = 210f;

    [Tooltip("投影仰角")]
    public float elevation = 45f;

    private Material bismuthMaterial;
    private Material cavityMaterial;
    private Coroutine activeAnimationCoroutine;
    private int lastFinalPuzzleStep = 0;

    // PR #35 新演出用ステート
    private float currentSmallPuzzleGlow = 0f;
    private float step3RevealProgress = 0f;
    private bool isStopWaveFading = false;
    private float stopWaveFadeElapsed = 0f;
    private GameManagerScript cachedGameManager;
    private Camera cachedCamera;

    // Stop-wave completion suppresses the chart; the mineral remains dark.
    private bool isStabilized = false;

    // オフライン演出・共鳴・小謎強発光ステート
    private bool prevInterferenceCleared = false;
    private bool prevFinalPuzzleUnlocked = false;
    private float currentHotGlow = 0f;
    private float observationYaw = 0f;
    private float observationElevation = 0f;
    private float projectionDistance = 1.1f;
    private float interferenceElapsed;
    private float openingElapsed = 6.5f;
    private bool isObservationPoseValid = false;
    private int currentOfflineMode = 0;
    private bool isPeeling = false;
    private Coroutine resonanceCoroutine;
    private bool hasAppliedState;
    private ArGameState pendingVisualState;
    private string visualSessionId;
    private string visualTeamId;
    private bool identificationSuppressed;
    private bool coordinatesAccepted;
    private MarkerFilter appliedFilter;
    private float identificationElapsed;

    // Shared with the progress gauge: 65–100% and star ignition finish together.
    public const float FinalScanDuration = 2.8f;
    public bool IsPeeling => isPeeling;
    public bool IsOpeningComplete => openingElapsed >= 6.5f;

    private static readonly int NoiseAmountProp = Shader.PropertyToID("_NoiseAmount");
    private static readonly int FilterModeProp = Shader.PropertyToID("_FilterMode");
    private static readonly int FilterBlendProp = Shader.PropertyToID("_FilterBlend");
    private static readonly int PeelAProp = Shader.PropertyToID("_PeelA");
    private static readonly int PeelBProp = Shader.PropertyToID("_PeelB");
    private static readonly int PeelGlowProp = Shader.PropertyToID("_PeelGlow");
    private static readonly int PeelColorProp = Shader.PropertyToID("_PeelColor");
    private static readonly int OpeningTimeProp = Shader.PropertyToID("_OpeningTime");
    private static readonly int IncomingFilterProp = Shader.PropertyToID("_IncomingFilter");
    private static readonly int FilmExtentProp = Shader.PropertyToID("_FilmExtent");
    private static readonly int FilmFillProp = Shader.PropertyToID("_FilmFill");
    private static readonly int YawAProp = Shader.PropertyToID("_YawA");
    private static readonly int YawBProp = Shader.PropertyToID("_YawB");
    private static readonly int YawCProp = Shader.PropertyToID("_YawC");
    private static readonly int ElevationDegProp = Shader.PropertyToID("_ElevationDeg");
    private static readonly int ProjectorDistanceProp = Shader.PropertyToID("_SubstanceProjectorDistance");
    private static readonly int ConstellationEmissionProp = Shader.PropertyToID("_ConstellationEmission");
    private static readonly int SmallPuzzleGlowProp = Shader.PropertyToID("_SmallPuzzleGlow");
    private static readonly int Step3ProgressProp = Shader.PropertyToID("_Step3Progress");
    private static readonly int ScreenCenterUVProp = Shader.PropertyToID("_ScreenCenterUV");
    private static readonly int ScreenColorRadiusProp = Shader.PropertyToID("_ScreenColorRadius");
    private static readonly int OfflineModeProp = Shader.PropertyToID("_OfflineMode");
    private static readonly int EffectTimeProp = Shader.PropertyToID("_EffectTime");
    private static readonly int HotGlowProp = Shader.PropertyToID("_HotGlow");

    private void Awake()
    {
        if (Application.isPlaying) openingElapsed = 0f;
        if (bismuthRenderer != null)
        {
            bismuthMaterial = Application.isPlaying ? bismuthRenderer.material : bismuthRenderer.sharedMaterial;
            UpdateProjectorAngles();
        }
        if (cavityRenderer != null)
            cavityMaterial = Application.isPlaying ? cavityRenderer.material : cavityRenderer.sharedMaterial;
        UpdateOpeningMaterials();
    }

    private void OnEnable()
    {
        if (pendingVisualState == null) return;
        var state = pendingVisualState;
        pendingVisualState = null;
        ApplyState(state);
    }

    private void OnDisable()
    {
        if (!Application.isPlaying) return;
        if (cachedGameManager != null) pendingVisualState = cachedGameManager.CurrentState;
        if (activeAnimationCoroutine != null) StopCoroutine(activeAnimationCoroutine);
        if (resonanceCoroutine != null) StopCoroutine(resonanceCoroutine);
        activeAnimationCoroutine = resonanceCoroutine = null;
        isPeeling = false;
        hasAppliedState = false;
    }

    private void UpdateOpeningMaterials()
    {
        bismuthMaterial?.SetFloat(OpeningTimeProp, openingElapsed);
        cavityMaterial?.SetFloat(OpeningTimeProp, openingElapsed);
    }

    public void UpdateProjectorAngles()
    {
        if (bismuthMaterial == null) return;
        bismuthMaterial.SetFloat(YawAProp, yawA);
        bismuthMaterial.SetFloat(YawBProp, yawB);
        bismuthMaterial.SetFloat(YawCProp, yawC);
        bismuthMaterial.SetFloat(ElevationDegProp, elevation);
        bismuthMaterial.SetFloat(ProjectorDistanceProp, projectionDistance);
    }

    public void SetObservationAngles(float yaw, float elevation, bool valid)
    {
        observationYaw = yaw;
        observationElevation = elevation;
        isObservationPoseValid = valid;
    }

    public void SetObservationDistance(float distance)
    {
        // Match AdoptedSurface.swift: the floor-origin distance changes the
        // perspective only; the three projector angles remain fixed.
        projectionDistance = float.IsNaN(distance) || float.IsInfinity(distance) || distance <= 0f
            ? 1.1f : Mathf.Clamp(distance, 0.5f, 2.5f);
        if (bismuthMaterial != null)
        {
            bismuthMaterial.SetFloat(ProjectorDistanceProp, projectionDistance);
        }
    }

    public static float FilterIndex(MarkerFilter filter) => filter switch
    {
        MarkerFilter.Blue => 1f,
        MarkerFilter.Red => 2f,
        MarkerFilter.Green => 3f,
        MarkerFilter.Yellow => 4f,
        MarkerFilter.Purple => 5f,
        _ => 0f
    };

    public void SetOpticalFilm(MarkerFilter? filter, float halfExtent, float filledFraction)
    {
        if (bismuthMaterial == null) return;
        bismuthMaterial.SetFloat(IncomingFilterProp, filter.HasValue ? FilterIndex(filter.Value) : -1f);
        bismuthMaterial.SetFloat(FilmExtentProp, Mathf.Clamp01(halfExtent));
        bismuthMaterial.SetFloat(FilmFillProp, Mathf.Clamp01(filledFraction));
    }

    private void Update()
    {
        if (bismuthMaterial == null) return;

        if (openingElapsed < 6.5f)
        {
            openingElapsed = Mathf.Min(6.5f, openingElapsed + Time.deltaTime);
            UpdateOpeningMaterials();
        }

        // 1. スクリーン空間の中心投影 (PR #35: 初回着色同心円展開の起点)
        if (cachedCamera == null) cachedCamera = Camera.main;
        if (cachedCamera != null)
        {
            Vector3 centerWS = bismuthRenderer.bounds.center;
            Vector3 viewportPos = cachedCamera.WorldToViewportPoint(centerWS);
            if (viewportPos.z > 0)
            {
                bismuthMaterial.SetVector(ScreenCenterUVProp, new Vector4(viewportPos.x, viewportPos.y, 0, 0));
            }
        }

        // 2. 小謎正解方向（Yaw 210°付近・仰角不問）の赤強発光演出 (PR #35 / ar-ios 整合)
        if (cachedGameManager == null)
        {
            var gm = Object.FindAnyObjectByType<GameManagerScript>();
            if (gm != null)
            {
                BindGameManager(gm);
            }
        }

        int currentStep = lastFinalPuzzleStep;
        MarkerFilter currentFilter = appliedFilter;

        float targetGlow = 0f;
        bool poseValid = isObservationPoseValid;
        float currentYaw = observationYaw;

        if (!poseValid && cachedGameManager != null && cachedGameManager.TryGetAngleMeasurement(out var angle, cachedCamera))
        {
            poseValid = true;
            currentYaw = angle.AzimuthDeg;
        }

        // Step 1未着手（小謎フェーズ）、未剥離中、REDフィルター装着、通常オフラインモード時
        if (currentStep == 0 && !isPeeling && currentFilter == MarkerFilter.Red && currentOfflineMode == 0 && !isStabilized && poseValid)
        {
            // 方位 210° との誤差判定（仰角は条件としない: ar-ios OfflineVisualTimeline.smallPuzzleGlow 準拠）
            float positiveYaw = (currentYaw % 360f + 360f) % 360f;
            float delta = Mathf.Abs(positiveYaw - 210f);
            float az = Mathf.Min(delta, 360f - delta);

            // 4度以内なら1.0、4〜12度で滑らかに0.0へ減衰
            float p = Mathf.Clamp01((az - 4f) / 8f);
            targetGlow = 1f - p * p * (3f - 2f * p);
        }

        // スムージング補間 (点灯0.18s / 消灯0.35s)
        float tau = targetGlow > currentHotGlow ? 0.18f : 0.35f;
        currentHotGlow += (targetGlow - currentHotGlow) * (1f - Mathf.Exp(-Time.deltaTime / tau));
        currentSmallPuzzleGlow = currentHotGlow;

        bismuthMaterial.SetFloat(HotGlowProp, currentHotGlow);
        bismuthMaterial.SetFloat(SmallPuzzleGlowProp, currentHotGlow);

        if (currentOfflineMode == 1)
        {
            interferenceElapsed += Time.deltaTime;
            bismuthMaterial.SetFloat(EffectTimeProp, interferenceElapsed);
        }

        if (currentOfflineMode == 4 && !isStopWaveFading)
        {
            identificationElapsed += Time.deltaTime;
            bismuthMaterial.SetFloat(EffectTimeProp, identificationElapsed);
        }

        // 3. 停止波HUD展開時の星図同定フェードアウト (PR #35: 0.32秒でフェードし投影停止)
        if (isStopWaveFading)
        {
            stopWaveFadeElapsed += Time.deltaTime;
            float p = Mathf.Clamp01(stopWaveFadeElapsed / 0.32f);
            float opacity = 1f - p * p * (3f - 2f * p);
            bismuthMaterial.SetFloat(ConstellationEmissionProp, opacity);

            if (p >= 1.0f)
            {
                FinishIdentification();
            }
        }

        if (cavityMaterial != null)
        {
            cavityMaterial.SetFloat(OfflineModeProp, bismuthMaterial.GetFloat(OfflineModeProp));
            cavityMaterial.SetFloat(EffectTimeProp, bismuthMaterial.GetFloat(EffectTimeProp));
        }
    }

    private void BindGameManager(GameManagerScript gm)
    {
        if (cachedGameManager != null)
        {
            cachedGameManager.StopWaveStarted -= OnStopWaveStarted;
            cachedGameManager.StopWaveCompleted -= OnStopWaveCompleted;
        }

        cachedGameManager = gm;

        if (cachedGameManager != null)
        {
            cachedGameManager.StopWaveStarted -= OnStopWaveStarted;
            cachedGameManager.StopWaveStarted += OnStopWaveStarted;
            cachedGameManager.StopWaveCompleted -= OnStopWaveCompleted;
            cachedGameManager.StopWaveCompleted += OnStopWaveCompleted;
        }
    }

    /// <summary>
    /// ゲーム状態 (ArGameState) の変更を受け取り、採用演出タイムラインに基づきビジュアルを同期する
    /// </summary>
    public void ApplyState(ArGameState state)
    {
        if (state == null) return;
        if (Application.isPlaying && !isActiveAndEnabled)
        {
            pendingVisualState = state.Clone();
            return;
        }
        if (bismuthMaterial == null && bismuthRenderer != null)
        {
            bismuthMaterial = Application.isPlaying ? bismuthRenderer.material : bismuthRenderer.sharedMaterial;
            UpdateProjectorAngles();
        }
        if (bismuthMaterial == null || state == null) return;

        // Restoring an already advanced session must not replay the first opening.
        if (state.FinalPuzzleStep > 0 || state.CoordinatesRevealed || state.StopWaveEffectStarted || state.Phase == GamePhase.Finished)
        {
            openingElapsed = 6.5f;
            UpdateOpeningMaterials();
        }

        bool restoring = !hasAppliedState || visualSessionId != state.SessionId || visualTeamId != state.TeamId ||
                         (prevFinalPuzzleUnlocked && !state.FinalPuzzleUnlocked);
        if (restoring)
        {
            ResetVisualState();
            visualSessionId = state.SessionId;
            visualTeamId = state.TeamId;
            hasAppliedState = true;
            lastFinalPuzzleStep = state.FinalPuzzleStep;
            prevInterferenceCleared = state.InterferenceCleared;
            prevFinalPuzzleUnlocked = state.FinalPuzzleUnlocked;
            bismuthMaterial.SetFloat(PeelAProp, state.FinalPuzzleStep >= 1 ? 1f : 0f);
            bismuthMaterial.SetFloat(PeelBProp, state.FinalPuzzleStep >= 2 ? 1f : 0f);
        }
        coordinatesAccepted = state.CoordinatesRevealed;
        if (appliedFilter != state.CurrentFilter)
        {
            // A new optical selection ends the previous peel's color handoff.
            bismuthMaterial.SetFloat(PeelColorProp, 0f);
        }
        appliedFilter = state.CurrentFilter;

        // The index follows AdoptedSurface.swift, including green and yellow.
        float mode = FilterIndex(state.CurrentFilter);
        bismuthMaterial.SetFloat(FilterModeProp, mode);

        // 干渉フェーズ (ノイズ妨害および除去演出)
        bool enteringNoiseRemoval = !prevInterferenceCleared && state.InterferenceCleared && !state.FinalPuzzleUnlocked;
        prevInterferenceCleared = state.InterferenceCleared;

        if (enteringNoiseRemoval)
        {
            PlayNoiseRemovalAnimation();
        }
        else if (state.Phase == GamePhase.Interference && !state.InterferenceCleared)
        {
            if (currentOfflineMode != 1) interferenceElapsed = 0f;
            currentOfflineMode = 1;
            bismuthMaterial.SetFloat(NoiseAmountProp, 1.0f);
            bismuthMaterial.SetFloat(OfflineModeProp, 1.0f);
        }
        else if (!enteringNoiseRemoval && activeAnimationCoroutine == null && currentOfflineMode <= 2)
        {
            bismuthMaterial.SetFloat(NoiseAmountProp, 0.0f);
            if (currentOfflineMode == 1 || currentOfflineMode == 2)
            {
                currentOfflineMode = 0;
                bismuthMaterial.SetFloat(OfflineModeProp, 0.0f);
            }
        }

        // 干渉解除直後の共鳴パルス (_OfflineMode = 3, 6.5秒間)
        bool enteringResonance = !prevFinalPuzzleUnlocked && state.FinalPuzzleUnlocked && state.FinalPuzzleStep == 0 && !state.CoordinatesRevealed;
        prevFinalPuzzleUnlocked = state.FinalPuzzleUnlocked;

        if (enteringResonance)
        {
            PlayResonancePulseAnimation();
        }

        // 大謎の剥離進捗と星座発光
        if (state.FinalPuzzleUnlocked)
        {
            // ステップ前進時に剥離＆光粒子アニメーションを自動再生 (E22 / Step 3 イグニッション含む)
            if (state.FinalPuzzleStep > lastFinalPuzzleStep)
            {
                if (!restoring && state.FinalPuzzleStep >= 1 && state.FinalPuzzleStep <= 3)
                {
                    PlayPeelAnimation(state.FinalPuzzleStep);
                }
            }
            else if (state.FinalPuzzleStep < lastFinalPuzzleStep)
            {
                // リセット時
                if (activeAnimationCoroutine != null)
                {
                    StopCoroutine(activeAnimationCoroutine);
                    activeAnimationCoroutine = null;
                }
                isPeeling = false;
                currentOfflineMode = 0;
                bismuthMaterial.SetFloat(OfflineModeProp, 0.0f);
                bismuthMaterial.SetFloat(PeelAProp, state.FinalPuzzleStep >= 1 ? 1.0f : 0.0f);
                bismuthMaterial.SetFloat(PeelBProp, state.FinalPuzzleStep >= 2 ? 1.0f : 0.0f);
                bismuthMaterial.SetFloat(PeelGlowProp, 0.0f);
                if (peelParticles != null) peelParticles.Stop();
            }

            lastFinalPuzzleStep = state.FinalPuzzleStep;

            // The coroutine owns the ignition clock; snapshots must not replace it at t=0.
            if (!isPeeling)
            {
                step3RevealProgress = state.FinalPuzzleStep >= 3 ? 1f : 0f;
                bismuthMaterial.SetFloat(Step3ProgressProp, step3RevealProgress);
                if (state.CoordinatesRevealed && !identificationSuppressed)
                {
                    if (currentOfflineMode != 4) identificationElapsed = 0f;
                    currentOfflineMode = 4;
                    bismuthMaterial.SetFloat(OfflineModeProp, 4f);
                    bismuthMaterial.SetFloat(ConstellationEmissionProp, 1f);
                }
                else if (state.FinalPuzzleStep < 3 && currentOfflineMode != 3)
                {
                    bismuthMaterial.SetFloat(ConstellationEmissionProp, 0f);
                }
            }
        }
        else
        {
            lastFinalPuzzleStep = 0;
            step3RevealProgress = 0f;
            isStopWaveFading = false;
            bismuthMaterial.SetFloat(Step3ProgressProp, 0f);
            if (activeAnimationCoroutine != null)
            {
                StopCoroutine(activeAnimationCoroutine);
                activeAnimationCoroutine = null;
            }
            bismuthMaterial.SetFloat(PeelAProp, 0.0f);
            bismuthMaterial.SetFloat(PeelBProp, 0.0f);
            bismuthMaterial.SetFloat(PeelGlowProp, 0.0f);
            bismuthMaterial.SetFloat(ConstellationEmissionProp, 0.0f);
            if (peelParticles != null) peelParticles.Stop();
        }

        // A scheduled transmission is not the HUD opening yet. Fade at StopWaveStarted.
        if (state.StopWaveEffectStarted && state.GetStopWaveStatus(System.DateTimeOffset.UtcNow, out _) != StopWaveStatus.Pending)
            SuppressIdentification();

        // The adopted native renderer keeps the mineral dark after the HUD handover.
        if (state.Phase == GamePhase.Finished || !string.IsNullOrEmpty(state.GameClearedAt))
        {
            FinishIdentification();
        }
        else
        {
            if (isStabilized && state.Phase != GamePhase.Finished)
            {
                isStabilized = false;
            }
        }
    }

    #region Stop Wave Handover

    private void OnStopWaveStarted(double seekSeconds)
    {
        SuppressIdentification();
        if (seekSeconds >= 0.32)
        {
            FinishIdentification();
            return;
        }
        stopWaveFadeElapsed = Mathf.Max(0f, (float)seekSeconds);
    }

    private void OnStopWaveCompleted()
    {
        FinishIdentification();
    }

    private void FinishIdentification()
    {
        if (activeAnimationCoroutine != null) { StopCoroutine(activeAnimationCoroutine); activeAnimationCoroutine = null; }
        if (resonanceCoroutine != null) { StopCoroutine(resonanceCoroutine); resonanceCoroutine = null; }
        isPeeling = false;
        isStabilized = true;
        identificationSuppressed = true;
        isStopWaveFading = false;
        currentOfflineMode = 7;
        bismuthMaterial?.SetFloat(OfflineModeProp, 7f);
        bismuthMaterial?.SetFloat(ConstellationEmissionProp, 0f);
        bismuthMaterial?.SetFloat(Step3ProgressProp, 0f);
        bismuthMaterial?.SetFloat(NoiseAmountProp, 0f);
        if (peelParticles != null) peelParticles.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
    }

    #endregion

    /// <summary>
    /// 干渉解除直後の共鳴パルス演出 (ar-ios ProductionSession.swift 整合: _OfflineMode = 3, 6.5秒タイムライン)
    /// </summary>
    public void PlayResonancePulseAnimation(System.Action onComplete = null)
    {
        if (activeAnimationCoroutine != null) { StopCoroutine(activeAnimationCoroutine); activeAnimationCoroutine = null; }
        bismuthMaterial?.SetFloat(NoiseAmountProp, 0f);
        if (resonanceCoroutine != null) StopCoroutine(resonanceCoroutine);
        resonanceCoroutine = StartCoroutine(CoResonancePulse(onComplete));
    }

    private IEnumerator CoResonancePulse(System.Action onComplete)
    {
        currentOfflineMode = 3;
        if (bismuthMaterial != null) bismuthMaterial.SetFloat(OfflineModeProp, 3.0f);

        float duration = 6.5f;
        float elapsed = 0f;
        while (elapsed < duration)
        {
            elapsed += Time.deltaTime;
            if (bismuthMaterial != null)
            {
                bismuthMaterial.SetFloat(EffectTimeProp, elapsed);
            }
            yield return null;
        }

        if (currentOfflineMode == 3)
        {
            currentOfflineMode = 0;
            if (bismuthMaterial != null)
            {
                bismuthMaterial.SetFloat(OfflineModeProp, 0.0f);
                bismuthMaterial.SetFloat(EffectTimeProp, 0.0f);
            }
        }
        resonanceCoroutine = null;
        onComplete?.Invoke();
    }

    /// <summary>
    /// 中謎正解時の干渉除去演出 (E14: 清掃波によるノイズ消去, _OfflineMode = 2)
    /// </summary>
    public void PlayNoiseRemovalAnimation(System.Action onComplete = null)
    {
        if (resonanceCoroutine != null) { StopCoroutine(resonanceCoroutine); resonanceCoroutine = null; }
        if (activeAnimationCoroutine != null) StopCoroutine(activeAnimationCoroutine);
        activeAnimationCoroutine = StartCoroutine(CoNoiseRemoval(onComplete));
    }

    private IEnumerator CoNoiseRemoval(System.Action onComplete)
    {
        currentOfflineMode = 2;
        if (bismuthMaterial != null) bismuthMaterial.SetFloat(OfflineModeProp, 2.0f);

        float duration = 3.6f;
        float elapsed = 0f;
        while (elapsed < duration)
        {
            elapsed += Time.deltaTime;
            float t = Mathf.Clamp01(elapsed / duration);
            if (bismuthMaterial != null)
            {
                bismuthMaterial.SetFloat(NoiseAmountProp, 1.0f - t);
                bismuthMaterial.SetFloat(EffectTimeProp, elapsed);
            }
            yield return null;
        }

        if (bismuthMaterial != null)
        {
            bismuthMaterial.SetFloat(NoiseAmountProp, 0.0f);
            bismuthMaterial.SetFloat(OfflineModeProp, 0.0f);
            bismuthMaterial.SetFloat(EffectTimeProp, 0.0f);
        }
        currentOfflineMode = 0;
        activeAnimationCoroutine = null;
        onComplete?.Invoke();
    }

    /// <summary>
    /// 大謎 Step クリア時の剥離＆光粒子散乱演出 (E22 / Step 3 ケンタウルス座イグニッション: _OfflineMode = 6)
    /// </summary>
    public void PlayPeelAnimation(int step, System.Action onComplete = null)
    {
        if (resonanceCoroutine != null) { StopCoroutine(resonanceCoroutine); resonanceCoroutine = null; }
        currentOfflineMode = 0;
        bismuthMaterial?.SetFloat(OfflineModeProp, 0f);
        if (activeAnimationCoroutine != null) StopCoroutine(activeAnimationCoroutine);
        activeAnimationCoroutine = StartCoroutine(CoPeel(step, onComplete));
    }

    private IEnumerator CoPeel(int step, System.Action onComplete)
    {
        isPeeling = true;
        bismuthMaterial?.SetFloat(PeelColorProp, step);
        if (step == 3)
        {
            currentOfflineMode = 6;
            if (bismuthMaterial != null) bismuthMaterial.SetFloat(OfflineModeProp, 6.0f);
        }
        // ProductionPeelTicket holds the first 0.45s, then all three steps
        // advance over the same 2.8s interval as the progress HUD.
        float delay = 0f;
        while (delay < 0.45f)
        {
            delay += Time.deltaTime;
            yield return null;
        }
        float duration = FinalScanDuration;
        float elapsed = 0f;

        // The adopted pool follows the advancing A/B pattern; the final scan
        // has no peel particle pool in the iOS implementation.
        bool adoptedParticles = step <= 2 && AdoptedPeelParticles.Prepare(peelParticles);
        if (step <= 2 && peelParticles != null && !adoptedParticles) peelParticles.Play();

        while (elapsed < duration)
        {
            elapsed += Time.deltaTime;
            float t = Mathf.Clamp01(elapsed / duration);

            if (adoptedParticles)
                AdoptedPeelParticles.Apply(peelParticles, transform, step, t, projectionDistance);

            if (bismuthMaterial != null)
            {
                if (step == 1)
                {
                    bismuthMaterial.SetFloat(PeelAProp, t);
                    bismuthMaterial.SetFloat(PeelGlowProp, Mathf.Sin(t * Mathf.PI) * 2.0f);
                }
                else if (step == 2)
                {
                    bismuthMaterial.SetFloat(PeelBProp, t);
                    bismuthMaterial.SetFloat(PeelGlowProp, Mathf.Sin(t * Mathf.PI) * 2.0f);
                }
                else if (step == 3)
                {
                    bismuthMaterial.SetFloat(EffectTimeProp, elapsed);
                    bismuthMaterial.SetFloat(Step3ProgressProp, t);
                    bismuthMaterial.SetFloat(PeelGlowProp, Mathf.Sin(t * Mathf.PI) * 2.5f);
                }
            }

            yield return null;
        }

        if (bismuthMaterial != null)
        {
            if (step == 1) bismuthMaterial.SetFloat(PeelAProp, 1.0f);
            if (step == 2) bismuthMaterial.SetFloat(PeelBProp, 1.0f);
            if (step == 3)
            {
                currentOfflineMode = coordinatesAccepted && !identificationSuppressed ? 4 : 6;
                identificationElapsed = 0f;
                bismuthMaterial.SetFloat(OfflineModeProp, currentOfflineMode);
                bismuthMaterial.SetFloat(ConstellationEmissionProp, coordinatesAccepted ? 1.0f : 0.0f);
                bismuthMaterial.SetFloat(Step3ProgressProp, 1.0f);
                bismuthMaterial.SetFloat(EffectTimeProp, 0.0f);
            }
            bismuthMaterial.SetFloat(PeelGlowProp, 0.0f);
        }

        if (peelParticles != null) peelParticles.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);

        isPeeling = false;
        activeAnimationCoroutine = null;
        onComplete?.Invoke();
    }

    private void SuppressIdentification()
    {
        if (identificationSuppressed) return;
        identificationSuppressed = true;
        if (activeAnimationCoroutine != null) { StopCoroutine(activeAnimationCoroutine); activeAnimationCoroutine = null; }
        if (resonanceCoroutine != null) { StopCoroutine(resonanceCoroutine); resonanceCoroutine = null; }
        isPeeling = false;
        currentOfflineMode = 5;
        bismuthMaterial.SetFloat(OfflineModeProp, 5f);
        bismuthMaterial.SetFloat(Step3ProgressProp, 0f);
        isStopWaveFading = true;
        stopWaveFadeElapsed = 0f;
    }

    private void ResetVisualState()
    {
        if (resonanceCoroutine != null) StopCoroutine(resonanceCoroutine);
        if (activeAnimationCoroutine != null) StopCoroutine(activeAnimationCoroutine);
        resonanceCoroutine = activeAnimationCoroutine = null;
        identificationSuppressed = isStopWaveFading = isPeeling = isStabilized = false;
        currentOfflineMode = 0;
        currentHotGlow = currentSmallPuzzleGlow = interferenceElapsed = 0f;
        foreach (int prop in new[] {OfflineModeProp, EffectTimeProp, HotGlowProp, SmallPuzzleGlowProp,
            ConstellationEmissionProp, Step3ProgressProp, PeelGlowProp, PeelColorProp, NoiseAmountProp})
            bismuthMaterial?.SetFloat(prop, 0f);
        SetOpticalFilm(null, 0f, 0f);
        if (peelParticles != null) peelParticles.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
    }

    private void OnDestroy()
    {
        ResetVisualState();
        if (cachedGameManager != null)
        {
            cachedGameManager.StopWaveStarted -= OnStopWaveStarted;
            cachedGameManager.StopWaveCompleted -= OnStopWaveCompleted;
        }
        if (bismuthMaterial != null && Application.isPlaying) Destroy(bismuthMaterial);
        if (cavityMaterial != null && Application.isPlaying) Destroy(cavityMaterial);
    }
}
