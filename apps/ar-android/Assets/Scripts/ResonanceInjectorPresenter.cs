using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.EventSystems;
using TMPro;
using GameState;

/// <summary>
/// PR #35 (ResonanceInjectorView / ProductionInteraction) 仕様に基づく
/// 画面下部4ノードオープンレールUI、マルチタッチ長押しチャージ、およびフィルター膜拡大接近演出
/// </summary>
public class ResonanceInjectorPresenter : MonoBehaviour
{
    public enum OpticalChannel
    {
        Red,
        Blue,
        Yellow,
        Green
    }

    [Header("Dependencies")]
    [SerializeField]
    private GameManagerScript gameManager;

    [Header("UI - 4 Nodes Rail (352pt Width)")]
    [SerializeField]
    private RectTransform railRoot;

    [SerializeField]
    private RectTransform[] nodeRects = new RectTransform[4];

    [SerializeField]
    private Image[] nodeOuterRings = new Image[4];

    [SerializeField]
    private Image[] nodeInnerRings = new Image[4];

    [SerializeField]
    private Image[] nodeDots = new Image[4];

    [SerializeField]
    private TextMeshProUGUI[] nodeLabels = new TextMeshProUGUI[4];

    [Header("UI - Central Film Frame (26% Size)")]
    [SerializeField]
    private RectTransform filmFrameRect;

    [SerializeField]
    private Image filmFrameBorder;

    [SerializeField]
    private Image filmFillImage;

    [SerializeField]
    private Image prismFlashImage;

    [Header("UI - Fullscreen Pass Tint")]
    [SerializeField]
    private Image screenTintOverlay;

    // 押下状態管理
    private readonly HashSet<OpticalChannel> heldChannels = new HashSet<OpticalChannel>();
    private float holdTimer = 0f;
    private const float ChargeDuration = 1.35f; // 形成に必要な長押し時間
    private const float PassDuration = 0.48f;   // 膜の手前拡大・通過時間
    private bool isFormed = false;
    private bool isPassing = false;

    // チャンネル定義色
    public static readonly Color ColorRed = new Color(1.0f, 0.22f, 0.18f, 1.0f);
    public static readonly Color ColorBlue = new Color(0.15f, 0.58f, 1.0f, 1.0f);
    public static readonly Color ColorYellow = new Color(0.96f, 0.80f, 0.22f, 1.0f);
    public static readonly Color ColorGreen = new Color(0.24f, 0.79f, 0.50f, 1.0f);
    public static readonly Color ColorPurple = new Color(0.68f, 0.35f, 0.96f, 1.0f);

    public void Init(GameManagerScript gm)
    {
        gameManager = gm;
        if (gameManager != null)
        {
            gameManager.StateChanged -= OnGameStateChanged;
            gameManager.StateChanged += OnGameStateChanged;
            OnGameStateChanged(gameManager.CurrentState);
        }
    }

    private void Awake()
    {
        if (gameManager == null)
        {
            gameManager = UnityEngine.Object.FindAnyObjectByType<GameManagerScript>();
        }
    }

    private void Start()
    {
        if (gameManager != null)
        {
            Init(gameManager);
        }
        ResetFilmFrame();
    }

    private void OnDestroy()
    {
        if (gameManager != null)
        {
            gameManager.StateChanged -= OnGameStateChanged;
        }
    }

    private void OnGameStateChanged(ArGameState state)
    {
        if (state == null) return;

        // 全画面フィルター色定着の初期同期
        UpdateScreenTint(state.CurrentFilter);

        // 停止波発信時や終了時はレールUIを非表示
        if (railRoot != null)
        {
            bool showRail = (state.Phase == GamePhase.Observation || state.Phase == GamePhase.Analysis || state.Phase == GamePhase.Interference);
            railRoot.gameObject.SetActive(showRail);
        }
    }

    /// <summary>
    /// ノードのタッチ開始 (PointerDown)
    /// </summary>
    public void OnNodePointerDown(int channelIndex)
    {
        if (isPassing) return;

        var channel = (OpticalChannel)channelIndex;
        heldChannels.Add(channel);

        // ノード押し込み演出 (0.87倍スケール)
        UpdateNodeVisuals();
    }

    /// <summary>
    /// ノードのタッチ終了 (PointerUp)
    /// </summary>
    public void OnNodePointerUp(int channelIndex)
    {
        var channel = (OpticalChannel)channelIndex;
        heldChannels.Remove(channel);

        UpdateNodeVisuals();

        // 形成完了前ならリセット
        if (!isPassing && heldChannels.Count == 0)
        {
            holdTimer = 0f;
            ResetFilmFrame();
        }
    }

    private void Update()
    {
        // PCエディタ環境用: Shiftキーによる2本指シミュレーション
        HandleKeyboardDebugInput();

        if (isPassing) return;

        if (heldChannels.Count > 0)
        {
            holdTimer += Time.deltaTime;
            float holdFraction = Mathf.Clamp01(holdTimer / ChargeDuration);

            // 膜の充填率 (OpticalFilmMotion: 最初の0.2秒は光供給パルス、その後下から上へ満ちる)
            float filledFraction = Mathf.Clamp01((holdFraction * ChargeDuration - 0.20f) / (ChargeDuration - 0.20f));

            Color currentColor = GetCurrentOpticalColor();
            UpdateChargingVisuals(currentColor, filledFraction);

            // 1.35秒到達で形成完了！
            if (holdTimer >= ChargeDuration && !isFormed)
            {
                isFormed = true;
                StartCoroutine(CoPlayPassAnimation(currentColor));
            }
        }
        else if (holdTimer > 0f && !isPassing)
        {
            // 指を離したときの急速減衰 (約0.3秒)
            holdTimer -= Time.deltaTime * 3.5f;
            if (holdTimer <= 0f)
            {
                holdTimer = 0f;
                ResetFilmFrame();
            }
            else
            {
                float holdFraction = Mathf.Clamp01(holdTimer / ChargeDuration);
                float filledFraction = Mathf.Clamp01((holdFraction * ChargeDuration - 0.20f) / (ChargeDuration - 0.20f));
                UpdateChargingVisuals(GetCurrentOpticalColor(), filledFraction);
            }
        }
    }

    private void HandleKeyboardDebugInput()
    {
#if (UNITY_EDITOR || UNITY_STANDALONE) && ENABLE_INPUT_SYSTEM
        var kb = UnityEngine.InputSystem.Keyboard.current;
        if (kb != null)
        {
            // 1:Red, 2:Blue, 3:Purple(同時), 0:None
            if (kb.digit1Key.wasPressedThisFrame)
            {
                heldChannels.Clear();
                heldChannels.Add(OpticalChannel.Red);
                UpdateNodeVisuals();
            }
            else if (kb.digit2Key.wasPressedThisFrame)
            {
                heldChannels.Clear();
                heldChannels.Add(OpticalChannel.Blue);
                UpdateNodeVisuals();
            }
            else if (kb.digit3Key.wasPressedThisFrame)
            {
                heldChannels.Clear();
                heldChannels.Add(OpticalChannel.Red);
                heldChannels.Add(OpticalChannel.Blue);
                UpdateNodeVisuals();
            }
            else if (kb.digit0Key.wasPressedThisFrame)
            {
                heldChannels.Clear();
                holdTimer = 0f;
                UpdateNodeVisuals();
                ResetFilmFrame();
                if (gameManager != null) gameManager.SetFilter(MarkerFilter.None);
            }
            if (kb.digit1Key.wasReleasedThisFrame || kb.digit2Key.wasReleasedThisFrame || kb.digit3Key.wasReleasedThisFrame)
            {
                heldChannels.Clear();
                UpdateNodeVisuals();
            }
        }
#elif (UNITY_EDITOR || UNITY_STANDALONE) && ENABLE_LEGACY_INPUT_MANAGER
        // 1:Red, 2:Blue, 3:Purple(同時), 0:None
        if (Input.GetKeyDown(KeyCode.Alpha1))
        {
            heldChannels.Clear();
            heldChannels.Add(OpticalChannel.Red);
            UpdateNodeVisuals();
        }
        else if (Input.GetKeyDown(KeyCode.Alpha2))
        {
            heldChannels.Clear();
            heldChannels.Add(OpticalChannel.Blue);
            UpdateNodeVisuals();
        }
        else if (Input.GetKeyDown(KeyCode.Alpha3))
        {
            heldChannels.Clear();
            heldChannels.Add(OpticalChannel.Red);
            heldChannels.Add(OpticalChannel.Blue);
            UpdateNodeVisuals();
        }
        else if (Input.GetKeyDown(KeyCode.Alpha0))
        {
            heldChannels.Clear();
            holdTimer = 0f;
            UpdateNodeVisuals();
            ResetFilmFrame();
            if (gameManager != null) gameManager.SetFilter(MarkerFilter.None);
        }
        if (Input.GetKeyUp(KeyCode.Alpha1) || Input.GetKeyUp(KeyCode.Alpha2) || Input.GetKeyUp(KeyCode.Alpha3))
        {
            heldChannels.Clear();
            UpdateNodeVisuals();
        }
#endif
    }

    private Color GetCurrentOpticalColor()
    {
        if (heldChannels.Contains(OpticalChannel.Red) && heldChannels.Contains(OpticalChannel.Blue))
        {
            // 赤＋青の同時長押し減法混色 -> PURPLE (紫)
            return ColorPurple;
        }
        if (heldChannels.Contains(OpticalChannel.Red)) return ColorRed;
        if (heldChannels.Contains(OpticalChannel.Blue)) return ColorBlue;
        if (heldChannels.Contains(OpticalChannel.Yellow)) return ColorYellow;
        if (heldChannels.Contains(OpticalChannel.Green)) return ColorGreen;
        return Color.white;
    }

    private MarkerFilter GetResultingFilter()
    {
        if (heldChannels.Contains(OpticalChannel.Red) && heldChannels.Contains(OpticalChannel.Blue))
        {
            return MarkerFilter.Purple;
        }
        if (heldChannels.Contains(OpticalChannel.Red)) return MarkerFilter.Red;
        if (heldChannels.Contains(OpticalChannel.Blue)) return MarkerFilter.Blue;
        // Yellow, Green は大謎の有効フィルター外のため None または None扱い
        return MarkerFilter.None;
    }

    private void UpdateNodeVisuals()
    {
        for (int i = 0; i < 4; i++)
        {
            var channel = (OpticalChannel)i;
            bool active = heldChannels.Contains(channel);

            if (nodeRects[i] != null)
            {
                nodeRects[i].localScale = Vector3.one * (active ? 0.87f : 1.0f);
            }
            if (nodeInnerRings[i] != null)
            {
                Color c = GetChannelBaseColor(channel);
                c.a = active ? 1.0f : 0.25f;
                nodeInnerRings[i].color = c;
            }
            if (nodeDots[i] != null)
            {
                nodeDots[i].rectTransform.sizeDelta = active ? new Vector2(16, 16) : new Vector2(8, 8);
            }
            if (nodeLabels[i] != null)
            {
                nodeLabels[i].color = new Color(1, 1, 1, active ? 1.0f : 0.65f);
            }
        }
    }

    private Color GetChannelBaseColor(OpticalChannel c)
    {
        return c switch
        {
            OpticalChannel.Red => ColorRed,
            OpticalChannel.Blue => ColorBlue,
            OpticalChannel.Yellow => ColorYellow,
            OpticalChannel.Green => ColorGreen,
            _ => Color.white
        };
    }

    private void UpdateChargingVisuals(Color color, float filledFraction)
    {
        if (filmFrameRect != null)
        {
            filmFrameRect.gameObject.SetActive(true);
            filmFrameRect.localScale = Vector3.one;
        }

        if (filmFrameBorder != null)
        {
            Color bc = color;
            bc.a = Mathf.Lerp(0.2f, 0.85f, filledFraction);
            filmFrameBorder.color = bc;
        }

        if (filmFillImage != null)
        {
            Color fc = color;
            fc.a = Mathf.Lerp(0.1f, 0.65f, filledFraction);
            filmFillImage.color = fc;
            // 下から上への充填 (fillAmount または anchorMax)
            filmFillImage.fillAmount = filledFraction;
        }
    }

    /// <summary>
    /// 形成完了時の拡大・通過演出コルーチン (0.48秒)
    /// </summary>
    private IEnumerator CoPlayPassAnimation(Color color)
    {
        isPassing = true;
        MarkerFilter targetFilter = GetResultingFilter();

        // 1. プリズム閃光 (約0.1秒)
        if (prismFlashImage != null)
        {
            prismFlashImage.gameObject.SetActive(true);
            prismFlashImage.color = new Color(1f, 1f, 1f, 0.9f);
        }

        float flashDuration = 0.10f;
        float elapsed = 0f;
        while (elapsed < flashDuration)
        {
            elapsed += Time.deltaTime;
            float t = elapsed / flashDuration;
            if (prismFlashImage != null)
            {
                prismFlashImage.color = new Color(1f, 1f, 1f, (1f - t) * 0.9f);
            }
            yield return null;
        }
        if (prismFlashImage != null) prismFlashImage.gameObject.SetActive(false);

        // 2. 膜の手前拡大・通過 (0.48秒、1 / (1 - SmoothStep(t)) の急加速拡大)
        elapsed = 0f;
        while (elapsed < PassDuration)
        {
            elapsed += Time.deltaTime;
            float t = Mathf.Clamp01(elapsed / PassDuration);
            float smoothT = Mathf.SmoothStep(0f, 1f, t);

            // Scale: 1.0 から急激に拡大してカメラを通り抜ける
            float scale = 1.0f / Mathf.Max(0.015f, 1.0f - smoothT);
            if (filmFrameRect != null)
            {
                filmFrameRect.localScale = Vector3.one * scale;
            }

            if (filmFrameBorder != null)
            {
                Color bc = color;
                bc.a = (1f - smoothT) * 0.85f;
                filmFrameBorder.color = bc;
            }
            if (filmFillImage != null)
            {
                Color fc = color;
                fc.a = (1f - smoothT) * 0.65f;
                filmFillImage.color = fc;
            }

            // 半分以上通過した段階で全画面ティントを定着開始
            if (t > 0.45f)
            {
                float tintAlpha = Mathf.InverseLerp(0.45f, 1.0f, t);
                SetScreenTintAlpha(color, tintAlpha);
            }

            yield return null;
        }

        // 3. 通過完了！ゲームロジックへフィルター適用
        if (gameManager != null)
        {
            gameManager.SetFilter(targetFilter);
        }

        ResetFilmFrame();
        isPassing = false;
        isFormed = false;
        holdTimer = 0f;
        heldChannels.Clear();
        UpdateNodeVisuals();
    }

    private void ResetFilmFrame()
    {
        if (filmFrameRect != null)
        {
            filmFrameRect.gameObject.SetActive(false);
            filmFrameRect.localScale = Vector3.one;
        }
        if (prismFlashImage != null)
        {
            prismFlashImage.gameObject.SetActive(false);
        }
    }

    private void UpdateScreenTint(MarkerFilter filter)
    {
        if (screenTintOverlay == null) return;

        switch (filter)
        {
            case MarkerFilter.Red:
                screenTintOverlay.gameObject.SetActive(true);
                screenTintOverlay.color = new Color(ColorRed.r, ColorRed.g, ColorRed.b, 0.22f);
                break;
            case MarkerFilter.Blue:
                screenTintOverlay.gameObject.SetActive(true);
                screenTintOverlay.color = new Color(ColorBlue.r, ColorBlue.g, ColorBlue.b, 0.22f);
                break;
            case MarkerFilter.Purple:
                screenTintOverlay.gameObject.SetActive(true);
                screenTintOverlay.color = new Color(ColorPurple.r, ColorPurple.g, ColorPurple.b, 0.22f);
                break;
            default:
                screenTintOverlay.gameObject.SetActive(false);
                break;
        }
    }

    private void SetScreenTintAlpha(Color color, float alpha)
    {
        if (screenTintOverlay == null) return;
        screenTintOverlay.gameObject.SetActive(true);
        screenTintOverlay.color = new Color(color.r, color.g, color.b, alpha * 0.22f);
    }
}
