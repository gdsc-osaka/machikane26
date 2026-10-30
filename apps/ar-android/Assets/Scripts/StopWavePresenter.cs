using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using GameState;
using TMPro;

public class StopWavePresenter : MonoBehaviour
{
    [Header("Slit & Frame HUD")]
    [SerializeField]
    private RectTransform slitTop;

    [SerializeField]
    private RectTransform slitBottom;

    [SerializeField]
    private Image slitGlowLine;

    [Header("Satellites & Central Array")]
    [SerializeField]
    private GameObject satelliteContainer;

    [SerializeField]
    private Image centralFlagship;

    [SerializeField]
    private Image beamEffect;

    [SerializeField]
    private TextMeshProUGUI telemetryText;

    private Coroutine activeStopWaveCoroutine;
    private GameManagerScript gameManager;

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

        ResetVisuals();
    }

    private void ResetVisuals()
    {
        if (satelliteContainer != null) satelliteContainer.SetActive(false);
        if (slitTop != null) slitTop.anchorMin = new Vector2(0, 0.5f);
        if (slitBottom != null) slitBottom.anchorMax = new Vector2(1, 0.5f);
        if (slitGlowLine != null) slitGlowLine.gameObject.SetActive(false);
        if (beamEffect != null) beamEffect.gameObject.SetActive(false);
    }

    private void OnStopWaveStarted(double seekSeconds)
    {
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
        if (beamEffect != null) beamEffect.gameObject.SetActive(false);

        if (telemetryText != null)
        {
            telemetryText.text = "<color=#44FF44><b>STOP WAVE TRANSMISSION COMPLETED</b></color>\n<size=85%><color=#44FFFF>SYSTEM STABILIZED // MISSION ACCOMPLISHED</color></size>";
        }
    }

    private IEnumerator CoPlayStopWave(double seekSeconds)
    {
        float t = (float)seekSeconds;

        if (satelliteContainer != null) satelliteContainer.SetActive(true);
        if (slitGlowLine != null) slitGlowLine.gameObject.SetActive(true);

        // 1. 水平固定スリット展開 (0.0s 〜 0.22s)
        if (t < 0.22f)
        {
            float slitDuration = 0.22f - t;
            float elapsed = 0f;
            while (elapsed < slitDuration)
            {
                elapsed += Time.deltaTime;
                float progress = Mathf.Clamp01((t + elapsed) / 0.22f);

                // 上下スリットが画面端へ押し開く
                if (slitTop != null) slitTop.anchorMin = new Vector2(0, Mathf.Lerp(0.5f, 1.0f, progress));
                if (slitBottom != null) slitBottom.anchorMax = new Vector2(1, Mathf.Lerp(0.5f, 0.0f, progress));

                yield return null;
            }
        }

        // スリット全開固定
        if (slitTop != null) slitTop.anchorMin = new Vector2(0, 1.0f);
        if (slitBottom != null) slitBottom.anchorMax = new Vector2(1, 0.0f);
        if (slitGlowLine != null) slitGlowLine.gameObject.SetActive(false);

        // 2. 衛星集結 ＆ 停止波照射シーケンス (0.3s 〜 15.0s)
        float totalDuration = 15.0f;
        while (t < totalDuration)
        {
            t += Time.deltaTime;

            if (telemetryText != null)
            {
                telemetryText.text = $"<b>[TRANSMITTING STOP WAVE]</b> // TIME: {t:F1}s / 15.0s\n<color=#FF0099><b>MAGENTA BEAM COHERENCE: 99.4%</b></color>";
            }

            // 5.4秒以降にマゼンタビーム照射発動 (E37 原作タイムライン)
            if (t >= 5.4f && beamEffect != null)
            {
                beamEffect.gameObject.SetActive(true);
                float pulse = 0.7f + 0.3f * Mathf.Sin((t - 5.4f) * 20f);
                beamEffect.color = new Color(1.0f, 0.0f, 0.6f, pulse);
            }

            yield return null;
        }

        activeStopWaveCoroutine = null;

        // 照射終了・完了状態へ反映
        OnStopWaveCompleted();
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
