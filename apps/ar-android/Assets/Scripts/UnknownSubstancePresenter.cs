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
    private Coroutine activeAnimationCoroutine;
    private int lastFinalPuzzleStep = 0;

    // PR #35 新演出用ステート
    private float currentSmallPuzzleGlow = 0f;
    private float step3RevealProgress = 0f;
    private bool isStopWaveFading = false;
    private float stopWaveFadeElapsed = 0f;
    private GameManagerScript cachedGameManager;
    private Camera cachedCamera;

    private static readonly int NoiseAmountProp = Shader.PropertyToID("_NoiseAmount");
    private static readonly int FilterModeProp = Shader.PropertyToID("_FilterMode");
    private static readonly int FilterBlendProp = Shader.PropertyToID("_FilterBlend");
    private static readonly int PeelAProp = Shader.PropertyToID("_PeelA");
    private static readonly int PeelBProp = Shader.PropertyToID("_PeelB");
    private static readonly int PeelGlowProp = Shader.PropertyToID("_PeelGlow");
    private static readonly int YawAProp = Shader.PropertyToID("_YawA");
    private static readonly int YawBProp = Shader.PropertyToID("_YawB");
    private static readonly int YawCProp = Shader.PropertyToID("_YawC");
    private static readonly int ElevationDegProp = Shader.PropertyToID("_ElevationDeg");
    private static readonly int ConstellationEmissionProp = Shader.PropertyToID("_ConstellationEmission");
    private static readonly int SmallPuzzleGlowProp = Shader.PropertyToID("_SmallPuzzleGlow");
    private static readonly int Step3ProgressProp = Shader.PropertyToID("_Step3Progress");
    private static readonly int ScreenCenterUVProp = Shader.PropertyToID("_ScreenCenterUV");
    private static readonly int ScreenColorRadiusProp = Shader.PropertyToID("_ScreenColorRadius");

    private void Awake()
    {
        if (bismuthRenderer != null)
        {
            bismuthMaterial = bismuthRenderer.material;
            UpdateProjectorAngles();
        }
    }

    public void UpdateProjectorAngles()
    {
        if (bismuthMaterial == null) return;
        bismuthMaterial.SetFloat(YawAProp, yawA);
        bismuthMaterial.SetFloat(YawBProp, yawB);
        bismuthMaterial.SetFloat(YawCProp, yawC);
        bismuthMaterial.SetFloat(ElevationDegProp, elevation);
    }

    private void Update()
    {
        if (bismuthMaterial == null) return;

        // 1. スクリーン空間の中心投影 (PR #35: 初回着色同心円展開の起点)
        if (cachedCamera == null) cachedCamera = Camera.main;
        if (cachedCamera != null)
        {
            Vector3 centerWS = transform.position;
            Vector3 viewportPos = cachedCamera.WorldToViewportPoint(centerWS);
            if (viewportPos.z > 0)
            {
                bismuthMaterial.SetVector(ScreenCenterUVProp, new Vector4(viewportPos.x, viewportPos.y, 0, 0));
            }
        }

        // 2. 小謎正解方向（Yaw 210°付近・仰角不問）の赤強発光演出 (PR #35)
        if (cachedGameManager == null) cachedGameManager = Object.FindAnyObjectByType<GameManagerScript>();
        if (cachedGameManager != null)
        {
            var state = cachedGameManager.CurrentState;
            float targetGlow = 0f;

            // Step 1未着手（小謎フェーズ）かつ RED フィルター装着時
            if (state.FinalPuzzleStep == 0 && state.CurrentFilter == MarkerFilter.Red)
            {
                if (cachedGameManager.TryGetAngleMeasurement(out var angle, cachedCamera))
                {
                    // 方位 210° との誤差判定（仰角45°は条件としない）
                    float bearing = (angle.AzimuthDeg % 360f + 360f) % 360f;
                    float delta = Mathf.Abs(bearing - 210f);
                    float az = Mathf.Min(delta, 360f - delta);

                    // 4度以内なら1.0、4〜12度で滑らかに0.0へ減衰
                    float p = Mathf.Clamp01((az - 4f) / 8f);
                    targetGlow = 1f - p * p * (3f - 2f * p);
                }
            }

            // スムージング補間 (点灯0.18s / 消灯0.35s)
            float tau = targetGlow > currentSmallPuzzleGlow ? 0.18f : 0.35f;
            currentSmallPuzzleGlow += (targetGlow - currentSmallPuzzleGlow) * (1f - Mathf.Exp(-Time.deltaTime / tau));
            bismuthMaterial.SetFloat(SmallPuzzleGlowProp, currentSmallPuzzleGlow);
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
                isStopWaveFading = false;
                bismuthMaterial.SetFloat(ConstellationEmissionProp, 0f);
                bismuthMaterial.SetFloat(Step3ProgressProp, 0f);
            }
        }
    }

    /// <summary>
    /// ゲーム状態 (ArGameState) の変更を受け取り、採用演出タイムラインに基づきビジュアルを同期する
    /// </summary>
    public void ApplyState(ArGameState state)
    {
        if (bismuthMaterial == null && bismuthRenderer != null)
        {
            bismuthMaterial = bismuthRenderer.material;
            UpdateProjectorAngles();
        }
        if (bismuthMaterial == null) return;

        // フィルター更新 (0:None, 1:Blue, 2:Red, 3:Purple)
        float mode = state.CurrentFilter switch
        {
            MarkerFilter.Blue => 1.0f,
            MarkerFilter.Red => 2.0f,
            MarkerFilter.Purple => 3.0f,
            _ => 0.0f
        };
        bismuthMaterial.SetFloat(FilterModeProp, mode);

        // 干渉フェーズ (ノイズ妨害)
        if (state.Phase == GamePhase.Interference && !state.InterferenceCleared)
        {
            bismuthMaterial.SetFloat(NoiseAmountProp, 1.0f);
        }
        else
        {
            bismuthMaterial.SetFloat(NoiseAmountProp, 0.0f);
        }

        // 大謎の剥離進捗と星座発光
        if (state.FinalPuzzleUnlocked)
        {
            // ステップ前進時に剥離＆光粒子アニメーションを自動再生 (E22)
            if (state.FinalPuzzleStep > lastFinalPuzzleStep)
            {
                if (state.FinalPuzzleStep == 1 || state.FinalPuzzleStep == 2)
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
                bismuthMaterial.SetFloat(PeelAProp, state.FinalPuzzleStep >= 1 ? 1.0f : 0.0f);
                bismuthMaterial.SetFloat(PeelBProp, state.FinalPuzzleStep >= 2 ? 1.0f : 0.0f);
                bismuthMaterial.SetFloat(PeelGlowProp, 0.0f);
                if (peelParticles != null) peelParticles.Stop();
            }

            lastFinalPuzzleStep = state.FinalPuzzleStep;

            // Step 3 (65〜100%) の星間光パルス・内部散乱演出進行度 (PR #35)
            if (state.FinalPuzzleStep >= 2)
            {
                step3RevealProgress = state.FinalPuzzleStep >= 3 ? 1.0f : 0.65f;
            }
            else
            {
                step3RevealProgress = 0f;
            }
            bismuthMaterial.SetFloat(Step3ProgressProp, step3RevealProgress);

            if (state.FinalPuzzleStep >= 3 || state.CoordinatesRevealed)
            {
                if (!isStopWaveFading)
                {
                    bismuthMaterial.SetFloat(ConstellationEmissionProp, 1.0f);
                }
            }
            else
            {
                bismuthMaterial.SetFloat(ConstellationEmissionProp, 0.0f);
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

        // 停止波発信フェーズ検知 (停止波HUD展開開始で0.32秒フェード開始)
        if (state.Phase == GamePhase.FinalTransmission)
        {
            if (!isStopWaveFading && bismuthMaterial.GetFloat(ConstellationEmissionProp) > 0.01f)
            {
                isStopWaveFading = true;
                stopWaveFadeElapsed = 0f;
            }
        }
    }

    /// <summary>
    /// 中謎正解時の干渉除去演出 (E14: 清掃波によるノイズ消去)
    /// </summary>
    public void PlayNoiseRemovalAnimation(System.Action onComplete = null)
    {
        if (activeAnimationCoroutine != null) StopCoroutine(activeAnimationCoroutine);
        activeAnimationCoroutine = StartCoroutine(CoNoiseRemoval(onComplete));
    }

    private IEnumerator CoNoiseRemoval(System.Action onComplete)
    {
        float duration = 2.5f;
        float elapsed = 0f;
        while (elapsed < duration)
        {
            elapsed += Time.deltaTime;
            float t = Mathf.Clamp01(elapsed / duration);
            if (bismuthMaterial != null)
            {
                bismuthMaterial.SetFloat(NoiseAmountProp, 1.0f - t);
            }
            yield return null;
        }

        if (bismuthMaterial != null) bismuthMaterial.SetFloat(NoiseAmountProp, 0.0f);
        activeAnimationCoroutine = null;
        onComplete?.Invoke();
    }

    /// <summary>
    /// 大謎 Step クリア時の剥離＆光粒子散乱演出 (E22)
    /// </summary>
    public void PlayPeelAnimation(int step, System.Action onComplete = null)
    {
        if (activeAnimationCoroutine != null) StopCoroutine(activeAnimationCoroutine);
        activeAnimationCoroutine = StartCoroutine(CoPeel(step, onComplete));
    }

    private IEnumerator CoPeel(int step, System.Action onComplete)
    {
        float duration = 2.0f;
        float elapsed = 0f;

        // パーティクル放出開始
        if (peelParticles != null)
        {
            peelParticles.Play();
        }

        while (elapsed < duration)
        {
            elapsed += Time.deltaTime;
            float t = Mathf.Clamp01(elapsed / duration);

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
            }

            yield return null;
        }

        if (bismuthMaterial != null)
        {
            if (step == 1) bismuthMaterial.SetFloat(PeelAProp, 1.0f);
            if (step == 2) bismuthMaterial.SetFloat(PeelBProp, 1.0f);
            bismuthMaterial.SetFloat(PeelGlowProp, 0.0f);
        }

        if (peelParticles != null)
        {
            peelParticles.Stop();
        }

        activeAnimationCoroutine = null;
        onComplete?.Invoke();
    }
}
