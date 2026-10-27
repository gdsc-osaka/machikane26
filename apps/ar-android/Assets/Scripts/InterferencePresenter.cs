using System;
using System.Collections;
using UnityEngine;
using UnityEngine.UI;
using GameState;

public class InterferencePresenter : MonoBehaviour
{
    [Header("UI Overlay")]
    [SerializeField]
    private RawImage overlayImage;

    [SerializeField]
    private Material interferenceMaterial;

    private GameManagerScript gameManager;
    private Coroutine clearingCoroutine;
    private float interferenceElapsed = 0f;
    private int currentMode = 0; // 0: Off, 1: Active, 2: Clearing

    private static readonly int ModeProp = Shader.PropertyToID("_Mode");
    private static readonly int ElapsedProp = Shader.PropertyToID("_Elapsed");
    private static readonly int CenterProp = Shader.PropertyToID("_Center");
    private static readonly int IntensityProp = Shader.PropertyToID("_Intensity");

    public void Init(GameManagerScript gm)
    {
        gameManager = gm;

        if (overlayImage == null)
        {
            overlayImage = GetComponent<RawImage>();
        }

        if (interferenceMaterial == null && overlayImage != null)
        {
            interferenceMaterial = overlayImage.material;
        }

        if (gameManager != null)
        {
            gameManager.StateChanged -= OnStateChanged;
            gameManager.StateChanged += OnStateChanged;
            ApplyState(gameManager.CurrentState);
        }
    }

    private void Update()
    {
        if (interferenceMaterial == null) return;

        if (currentMode == 1)
        {
            interferenceElapsed += Time.deltaTime;
            interferenceMaterial.SetFloat(ElapsedProp, interferenceElapsed);

            // 観測孔マーカーが存在すればその画面位置を中心とし、なければ画面中心 (0.5, 0.5)
            Vector4 center = new Vector4(0.5f, 0.5f, 0, 0);
            if (gameManager != null && gameManager.TrackingImages != null && gameManager.TrackingImages.IsObservationHoleTracked)
            {
                var trans = gameManager.TrackingImages.ObservationHoleTransform;
                Camera cam = Camera.main;
                if (trans != null && cam != null)
                {
                    Vector3 vp = cam.WorldToViewportPoint(trans.position);
                    if (vp.z > 0)
                    {
                        center = new Vector4(vp.x, vp.y, 0, 0);
                    }
                }
            }
            interferenceMaterial.SetVector(CenterProp, center);
        }
    }

    private void OnStateChanged(ArGameState state)
    {
        ApplyState(state);
    }

    public void ApplyState(ArGameState state)
    {
        if (state == null || interferenceMaterial == null) return;

        if (state.Phase == GamePhase.Interference && !state.InterferenceCleared)
        {
            // 干渉ノイズ妨害フェーズ
            if (currentMode != 1)
            {
                if (clearingCoroutine != null)
                {
                    StopCoroutine(clearingCoroutine);
                    clearingCoroutine = null;
                }
                currentMode = 1;
                interferenceElapsed = 0f;
                interferenceMaterial.SetFloat(ModeProp, 1.0f);
                interferenceMaterial.SetFloat(ElapsedProp, 0f);
                if (overlayImage != null) overlayImage.gameObject.SetActive(true);
            }
        }
        else if (state.Phase == GamePhase.Interference && state.InterferenceCleared && !state.FinalPuzzleUnlocked)
        {
            // 中謎正解直後: 清掃波除去アニメーション
            if (currentMode != 2 && clearingCoroutine == null)
            {
                clearingCoroutine = StartCoroutine(CoClearingWave());
            }
        }
        else
        {
            // それ以外のフェーズでは完全にオフ
            if (clearingCoroutine != null)
            {
                StopCoroutine(clearingCoroutine);
                clearingCoroutine = null;
            }
            currentMode = 0;
            interferenceMaterial.SetFloat(ModeProp, 0.0f);
            if (overlayImage != null) overlayImage.gameObject.SetActive(false);
        }
    }

    /// <summary>
    /// E14: 清掃波による全画面ノイズ消去アニメーション (約3.5秒)
    /// </summary>
    private IEnumerator CoClearingWave()
    {
        currentMode = 2;
        if (overlayImage != null) overlayImage.gameObject.SetActive(true);

        float duration = 3.6f;
        float elapsed = 0f;

        // 中心位置の取得
        Vector4 center = new Vector4(0.5f, 0.5f, 0, 0);
        if (gameManager != null && gameManager.TrackingImages != null && gameManager.TrackingImages.IsObservationHoleTracked)
        {
            var trans = gameManager.TrackingImages.ObservationHoleTransform;
            Camera cam = Camera.main;
            if (trans != null && cam != null)
            {
                Vector3 vp = cam.WorldToViewportPoint(trans.position);
                if (vp.z > 0) center = new Vector4(vp.x, vp.y, 0, 0);
            }
        }
        interferenceMaterial.SetVector(CenterProp, center);
        interferenceMaterial.SetFloat(ModeProp, 2.0f);

        while (elapsed < duration)
        {
            elapsed += Time.deltaTime;
            interferenceMaterial.SetFloat(ElapsedProp, elapsed);
            yield return null;
        }

        // 清掃完了
        currentMode = 0;
        interferenceMaterial.SetFloat(ModeProp, 0.0f);
        if (overlayImage != null) overlayImage.gameObject.SetActive(false);
        clearingCoroutine = null;

        // ノイズ除去完了通知 (AR -> Server) および大謎アンロック
        if (gameManager != null && !gameManager.CurrentState.FinalPuzzleUnlocked)
        {
            gameManager.NotifyInterferenceRemovalPresented();
            gameManager.SetFinalPuzzleUnlocked(true);
        }
    }

    private void OnDestroy()
    {
        if (gameManager != null)
        {
            gameManager.StateChanged -= OnStateChanged;
        }
    }
}
