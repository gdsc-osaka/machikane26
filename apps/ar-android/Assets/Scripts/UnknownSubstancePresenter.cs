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

            if (state.FinalPuzzleStep >= 3 || state.CoordinatesRevealed)
            {
                bismuthMaterial.SetFloat(ConstellationEmissionProp, 1.0f);
            }
            else
            {
                bismuthMaterial.SetFloat(ConstellationEmissionProp, 0.0f);
            }
        }
        else
        {
            lastFinalPuzzleStep = 0;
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
