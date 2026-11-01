using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using GameState;
using TMPro;

/// <summary>
/// E37 ホログラム停止波HUDプレゼンター
/// PR31 採用版演出および E37-v7 原作に準拠し、水平固定HUDの展開、
/// 宇宙船（中央フラグシップ艦＋6基の衛星サブポッド）の集結・旋回照準、
/// 3段リングチャージ、サイトレーザー、白フラッシュ、および
/// マゼンタ停止波ビーム照射と光糸収束アニメーションを統括する。
/// </summary>
public class StopWavePresenter : MonoBehaviour
{
    [Header("Slit & Frame HUD")]
    [SerializeField]
    private RectTransform slitTop;

    [SerializeField]
    private RectTransform slitBottom;

    [SerializeField]
    private Image slitGlowLine;

    [Header("Transform Targets (Shake & Zoom)")]
    [SerializeField]
    private RectTransform presentationRoot;

    [Header("Flash & Beam Effects")]
    [SerializeField]
    private Image whiteFlashOverlay;

    [SerializeField]
    private Image beamEffect;

    [SerializeField]
    private Image beamCore;

    [SerializeField]
    private Image sightLaser;

    [Header("Satellites & Central Ring Array")]
    [SerializeField]
    private GameObject satelliteContainer;

    [SerializeField]
    private Image centralFlagship;

    [SerializeField]
    private Image centralCharged;

    [SerializeField]
    private Image[] subPods; // 6基の衛星サブポッド (0〜5)

    [SerializeField]
    private GameObject ringStageContainer;

    [SerializeField]
    private Image[] chargeRings; // 4段階のリング (central_ring0〜3)

    [Header("Telemetry & Readout")]
    [SerializeField]
    private TextMeshProUGUI telemetryText;

    [SerializeField]
    private TextMeshProUGUI azimuthReadout;

    private AdoptedStopWaveHud adoptedHud;
    private AdoptedStopWaveVideo adoptedVideo;
    private bool usingAdoptedHud;
    private Texture2D fallbackBeamTexture;
    private Sprite fallbackBeamSprite;
    private Coroutine activeStopWaveCoroutine;
    private GameManagerScript gameManager;
    private ArGameState currentState;
    public ArGameState CurrentState => currentState;

    private Vector2 defaultRootAnchoredPos = Vector2.zero;
    private Vector3 defaultRootScale = Vector3.one;
    private Vector2 defaultBeamSize = new Vector2(0, 48f);
    private Vector2 defaultSatelliteAnchoredPos = Vector2.zero;
    private Vector2 defaultBeamAnchoredPos = Vector2.zero;
    private Vector2 defaultBeamAnchorMin = new Vector2(0.28f, 0.5f);
    private Vector2 defaultBeamAnchorMax = new Vector2(1.15f, 0.5f);
    private Vector2 defaultBeamPivot = new Vector2(0f, 0.5f);

    // E37 collectors-choreography 原作準拠のサブポッド相対配置
    // 中央艦マズルを中心とした相対オフセット (X, Y)
    private static readonly Vector2[] SubPodTargetOffsets = new Vector2[]
    {
        new Vector2(30f, 130f),   // pod 0: 上奥・左
        new Vector2(170f, 130f),  // pod 1: 上奥・右
        new Vector2(-60f, 20f),   // pod 2: 中段・左
        new Vector2(250f, 20f),   // pod 3: 中段・右
        new Vector2(-30f, -110f), // pod 4: 手前・左
        new Vector2(210f, -110f)  // pod 5: 手前・右
    };

    // サブポッドの飛来開始オフセット (画面外からの進入)
    private static readonly Vector2[] SubPodStartOffsets = new Vector2[]
    {
        new Vector2(-300f, 400f),
        new Vector2(450f, 400f),
        new Vector2(-450f, 60f),
        new Vector2(550f, 60f),
        new Vector2(-350f, -380f),
        new Vector2(400f, -380f)
    };

    public void Init(GameManagerScript gm)
    {
        UnbindEvents();
        gameManager = gm;
        if (gameManager != null)
        {
            gameManager.StopWaveStarted -= OnStopWaveStarted;
            gameManager.StopWaveStarted += OnStopWaveStarted;
            gameManager.StopWaveCompleted -= OnStopWaveCompleted;
            gameManager.StopWaveCompleted += OnStopWaveCompleted;
            gameManager.SessionReset -= OnSessionReset;
            gameManager.SessionReset += OnSessionReset;
            gameManager.StateChanged -= OnGameStateChanged;
            gameManager.StateChanged += OnGameStateChanged;
        }

        // 停止波HUDは演出専用であり、背後のスタッフ緊急操作やAR操作を遮断しないようRaycastを完全に透過
        var cg = GetComponent<CanvasGroup>();
        if (cg == null) cg = gameObject.AddComponent<CanvasGroup>();
        cg.blocksRaycasts = false;
        cg.interactable = false;

        // 配下の全 Graphic の raycastTarget を明示的に無効化
        var graphics = GetComponentsInChildren<Graphic>(true);
        foreach (var g in graphics)
        {
            if (g != null) g.raycastTarget = false;
        }

        if (presentationRoot == null)
        {
            presentationRoot = GetComponent<RectTransform>();
        }
        if (presentationRoot != null)
        {
            defaultRootAnchoredPos = presentationRoot.anchoredPosition;
            defaultRootScale = presentationRoot.localScale;
        }
        if (satelliteContainer != null)
        {
            var satRect = satelliteContainer.GetComponent<RectTransform>();
            if (satRect != null) defaultSatelliteAnchoredPos = satRect.anchoredPosition;
        }
        if (beamEffect != null)
        {
            defaultBeamSize = beamEffect.rectTransform.sizeDelta;
            defaultBeamAnchoredPos = beamEffect.rectTransform.anchoredPosition;
            defaultBeamAnchorMin = beamEffect.rectTransform.anchorMin;
            defaultBeamAnchorMax = beamEffect.rectTransform.anchorMax;
            defaultBeamPivot = beamEffect.rectTransform.pivot;
        }

        if (adoptedHud == null)
        {
            var hudHost = new GameObject("AdoptedStopWaveHUD-" + GetEntityId()) { hideFlags = HideFlags.DontSave };
            adoptedHud = hudHost.AddComponent<AdoptedStopWaveHud>();
            adoptedHud.Failed += OnAdoptedHudFailed;
            adoptedHud.Initialize();
            ConfigureFallbackWindow();
        }
#if UNITY_EDITOR
        if (adoptedVideo == null)
        {
            var videoHost = new GameObject("AdoptedStopWaveVideo", typeof(RectTransform));
            adoptedVideo = videoHost.AddComponent<AdoptedStopWaveVideo>();
            adoptedVideo.Initialize(transform, telemetryText != null ? telemetryText.font : null);
            adoptedVideo.Failed += OnAdoptedHudFailed;
        }
#endif
        ResetVisuals();
    }

    private void ConfigureFallbackWindow()
    {
        if (presentationRoot == null || presentationRoot == transform) return;
        presentationRoot.anchorMin = new Vector2(0.06f, 0.205f);
        presentationRoot.anchorMax = new Vector2(0.94f, 0.895f);
        presentationRoot.offsetMin = presentationRoot.offsetMax = Vector2.zero;
        if (presentationRoot.GetComponent<RectMask2D>() == null) presentationRoot.gameObject.AddComponent<RectMask2D>();
        if (slitTop != null) slitTop.SetParent(presentationRoot, false);
        if (slitBottom != null) slitBottom.SetParent(presentationRoot, false);
        if (slitGlowLine != null) slitGlowLine.transform.SetParent(presentationRoot, false);
        if (beamEffect != null)
        {
            fallbackBeamTexture = new Texture2D(128, 64, TextureFormat.RGBA32, false);
            var pixels = new Color[128 * 64];
            for (int y = 0; y < 64; y++) for (int x = 0; x < 128; x++)
            {
                float cross = (y / 63f - 0.5f) * 2f;
                float end = Mathf.SmoothStep(0f, 1f, x / 127f / 0.08f) * Mathf.SmoothStep(0f, 1f, (1f - x / 127f) / 0.08f);
                pixels[y * 128 + x] = new Color(1f, 1f, 1f, Mathf.Exp(-cross * cross * 9f) * end);
            }
            fallbackBeamTexture.SetPixels(pixels);
            fallbackBeamTexture.Apply();
            fallbackBeamSprite = Sprite.Create(fallbackBeamTexture, new Rect(0, 0, 128, 64), new Vector2(0.5f, 0.5f));
            beamEffect.sprite = fallbackBeamSprite;
            if (beamCore != null) beamCore.sprite = fallbackBeamSprite;
        }
    }

    public void ResetVisuals()
    {
        usingAdoptedHud = false;
        adoptedHud?.Hide();
        adoptedVideo?.Hide();
        if (presentationRoot != null) presentationRoot.gameObject.SetActive(true);
        if (activeStopWaveCoroutine != null)
        {
            StopCoroutine(activeStopWaveCoroutine);
            activeStopWaveCoroutine = null;
        }

        if (satelliteContainer != null)
        {
            satelliteContainer.SetActive(false);
            var satRect = satelliteContainer.GetComponent<RectTransform>();
            if (satRect != null) satRect.anchoredPosition = defaultSatelliteAnchoredPos;
        }
        if (slitTop != null) slitTop.anchorMin = new Vector2(0, 0.5f);
        if (slitBottom != null) slitBottom.anchorMax = new Vector2(1, 0.5f);
        if (slitGlowLine != null) slitGlowLine.gameObject.SetActive(false);
        if (whiteFlashOverlay != null)
        {
            whiteFlashOverlay.gameObject.SetActive(false);
            whiteFlashOverlay.color = new Color(1, 1, 1, 0);
        }
        if (sightLaser != null) sightLaser.gameObject.SetActive(false);
        if (beamEffect != null)
        {
            beamEffect.gameObject.SetActive(false);
            beamEffect.rectTransform.anchorMin = defaultBeamAnchorMin;
            beamEffect.rectTransform.anchorMax = defaultBeamAnchorMax;
            beamEffect.rectTransform.pivot = defaultBeamPivot;
            beamEffect.rectTransform.anchoredPosition = defaultBeamAnchoredPos;
            beamEffect.rectTransform.sizeDelta = defaultBeamSize;
        }
        if (beamCore != null) beamCore.gameObject.SetActive(false);

        if (centralCharged != null)
        {
            centralCharged.color = new Color(1, 1, 1, 0);
        }

        if (ringStageContainer != null) ringStageContainer.SetActive(false);
        if (chargeRings != null)
        {
            foreach (var r in chargeRings)
            {
                if (r != null) r.gameObject.SetActive(false);
            }
        }

        if (subPods != null)
        {
            for (int i = 0; i < subPods.Length; i++)
            {
                if (subPods[i] != null)
                {
                    subPods[i].gameObject.SetActive(false);
                }
            }
        }

        if (telemetryText != null)
        {
            telemetryText.text = "";
        }
        if (azimuthReadout != null)
        {
            azimuthReadout.text = "";
        }

        if (presentationRoot != null)
        {
            presentationRoot.anchoredPosition = defaultRootAnchoredPos;
            presentationRoot.localScale = defaultRootScale;
        }

        // 通常時はHUDルート全体を非アクティブ化して背後のARを遮蔽しない
        gameObject.SetActive(false);
    }

    private void OnSessionReset()
    {
        ResetVisuals();
    }

    private void OnGameStateChanged(ArGameState state)
    {
        if (state == null) return;
        currentState = state;
        if (state.Phase == GamePhase.Finished && state.StopWaveEffectStarted)
        {
            OnStopWaveCompleted();
            return;
        }
        // Keep the completed HUD until explicit session reset, as in the adopted iOS HUD.
        bool isStopWaveActive = state.StopWaveEffectStarted && state.Phase != GamePhase.Finished;
        if (!isStopWaveActive && gameObject.activeSelf)
        {
            ResetVisuals();
        }
    }

    private string GetCoordinatesString()
    {
        var coords = currentState?.RevealedCoordinates ?? gameManager?.CurrentState?.RevealedCoordinates;
        if (coords.HasValue)
        {
            return $"RA {coords.Value.RightAscension}° // DEC {coords.Value.Declination}°";
        }
        return "RA 217° // DEC -62°";
    }

    private void OnStopWaveStarted(double seekSeconds)
    {
        gameObject.SetActive(true);
        if (activeStopWaveCoroutine != null) StopCoroutine(activeStopWaveCoroutine);
        adoptedHud?.Play(seekSeconds, GetPresentationDuration());
        bool nativeHud = adoptedHud != null && adoptedHud.IsNativeAvailable;
        bool videoHud = !nativeHud && adoptedVideo != null && adoptedVideo.Play(seekSeconds, GetPresentationDuration());
        usingAdoptedHud = nativeHud || videoHud;
        if (presentationRoot != null) presentationRoot.gameObject.SetActive(!usingAdoptedHud);
        activeStopWaveCoroutine = StartCoroutine(usingAdoptedHud ? CoAdoptedClock(seekSeconds) : CoPlayStopWave(seekSeconds));
    }

    private IEnumerator CoAdoptedClock(double seekSeconds)
    {
        var end = DateTimeOffset.UtcNow.AddSeconds(Math.Max(0, GetPresentationDuration() - seekSeconds));
        while (DateTimeOffset.UtcNow < end) yield return null;
        activeStopWaveCoroutine = null;
        OnStopWaveCompleted();
        gameManager?.CompleteStopWave();
    }

    private void OnAdoptedHudFailed()
    {
        if (!usingAdoptedHud) return;
        double seek = 0;
        if (currentState != null) currentState.GetStopWaveStatus(DateTimeOffset.UtcNow, out seek);
        OnStopWaveStarted(seek);
    }

    private double GetPresentationDuration()
    {
        var state = gameManager != null ? gameManager.CurrentState : currentState;
        if (state != null && DateTimeOffset.TryParse(state.StopWaveEffectStartedAt, out var start) &&
            DateTimeOffset.TryParse(state.StopWaveEffectEndsAt, out var end) && end > start)
            return (end - start).TotalSeconds;
        return 15;
    }

    private void OnStopWaveCompleted()
    {
        gameObject.SetActive(true);
        adoptedHud?.HoldEnd(GetPresentationDuration());
        adoptedVideo?.HoldEnd(GetPresentationDuration());
        if ((adoptedHud != null && adoptedHud.IsNativeAvailable) || (adoptedVideo != null && adoptedVideo.IsAvailable))
        {
            usingAdoptedHud = true;
            if (presentationRoot != null) presentationRoot.gameObject.SetActive(false);
        }
        if (activeStopWaveCoroutine != null)
        {
            StopCoroutine(activeStopWaveCoroutine);
            activeStopWaveCoroutine = null;
        }

        // 演出完了: 画面外へ退出した宇宙船群（中央旗艦・6基サブポッド・リング等）は非表示化し、再出現させない
        if (satelliteContainer != null)
        {
            satelliteContainer.SetActive(false);
            var satRect = satelliteContainer.GetComponent<RectTransform>();
            if (satRect != null) satRect.anchoredPosition = defaultSatelliteAnchoredPos;
        }

        if (subPods != null)
        {
            foreach (var pod in subPods)
            {
                if (pod != null) pod.gameObject.SetActive(false);
            }
        }

        if (ringStageContainer != null) ringStageContainer.SetActive(false);
        if (chargeRings != null)
        {
            foreach (var r in chargeRings)
            {
                if (r != null) r.gameObject.SetActive(false);
            }
        }

        if (centralCharged != null)
        {
            centralCharged.color = new Color(1, 1, 1, 0);
        }

        // スリット全開固定
        if (slitTop != null) slitTop.anchorMin = new Vector2(0, 1.0f);
        if (slitBottom != null) slitBottom.anchorMax = new Vector2(1, 0.0f);
        if (slitGlowLine != null) slitGlowLine.gameObject.SetActive(false);
        if (whiteFlashOverlay != null) whiteFlashOverlay.gameObject.SetActive(false);
        if (sightLaser != null) sightLaser.gameObject.SetActive(false);
        if (beamEffect != null)
        {
            beamEffect.gameObject.SetActive(false);
            beamEffect.rectTransform.anchorMin = defaultBeamAnchorMin;
            beamEffect.rectTransform.anchorMax = defaultBeamAnchorMax;
            beamEffect.rectTransform.pivot = defaultBeamPivot;
            beamEffect.rectTransform.anchoredPosition = defaultBeamAnchoredPos;
            beamEffect.rectTransform.sizeDelta = defaultBeamSize;
        }
        if (beamCore != null) beamCore.gameObject.SetActive(false);

        if (presentationRoot != null)
        {
            presentationRoot.anchoredPosition = defaultRootAnchoredPos;
            presentationRoot.localScale = defaultRootScale;
        }

        if (telemetryText != null)
        {
            telemetryText.text = "";
        }
        if (azimuthReadout != null)
        {
            azimuthReadout.text = "";
        }

        // Hold the final telemetry inside the window; never abruptly remove the adopted HUD.
        if (telemetryText != null) telemetryText.text = "UNKNOWN SIGNAL TERMINATED // PROXIMA b SILENCED";
        if (azimuthReadout != null) azimuthReadout.text = GetCoordinatesString();
    }

    private IEnumerator CoPlayStopWave(double seekSeconds)
    {
        float t = (float)seekSeconds;

        if (satelliteContainer != null) satelliteContainer.SetActive(true);
        if (slitGlowLine != null) slitGlowLine.gameObject.SetActive(true);
        if (ringStageContainer != null) ringStageContainer.SetActive(true);

        if (subPods != null)
        {
            foreach (var pod in subPods)
            {
                if (pod != null) pod.gameObject.SetActive(true);
            }
        }

        const float totalDuration = 15.0f;
        bool flashTriggered = t >= 5.0f;

        while (t < totalDuration)
        {
            t += Time.deltaTime;

            // 1. 水平スリット展開 (0.0s 〜 0.22s)
            if (t <= 0.22f)
            {
                float progress = Mathf.Clamp01(t / 0.22f);
                float smoothP = Smooth(progress);
                if (slitTop != null) slitTop.anchorMin = new Vector2(0, Mathf.Lerp(0.5f, 1.0f, smoothP));
                if (slitBottom != null) slitBottom.anchorMax = new Vector2(1, Mathf.Lerp(0.5f, 0.0f, smoothP));
                if (slitGlowLine != null)
                {
                    slitGlowLine.gameObject.SetActive(true);
                    slitGlowLine.color = new Color(0.0f, 0.94f, 1.0f, 1.0f - smoothP * 0.5f);
                }
            }
            else
            {
                if (slitTop != null) slitTop.anchorMin = new Vector2(0, 1.0f);
                if (slitBottom != null) slitBottom.anchorMax = new Vector2(1, 0.0f);
                if (slitGlowLine != null) slitGlowLine.gameObject.SetActive(false);
            }

            // 2. 衛星サブポッドの集結軌道アニメーション (0.0s 〜 2.4s)
            UpdateSubPodsChoreography(t);

            // 3. 旋回照準 (0.0s 〜 2.2s) & ベクトルロック (2.2s 〜 2.6s)
            string coordsStr = GetCoordinatesString();
            var revealedCoords = currentState?.RevealedCoordinates ?? gameManager?.CurrentState?.RevealedCoordinates;
            float targetAz = revealedCoords.HasValue ? revealedCoords.Value.RightAscension : 217.0f;

            float azDeg;
            if (t < 2.2f)
            {
                float slewU = Mathf.Clamp01(t / 2.2f);
                float slewV = EaseInOutCubic(slewU);
                azDeg = (targetAz - 46.4f) + 46.4f * slewV;
                if (azimuthReadout != null)
                {
                    azimuthReadout.text = $"AZ {azDeg:F2}° (SLEWING...)";
                }
                if (telemetryText != null)
                {
                    telemetryText.text = $"<b>[VECTOR SLEW]</b> TARGET: PROXIMA CENTAURI b\n<color=#00F0FF>{coordsStr} // VERNIER ACTIVE</color>";
                }
            }
            else if (t < 2.6f)
            {
                azDeg = targetAz;
                if (azimuthReadout != null)
                {
                    azimuthReadout.text = $"AZ {azDeg:F2}° [COAXIAL LOCK]";
                }
                if (telemetryText != null)
                {
                    telemetryText.text = $"<b>[COAXIAL VECTOR LOCKED]</b> ALIGNMENT: 100.0%\n<color=#44FF88>{coordsStr} // GRAVITATIONAL AXIS SECURED</color>";
                }
            }
            else
            {
                azDeg = targetAz;
                if (azimuthReadout != null)
                {
                    azimuthReadout.text = $"AZ {azDeg:F2}° // LOCKED";
                }
            }

            // 4. 3段リングチャージ & 中央艦励起 (2.6s 〜 4.35s)
            int ringStage = t < 2.6f ? 0 : t < 3.18f ? 1 : t < 3.76f ? 2 : 3;
            UpdateChargeRings(ringStage, t);

            if (t >= 2.6f && t < 4.35f)
            {
                float chargeRatio = Mathf.Clamp01((t - 2.6f) / 1.75f);
                if (centralCharged != null)
                {
                    float pulse = 0.85f + 0.15f * Mathf.Sin(t * 18f);
                    centralCharged.color = new Color(1, 1, 1, chargeRatio * pulse);
                }

                if (telemetryText != null)
                {
                    string overMsg = t >= 3.5f ? " <color=#FF0055>[OVERFLOW WARNING]</color>" : "";
                    telemetryText.text = $"<b>[CHARGE CASCADE] STAGE {ringStage}/3</b> ({chargeRatio * 100f:F0}%){overMsg}\n<color=#FF0099>ARRAY COHERENCE: {94f + chargeRatio * 5.8f:F1}%</color>";
                }
            }
            else if (t >= 4.35f && t < 5.0f)
            {
                if (centralCharged != null)
                {
                    centralCharged.color = Color.white;
                }
                if (telemetryText != null)
                {
                    telemetryText.text = "<b><color=#FF0055>[APERTURE CRITICAL]</color></b> SIGHT LASER LOCKED\n<color=#FFFFFF>TRANSMISSION READY // T-MINUS 0.5s</color>";
                }
            }

            // 5. サイトレーザー (4.55s 〜 5.0s)
            if (sightLaser != null)
            {
                bool sightActive = t >= 4.55f && t < 5.0f;
                sightLaser.gameObject.SetActive(sightActive);
                if (sightActive)
                {
                    float laserPulse = 0.8f + 0.2f * Mathf.Sin(t * 50f);
                    sightLaser.color = new Color(0.0f, 0.94f, 1.0f, laserPulse);
                }
            }

            // 6. 溜めズームイン & スクリーンシェイク (3.6s 〜 5.25s)
            if (presentationRoot != null)
            {
                Vector2 shake = PreLaunchShake(t);
                float zoom = PreLaunchZoom(t);
                presentationRoot.anchoredPosition = defaultRootAnchoredPos + shake;
                presentationRoot.localScale = defaultRootScale * zoom;
            }

            // 7. 発射瞬間の白フラッシュ (5.0s)
            if (t >= 5.0f && !flashTriggered)
            {
                flashTriggered = true;
                if (whiteFlashOverlay != null)
                {
                    whiteFlashOverlay.gameObject.SetActive(true);
                    whiteFlashOverlay.color = Color.white;
                }
            }
            else if (flashTriggered && whiteFlashOverlay != null && whiteFlashOverlay.gameObject.activeSelf)
            {
                // 5.0s 〜 5.15s で急速フェードアウト
                float flashElapsed = t - 5.0f;
                if (flashElapsed <= 0.15f)
                {
                    float flashAlpha = 1.0f - (flashElapsed / 0.15f);
                    whiteFlashOverlay.color = new Color(1, 1, 1, flashAlpha);
                }
                else
                {
                    whiteFlashOverlay.gameObject.SetActive(false);
                }
            }

            // 8. E37 採用版ビーム照射 & カメラ追従・先端チェイス・画面右見切り・後端テーパー収束 (5.0s 〜 12.45s)
            float screenW = presentationRoot != null && presentationRoot.rect.width > 10f
                ? presentationRoot.rect.width
                : (Screen.width > 0 ? Screen.width : 1920f);
            float screenH = presentationRoot != null && presentationRoot.rect.height > 10f
                ? presentationRoot.rect.height
                : (Screen.height > 0 ? Screen.height : 1080f);

            float camPos = CameraPosition(t);
            float headDist = BeamHeadDistance(t);
            float tailDist = BeamTailDistance(t);
            float latG = LateralOffset(t);
            float latY = latG * (screenH * 0.22f);

            // 中央艦マズルの初期スクリーンX座標
            float emitterX = screenW * 0.28f;

            // 宇宙船群のカメラ追従スクロール（発射後 5.0s 以降はカメラ前進に伴い左後方へ見切れる）
            if (satelliteContainer != null)
            {
                var satRect = satelliteContainer.GetComponent<RectTransform>();
                if (satRect != null)
                {
                    float satScrollX = t < 5.0f ? 0f : -camPos * screenW;
                    satRect.anchoredPosition = defaultSatelliteAnchoredPos + new Vector2(satScrollX, latY * 0.35f);
                }
            }

            // ビーム先端・後端のスクリーンX座標計算 (E37 原作: project(v) = emitterX + (v - cam.position) * forwardScale)
            float thin = BeamThinFactor(t);
            float screenHeadX = emitterX + (headDist - camPos) * screenW;
            float screenTailX = emitterX + (tailDist - camPos) * screenW;
            float beamLength = screenHeadX - screenTailX;
            bool isBeamVisible = thin > 0.001f && beamLength > 0.5f && screenTailX < screenW * 1.5f && screenHeadX > -screenW * 0.5f;

            if (isBeamVisible)
            {
                if (beamEffect != null)
                {
                    beamEffect.gameObject.SetActive(true);
                    float pulse = 0.8f + 0.2f * Mathf.Sin((t - 5.0f) * 25f);
                    beamEffect.color = new Color(1.0f, 0.0f, 0.6f, pulse * Mathf.Min(1.0f, thin * 1.5f));

                    var brt = beamEffect.rectTransform;
                    brt.anchorMin = new Vector2(0f, 0.5f);
                    brt.anchorMax = new Vector2(0f, 0.5f);
                    brt.pivot = new Vector2(0f, 0.5f);
                    brt.anchoredPosition = new Vector2(screenTailX, latY);
                    brt.sizeDelta = new Vector2(beamLength, defaultBeamSize.y * thin);
                }

                if (beamCore != null)
                {
                    beamCore.gameObject.SetActive(true);
                    beamCore.color = new Color(1.0f, 0.95f, 1.0f, Mathf.Min(1.0f, thin * 2.0f));
                    var coreRect = beamCore.rectTransform;
                    coreRect.anchorMin = new Vector2(0f, 0.5f);
                    coreRect.anchorMax = new Vector2(1f, 0.5f);
                    coreRect.anchoredPosition = Vector2.zero;
                    coreRect.sizeDelta = new Vector2(0f, defaultBeamSize.y * thin * 0.22f);
                }

                if (telemetryText != null)
                {
                    if (t < 8.0f)
                    {
                        telemetryText.text = $"<b>[TRANSMITTING STOP WAVE]</b> TIP CHASE // TIME: {t:F1}s / 15.0s\n<color=#FF0099><b>MAGENTA BEAM PURSUIT (SPEED: 2.6c // HEAD LOCKED)</b></color>";
                    }
                    else if (t < 9.3f)
                    {
                        telemetryText.text = $"<b>[BEAM OUTRUNNING SATELLITE]</b> CAMERA DECELERATION\n<color=#FF55BB><b>BEAM TIP EXITING RIGHT HORIZON // TAPER {thin * 100f:F0}%</b></color>";
                    }
                    else
                    {
                        telemetryText.text = $"<b>[FILAMENT CONVERGENCE]</b> BEAM TAPER: {thin * 100f:F0}%\n<color=#00F0FF>TAPERED TAIL EXITING // FIELD SUPPRESSION</color>";
                    }
                }
            }
            else
            {
                if (beamEffect != null && beamEffect.gameObject.activeSelf) beamEffect.gameObject.SetActive(false);
                if (beamCore != null && beamCore.gameObject.activeSelf) beamCore.gameObject.SetActive(false);
            }

            // 9. 余韻・アフターグロー (11.5s 〜 15.0s)
            if (t >= 11.5f && t < 15.0f)
            {
                float afterglow = AfterglowFade(t);
                if (telemetryText != null)
                {
                    telemetryText.text = $"<b>[AFTERGLOW DISSIPATION]</b> RESIDUAL PLASMA: {afterglow * 100f:F0}%\n<color=#44FF88>PURIFICATION CONFIRMED // TARGET STABILIZED</color>";
                }
            }

            yield return null;
        }

        activeStopWaveCoroutine = null;

        // 照射終了・完了状態へ反映
        OnStopWaveCompleted();

        // GameManager に完了通知
        if (gameManager != null)
        {
            gameManager.CompleteStopWave();
        }
    }

    private void UpdateSubPodsChoreography(float time)
    {
        if (subPods == null) return;

        // 0.0s 〜 2.36s の間で各衛星が画面外から目標スロットへ進入・整列
        for (int k = 0; k < subPods.Length && k < SubPodTargetOffsets.Length; k++)
        {
            if (subPods[k] == null) continue;

            float startTime = 0.12f * k;
            float lockTime = 2.0f + 0.06f * k;
            float rawU = Mathf.Clamp01((time - startTime) / (lockTime - startTime));
            float smoothU = Smooth(rawU);

            Vector2 start = SubPodStartOffsets[k];
            Vector2 target = SubPodTargetOffsets[k];
            Vector2 currentPos = Vector2.Lerp(start, target, smoothU);

            // 目標地点到達後は微細な浮遊（フロート）揺らぎ
            if (rawU >= 1.0f)
            {
                float floatY = Mathf.Sin(time * 3f + k * 1.2f) * 4f;
                float floatX = Mathf.Cos(time * 2.5f + k * 0.9f) * 2f;
                currentPos += new Vector2(floatX, floatY);
            }

            subPods[k].rectTransform.anchoredPosition = currentPos;

            // 姿勢制御: 中央艦方向への向き調整
            Vector2 toCenter = -currentPos;
            float angleDeg = Mathf.Atan2(toCenter.y, toCenter.x) * Mathf.Rad2Deg;
            // 初期角度から中央向きへのピボット回転
            float rotU = Mathf.Clamp01((rawU - 0.5f) / 0.5f);
            float currentAngle = Mathf.Lerp(0f, angleDeg, Smooth(rotU));
            subPods[k].rectTransform.localEulerAngles = new Vector3(0, 0, currentAngle);

            // チャージ時の微発光ティント
            if (time >= 2.6f && time < 5.0f)
            {
                float pulse = 0.8f + 0.2f * Mathf.Sin(time * 12f + k);
                subPods[k].color = new Color(pulse, pulse, 1.0f, 1.0f);
            }
            else
            {
                subPods[k].color = Color.white;
            }
        }
    }

    private void UpdateChargeRings(int stage, float time)
    {
        if (chargeRings == null) return;
        for (int i = 0; i < chargeRings.Length; i++)
        {
            if (chargeRings[i] == null) continue;
            bool active = (i <= stage && stage > 0);
            chargeRings[i].gameObject.SetActive(active);
            if (active)
            {
                // リング回転演出
                float rotSpeed = 90f * (i + 1) * (1f + stage * 0.5f);
                float angle = -time * rotSpeed;
                chargeRings[i].rectTransform.localEulerAngles = new Vector3(0, 0, angle);

                // パルス発光
                float pulse = 0.7f + 0.3f * Mathf.Sin(time * 10f + i);
                Color ringColor = i == 0 ? new Color(0.0f, 0.94f, 1.0f, pulse) // シアン
                                : i == 1 ? new Color(0.8f, 0.1f, 1.0f, pulse) // マゼンタ
                                : i == 2 ? new Color(1.0f, 0.6f, 0.9f, pulse) // ピンク
                                         : new Color(1.0f, 0.95f, 1.0f, pulse); // 白色コア
                chargeRings[i].color = ringColor;
            }
        }
    }

    // 計算ヘルパー (E37-v7 原作準拠)
    /// <summary>
    /// E37 採用版カメラ位置（前方追従距離）。5.0sで急加速、5.32〜8.0sでV=2.6c等速チェイス、8.0〜9.3sで減速、9.3s以降は慣性ドリフト
    /// </summary>
    public static float CameraPosition(float t)
    {
        if (t <= 5.0f) return 0f;
        const float V = 2.6f;
        const float vDrift = 0.045f;
        if (t < 5.32f)
        {
            float u = (t - 5.0f) / 0.32f;
            return V * 0.32f * (Mathf.Pow(u, 3f) - 0.5f * Mathf.Pow(u, 4f));
        }
        if (t <= 8.0f)
        {
            return V * 0.16f + V * (t - 5.32f);
        }
        if (t < 9.3f)
        {
            float u = (t - 8.0f) / 1.3f;
            float pos8000 = V * 0.16f + V * 2.68f;
            float integral = 1.3f * (V * (u - Mathf.Pow(u, 3f) + 0.5f * Mathf.Pow(u, 4f)) + vDrift * (Mathf.Pow(u, 3f) - 0.5f * Mathf.Pow(u, 4f)));
            return pos8000 + integral;
        }
        float pos9300 = V * 2.84f + 1.3f * 0.5f * (V + vDrift);
        return pos9300 + vDrift * (t - 9.3f);
    }

    /// <summary>
    /// E37 採用版ビーム先端（Head）位置。5.0〜8.0sはカメラ前方に留まり追従、8.0s以降は減速するカメラを一気に抜き去り画面右へ見切れる
    /// </summary>
    public static float BeamHeadDistance(float t)
    {
        if (t < 5.0f) return 0f;
        float cam = CameraPosition(t);
        if (t <= 8.0f)
        {
            float lead = 0.44f * (1.0f - Mathf.Exp(-(t - 5.0f) / 0.07f)) + 0.022f * Mathf.Sin((t - 5.2f) * 6.0f);
            return cam + lead;
        }
        float cam8000 = 2.6f * 2.84f;
        float lead8000 = 0.44f * (1.0f - Mathf.Exp(-3.0f / 0.07f)) + 0.022f * Mathf.Sin(2.8f * 6.0f);
        float dt = t - 8.0f;
        return cam8000 + lead8000 + 2.6f * dt + 0.45f * dt * dt;
    }

    /// <summary>
    /// E37 採用版ビーム後端（Tail）位置。8.2sまでエミッターに固定、8.2s〜10.4sで発射口を離れ前進、10.4s以降は画面外へ退出
    /// </summary>
    public static float BeamTailDistance(float t)
    {
        if (t <= 8.2f) return 0f;
        if (t <= 10.4f)
        {
            return Mathf.Lerp(5.80f, 8.42f, Smooth((t - 8.2f) / 2.2f));
        }
        return 8.42f + 0.62f * (t - 10.4f);
    }

    /// <summary>
    /// E37 採用版ラテラル（横揺れ・上下手振れ）G係数 (5.05s〜9.3s)
    /// </summary>
    public static float LateralOffset(float t)
    {
        if (t <= 5.05f || t >= 9.3f) return 0f;
        (float time, float val)[] knots = new[]
        {
            (5.05f, 0f),
            (5.85f, 0.15f),
            (6.75f, -0.14f),
            (7.65f, 0.10f),
            (8.60f, 0.025f),
            (9.30f, 0f)
        };
        for (int i = 1; i < knots.Length; i++)
        {
            if (t < knots[i].time)
            {
                float u = (t - knots[i - 1].time) / (knots[i].time - knots[i - 1].time);
                return Mathf.Lerp(knots[i - 1].val, knots[i].val, Smooth(u));
            }
        }
        return 0f;
    }
    public static float Smooth(float x)
    {
        x = Mathf.Clamp01(x);
        return x * x * (3f - 2f * x);
    }

    public static float EaseOutCubic(float u)
    {
        u = Mathf.Clamp01(u);
        return 1f - Mathf.Pow(1f - u, 3f);
    }

    public static float EaseInOutCubic(float u)
    {
        u = Mathf.Clamp01(u);
        return u < 0.5f ? 4f * u * u * u : 1f - Mathf.Pow(-2f * u + 2f, 3f) / 2f;
    }

    public static float PreLaunchZoom(float t)
    {
        if (t < 3.6f || t >= 5.26f) return 1.0f;
        if (t <= 5.0f) return 1.0f + 0.078f * Mathf.Pow(Smooth((t - 3.6f) / 1.4f), 1.5f);
        return 1.0f + 0.078f * (1.0f - EaseOutCubic((t - 5.0f) / 0.26f));
    }

    public static Vector2 PreLaunchShake(float t)
    {
        if (t < 2.6f || t >= 5.25f) return Vector2.zero;
        float build = t <= 5.0f
            ? Smooth((t - 2.6f) / 0.9f) * (0.12f + 0.88f * Mathf.Pow(Smooth((t - 3.55f) / 1.45f), 1.75f))
            : (1.0f - EaseOutCubic((t - 5.0f) / 0.25f)) * 0.6f;
        float amp = 7.8f * build;
        float x = amp * (0.64f * Mathf.Sin(t * 23.0f) + 0.36f * Mathf.Cos(t * 41.0f));
        float y = amp * (0.64f * Mathf.Cos(t * 29.0f) + 0.36f * Mathf.Sin(t * 37.0f));
        return new Vector2(x, y);
    }

    public static float BeamThinFactor(float t)
    {
        if (t < 5.0f) return 0f;
        if (t <= 8.0f) return 1f;
        if (t <= 9.5f) return Mathf.Lerp(1.0f, 0.36f, Smooth((t - 8.0f) / 1.5f));
        if (t <= 11.2f) return Mathf.Lerp(0.36f, 0.16f, Smooth((t - 9.5f) / 1.7f));
        if (t >= 12.45f) return 0f;
        return 0.16f * Mathf.Pow(1.0f - Smooth((t - 11.2f) / 1.25f), 1.3f);
    }

    public static float AfterglowFade(float t)
    {
        if (t < 8.8f) return 0f;
        return Smooth((t - 8.8f) / 0.9f) * (1.0f - 0.35f * Smooth((t - 13.2f) / 1.8f));
    }

    private static void ReleaseRuntimeObject(UnityEngine.Object obj)
    {
        if (obj == null) return;
        if (Application.isPlaying) Destroy(obj); else DestroyImmediate(obj);
    }

    public void UnbindEvents()
    {
        if (gameManager == null) return;
        gameManager.StopWaveStarted -= OnStopWaveStarted;
        gameManager.StopWaveCompleted -= OnStopWaveCompleted;
        gameManager.SessionReset -= OnSessionReset;
        gameManager.StateChanged -= OnGameStateChanged;
        gameManager = null;
    }

    private void OnDestroy()
    {
        ReleaseRuntimeObject(fallbackBeamSprite);
        ReleaseRuntimeObject(fallbackBeamTexture);
        if (adoptedHud != null)
        {
            adoptedHud.Failed -= OnAdoptedHudFailed;
            ReleaseRuntimeObject(adoptedHud.gameObject);
        }
        if (adoptedVideo != null) adoptedVideo.Failed -= OnAdoptedHudFailed;
        UnbindEvents();
    }
}
