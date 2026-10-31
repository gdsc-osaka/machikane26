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
    private Material opticalOverlayMaterial;
    private Material opticalGlowMaterial;
    private Image screenTintGlow;
    private Material opticalFilmMaterial;
    private OpticalSupplyGraphic supplyGraphic;
    private Sprite ringSprite;
    private Sprite dotSprite;
    private Texture2D ringTexture;
    private Texture2D dotTexture;
    private bool opticalFilmVisible;
    private MarkerFilter displayedFilter = MarkerFilter.None;
    private bool filterPanelOpen;
    private float lastInteraction;
    private float releasedHold;
    private float releaseElapsed;
    private Color formingColor = Color.white;
    private Color formingTransmission = Color.white;
    private MarkerFilter formingFilter = MarkerFilter.None;
    public bool IsFilterPanelOpen => filterPanelOpen;
    public bool IsBusy => isPassing || heldChannels.Count > 0;

    // チャンネル定義色
    public static readonly Color ColorRed = new Color(1.0f, 0.22f, 0.18f, 1.0f);
    public static readonly Color ColorBlue = new Color(0.15f, 0.58f, 1.0f, 1.0f);
    public static readonly Color ColorYellow = new Color(0.96f, 0.80f, 0.22f, 1.0f);
    public static readonly Color ColorGreen = new Color(0.24f, 0.79f, 0.50f, 1.0f);

    // 混色定義色 (iOS OpticalColorant 減法混色スペクトル準拠)
    public static readonly Color ColorPurple = new Color(0.68f, 0.35f, 0.96f, 1.0f);      // Red + Blue
    public static readonly Color ColorOrange = new Color(0.95f, 0.45f, 0.10f, 1.0f);      // Red + Yellow
    public static readonly Color ColorOlive = new Color(0.65f, 0.55f, 0.20f, 1.0f);       // Red + Green
    public static readonly Color ColorBlueYellow = new Color(0.35f, 0.75f, 0.60f, 1.0f);  // Blue + Yellow (青+黄 / ミントグリーン)
    public static readonly Color ColorCyan = new Color(0.10f, 0.75f, 0.90f, 1.0f);        // Blue + Green
    public static readonly Color ColorYellowGreen = new Color(0.60f, 0.85f, 0.15f, 1.0f); // Yellow + Green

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
        if (screenTintOverlay != null)
        {
            var template = Resources.Load<Material>("OpticalFilterOverlay");
            if (template != null)
            {
                opticalOverlayMaterial = new Material(template);
                screenTintOverlay.material = opticalOverlayMaterial;
                screenTintOverlay.color = Color.white;
                // Apply the optical filter to the camera, beneath the UI controls.
                screenTintOverlay.transform.SetAsFirstSibling();
            }
            var glowTemplate = Resources.Load<Material>("OpticalFilterGlow");
            if (glowTemplate != null && screenTintOverlay.transform.parent is RectTransform hudRoot)
            {
                var glow = new GameObject("ScreenTintGlow", typeof(RectTransform), typeof(Image));
                glow.transform.SetParent(hudRoot, false);
                var rect = (RectTransform)glow.transform;
                rect.anchorMin = Vector2.zero; rect.anchorMax = Vector2.one;
                rect.offsetMin = rect.offsetMax = Vector2.zero;
                glow.transform.SetSiblingIndex(screenTintOverlay.transform.GetSiblingIndex() + 1);
                screenTintGlow = glow.GetComponent<Image>();
                screenTintGlow.raycastTarget = false;
                opticalGlowMaterial = new Material(glowTemplate);
                screenTintGlow.material = opticalGlowMaterial;
                glow.SetActive(false);
            }
        }
        if (filmFrameRect != null)
        {
            // SwiftUI uses a top-origin y of 0.46; Unity UI anchors use a bottom origin.
            filmFrameRect.anchorMin = new Vector2(.37f, .41f);
            filmFrameRect.anchorMax = new Vector2(.63f, .67f);
            filmFrameRect.offsetMin = filmFrameRect.offsetMax = Vector2.zero;
        }
        var filmTemplate = Resources.Load<Material>("OpticalFilm");
        if (filmFrameBorder != null && filmTemplate != null)
        {
            opticalFilmMaterial = new Material(filmTemplate);
            filmFrameBorder.material = opticalFilmMaterial;
            filmFrameBorder.color = Color.white;
            if (filmFillImage != null) filmFillImage.enabled = false;
            if (prismFlashImage != null) prismFlashImage.enabled = false;
        }
        BuildNodeSprites();
        if (filmFrameRect != null && filmFrameRect.parent is RectTransform hud)
        {
            var supply = new GameObject("OpticalSupply", typeof(RectTransform), typeof(CanvasRenderer), typeof(OpticalSupplyGraphic));
            supply.transform.SetParent(hud, false);
            var rect = (RectTransform)supply.transform;
            rect.anchorMin = Vector2.zero; rect.anchorMax = Vector2.one;
            rect.offsetMin = rect.offsetMax = Vector2.zero;
            supplyGraphic = supply.GetComponent<OpticalSupplyGraphic>();
            supplyGraphic.raycastTarget = false;
            supply.transform.SetSiblingIndex(filmFrameRect.GetSiblingIndex());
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
        if (opticalOverlayMaterial != null) Destroy(opticalOverlayMaterial);
        if (opticalGlowMaterial != null) Destroy(opticalGlowMaterial);
        if (screenTintGlow != null) Destroy(screenTintGlow.gameObject);
        if (opticalFilmMaterial != null) Destroy(opticalFilmMaterial);
        if (ringSprite != null) Destroy(ringSprite);
        if (dotSprite != null) Destroy(dotSprite);
        if (ringTexture != null) Destroy(ringTexture);
        if (dotTexture != null) Destroy(dotTexture);
        if (supplyGraphic != null) Destroy(supplyGraphic.gameObject);
    }

    private void OnGameStateChanged(ArGameState state)
    {
        if (state == null) return;

        // 全画面フィルター色定着の初期同期
        UpdateScreenTint(state.CurrentFilter);

        // 停止波発信時や終了時はレールUIを非表示
        if (railRoot != null)
        {
            if (!CanOpenPanel(state) && filterPanelOpen)
            {
                StopAllCoroutines();
                isPassing = isFormed = false;
                SetFilterPanelOpen(false);
                return;
            }
            bool showRail = filterPanelOpen && CanOpenPanel(state);
            if (!CanOpenPanel(state)) filterPanelOpen = false;
            railRoot.gameObject.SetActive(showRail);
        }
    }

    private static bool CanOpenPanel(ArGameState state)
        => state != null && (state.Phase == GamePhase.None || state.Phase == GamePhase.Observation ||
            state.Phase == GamePhase.Analysis || (state.Phase == GamePhase.Interference && state.InterferenceCleared && state.FinalPuzzleUnlocked));

    public void SetFilterPanelOpen(bool open)
    {
        if (open && (gameManager == null || !CanOpenPanel(gameManager.CurrentState))) return;
        if (isPassing) return;
        filterPanelOpen = open;
        lastInteraction = Time.unscaledTime;
        if (!open) { heldChannels.Clear(); holdTimer = releasedHold = 0f; ResetFilmFrame(); UpdateNodeVisuals(); }
        if (railRoot != null) railRoot.gameObject.SetActive(open);
    }

    public void ToggleFilterPanel() => SetFilterPanelOpen(!filterPanelOpen);
    public void ClearFilter() { SetFilterPanelOpen(false); gameManager?.SetFilter(MarkerFilter.None); }

    /// <summary>
    /// ノードのタッチ開始 (PointerDown)
    /// </summary>
    public void OnNodePointerDown(int channelIndex)
    {
        if (isPassing) return;
        var substance = UnityEngine.Object.FindAnyObjectByType<UnknownSubstancePresenter>();
        if (substance != null && substance.IsPeeling) return;

        var channel = (OpticalChannel)channelIndex;
        if (heldChannels.Add(channel)) { holdTimer = 0f; releasedHold = 0f; }
        lastInteraction = Time.unscaledTime;

        // ノード押し込み演出 (0.87倍スケール)
        UpdateNodeVisuals();
    }

    /// <summary>
    /// ノードのタッチ終了 (PointerUp)
    /// </summary>
    public void OnNodePointerUp(int channelIndex)
    {
        var channel = (OpticalChannel)channelIndex;
        if (!heldChannels.Remove(channel)) return;
        lastInteraction = Time.unscaledTime;

        UpdateNodeVisuals();

        // 形成完了前ならリセット
        if (!isPassing && heldChannels.Count == 0)
        {
            releasedHold = holdTimer;
            releaseElapsed = 0f;
        }
        else if (!isPassing) holdTimer = 0f;
    }

    private void Update()
    {
        // PCエディタ環境用: 数字キーによるシミュレーション
        HandleKeyboardDebugInput();

        if (isPassing) return;

        if (heldChannels.Count > 0)
        {
            holdTimer += Time.deltaTime;
            float holdFraction = Mathf.Clamp01(holdTimer / ChargeDuration);

            // 膜の充填率 (OpticalFilmMotion: 最初の0.2秒は光供給パルス、その後下から上へ満ちる)
            float filledFraction = Mathf.Clamp01((holdFraction * ChargeDuration - 0.20f) / (ChargeDuration - 0.20f));

            Color currentColor = GetCurrentOpticalColor();
            formingColor = currentColor;
            formingTransmission = ScreenTransmission(heldChannels);
            formingFilter = GetResultingFilter();
            UpdateChargingVisuals(currentColor, filledFraction);
            int heldMask = 0;
            foreach (var channel in heldChannels) heldMask |= 1 << (int)channel;
            supplyGraphic?.SetState(nodeRects, filmFrameRect, heldMask, holdTimer, filledFraction);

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
            releaseElapsed += Time.deltaTime;
            holdTimer = releasedHold * Mathf.Clamp01(1f - releaseElapsed / .3f);
            if (holdTimer <= 0f)
            {
                holdTimer = 0f;
                ResetFilmFrame();
            }
            else
            {
                float holdFraction = Mathf.Clamp01(holdTimer / ChargeDuration);
                float filledFraction = Mathf.Clamp01((holdFraction * ChargeDuration - 0.20f) / (ChargeDuration - 0.20f));
                UpdateChargingVisuals(formingColor, filledFraction);
            }
        }
        if (heldChannels.Count == 0) supplyGraphic?.SetState(nodeRects, filmFrameRect, 0, 0f, 0f);
        if (filterPanelOpen && heldChannels.Count == 0 && holdTimer <= 0f && Time.unscaledTime - lastInteraction >= 3.5f)
            SetFilterPanelOpen(false);
    }

    private void HandleKeyboardDebugInput()
    {
#if (UNITY_EDITOR || UNITY_STANDALONE) && ENABLE_INPUT_SYSTEM
        var kb = UnityEngine.InputSystem.Keyboard.current;
        if (kb != null)
        {
            if (kb.digit1Key.wasPressedThisFrame || kb.digit2Key.wasPressedThisFrame || kb.digit3Key.wasPressedThisFrame ||
                kb.digit4Key.wasPressedThisFrame || kb.digit5Key.wasPressedThisFrame || kb.digit6Key.wasPressedThisFrame ||
                kb.digit7Key.wasPressedThisFrame || kb.digit8Key.wasPressedThisFrame || kb.digit9Key.wasPressedThisFrame)
            {
                holdTimer = releasedHold = 0f;
                lastInteraction = Time.unscaledTime;
            }
            // 1:Red, 2:Blue, 3:Purple(Red+Blue), 4:Yellow, 5:Green, 6:Orange(Red+Yellow), 7:Cyan(Blue+Green), 8:YellowGreen(Yellow+Green), 9:Olive(Red+Green), 0:None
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
            else if (kb.digit4Key.wasPressedThisFrame)
            {
                heldChannels.Clear();
                heldChannels.Add(OpticalChannel.Yellow);
                UpdateNodeVisuals();
            }
            else if (kb.digit5Key.wasPressedThisFrame)
            {
                heldChannels.Clear();
                heldChannels.Add(OpticalChannel.Green);
                UpdateNodeVisuals();
            }
            else if (kb.digit6Key.wasPressedThisFrame)
            {
                heldChannels.Clear();
                heldChannels.Add(OpticalChannel.Red);
                heldChannels.Add(OpticalChannel.Yellow);
                UpdateNodeVisuals();
            }
            else if (kb.digit7Key.wasPressedThisFrame)
            {
                heldChannels.Clear();
                heldChannels.Add(OpticalChannel.Blue);
                heldChannels.Add(OpticalChannel.Green);
                UpdateNodeVisuals();
            }
            else if (kb.digit8Key.wasPressedThisFrame)
            {
                heldChannels.Clear();
                heldChannels.Add(OpticalChannel.Yellow);
                heldChannels.Add(OpticalChannel.Green);
                UpdateNodeVisuals();
            }
            else if (kb.digit9Key.wasPressedThisFrame)
            {
                heldChannels.Clear();
                heldChannels.Add(OpticalChannel.Red);
                heldChannels.Add(OpticalChannel.Green);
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
            if (kb.digit1Key.wasReleasedThisFrame || kb.digit2Key.wasReleasedThisFrame || kb.digit3Key.wasReleasedThisFrame ||
                kb.digit4Key.wasReleasedThisFrame || kb.digit5Key.wasReleasedThisFrame || kb.digit6Key.wasReleasedThisFrame ||
                kb.digit7Key.wasReleasedThisFrame || kb.digit8Key.wasReleasedThisFrame || kb.digit9Key.wasReleasedThisFrame)
            {
                releasedHold = holdTimer;
                releaseElapsed = 0f;
                heldChannels.Clear();
                UpdateNodeVisuals();
            }
        }
#elif (UNITY_EDITOR || UNITY_STANDALONE) && ENABLE_LEGACY_INPUT_MANAGER
        if (Input.GetKeyDown(KeyCode.Alpha1) || Input.GetKeyDown(KeyCode.Alpha2) || Input.GetKeyDown(KeyCode.Alpha3) ||
            Input.GetKeyDown(KeyCode.Alpha4) || Input.GetKeyDown(KeyCode.Alpha5) || Input.GetKeyDown(KeyCode.Alpha6) ||
            Input.GetKeyDown(KeyCode.Alpha7) || Input.GetKeyDown(KeyCode.Alpha8) || Input.GetKeyDown(KeyCode.Alpha9))
        {
            holdTimer = releasedHold = 0f;
            lastInteraction = Time.unscaledTime;
        }
        // 1:Red, 2:Blue, 3:Purple(Red+Blue), 4:Yellow, 5:Green, 6:Orange, 7:Cyan, 8:YellowGreen, 9:Olive, 0:None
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
        else if (Input.GetKeyDown(KeyCode.Alpha4))
        {
            heldChannels.Clear();
            heldChannels.Add(OpticalChannel.Yellow);
            UpdateNodeVisuals();
        }
        else if (Input.GetKeyDown(KeyCode.Alpha5))
        {
            heldChannels.Clear();
            heldChannels.Add(OpticalChannel.Green);
            UpdateNodeVisuals();
        }
        else if (Input.GetKeyDown(KeyCode.Alpha6))
        {
            heldChannels.Clear();
            heldChannels.Add(OpticalChannel.Red);
            heldChannels.Add(OpticalChannel.Yellow);
            UpdateNodeVisuals();
        }
        else if (Input.GetKeyDown(KeyCode.Alpha7))
        {
            heldChannels.Clear();
            heldChannels.Add(OpticalChannel.Blue);
            heldChannels.Add(OpticalChannel.Green);
            UpdateNodeVisuals();
        }
        else if (Input.GetKeyDown(KeyCode.Alpha8))
        {
            heldChannels.Clear();
            heldChannels.Add(OpticalChannel.Yellow);
            heldChannels.Add(OpticalChannel.Green);
            UpdateNodeVisuals();
        }
        else if (Input.GetKeyDown(KeyCode.Alpha9))
        {
            heldChannels.Clear();
            heldChannels.Add(OpticalChannel.Red);
            heldChannels.Add(OpticalChannel.Green);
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
        if (Input.GetKeyUp(KeyCode.Alpha1) || Input.GetKeyUp(KeyCode.Alpha2) || Input.GetKeyUp(KeyCode.Alpha3) ||
            Input.GetKeyUp(KeyCode.Alpha4) || Input.GetKeyUp(KeyCode.Alpha5) || Input.GetKeyUp(KeyCode.Alpha6) ||
            Input.GetKeyUp(KeyCode.Alpha7) || Input.GetKeyUp(KeyCode.Alpha8) || Input.GetKeyUp(KeyCode.Alpha9))
        {
            releasedHold = holdTimer;
            releaseElapsed = 0f;
            heldChannels.Clear();
            UpdateNodeVisuals();
        }
#endif
    }

    /// <summary>
    /// 現在長押し中のノード組み合わせに基づく膜・エフェクト描画色
    /// </summary>
    public Color GetCurrentOpticalColor()
    {
        if (heldChannels.Count == 2)
        {
            if (heldChannels.Contains(OpticalChannel.Red) && heldChannels.Contains(OpticalChannel.Blue)) return ColorPurple;
            if (heldChannels.Contains(OpticalChannel.Red) && heldChannels.Contains(OpticalChannel.Yellow)) return ColorOrange;
            if (heldChannels.Contains(OpticalChannel.Red) && heldChannels.Contains(OpticalChannel.Green)) return ColorOlive;
            if (heldChannels.Contains(OpticalChannel.Blue) && heldChannels.Contains(OpticalChannel.Yellow)) return ColorBlueYellow;
            if (heldChannels.Contains(OpticalChannel.Blue) && heldChannels.Contains(OpticalChannel.Green)) return ColorCyan;
            if (heldChannels.Contains(OpticalChannel.Yellow) && heldChannels.Contains(OpticalChannel.Green)) return ColorYellowGreen;
        }
        else if (heldChannels.Count == 1)
        {
            if (heldChannels.Contains(OpticalChannel.Red)) return ColorRed;
            if (heldChannels.Contains(OpticalChannel.Blue)) return ColorBlue;
            if (heldChannels.Contains(OpticalChannel.Yellow)) return ColorYellow;
            if (heldChannels.Contains(OpticalChannel.Green)) return ColorGreen;
        }
        else if (heldChannels.Count > 2)
        {
            return CalculateDynamicSubtractiveColor(heldChannels);
        }
        return Color.white;
    }

    /// <summary>
    /// 長押し完了時にゲーム状態へ適用する MarkerFilter を決定
    /// </summary>
    public MarkerFilter GetResultingFilter()
    {
        if (heldChannels.Count == 2)
        {
            if (heldChannels.Contains(OpticalChannel.Red) && heldChannels.Contains(OpticalChannel.Blue))
                return MarkerFilter.Purple;
            if (heldChannels.Contains(OpticalChannel.Red) && heldChannels.Contains(OpticalChannel.Yellow))
                return MarkerFilter.Orange;
            if (heldChannels.Contains(OpticalChannel.Red) && heldChannels.Contains(OpticalChannel.Green))
                return MarkerFilter.Olive;
            if (heldChannels.Contains(OpticalChannel.Blue) && heldChannels.Contains(OpticalChannel.Yellow))
                return MarkerFilter.BlueYellow;
            if (heldChannels.Contains(OpticalChannel.Blue) && heldChannels.Contains(OpticalChannel.Green))
                return MarkerFilter.Cyan;
            if (heldChannels.Contains(OpticalChannel.Yellow) && heldChannels.Contains(OpticalChannel.Green))
                return MarkerFilter.YellowGreen;
        }
        else if (heldChannels.Count == 1)
        {
            if (heldChannels.Contains(OpticalChannel.Red)) return MarkerFilter.Red;
            if (heldChannels.Contains(OpticalChannel.Blue)) return MarkerFilter.Blue;
            if (heldChannels.Contains(OpticalChannel.Yellow)) return MarkerFilter.Yellow;
            if (heldChannels.Contains(OpticalChannel.Green)) return MarkerFilter.Green;
        }

        return MarkerFilter.None;
    }

    /// <summary>
    /// 各フィルターに対応する代表描画色を取得
    /// </summary>
    public static Color GetFilterColor(MarkerFilter filter)
    {
        return filter switch
        {
            MarkerFilter.Red => ColorRed,
            MarkerFilter.Blue => ColorBlue,
            MarkerFilter.Purple => ColorPurple,
            MarkerFilter.Yellow => ColorYellow,
            MarkerFilter.Green => ColorGreen,
            MarkerFilter.Orange => ColorOrange,
            MarkerFilter.Cyan => ColorCyan,
            MarkerFilter.YellowGreen => ColorYellowGreen,
            MarkerFilter.Olive => ColorOlive,
            MarkerFilter.BlueYellow => ColorBlueYellow,
            _ => Color.clear
        };
    }

    /// <summary>
    /// iOS OpticalColorant に準拠した減法混色（Subtractive Color Mixing）計算
    /// </summary>
    public static Color CalculateDynamicSubtractiveColor(IEnumerable<OpticalChannel> channels)
    {
        float tx = 1.0f, ty = 1.0f, tz = 1.0f;
        foreach (var c in channels)
        {
            switch (c)
            {
                case OpticalChannel.Red: tx *= 0.98f; ty *= 0.10f; tz *= 0.25f; break;
                case OpticalChannel.Blue: tx *= 0.12f; ty *= 0.16f; tz *= 0.98f; break;
                case OpticalChannel.Yellow: tx *= 0.95f; ty *= 0.83f; tz *= 0.12f; break;
                case OpticalChannel.Green: tx *= 0.16f; ty *= 0.78f; tz *= 0.26f; break;
            }
        }
        float peak = Mathf.Max(tx, Mathf.Max(ty, tz));
        if (peak <= 0.0001f) return new Color(0.1f, 0.1f, 0.1f, 1f);
        float factor = 0.82f / peak;
        return new Color(tx * factor, ty * factor, tz * factor, 1.0f);
    }

    private static Color ScreenTransmission(IEnumerable<OpticalChannel> channels)
    {
        float r = 1f, g = 1f, b = 1f;
        foreach (var channel in channels)
        {
            switch (channel)
            {
                case OpticalChannel.Red: r *= .98f; g *= .10f; b *= .25f; break;
                case OpticalChannel.Blue: r *= .12f; g *= .16f; b *= .98f; break;
                case OpticalChannel.Yellow: r *= .95f; g *= .83f; b *= .12f; break;
                case OpticalChannel.Green: r *= .16f; g *= .78f; b *= .26f; break;
            }
        }
        return new Color(Mathf.Pow(r, .55f), Mathf.Pow(g, .55f), Mathf.Pow(b, .55f), 1f);
    }

    private static Color ScreenTransmission(MarkerFilter filter) => filter switch
    {
        MarkerFilter.Red => ScreenTransmission(new[] { OpticalChannel.Red }),
        MarkerFilter.Blue => ScreenTransmission(new[] { OpticalChannel.Blue }),
        MarkerFilter.Green => ScreenTransmission(new[] { OpticalChannel.Green }),
        MarkerFilter.Yellow => ScreenTransmission(new[] { OpticalChannel.Yellow }),
        MarkerFilter.Purple => ScreenTransmission(new[] { OpticalChannel.Red, OpticalChannel.Blue }),
        MarkerFilter.Orange => ScreenTransmission(new[] { OpticalChannel.Red, OpticalChannel.Yellow }),
        MarkerFilter.Olive => ScreenTransmission(new[] { OpticalChannel.Red, OpticalChannel.Green }),
        MarkerFilter.BlueYellow => ScreenTransmission(new[] { OpticalChannel.Blue, OpticalChannel.Yellow }),
        MarkerFilter.Cyan => ScreenTransmission(new[] { OpticalChannel.Blue, OpticalChannel.Green }),
        MarkerFilter.YellowGreen => ScreenTransmission(new[] { OpticalChannel.Yellow, OpticalChannel.Green }),
        _ => Color.white
    };

    private void SetTintFilm(Color transmission, float halfExtent, float filledFraction)
    {
        if (opticalOverlayMaterial == null || screenTintOverlay == null) return;
        opticalFilmVisible = filledFraction > 0f;
        opticalOverlayMaterial.SetColor("_IncomingTransmission", transmission);
        opticalOverlayMaterial.SetFloat("_FilmActive", opticalFilmVisible ? 1f : 0f);
        opticalOverlayMaterial.SetFloat("_FilmExtent", Mathf.Clamp01(halfExtent));
        opticalOverlayMaterial.SetFloat("_FilmFill", Mathf.Clamp01(filledFraction));
        screenTintOverlay.gameObject.SetActive(opticalFilmVisible || displayedFilter != MarkerFilter.None);
        if (opticalGlowMaterial != null && screenTintGlow != null)
        {
            opticalGlowMaterial.SetColor("_IncomingColor", formingColor);
            opticalGlowMaterial.SetFloat("_FilmActive", opticalFilmVisible ? 1f : 0f);
            opticalGlowMaterial.SetFloat("_FilmExtent", Mathf.Clamp01(halfExtent));
            opticalGlowMaterial.SetFloat("_FilmFill", Mathf.Clamp01(filledFraction));
            screenTintGlow.gameObject.SetActive(opticalFilmVisible || displayedFilter != MarkerFilter.None);
        }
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
        gameManager?.SetOpticalFilm(formingFilter, 0.13f, filledFraction);
        SetTintFilm(formingTransmission, 0.13f, filledFraction);
        if (filmFrameRect != null)
        {
            filmFrameRect.gameObject.SetActive(filledFraction > 0f);
            filmFrameRect.localScale = Vector3.one;
        }

        if (opticalFilmMaterial != null)
        {
            opticalFilmMaterial.SetColor("_Color", color);
            opticalFilmMaterial.SetFloat("_Fill", filledFraction);
            opticalFilmMaterial.SetFloat("_PassAge", -1f);
        }
        else if (filmFrameBorder != null)
        {
            Color bc = color;
            bc.a = Mathf.Lerp(0.2f, 0.85f, filledFraction);
            filmFrameBorder.color = bc;
        }

        if (filmFillImage != null && opticalFilmMaterial == null)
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
        supplyGraphic?.SetState(nodeRects, filmFrameRect, 0, 0f, 0f);
        MarkerFilter targetFilter = formingFilter;
        Color targetTransmission = formingTransmission;

        // 1. プリズム閃光 (約0.1秒)
        if (prismFlashImage != null && opticalFilmMaterial == null)
        {
            prismFlashImage.gameObject.SetActive(true);
            prismFlashImage.color = new Color(1f, 1f, 1f, 0.9f);
        }

        float elapsed = 0f;
        // The flash overlaps the 0.48s film pass, as in the adopted iOS timing.
        while (elapsed < PassDuration)
        {
            elapsed += Time.deltaTime;
            float t = Mathf.Clamp01(elapsed / PassDuration);
            float smoothT = Mathf.SmoothStep(0f, 1f, t);

            // Scale: 1.0 から急激に拡大してカメラを通り抜ける
            float scale = 1.0f / Mathf.Max(0.012f, 1.0f - smoothT);
            gameManager?.SetOpticalFilm(targetFilter, Mathf.Min(1f, 0.13f * scale), 1f);
            SetTintFilm(targetTransmission, Mathf.Min(1f, 0.13f * scale), 1f);
            if (opticalFilmMaterial != null) opticalFilmMaterial.SetFloat("_PassAge", elapsed);
            if (prismFlashImage != null && opticalFilmMaterial == null)
            {
                prismFlashImage.color = new Color(1f, 1f, 1f, Mathf.Clamp01(1f - elapsed / 0.10f) * 0.9f);
                if (elapsed >= 0.10f) prismFlashImage.gameObject.SetActive(false);
            }
            if (filmFrameRect != null)
            {
                filmFrameRect.localScale = Vector3.one * scale;
            }

            if (filmFrameBorder != null && opticalFilmMaterial == null)
            {
                Color bc = color;
                bc.a = (1f - smoothT) * 0.85f;
                filmFrameBorder.color = bc;
            }
            if (filmFillImage != null && opticalFilmMaterial == null)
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
        SetFilterPanelOpen(false);
    }

    private void ResetFilmFrame()
    {
        supplyGraphic?.SetState(nodeRects, filmFrameRect, 0, 0f, 0f);
        gameManager?.SetOpticalFilm(null, 0f, 0f);
        SetTintFilm(Color.white, 0f, 0f);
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

        displayedFilter = filter;
        if (opticalGlowMaterial != null && screenTintGlow != null)
        {
            opticalGlowMaterial.SetColor("_BaseColor", GetFilterColor(filter));
            screenTintGlow.gameObject.SetActive(filter != MarkerFilter.None || opticalFilmVisible);
        }
        if (opticalOverlayMaterial != null)
        {
            opticalOverlayMaterial.SetColor("_BaseTransmission", ScreenTransmission(filter));
            screenTintOverlay.gameObject.SetActive(filter != MarkerFilter.None || opticalFilmVisible);
            return;
        }

        if (filter == MarkerFilter.None)
        {
            screenTintOverlay.gameObject.SetActive(false);
            return;
        }

        Color col = GetFilterColor(filter);
        screenTintOverlay.gameObject.SetActive(true);
        screenTintOverlay.color = new Color(col.r, col.g, col.b, 0.22f);
    }

    private void SetScreenTintAlpha(Color color, float alpha)
    {
        if (opticalOverlayMaterial != null) return;
        if (screenTintOverlay == null) return;
        screenTintOverlay.gameObject.SetActive(true);
        screenTintOverlay.color = new Color(color.r, color.g, color.b, alpha * 0.22f);
    }

    private void BuildNodeSprites()
    {
        ringTexture = MakeCircleTexture(true);
        dotTexture = MakeCircleTexture(false);
        ringSprite = Sprite.Create(ringTexture, new Rect(0, 0, 64, 64), new Vector2(.5f, .5f));
        dotSprite = Sprite.Create(dotTexture, new Rect(0, 0, 64, 64), new Vector2(.5f, .5f));
        for (int i = 0; i < 4; i++)
        {
            if (nodeOuterRings[i] != null) nodeOuterRings[i].sprite = ringSprite;
            if (nodeInnerRings[i] != null) nodeInnerRings[i].sprite = ringSprite;
            if (nodeDots[i] != null) nodeDots[i].sprite = dotSprite;
        }
    }

    private static Texture2D MakeCircleTexture(bool ring)
    {
        var texture = new Texture2D(64, 64, TextureFormat.RGBA32, false) { name = ring ? "Optical Ring" : "Optical Dot" };
        var pixels = new Color[64 * 64];
        for (int y = 0; y < 64; y++) for (int x = 0; x < 64; x++)
        {
            float dx = (x + .5f - 32f) / 32f, dy = (y + .5f - 32f) / 32f;
            float distance = Mathf.Sqrt(dx*dx + dy*dy);
            float alpha = Mathf.Clamp01((1f-distance)*32f);
            if (ring) alpha *= Mathf.Clamp01((distance-.89f)*32f);
            pixels[y*64+x] = new Color(1, 1, 1, alpha);
        }
        texture.SetPixels(pixels); texture.Apply(); return texture;
    }
}
