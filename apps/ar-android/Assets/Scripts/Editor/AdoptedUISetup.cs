using UnityEngine;
using UnityEngine.UI;
using UnityEditor;
using TMPro;

public static class AdoptedUISetup
{
    [MenuItem("Assets/MachikaneAR/Force Recompile Scripts")]
    public static void ForceRecompile()
    {
        AssetDatabase.Refresh(ImportAssetOptions.ForceUpdate);
        UnityEditor.Compilation.CompilationPipeline.RequestScriptCompilation();
        Debug.Log("[AdoptedUISetup] Force requested script compilation!");
    }

    [MenuItem("Assets/MachikaneAR/Setup SF HUD & Control Buttons")]
    public static void SetupUI()
    {
        string scenePath = "Assets/Scenes/SampleScene.unity";
        var activeScene = UnityEditor.SceneManagement.EditorSceneManager.GetActiveScene();
        if (activeScene.path != scenePath)
        {
            activeScene = UnityEditor.SceneManagement.EditorSceneManager.OpenScene(scenePath);
        }

        // 1. シーン内の Canvas を検索または生成
        var canvas = Object.FindAnyObjectByType<Canvas>();
        if (canvas == null)
        {
            var canvasObj = new GameObject("Canvas");
            canvas = canvasObj.AddComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            var scaler = canvasObj.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1080, 1920); // 縦向き標準
            canvasObj.AddComponent<GraphicRaycaster>();
        }

        // EventSystem の確認
        if (Object.FindAnyObjectByType<UnityEngine.EventSystems.EventSystem>() == null)
        {
            var esObj = new GameObject("EventSystem");
            esObj.AddComponent<UnityEngine.EventSystems.EventSystem>();
            esObj.AddComponent<UnityEngine.EventSystems.StandaloneInputModule>();
        }

        // フォントの取得
        TMP_FontAsset font = AssetDatabase.LoadAssetAtPath<TMP_FontAsset>("Assets/Fonts/ZenKakuGothicNew SDF.asset");

        // 既存の古いUI要素を全て整理（不要な旧Panel, NextStepButton, FilterButton, SF_HUD_Rootの重複防止）
        for (int i = canvas.transform.childCount - 1; i >= 0; i--)
        {
            var child = canvas.transform.GetChild(i);
            Object.DestroyImmediate(child.gameObject);
        }

        // 2. SF HUD Root
        var hudRoot = new GameObject("SF_HUD_Root");
        hudRoot.transform.SetParent(canvas.transform, false);
        var hudRect = hudRoot.AddComponent<RectTransform>();
        hudRect.anchorMin = Vector2.zero;
        hudRect.anchorMax = Vector2.one;
        hudRect.offsetMin = Vector2.zero;
        hudRect.offsetMax = Vector2.zero;

        // --- 全画面干渉ノイズ オーバーレイ (E11/E14) ---
        string matDir = "Assets/Materials";
        if (!AssetDatabase.IsValidFolder(matDir))
        {
            AssetDatabase.CreateFolder("Assets", "Materials");
        }
        string interferenceMatPath = "Assets/Materials/InterferencePostProcess.mat";
        Material interferenceMat = AssetDatabase.LoadAssetAtPath<Material>(interferenceMatPath);
        Shader interferenceShader = Shader.Find("Machikane/InterferencePostProcess");
        if (interferenceShader != null)
        {
            if (interferenceMat == null)
            {
                interferenceMat = new Material(interferenceShader);
                AssetDatabase.CreateAsset(interferenceMat, interferenceMatPath);
            }
            else
            {
                interferenceMat.shader = interferenceShader;
            }
        }

        var interferenceOverlayObj = new GameObject("InterferenceOverlay");
        interferenceOverlayObj.transform.SetParent(hudRoot.transform, false);
        var overlayRect = interferenceOverlayObj.AddComponent<RectTransform>();
        overlayRect.anchorMin = Vector2.zero;
        overlayRect.anchorMax = Vector2.one;
        overlayRect.offsetMin = Vector2.zero;
        overlayRect.offsetMax = Vector2.zero;

        var rawImg = interferenceOverlayObj.AddComponent<RawImage>();
        if (interferenceMat != null) rawImg.material = interferenceMat;
        rawImg.raycastTarget = false; // タッチ入力を妨げない

        var interferencePresenter = interferenceOverlayObj.AddComponent<InterferencePresenter>();
        var overlayField = typeof(InterferencePresenter).GetField("overlayImage", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
        var matField = typeof(InterferencePresenter).GetField("interferenceMaterial", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
        if (overlayField != null) overlayField.SetValue(interferencePresenter, rawImg);
        if (matField != null) matField.SetValue(interferencePresenter, interferenceMat);

        interferenceOverlayObj.SetActive(false); // 初期は非アクティブ

        // --- コーナーブラケット (四隅の [ ] マーク) ---
        CreateCornerBracket(hudRoot.transform, "TopLeft", new Vector2(0, 1), new Vector2(40, -40), font);
        CreateCornerBracket(hudRoot.transform, "TopRight", new Vector2(1, 1), new Vector2(-40, -40), font);
        CreateCornerBracket(hudRoot.transform, "BottomLeft", new Vector2(0, 0), new Vector2(40, 40), font);
        CreateCornerBracket(hudRoot.transform, "BottomRight", new Vector2(1, 0), new Vector2(-40, 40), font);

        // --- 上部ステータスヘッダー ---
        var headerObj = new GameObject("HeaderPanel");
        headerObj.transform.SetParent(hudRoot.transform, false);
        var headerRect = headerObj.AddComponent<RectTransform>();
        headerRect.anchorMin = new Vector2(0.05f, 0.90f);
        headerRect.anchorMax = new Vector2(0.95f, 0.98f);
        headerRect.offsetMin = Vector2.zero;
        headerRect.offsetMax = Vector2.zero;

        var headerText = headerObj.AddComponent<TextMeshProUGUI>();
        if (font != null) headerText.font = font;
        headerText.fontSize = 24;
        headerText.color = new Color(0.52f, 0.91f, 0.90f, 1.0f); // #86e8e7
        headerText.text = "<b>MACHIKANE AR // ANOMALY ANALYSIS</b>\n<size=16><color=#88c6c5>SYSTEM ACTIVE · DIRECTORS SPECIFICATION</color></size>";
        headerText.alignment = TextAlignmentOptions.TopLeft;

        // --- メインステータスパネル (中央〜上部情報) ---
        var statusObj = new GameObject("StatusTextPanel");
        statusObj.transform.SetParent(hudRoot.transform, false);
        var statusRect = statusObj.AddComponent<RectTransform>();
        statusRect.anchorMin = new Vector2(0.06f, 0.60f);
        statusRect.anchorMax = new Vector2(0.94f, 0.90f);
        statusRect.offsetMin = Vector2.zero;
        statusRect.offsetMax = Vector2.zero;

        var statusText = statusObj.AddComponent<TextMeshProUGUI>();
        if (font != null) statusText.font = font;
        statusText.fontSize = 20;
        statusText.color = new Color(0.85f, 0.95f, 1.0f, 1.0f);
        statusText.text = "Initializing System Telemetry...";
        statusText.alignment = TextAlignmentOptions.TopLeft;

        // --- 進捗ゲージバー (画面下部) ---
        var progressObj = new GameObject("ProgressHUD");
        progressObj.transform.SetParent(hudRoot.transform, false);
        var progressRect = progressObj.AddComponent<RectTransform>();
        progressRect.anchorMin = new Vector2(0.08f, 0.16f);
        progressRect.anchorMax = new Vector2(0.92f, 0.20f);
        progressRect.offsetMin = Vector2.zero;
        progressRect.offsetMax = Vector2.zero;

        var progressBg = progressObj.AddComponent<Image>();
        progressBg.color = new Color(0.04f, 0.10f, 0.15f, 0.85f); // #0a1926

        var progressBarObj = new GameObject("BarFill");
        progressBarObj.transform.SetParent(progressObj.transform, false);
        var barRect = progressBarObj.AddComponent<RectTransform>();
        barRect.anchorMin = new Vector2(0, 0);
        barRect.anchorMax = new Vector2(0f, 1); // 初期進捗 0%
        barRect.offsetMin = new Vector2(2, 2);
        barRect.offsetMax = new Vector2(-2, -2);
        var barImg = progressBarObj.AddComponent<Image>();
        barImg.color = new Color(0.0f, 0.94f, 1.0f, 0.85f); // #00f0ff

        var progressGhostObj = new GameObject("BarGhost");
        progressGhostObj.transform.SetParent(progressObj.transform, false);
        var ghostRect = progressGhostObj.AddComponent<RectTransform>();
        ghostRect.anchorMin = new Vector2(0, 0);
        ghostRect.anchorMax = new Vector2(0, 1);
        ghostRect.offsetMin = new Vector2(2, 2);
        ghostRect.offsetMax = new Vector2(-2, -2);
        var ghostImg = progressGhostObj.AddComponent<Image>();
        ghostImg.color = new Color(0.97f, 0.43f, 0.47f, 0.35f); // #f76d7955 (スリップ損失分)
        ghostImg.raycastTarget = false;
        progressGhostObj.SetActive(false);

        var progressLabelObj = new GameObject("ProgressLabel");
        progressLabelObj.transform.SetParent(progressObj.transform, false);
        var labelRect = progressLabelObj.AddComponent<RectTransform>();
        labelRect.anchorMin = Vector2.zero;
        labelRect.anchorMax = Vector2.one;
        labelRect.offsetMin = new Vector2(10, 0);
        labelRect.offsetMax = new Vector2(-10, 0);
        var progressLabel = progressLabelObj.AddComponent<TextMeshProUGUI>();
        if (font != null) progressLabel.font = font;
        progressLabel.fontSize = 16;
        progressLabel.color = Color.white;
        progressLabel.alignment = TextAlignmentOptions.Center;
        progressLabel.text = "ANALYSIS PROGRESS: 0%";

        // --- 画面中央の観測レティクル ---
        var reticleObj = new GameObject("CenterReticle");
        reticleObj.transform.SetParent(hudRoot.transform, false);
        var reticleRect = reticleObj.AddComponent<RectTransform>();
        reticleRect.anchorMin = new Vector2(0.5f, 0.5f);
        reticleRect.anchorMax = new Vector2(0.5f, 0.5f);
        reticleRect.sizeDelta = new Vector2(120, 120);
        var reticleText = reticleObj.AddComponent<TextMeshProUGUI>();
        if (font != null) reticleText.font = font;
        reticleText.fontSize = 42;
        reticleText.color = new Color(0.0f, 0.94f, 1.0f, 0.35f);
        reticleText.text = "┼";
        reticleText.alignment = TextAlignmentOptions.Center;

        // --- 3. コントロールボタン群 ---

        // (A) 画面右下: SCAN 観測ボタン (レールUIと共存する配置)
        var scanBtnObj = new GameObject("ScanButton");
        scanBtnObj.transform.SetParent(hudRoot.transform, false);
        var scanBtnRect = scanBtnObj.AddComponent<RectTransform>();
        scanBtnRect.anchorMin = new Vector2(0.62f, 0.14f);
        scanBtnRect.anchorMax = new Vector2(0.96f, 0.20f);
        scanBtnRect.offsetMin = Vector2.zero;
        scanBtnRect.offsetMax = Vector2.zero;

        var scanBtnImg = scanBtnObj.AddComponent<Image>();
        scanBtnImg.color = new Color(0.10f, 0.28f, 0.35f, 0.95f);
        var scanBtn = scanBtnObj.AddComponent<Button>();

        var scanBtnTextObj = new GameObject("Text");
        scanBtnTextObj.transform.SetParent(scanBtnObj.transform, false);
        var scanTextRect = scanBtnTextObj.AddComponent<RectTransform>();
        scanTextRect.anchorMin = Vector2.zero;
        scanTextRect.anchorMax = Vector2.one;
        var scanBtnText = scanBtnTextObj.AddComponent<TextMeshProUGUI>();
        if (font != null) scanBtnText.font = font;
        scanBtnText.fontSize = 20;
        scanBtnText.color = Color.white;
        scanBtnText.alignment = TextAlignmentOptions.Center;
        scanBtnText.text = "<b>[SCAN] 観測実行</b>";

        // (B) 画面左下: 開発・デバッグ用フィルター切り替えボタン (小型配置)
        var filterBtnObj = new GameObject("FilterToggleButton");
        filterBtnObj.transform.SetParent(hudRoot.transform, false);
        var filterBtnRect = filterBtnObj.AddComponent<RectTransform>();
        filterBtnRect.anchorMin = new Vector2(0.04f, 0.14f);
        filterBtnRect.anchorMax = new Vector2(0.38f, 0.20f);
        filterBtnRect.offsetMin = Vector2.zero;
        filterBtnRect.offsetMax = Vector2.zero;

        var filterBtnImg = filterBtnObj.AddComponent<Image>();
        filterBtnImg.color = new Color(0.07f, 0.17f, 0.24f, 0.90f);
        var filterBtn = filterBtnObj.AddComponent<Button>();

        var filterBtnTextObj = new GameObject("Text");
        filterBtnTextObj.transform.SetParent(filterBtnObj.transform, false);
        var filterTextRect = filterBtnTextObj.AddComponent<RectTransform>();
        filterTextRect.anchorMin = Vector2.zero;
        filterTextRect.anchorMax = Vector2.one;
        var filterBtnText = filterBtnTextObj.AddComponent<TextMeshProUGUI>();
        if (font != null) filterBtnText.font = font;
        filterBtnText.fontSize = 16;
        filterBtnText.color = new Color(0.0f, 0.94f, 1.0f, 1.0f);
        filterBtnText.alignment = TextAlignmentOptions.Center;
        filterBtnText.text = "FILTER: NONE";

        // --- 3.6 PR #35 正式フィルターUI (ResonanceInjectorView: 4ノードレール & 中央膜フレーム & 全画面ティント) ---
        var tintOverlayObj = new GameObject("ScreenTintOverlay");
        tintOverlayObj.transform.SetParent(hudRoot.transform, false);
        var tintRect = tintOverlayObj.AddComponent<RectTransform>();
        tintRect.anchorMin = Vector2.zero;
        tintRect.anchorMax = Vector2.one;
        tintRect.offsetMin = Vector2.zero;
        tintRect.offsetMax = Vector2.zero;
        var tintImg = tintOverlayObj.AddComponent<Image>();
        tintImg.color = new Color(0, 0, 0, 0);
        tintImg.raycastTarget = false;
        tintOverlayObj.SetActive(false);

        // 中央膜フレーム (画面中央 Y=46% 位置、26% サイズ)
        var centralFilmObj = new GameObject("CentralFilmFrame");
        centralFilmObj.transform.SetParent(hudRoot.transform, false);
        var filmRect = centralFilmObj.AddComponent<RectTransform>();
        filmRect.anchorMin = new Vector2(0.37f, 0.33f);
        filmRect.anchorMax = new Vector2(0.63f, 0.59f);
        filmRect.offsetMin = Vector2.zero;
        filmRect.offsetMax = Vector2.zero;

        var filmBorderImg = centralFilmObj.AddComponent<Image>();
        filmBorderImg.color = new Color(1, 1, 1, 0.4f);
        filmBorderImg.raycastTarget = false;

        var filmFillObj = new GameObject("FilmFill");
        filmFillObj.transform.SetParent(centralFilmObj.transform, false);
        var fillRect = filmFillObj.AddComponent<RectTransform>();
        fillRect.anchorMin = Vector2.zero;
        fillRect.anchorMax = Vector2.one;
        fillRect.offsetMin = new Vector2(2, 2);
        fillRect.offsetMax = new Vector2(-2, -2);
        var filmFillImg = filmFillObj.AddComponent<Image>();
        filmFillImg.color = new Color(1, 1, 1, 0.3f);
        filmFillImg.type = Image.Type.Filled;
        filmFillImg.fillMethod = Image.FillMethod.Vertical;
        filmFillImg.fillOrigin = 0; // Bottom to Top
        filmFillImg.fillAmount = 0f;
        filmFillImg.raycastTarget = false;

        var prismObj = new GameObject("PrismFlash");
        prismObj.transform.SetParent(centralFilmObj.transform, false);
        var prismRect = prismObj.AddComponent<RectTransform>();
        prismRect.anchorMin = Vector2.zero;
        prismRect.anchorMax = Vector2.one;
        prismRect.offsetMin = Vector2.zero;
        prismRect.offsetMax = Vector2.zero;
        var prismImg = prismObj.AddComponent<Image>();
        prismImg.color = new Color(1, 1, 1, 0.9f);
        prismImg.raycastTarget = false;
        prismObj.SetActive(false);

        centralFilmObj.SetActive(false);

        // 4ノードオープンレール (幅 352pt、等間隔 88pt)
        var railObj = new GameObject("ResonanceNodeRail");
        railObj.transform.SetParent(hudRoot.transform, false);
        var railRect = railObj.AddComponent<RectTransform>();
        railRect.anchorMin = new Vector2(0.5f, 0.04f);
        railRect.anchorMax = new Vector2(0.5f, 0.04f);
        railRect.anchoredPosition = Vector2.zero;
        railRect.sizeDelta = new Vector2(352, 90);

        var injectorPresenter = railObj.AddComponent<ResonanceInjectorPresenter>();

        string[] channelNames = new string[] { "RED", "BLUE", "YELLOW", "GREEN" };
        Color[] channelColors = new Color[]
        {
            new Color(1.0f, 0.22f, 0.18f),
            new Color(0.15f, 0.58f, 1.0f),
            new Color(0.96f, 0.80f, 0.22f),
            new Color(0.24f, 0.79f, 0.50f)
        };

        var nodeRects = new RectTransform[4];
        var nodeOuterRings = new Image[4];
        var nodeInnerRings = new Image[4];
        var nodeDots = new Image[4];
        var nodeLabels = new TextMeshProUGUI[4];

        for (int i = 0; i < 4; i++)
        {
            var nodeObj = new GameObject($"Node_{channelNames[i]}");
            nodeObj.transform.SetParent(railObj.transform, false);
            var nRect = nodeObj.AddComponent<RectTransform>();
            nRect.anchorMin = new Vector2(i / 4.0f, 0f);
            nRect.anchorMax = new Vector2((i + 1) / 4.0f, 1f);
            nRect.offsetMin = Vector2.zero;
            nRect.offsetMax = Vector2.zero;
            nodeRects[i] = nRect;

            // タッチ当たり判定用の透明 Image
            var hitImg = nodeObj.AddComponent<Image>();
            hitImg.color = new Color(0, 0, 0, 0.01f);
            hitImg.raycastTarget = true;

            var touchTrigger = nodeObj.AddComponent<InjectorNodeTouchTrigger>();
            touchTrigger.channelIndex = i;
            touchTrigger.presenter = injectorPresenter;

            // 外径円枠 (40x40)
            var outerCircleObj = new GameObject("OuterCircle");
            outerCircleObj.transform.SetParent(nodeObj.transform, false);
            var ocRect = outerCircleObj.AddComponent<RectTransform>();
            ocRect.anchoredPosition = new Vector2(0, 10);
            ocRect.sizeDelta = new Vector2(40, 40);
            var ocImg = outerCircleObj.AddComponent<Image>();
            ocImg.color = new Color(1, 1, 1, 0.35f);
            ocImg.raycastTarget = false;
            nodeOuterRings[i] = ocImg;

            // 内径円枠 (30x30)
            var innerCircleObj = new GameObject("InnerCircle");
            innerCircleObj.transform.SetParent(nodeObj.transform, false);
            var icRect = innerCircleObj.AddComponent<RectTransform>();
            icRect.anchoredPosition = new Vector2(0, 10);
            icRect.sizeDelta = new Vector2(30, 30);
            var icImg = innerCircleObj.AddComponent<Image>();
            Color baseCol = channelColors[i];
            baseCol.a = 0.25f;
            icImg.color = baseCol;
            icImg.raycastTarget = false;
            nodeInnerRings[i] = icImg;

            // 中央発光ドット (8x8)
            var dotObj = new GameObject("CenterDot");
            dotObj.transform.SetParent(nodeObj.transform, false);
            var dotRect = dotObj.AddComponent<RectTransform>();
            dotRect.anchoredPosition = new Vector2(0, 10);
            dotRect.sizeDelta = new Vector2(8, 8);
            var dotImg = dotObj.AddComponent<Image>();
            dotImg.color = channelColors[i];
            dotImg.raycastTarget = false;
            nodeDots[i] = dotImg;

            // ラベル
            var labelObj = new GameObject("Label");
            labelObj.transform.SetParent(nodeObj.transform, false);
            var lRect = labelObj.AddComponent<RectTransform>();
            lRect.anchoredPosition = new Vector2(0, -22);
            lRect.sizeDelta = new Vector2(80, 20);
            var lTxt = labelObj.AddComponent<TextMeshProUGUI>();
            if (font != null) lTxt.font = font;
            lTxt.fontSize = 11;
            lTxt.alignment = TextAlignmentOptions.Center;
            lTxt.color = new Color(1, 1, 1, 0.65f);
            lTxt.text = channelNames[i];
            nodeLabels[i] = lTxt;
        }

        // リフレクションでバインド
        var tPresenter = typeof(ResonanceInjectorPresenter);
        SetFieldValue(tPresenter, injectorPresenter, "railRoot", railRect);
        SetFieldValue(tPresenter, injectorPresenter, "nodeRects", nodeRects);
        SetFieldValue(tPresenter, injectorPresenter, "nodeOuterRings", nodeOuterRings);
        SetFieldValue(tPresenter, injectorPresenter, "nodeInnerRings", nodeInnerRings);
        SetFieldValue(tPresenter, injectorPresenter, "nodeDots", nodeDots);
        SetFieldValue(tPresenter, injectorPresenter, "nodeLabels", nodeLabels);
        SetFieldValue(tPresenter, injectorPresenter, "filmFrameRect", filmRect);
        SetFieldValue(tPresenter, injectorPresenter, "filmFrameBorder", filmBorderImg);
        SetFieldValue(tPresenter, injectorPresenter, "filmFillImage", filmFillImg);
        SetFieldValue(tPresenter, injectorPresenter, "prismFlashImage", prismImg);
        SetFieldValue(tPresenter, injectorPresenter, "screenTintOverlay", tintImg);

        // (C) 画面左上: スタッフモード呼び出し用隠しタップエリア (3秒以内7回タップ)
        var secretTapObj = new GameObject("StaffSecretTapArea");
        secretTapObj.transform.SetParent(hudRoot.transform, false);
        var secretTapRect = secretTapObj.AddComponent<RectTransform>();
        secretTapRect.anchorMin = new Vector2(0.0f, 0.88f);
        secretTapRect.anchorMax = new Vector2(0.35f, 1.0f);
        secretTapRect.offsetMin = Vector2.zero;
        secretTapRect.offsetMax = Vector2.zero;
        var secretTapImg = secretTapObj.AddComponent<Image>();
        secretTapImg.color = new Color(0, 0, 0, 0.005f);
        var secretTapBtn = secretTapObj.AddComponent<Button>();

        // (D) 画面右上端: 控えめな通信切断インジケーター
        var indObj = new GameObject("ConnectionIndicator");
        indObj.transform.SetParent(hudRoot.transform, false);
        var indRect = indObj.AddComponent<RectTransform>();
        indRect.anchorMin = new Vector2(0.75f, 0.94f);
        indRect.anchorMax = new Vector2(0.98f, 0.99f);
        indRect.offsetMin = Vector2.zero;
        indRect.offsetMax = Vector2.zero;

        var indDotObj = new GameObject("Dot");
        indDotObj.transform.SetParent(indObj.transform, false);
        var indDotRect = indDotObj.AddComponent<RectTransform>();
        indDotRect.anchorMin = new Vector2(0, 0.5f);
        indDotRect.anchorMax = new Vector2(0, 0.5f);
        indDotRect.anchoredPosition = new Vector2(10, 0);
        indDotRect.sizeDelta = new Vector2(8, 8);
        var indDotImg = indDotObj.AddComponent<Image>();
        indDotImg.color = new Color(0.0f, 0.9f, 0.5f, 0.15f);
        indDotImg.raycastTarget = false;

        var indTextObj = new GameObject("Text");
        indTextObj.transform.SetParent(indObj.transform, false);
        var indTextRect = indTextObj.AddComponent<RectTransform>();
        indTextRect.anchorMin = Vector2.zero;
        indTextRect.anchorMax = Vector2.one;
        indTextRect.offsetMin = new Vector2(22, 0);
        indTextRect.offsetMax = Vector2.zero;
        var indText = indTextObj.AddComponent<TextMeshProUGUI>();
        if (font != null) indText.font = font;
        indText.fontSize = 11;
        indText.color = new Color(1.0f, 0.35f, 0.35f, 0.9f);
        indText.text = "OFFLINE";
        indTextObj.SetActive(false);

        // (E) スタッフモード起動カウントダウン通知トースト
        var noticeObj = new GameObject("StaffSecretNotice");
        noticeObj.transform.SetParent(hudRoot.transform, false);
        var noticeRect = noticeObj.AddComponent<RectTransform>();
        noticeRect.anchorMin = new Vector2(0.15f, 0.78f);
        noticeRect.anchorMax = new Vector2(0.85f, 0.84f);
        noticeRect.offsetMin = Vector2.zero;
        noticeRect.offsetMax = Vector2.zero;
        var noticeImg = noticeObj.AddComponent<Image>();
        noticeImg.color = new Color(0.04f, 0.08f, 0.12f, 0.92f);
        noticeImg.raycastTarget = false;
        var noticeTextObj = new GameObject("Text");
        noticeTextObj.transform.SetParent(noticeObj.transform, false);
        var ntRect = noticeTextObj.AddComponent<RectTransform>();
        ntRect.anchorMin = Vector2.zero;
        ntRect.anchorMax = Vector2.one;
        var noticeText = noticeTextObj.AddComponent<TextMeshProUGUI>();
        if (font != null) noticeText.font = font;
        noticeText.fontSize = 13;
        noticeText.color = new Color(0.0f, 0.95f, 1.0f, 0.95f);
        noticeText.alignment = TextAlignmentOptions.Center;
        noticeObj.SetActive(false);

        // (F) スタッフ緊急操作パネル（StaffEmergencyPanel: 初期非表示）
        var staffPanelObj = new GameObject("StaffEmergencyPanel");
        staffPanelObj.transform.SetParent(hudRoot.transform, false);
        var staffPanelRect = staffPanelObj.AddComponent<RectTransform>();
        staffPanelRect.anchorMin = new Vector2(0.50f, 0.35f);
        staffPanelRect.anchorMax = new Vector2(0.97f, 0.97f);
        staffPanelRect.offsetMin = Vector2.zero;
        staffPanelRect.offsetMax = Vector2.zero;
        var staffPanelImg = staffPanelObj.AddComponent<Image>();
        staffPanelImg.color = new Color(0.04f, 0.07f, 0.11f, 0.96f);

        var pStatusObj = new GameObject("StatusText");
        pStatusObj.transform.SetParent(staffPanelObj.transform, false);
        var psRect = pStatusObj.AddComponent<RectTransform>();
        psRect.anchorMin = new Vector2(0.05f, 0.52f);
        psRect.anchorMax = new Vector2(0.95f, 0.96f);
        psRect.offsetMin = Vector2.zero;
        psRect.offsetMax = Vector2.zero;
        var psTxt = pStatusObj.AddComponent<TextMeshProUGUI>();
        if (font != null) psTxt.font = font;
        psTxt.fontSize = 11;
        psTxt.color = Color.white;
        psTxt.text = "<b>[STAFF EMERGENCY OVERRIDE]</b>\nPHASE: ---\nNETWORK: ---";

        var nextBtnObj = new GameObject("DebugNextStepButton");
        nextBtnObj.transform.SetParent(staffPanelObj.transform, false);
        var nextBtnRect = nextBtnObj.AddComponent<RectTransform>();
        nextBtnRect.anchorMin = new Vector2(0.05f, 0.35f);
        nextBtnRect.anchorMax = new Vector2(0.95f, 0.50f);
        nextBtnRect.offsetMin = Vector2.zero;
        nextBtnRect.offsetMax = Vector2.zero;
        var nextBtnImg = nextBtnObj.AddComponent<Image>();
        nextBtnImg.color = new Color(0.12f, 0.22f, 0.32f, 0.95f);
        var nextBtn = nextBtnObj.AddComponent<Button>();

        var nextBtnTextObj = new GameObject("Text");
        nextBtnTextObj.transform.SetParent(nextBtnObj.transform, false);
        var nextTextRect = nextBtnTextObj.AddComponent<RectTransform>();
        nextTextRect.anchorMin = Vector2.zero;
        nextTextRect.anchorMax = Vector2.one;
        var nextBtnText = nextBtnTextObj.AddComponent<TextMeshProUGUI>();
        if (font != null) nextBtnText.font = font;
        nextBtnText.fontSize = 13;
        nextBtnText.color = new Color(0.85f, 0.95f, 1.0f, 0.95f);
        nextBtnText.alignment = TextAlignmentOptions.Center;
        nextBtnText.text = "[次へ] 観測開始";

        var syncBtnObj = new GameObject("DebugSyncButton");
        syncBtnObj.transform.SetParent(staffPanelObj.transform, false);
        var syncBtnRect = syncBtnObj.AddComponent<RectTransform>();
        syncBtnRect.anchorMin = new Vector2(0.05f, 0.19f);
        syncBtnRect.anchorMax = new Vector2(0.95f, 0.33f);
        syncBtnRect.offsetMin = Vector2.zero;
        syncBtnRect.offsetMax = Vector2.zero;
        var syncBtnImg = syncBtnObj.AddComponent<Image>();
        syncBtnImg.color = new Color(0.12f, 0.18f, 0.24f, 0.95f);
        var syncBtn = syncBtnObj.AddComponent<Button>();

        var syncBtnTextObj = new GameObject("Text");
        syncBtnTextObj.transform.SetParent(syncBtnObj.transform, false);
        var syncTextRect = syncBtnTextObj.AddComponent<RectTransform>();
        syncTextRect.anchorMin = Vector2.zero;
        syncTextRect.anchorMax = Vector2.one;
        var syncBtnText = syncBtnTextObj.AddComponent<TextMeshProUGUI>();
        if (font != null) syncBtnText.font = font;
        syncBtnText.fontSize = 12;
        syncBtnText.color = new Color(0.75f, 0.9f, 1.0f, 0.9f);
        syncBtnText.alignment = TextAlignmentOptions.Center;
        syncBtnText.text = "[再接続 / 状態同期]";

        var closeBtnObj = new GameObject("StaffCloseButton");
        closeBtnObj.transform.SetParent(staffPanelObj.transform, false);
        var closeBtnRect = closeBtnObj.AddComponent<RectTransform>();
        closeBtnRect.anchorMin = new Vector2(0.05f, 0.04f);
        closeBtnRect.anchorMax = new Vector2(0.95f, 0.17f);
        closeBtnRect.offsetMin = Vector2.zero;
        closeBtnRect.offsetMax = Vector2.zero;
        var closeBtnImg = closeBtnObj.AddComponent<Image>();
        closeBtnImg.color = new Color(0.24f, 0.10f, 0.12f, 0.95f);
        var closeStaffBtn = closeBtnObj.AddComponent<Button>();

        var closeBtnTextObj = new GameObject("Text");
        closeBtnTextObj.transform.SetParent(closeBtnObj.transform, false);
        var closeTextRect = closeBtnTextObj.AddComponent<RectTransform>();
        closeTextRect.anchorMin = Vector2.zero;
        closeTextRect.anchorMax = Vector2.one;
        var closeBtnText = closeBtnTextObj.AddComponent<TextMeshProUGUI>();
        if (font != null) closeBtnText.font = font;
        closeBtnText.fontSize = 12;
        closeBtnText.color = new Color(1.0f, 0.8f, 0.8f, 0.9f);
        closeBtnText.alignment = TextAlignmentOptions.Center;
        closeBtnText.text = "[閉じる (スタッフ終了)]";

        staffPanelObj.SetActive(false);

        // --- 3.5 E37 停止波・水平スリットオーバーレイ ---
        var slitObj = new GameObject("StopWaveOverlay");
        slitObj.transform.SetParent(hudRoot.transform, false);
        var slitRect = slitObj.AddComponent<RectTransform>();
        slitRect.anchorMin = Vector2.zero;
        slitRect.anchorMax = Vector2.one;
        slitRect.offsetMin = Vector2.zero;
        slitRect.offsetMax = Vector2.zero;

        var topObj = new GameObject("SlitTop");
        topObj.transform.SetParent(slitObj.transform, false);
        var topRect = topObj.AddComponent<RectTransform>();
        topRect.anchorMin = new Vector2(0, 0.5f);
        topRect.anchorMax = new Vector2(1, 1.0f);
        topRect.offsetMin = Vector2.zero;
        topRect.offsetMax = Vector2.zero;
        var topImg = topObj.AddComponent<Image>();
        topImg.color = new Color(0.02f, 0.05f, 0.08f, 0.95f);

        var bottomObj = new GameObject("SlitBottom");
        bottomObj.transform.SetParent(slitObj.transform, false);
        var bottomRect = bottomObj.AddComponent<RectTransform>();
        bottomRect.anchorMin = new Vector2(0, 0.0f);
        bottomRect.anchorMax = new Vector2(1, 0.5f);
        bottomRect.offsetMin = Vector2.zero;
        bottomRect.offsetMax = Vector2.zero;
        var bottomImg = bottomObj.AddComponent<Image>();
        bottomImg.color = new Color(0.02f, 0.05f, 0.08f, 0.95f);

        var glowLineObj = new GameObject("SlitGlowLine");
        glowLineObj.transform.SetParent(slitObj.transform, false);
        var glowRect = glowLineObj.AddComponent<RectTransform>();
        glowRect.anchorMin = new Vector2(0, 0.495f);
        glowRect.anchorMax = new Vector2(1, 0.505f);
        glowRect.offsetMin = Vector2.zero;
        glowRect.offsetMax = Vector2.zero;
        var glowImg = glowLineObj.AddComponent<Image>();
        glowImg.color = new Color(0.0f, 0.94f, 1.0f, 0.85f);

        var beamObj = new GameObject("BeamEffect");
        beamObj.transform.SetParent(slitObj.transform, false);
        var beamRect = beamObj.AddComponent<RectTransform>();
        beamRect.anchorMin = new Vector2(0.2f, 0.45f);
        beamRect.anchorMax = new Vector2(0.8f, 0.55f);
        beamRect.offsetMin = Vector2.zero;
        beamRect.offsetMax = Vector2.zero;
        var beamImg = beamObj.AddComponent<Image>();
        beamImg.color = new Color(1.0f, 0.0f, 0.6f, 0.85f);
        beamObj.SetActive(false);

        var stopWavePresenter = slitObj.AddComponent<StopWavePresenter>();
        var slitTopField = typeof(StopWavePresenter).GetField("slitTop", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
        var slitBottomField = typeof(StopWavePresenter).GetField("slitBottom", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
        var glowField = typeof(StopWavePresenter).GetField("slitGlowLine", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
        var beamField = typeof(StopWavePresenter).GetField("beamEffect", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
        var telemField = typeof(StopWavePresenter).GetField("telemetryText", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);

        if (slitTopField != null) slitTopField.SetValue(stopWavePresenter, topRect);
        if (slitBottomField != null) slitBottomField.SetValue(stopWavePresenter, bottomRect);
        if (glowField != null) glowField.SetValue(stopWavePresenter, glowImg);
        if (beamField != null) beamField.SetValue(stopWavePresenter, beamImg);
        if (telemField != null) telemField.SetValue(stopWavePresenter, statusText);

        slitObj.SetActive(false); // 初期状態は非アクティブ

        // --- 3.6 PR #34 / #36 参加者用 QR コード表示モーダル (DeviceJoinQRModal) ---
        var qrModalObj = new GameObject("DeviceJoinQRModal");
        qrModalObj.transform.SetParent(hudRoot.transform, false);
        var qrModalRect = qrModalObj.AddComponent<RectTransform>();
        qrModalRect.anchorMin = Vector2.zero;
        qrModalRect.anchorMax = Vector2.one;
        qrModalRect.offsetMin = Vector2.zero;
        qrModalRect.offsetMax = Vector2.zero;

        var qrBgImg = qrModalObj.AddComponent<Image>();
        qrBgImg.color = new Color(0.02f, 0.05f, 0.08f, 0.92f); // 暗背景

        // QR コンテナ (中央配置)
        var qrCardObj = new GameObject("QRCard");
        qrCardObj.transform.SetParent(qrModalObj.transform, false);
        var qrCardRect = qrCardObj.AddComponent<RectTransform>();
        qrCardRect.anchorMin = new Vector2(0.5f, 0.5f);
        qrCardRect.anchorMax = new Vector2(0.5f, 0.5f);
        qrCardRect.sizeDelta = new Vector2(400, 520);

        var cardBg = qrCardObj.AddComponent<Image>();
        cardBg.color = new Color(0.05f, 0.12f, 0.18f, 0.95f);

        // チーム名
        var teamTextObj = new GameObject("TeamText");
        teamTextObj.transform.SetParent(qrCardObj.transform, false);
        var teamTextRect = teamTextObj.AddComponent<RectTransform>();
        teamTextRect.anchorMin = new Vector2(0.05f, 0.85f);
        teamTextRect.anchorMax = new Vector2(0.95f, 0.96f);
        teamTextRect.offsetMin = Vector2.zero;
        teamTextRect.offsetMax = Vector2.zero;
        var teamText = teamTextObj.AddComponent<TextMeshProUGUI>();
        if (font != null) teamText.font = font;
        teamText.fontSize = 24;
        teamText.color = new Color(0.0f, 0.94f, 1.0f, 1.0f);
        teamText.alignment = TextAlignmentOptions.Center;
        teamText.text = "<b>TEAM --</b>";

        // QR RawImage
        var qrImgObj = new GameObject("QRImage");
        qrImgObj.transform.SetParent(qrCardObj.transform, false);
        var qrImgRect = qrImgObj.AddComponent<RectTransform>();
        qrImgRect.anchorMin = new Vector2(0.5f, 0.5f);
        qrImgRect.anchorMax = new Vector2(0.5f, 0.5f);
        qrImgRect.anchoredPosition = new Vector2(0, 20);
        qrImgRect.sizeDelta = new Vector2(256, 256);
        var qrRawImg = qrImgObj.AddComponent<RawImage>();

        // 案内テキスト
        var guideTextObj = new GameObject("GuideText");
        guideTextObj.transform.SetParent(qrCardObj.transform, false);
        var guideTextRect = guideTextObj.AddComponent<RectTransform>();
        guideTextRect.anchorMin = new Vector2(0.05f, 0.16f);
        guideTextRect.anchorMax = new Vector2(0.95f, 0.28f);
        guideTextRect.offsetMin = Vector2.zero;
        guideTextRect.offsetMax = Vector2.zero;
        var guideText = guideTextObj.AddComponent<TextMeshProUGUI>();
        if (font != null) guideText.font = font;
        guideText.fontSize = 15;
        guideText.color = new Color(0.85f, 0.95f, 1.0f, 0.9f);
        guideText.alignment = TextAlignmentOptions.Center;
        guideText.text = "スマートフォンでQRコードを読み取り、\n参加登録を行ってください。";

        // 観測開始ボタン
        var enterBtnObj = new GameObject("EnterExperienceButton");
        enterBtnObj.transform.SetParent(qrCardObj.transform, false);
        var enterBtnRect = enterBtnObj.AddComponent<RectTransform>();
        enterBtnRect.anchorMin = new Vector2(0.1f, 0.04f);
        enterBtnRect.anchorMax = new Vector2(0.9f, 0.14f);
        enterBtnRect.offsetMin = Vector2.zero;
        enterBtnRect.offsetMax = Vector2.zero;
        var enterBtnImg = enterBtnObj.AddComponent<Image>();
        enterBtnImg.color = new Color(0.0f, 0.70f, 0.75f, 1.0f);
        var enterBtn = enterBtnObj.AddComponent<Button>();

        var enterTextObj = new GameObject("Text");
        enterTextObj.transform.SetParent(enterBtnObj.transform, false);
        var enterTextRect = enterTextObj.AddComponent<RectTransform>();
        enterTextRect.anchorMin = Vector2.zero;
        enterTextRect.anchorMax = Vector2.one;
        var enterBtnText = enterTextObj.AddComponent<TextMeshProUGUI>();
        if (font != null) enterBtnText.font = font;
        enterBtnText.fontSize = 18;
        enterBtnText.color = Color.black;
        enterBtnText.alignment = TextAlignmentOptions.Center;
        enterBtnText.text = "<b>観測を開始する</b>";

        var qrModal = qrModalObj.AddComponent<Network.DeviceJoinQRModal>();
        SetFieldValue(typeof(Network.DeviceJoinQRModal), qrModal, "modalRoot", qrModalObj);
        SetFieldValue(typeof(Network.DeviceJoinQRModal), qrModal, "teamText", teamText);
        SetFieldValue(typeof(Network.DeviceJoinQRModal), qrModal, "qrCodeImage", qrRawImg);
        SetFieldValue(typeof(Network.DeviceJoinQRModal), qrModal, "guideText", guideText);
        SetFieldValue(typeof(Network.DeviceJoinQRModal), qrModal, "enterExperienceButton", enterBtn);

        qrModalObj.SetActive(false); // 初期は非表示

        // --- 3.7 管理WebSocketクライアント (DeviceControlClient) ---
        var devClient = Object.FindAnyObjectByType<Network.DeviceControlClient>();
        if (devClient == null)
        {
            var devClientObj = new GameObject("DeviceControlClient");
            devClient = devClientObj.AddComponent<Network.DeviceControlClient>();
        }
        var gm = Object.FindAnyObjectByType<GameManagerScript>();
        SetFieldValue(typeof(Network.DeviceControlClient), devClient, "gameManager", gm);
        SetFieldValue(typeof(Network.DeviceControlClient), devClient, "qrModal", qrModal);

        // 4. UIManager と ButtonGamePhaseManager へのコンポーネント参照バインド
        var uiManager = Object.FindAnyObjectByType<UIManager>();
        if (uiManager != null)
        {
            var statusField = typeof(UIManager).GetField("statusText", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
            if (statusField != null) statusField.SetValue(uiManager, statusText);

            var fillRectField = typeof(UIManager).GetField("progressFillRect", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
            if (fillRectField != null) fillRectField.SetValue(uiManager, barRect);

            var fillImgField = typeof(UIManager).GetField("progressFillImage", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
            if (fillImgField != null) fillImgField.SetValue(uiManager, barImg);

            var ghostRectField = typeof(UIManager).GetField("progressGhostRect", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
            if (ghostRectField != null) ghostRectField.SetValue(uiManager, ghostRect);

            var ghostImgField = typeof(UIManager).GetField("progressGhostImage", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
            if (ghostImgField != null) ghostImgField.SetValue(uiManager, ghostImg);

            var labelField = typeof(UIManager).GetField("progressLabelText", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
            if (labelField != null) labelField.SetValue(uiManager, progressLabel);

            EditorUtility.SetDirty(uiManager);
        }

        var bgm = Object.FindAnyObjectByType<ButtonGamePhaseManager>();
        if (bgm != null)
        {
            SetFieldValue(typeof(ButtonGamePhaseManager), bgm, "staffMenuRoot", staffPanelObj);
            SetFieldValue(typeof(ButtonGamePhaseManager), bgm, "secretTapAreaButton", secretTapBtn);
            SetFieldValue(typeof(ButtonGamePhaseManager), bgm, "closeStaffMenuButton", closeStaffBtn);
            SetFieldValue(typeof(ButtonGamePhaseManager), bgm, "staffStatusText", psTxt);
            SetFieldValue(typeof(ButtonGamePhaseManager), bgm, "connectionIndicatorDot", indDotImg);
            SetFieldValue(typeof(ButtonGamePhaseManager), bgm, "connectionIndicatorText", indText);
            SetFieldValue(typeof(ButtonGamePhaseManager), bgm, "secretNoticeText", noticeText);
            SetFieldValue(typeof(ButtonGamePhaseManager), bgm, "nextStepButton", nextBtn);
            SetFieldValue(typeof(ButtonGamePhaseManager), bgm, "syncButton", syncBtn);
            SetFieldValue(typeof(ButtonGamePhaseManager), bgm, "toggleFilterButton", filterBtn);
            SetFieldValue(typeof(ButtonGamePhaseManager), bgm, "scanButton", scanBtn);

            EditorUtility.SetDirty(bgm);
        }

        EditorUtility.SetDirty(canvas.gameObject);
        UnityEditor.SceneManagement.EditorSceneManager.MarkSceneDirty(canvas.gameObject.scene);
        UnityEditor.SceneManagement.EditorSceneManager.SaveScene(canvas.gameObject.scene);
        AssetDatabase.SaveAssets();
        Debug.Log("[AdoptedUISetup] Successfully created SF HUD, Control Buttons, and linked all references!");
    }

    private static void SetFieldValue(System.Type type, object instance, string fieldName, object value)
    {
        var field = type.GetField(fieldName, System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
        if (field != null)
        {
            field.SetValue(instance, value);
        }
    }

    private static void CreateCornerBracket(Transform parent, string name, Vector2 anchor, Vector2 offset, TMP_FontAsset font)
    {
        var obj = new GameObject($"Bracket_{name}");
        obj.transform.SetParent(parent, false);
        var rect = obj.AddComponent<RectTransform>();
        rect.anchorMin = anchor;
        rect.anchorMax = anchor;
        rect.anchoredPosition = offset;
        rect.sizeDelta = new Vector2(40, 40);

        var txt = obj.AddComponent<TextMeshProUGUI>();
        if (font != null) txt.font = font;
        txt.fontSize = 28;
        txt.color = new Color(0.0f, 0.94f, 1.0f, 0.65f); // #00f0ff
        txt.text = (anchor.x < 0.5f) ? (anchor.y > 0.5f ? "┌" : "└") : (anchor.y > 0.5f ? "┐" : "┘");
        txt.alignment = TextAlignmentOptions.Center;
    }
}
