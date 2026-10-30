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

    private Coroutine activeStopWaveCoroutine;
    private GameManagerScript gameManager;

    private Vector2 defaultRootAnchoredPos = Vector2.zero;
    private Vector3 defaultRootScale = Vector3.one;
    private Vector2 defaultBeamSize = new Vector2(0, 48f);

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
        gameManager = gm;
        if (gameManager != null)
        {
            gameManager.StopWaveStarted -= OnStopWaveStarted;
            gameManager.StopWaveStarted += OnStopWaveStarted;
            gameManager.StopWaveCompleted -= OnStopWaveCompleted;
            gameManager.StopWaveCompleted += OnStopWaveCompleted;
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
        if (beamEffect != null)
        {
            defaultBeamSize = beamEffect.rectTransform.sizeDelta;
        }

        ResetVisuals();
    }

    public void ResetVisuals()
    {
        if (satelliteContainer != null) satelliteContainer.SetActive(false);
        if (slitTop != null) slitTop.anchorMin = new Vector2(0, 0.5f);
        if (slitBottom != null) slitBottom.anchorMax = new Vector2(1, 0.5f);
        if (slitGlowLine != null) slitGlowLine.gameObject.SetActive(false);
        if (whiteFlashOverlay != null)
        {
            whiteFlashOverlay.gameObject.SetActive(false);
            whiteFlashOverlay.color = new Color(1, 1, 1, 0);
        }
        if (sightLaser != null) sightLaser.gameObject.SetActive(false);
        if (beamEffect != null) beamEffect.gameObject.SetActive(false);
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

        if (presentationRoot != null)
        {
            presentationRoot.anchoredPosition = defaultRootAnchoredPos;
            presentationRoot.localScale = defaultRootScale;
        }

        // 通常時はHUDルート全体を非アクティブ化して背後のARを遮蔽しない
        gameObject.SetActive(false);
    }

    private void OnStopWaveStarted(double seekSeconds)
    {
        gameObject.SetActive(true);
        if (activeStopWaveCoroutine != null) StopCoroutine(activeStopWaveCoroutine);
        activeStopWaveCoroutine = StartCoroutine(CoPlayStopWave(seekSeconds));
    }

    private void OnStopWaveCompleted()
    {
        if (activeStopWaveCoroutine != null)
        {
            StopCoroutine(activeStopWaveCoroutine);
            activeStopWaveCoroutine = null;
        }

        // スリット全開固定
        if (slitTop != null) slitTop.anchorMin = new Vector2(0, 1.0f);
        if (slitBottom != null) slitBottom.anchorMax = new Vector2(1, 0.0f);
        if (slitGlowLine != null) slitGlowLine.gameObject.SetActive(false);
        if (whiteFlashOverlay != null) whiteFlashOverlay.gameObject.SetActive(false);
        if (sightLaser != null) sightLaser.gameObject.SetActive(false);
        if (beamEffect != null) beamEffect.gameObject.SetActive(false);
        if (beamCore != null) beamCore.gameObject.SetActive(false);

        if (presentationRoot != null)
        {
            presentationRoot.anchoredPosition = defaultRootAnchoredPos;
            presentationRoot.localScale = defaultRootScale;
        }

        if (ringStageContainer != null) ringStageContainer.SetActive(false);

        if (telemetryText != null)
        {
            telemetryText.text = "<color=#44FF44><b>STOP WAVE TRANSMISSION COMPLETED</b></color>\n<size=85%><color=#44FFFF>SYSTEM STABILIZED // MISSION ACCOMPLISHED</color></size>";
        }
        if (azimuthReadout != null)
        {
            azimuthReadout.text = "AZ 214.80° // LOCKED";
        }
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
            float azDeg;
            if (t < 2.2f)
            {
                float slewU = Mathf.Clamp01(t / 2.2f);
                float slewV = EaseInOutCubic(slewU);
                azDeg = 168.4f + 46.4f * slewV;
                if (azimuthReadout != null)
                {
                    azimuthReadout.text = $"AZ {azDeg:F2}° (SLEWING...)";
                }
                if (telemetryText != null)
                {
                    telemetryText.text = $"<b>[VECTOR SLEW]</b> TARGET: PROXIMA CENTAURI b\n<color=#00F0FF>AZ {azDeg:F1}° // ELEV -43.2° // VERNIER ACTIVE</color>";
                }
            }
            else if (t < 2.6f)
            {
                azDeg = 214.80f;
                if (azimuthReadout != null)
                {
                    azimuthReadout.text = "AZ 214.80° [COAXIAL LOCK]";
                }
                if (telemetryText != null)
                {
                    telemetryText.text = "<b>[COAXIAL VECTOR LOCKED]</b> ALIGNMENT: 100.0%\n<color=#44FF88>OPTICAL & GRAVITATIONAL AXIS SECURED</color>";
                }
            }
            else
            {
                azDeg = 214.80f;
                if (azimuthReadout != null)
                {
                    azimuthReadout.text = "AZ 214.80° // LOCKED";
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

            // 8. ビーム照射 & 光糸収束 (5.0s 〜 12.45s)
            float thin = BeamThinFactor(t);
            if (thin > 0.001f)
            {
                if (beamEffect != null)
                {
                    beamEffect.gameObject.SetActive(true);
                    float pulse = 0.8f + 0.2f * Mathf.Sin((t - 5.0f) * 25f);
                    beamEffect.color = new Color(1.0f, 0.0f, 0.6f, pulse * Mathf.Min(1.0f, thin * 1.5f));

                    // 高さを thin に応じて細線化
                    var sd = beamEffect.rectTransform.sizeDelta;
                    sd.y = defaultBeamSize.y * thin;
                    beamEffect.rectTransform.sizeDelta = sd;
                }

                if (beamCore != null)
                {
                    beamCore.gameObject.SetActive(true);
                    beamCore.color = new Color(1.0f, 0.95f, 1.0f, Mathf.Min(1.0f, thin * 2.0f));
                    var csd = beamCore.rectTransform.sizeDelta;
                    csd.y = defaultBeamSize.y * thin * 0.45f;
                    beamCore.rectTransform.sizeDelta = csd;
                }

                if (telemetryText != null)
                {
                    if (t < 8.0f)
                    {
                        telemetryText.text = $"<b>[TRANSMITTING STOP WAVE]</b> // TIME: {t:F1}s / 15.0s\n<color=#FF0099><b>HIGH-ENERGY MAGENTA BEAM EMISSION (COHERENCE 99.8%)</b></color>";
                    }
                    else
                    {
                        telemetryText.text = $"<b>[FILAMENT CONVERGENCE]</b> BEAM TAPER: {thin * 100f:F0}%\n<color=#00F0FF>ANOMALOUS FIELD SUPPRESSION IN PROGRESS</color>";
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

    private void OnDestroy()
    {
        if (gameManager != null)
        {
            gameManager.StopWaveStarted -= OnStopWaveStarted;
            gameManager.StopWaveCompleted -= OnStopWaveCompleted;
        }
    }
}
