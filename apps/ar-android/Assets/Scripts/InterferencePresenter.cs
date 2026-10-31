using System;
using System.Collections;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.Rendering.Universal;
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
    private Material runtimeMaterial;
    private float interferenceElapsed = 0f;
    private int currentMode = 0; // 0: Off, 1: Active, 2: Clearing

    public int CurrentMode => currentMode;
    public bool IsClearing => currentMode == 2 || clearingCoroutine != null;

    private static readonly int ModeProp = Shader.PropertyToID("_Mode");
    private static readonly int ElapsedProp = Shader.PropertyToID("_Elapsed");
    private static readonly int CenterProp = Shader.PropertyToID("_Center");
    private static readonly int IntensityProp = Shader.PropertyToID("_Intensity");

    private void Awake()
    {
        EnsureOverlayReference();
        if (Application.isPlaying && interferenceMaterial != null)
        {
            // Per-frame animation parameters must not overwrite the project asset.
            runtimeMaterial = new Material(interferenceMaterial);
            interferenceMaterial = runtimeMaterial;
            if (overlayImage != null) overlayImage.material = runtimeMaterial;
        }
        EnsureSceneColor();
    }

    private void EnsureSceneColor()
    {
        if (Camera.main == null) return;
        // Sample the rendered AR camera + opaque geometry, never RawImage's white default.
        Camera.main.GetUniversalAdditionalCameraData().requiresColorTexture = true;
    }

    private void EnsureOverlayReference()
    {
        if (overlayImage == null)
        {
            overlayImage = GetComponentInChildren<RawImage>(true);
            if (overlayImage == null)
            {
                overlayImage = GetComponent<RawImage>();
            }
        }

        if (interferenceMaterial == null && overlayImage != null)
        {
            interferenceMaterial = overlayImage.material;
        }
    }

    public void Init(GameManagerScript gm)
    {
        gameManager = gm;
        EnsureOverlayReference();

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
        if (currentMode != 0) EnsureSceneColor();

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
        if (state == null) return;
        EnsureOverlayReference();
        if (interferenceMaterial == null) return;

        if (state.Phase == GamePhase.Interference && !state.InterferenceCleared)
        {
            // 干渉ノイズ妨害フェーズ
            // コントローラー本体が非アクティブならアクティブ化
            if (!gameObject.activeSelf)
            {
                gameObject.SetActive(true);
            }

            if (currentMode != 1)
            {
                if (clearingCoroutine != null)
                {
                    StopCoroutine(clearingCoroutine);
                    clearingCoroutine = null;
                }
                if (overlayImage != null) overlayImage.enabled = true;
                currentMode = 1;
                interferenceElapsed = 0f;
                interferenceMaterial.SetFloat(ModeProp, 1.0f);
                interferenceMaterial.SetFloat(ElapsedProp, 0f);
                if (overlayImage != null && !overlayImage.gameObject.activeSelf)
                {
                    overlayImage.gameObject.SetActive(true);
                }
            }
        }
        else if (state.Phase == GamePhase.Interference && state.InterferenceCleared && !state.FinalPuzzleUnlocked)
        {
            // 中謎正解直後、または解除済みスナップショットからの初回同期・再接続: 清掃波除去アニメーション
            // コントローラー本体が非アクティブならアクティブ化してコルーチン起動を保証 (PR #64 コメント[9]対応)
            if (!gameObject.activeSelf)
            {
                gameObject.SetActive(true);
            }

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
            // コントローラー自身は生存させ、表示オーバーレイのみ非表示にする
            if (overlayImage != null && overlayImage.gameObject != gameObject)
            {
                overlayImage.gameObject.SetActive(false);
            }
            else if (overlayImage != null && overlayImage.gameObject == gameObject)
            {
                // 同一オブジェクトの場合は Enabled を切るか、フェーズ外なので非表示化
                overlayImage.enabled = false;
            }
        }
    }

    /// <summary>
    /// E14: 清掃波による全画面ノイズ消去アニメーション (約3.5秒)
    /// </summary>
    private IEnumerator CoClearingWave()
    {
        currentMode = 2;
        if (overlayImage != null)
        {
            overlayImage.enabled = true;
            if (!overlayImage.gameObject.activeSelf)
            {
                overlayImage.gameObject.SetActive(true);
            }
        }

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
        if (overlayImage != null && overlayImage.gameObject != gameObject)
        {
            overlayImage.gameObject.SetActive(false);
        }
        else if (overlayImage != null)
        {
            overlayImage.enabled = false;
        }
        clearingCoroutine = null;

        // ノイズ除去完了通知 (AR -> Server)
        // 大謎の解放は Server の受理結果 (INTERFERENCE_REMOVAL_PRESENTED_RESULT / STATE_SYNC) を待って反映する (PR #64 コメント[10]対応: ローカル先行解放の廃止)
        if (gameManager != null && !gameManager.CurrentState.FinalPuzzleUnlocked)
        {
            gameManager.NotifyInterferenceRemovalPresented();
        }
    }

    private void OnDestroy()
    {
        if (gameManager != null)
        {
            gameManager.StateChanged -= OnStateChanged;
        }
        if (runtimeMaterial != null) Destroy(runtimeMaterial);
    }
}
