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

        // --- 2.1 干渉ノイズ／除去演出 (InterferencePresenter) ---
        // コントローラー本体 (常時アクティブ) と表示オーバーレイ (初期非アクティブ) を分離 (PR #64 コメント[9]対応)
        var interferencePresenterObj = new GameObject("InterferencePresenter");
        interferencePresenterObj.transform.SetParent(hudRoot.transform, false);
        var presenterRect = interferencePresenterObj.AddComponent<RectTransform>();
        presenterRect.anchorMin = Vector2.zero;
        presenterRect.anchorMax = Vector2.one;
        presenterRect.offsetMin = Vector2.zero;
        presenterRect.offsetMax = Vector2.zero;

        var interferenceOverlayObj = new GameObject("InterferenceOverlay");
        interferenceOverlayObj.transform.SetParent(interferencePresenterObj.transform, false);
        var overlayRect = interferenceOverlayObj.AddComponent<RectTransform>();
        overlayRect.anchorMin = Vector2.zero;
        overlayRect.anchorMax = Vector2.one;
        overlayRect.offsetMin = Vector2.zero;
        overlayRect.offsetMax = Vector2.zero;

        var rawImg = interferenceOverlayObj.AddComponent<RawImage>();
        if (interferenceMat != null) rawImg.material = interferenceMat;
        rawImg.raycastTarget = false; // タッチ入力を妨げない

        var interferencePresenter = interferencePresenterObj.AddComponent<InterferencePresenter>();
        var overlayField = typeof(InterferencePresenter).GetField("overlayImage", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
        var matField = typeof(InterferencePresenter).GetField("interferenceMaterial", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
        if (overlayField != null) overlayField.SetValue(interferencePresenter, rawImg);
        if (matField != null) matField.SetValue(interferencePresenter, interferenceMat);

        interferencePresenterObj.SetActive(true); // コントローラー本体は常時アクティブ (コルーチン起動保証)
        interferenceOverlayObj.SetActive(false);  // 表示オーバーレイのみ初期非アクティブ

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
        headerText.raycastTarget = false; // 背後・前面のタップ操作を遮断しない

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
        statusText.raycastTarget = false; // 背後・前面のタップ操作を遮断しない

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
        progressLabel.raycastTarget = false;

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
        reticleText.raycastTarget = false;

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
        scanBtnText.raycastTarget = false;

        // (B) 本番用ビルド仕様: 画面左下のデバッグ用単一フィルター切り替えボタンは削除
        // フィルター操作は画面中央の ResonanceNodeRail (4色ノードレールUI) で行う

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
        secretTapImg.color = new Color(0, 0, 0, 0.01f);
        secretTapImg.raycastTarget = true;
        var secretTapCr = secretTapObj.GetComponent<CanvasRenderer>();
        if (secretTapCr != null) secretTapCr.cullTransparentMesh = false;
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
        syncBtnRect.anchorMin = new Vector2(0.05f, 0.27f);
        syncBtnRect.anchorMax = new Vector2(0.95f, 0.38f);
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

        var settingsBtnObj = new GameObject("DebugSettingsButton");
        settingsBtnObj.transform.SetParent(staffPanelObj.transform, false);
        var settingsBtnRect = settingsBtnObj.AddComponent<RectTransform>();
        settingsBtnRect.anchorMin = new Vector2(0.05f, 0.15f);
        settingsBtnRect.anchorMax = new Vector2(0.95f, 0.25f);
        settingsBtnRect.offsetMin = Vector2.zero;
        settingsBtnRect.offsetMax = Vector2.zero;
        var settingsBtnImg = settingsBtnObj.AddComponent<Image>();
        settingsBtnImg.color = new Color(0.18f, 0.14f, 0.28f, 0.95f);
        var settingsBtn = settingsBtnObj.AddComponent<Button>();

        var settingsBtnTextObj = new GameObject("Text");
        settingsBtnTextObj.transform.SetParent(settingsBtnObj.transform, false);
        var settingsTextRect = settingsBtnTextObj.AddComponent<RectTransform>();
        settingsTextRect.anchorMin = Vector2.zero;
        settingsTextRect.anchorMax = Vector2.one;
        var settingsBtnText = settingsBtnTextObj.AddComponent<TextMeshProUGUI>();
        if (font != null) settingsBtnText.font = font;
        settingsBtnText.fontSize = 12;
        settingsBtnText.color = new Color(0.9f, 0.85f, 1.0f, 0.95f);
        settingsBtnText.alignment = TextAlignmentOptions.Center;
        settingsBtnText.text = "[SETTING 接続・端末設定]";

        var closeBtnObj = new GameObject("StaffCloseButton");
        closeBtnObj.transform.SetParent(staffPanelObj.transform, false);
        var closeBtnRect = closeBtnObj.AddComponent<RectTransform>();
        closeBtnRect.anchorMin = new Vector2(0.05f, 0.03f);
        closeBtnRect.anchorMax = new Vector2(0.95f, 0.13f);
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

        // --- 3.5 E37 停止波・水平スリット＆ホログラムHUDオーバーレイ ---
        // StopWave アセットの Sprite インポート設定の自動確認・更新
        string[] stopWaveFiles = new string[]
        {
            "central_base.png", "central_charged.png",
            "central_ring0.png", "central_ring1.png", "central_ring2.png", "central_ring3.png",
            "sub_pod_0.png", "sub_pod_1.png", "sub_pod_2.png", "sub_pod_3.png", "sub_pod_4.png", "sub_pod_5.png"
        };
        foreach (var fname in stopWaveFiles)
        {
            string p = $"Assets/StopWave/{fname}";
            var importer = AssetImporter.GetAtPath(p) as TextureImporter;
            if (importer != null && importer.textureType != TextureImporterType.Sprite)
            {
                importer.textureType = TextureImporterType.Sprite;
                importer.spriteImportMode = SpriteImportMode.Single;
                importer.mipmapEnabled = false;
                importer.alphaIsTransparency = true;
                importer.SaveAndReimport();
            }
        }

        Sprite LoadStopWaveSprite(string fname)
        {
            return AssetDatabase.LoadAssetAtPath<Sprite>($"Assets/StopWave/{fname}");
        }

        var slitObj = new GameObject("StopWaveOverlay");
        slitObj.transform.SetParent(hudRoot.transform, false);
        var slitRect = slitObj.AddComponent<RectTransform>();
        slitRect.anchorMin = Vector2.zero;
        slitRect.anchorMax = Vector2.one;
        slitRect.offsetMin = Vector2.zero;
        slitRect.offsetMax = Vector2.zero;
        var slitCg = slitObj.AddComponent<CanvasGroup>();
        slitCg.blocksRaycasts = false; // 演出専用のため背後のスタッフ操作等を一切遮断しない
        slitCg.interactable = false;

        // 1. PresentationRoot (シェイク＆ズームのルート)
        var presentationRootObj = new GameObject("PresentationRoot");
        presentationRootObj.transform.SetParent(slitObj.transform, false);
        var presRootRect = presentationRootObj.AddComponent<RectTransform>();
        presRootRect.anchorMin = Vector2.zero;
        presRootRect.anchorMax = Vector2.one;
        presRootRect.offsetMin = Vector2.zero;
        presRootRect.offsetMax = Vector2.zero;

        // 宇宙背景 (半透明・暗色宇宙空間)
        var spaceBgObj = new GameObject("SpaceBackground");
        spaceBgObj.transform.SetParent(presentationRootObj.transform, false);
        var spaceBgRect = spaceBgObj.AddComponent<RectTransform>();
        spaceBgRect.anchorMin = Vector2.zero;
        spaceBgRect.anchorMax = Vector2.one;
        spaceBgRect.offsetMin = Vector2.zero;
        spaceBgRect.offsetMax = Vector2.zero;
        var spaceBgImg = spaceBgObj.AddComponent<Image>();
        spaceBgImg.color = new Color(0.01f, 0.02f, 0.05f, 0.92f);
        spaceBgImg.raycastTarget = false;

        // 2. 衛星＆中央艦コンテナ (画面左側中央寄り、アンカー (0.28, 0.5))
        var satContainerObj = new GameObject("SatelliteContainer");
        satContainerObj.transform.SetParent(presentationRootObj.transform, false);
        var satContRect = satContainerObj.AddComponent<RectTransform>();
        satContRect.anchorMin = new Vector2(0.28f, 0.5f);
        satContRect.anchorMax = new Vector2(0.28f, 0.5f);
        satContRect.anchoredPosition = Vector2.zero;
        satContRect.sizeDelta = new Vector2(240f, 240f);

        // 2-1. サブポッド衛星 6基
        var subPodImages = new Image[6];
        for (int i = 0; i < 6; i++)
        {
            var podObj = new GameObject($"SubPod_{i}");
            podObj.transform.SetParent(satContainerObj.transform, false);
            var podRect = podObj.AddComponent<RectTransform>();
            podRect.sizeDelta = new Vector2(72f, 72f);
            podRect.anchoredPosition = Vector2.zero;
            var podImg = podObj.AddComponent<Image>();
            podImg.sprite = LoadStopWaveSprite($"sub_pod_{i}.png");
            podImg.preserveAspect = true;
            podImg.raycastTarget = false;
            subPodImages[i] = podImg;
        }

        // 2-2. チャージリング 4段
        var ringStageContainerObj = new GameObject("RingStageContainer");
        ringStageContainerObj.transform.SetParent(satContainerObj.transform, false);
        var ringContRect = ringStageContainerObj.AddComponent<RectTransform>();
        ringContRect.anchorMin = new Vector2(0.5f, 0.5f);
        ringContRect.anchorMax = new Vector2(0.5f, 0.5f);
        ringContRect.anchoredPosition = Vector2.zero;
        ringContRect.sizeDelta = new Vector2(160f, 160f);

        var chargeRingImages = new Image[4];
        for (int i = 0; i < 4; i++)
        {
            var ringObj = new GameObject($"ChargeRing_{i}");
            ringObj.transform.SetParent(ringStageContainerObj.transform, false);
            var ringRect = ringObj.AddComponent<RectTransform>();
            ringRect.anchorMin = Vector2.zero;
            ringRect.anchorMax = Vector2.one;
            ringRect.offsetMin = Vector2.zero;
            ringRect.offsetMax = Vector2.zero;
            var ringImg = ringObj.AddComponent<Image>();
            ringImg.sprite = LoadStopWaveSprite($"central_ring{i}.png");
            ringImg.preserveAspect = true;
            ringImg.raycastTarget = false;
            ringObj.SetActive(false);
            chargeRingImages[i] = ringImg;
        }

        // 2-3. 中央艦ベース
        var flagshipObj = new GameObject("CentralFlagship");
        flagshipObj.transform.SetParent(satContainerObj.transform, false);
        var flagshipRect = flagshipObj.AddComponent<RectTransform>();
        flagshipRect.anchorMin = new Vector2(0.5f, 0.5f);
        flagshipRect.anchorMax = new Vector2(0.5f, 0.5f);
        flagshipRect.anchoredPosition = Vector2.zero;
        flagshipRect.sizeDelta = new Vector2(150f, 150f);
        var flagshipImg = flagshipObj.AddComponent<Image>();
        flagshipImg.sprite = LoadStopWaveSprite("central_base.png");
        flagshipImg.preserveAspect = true;
        flagshipImg.raycastTarget = false;

        // 2-4. 中央艦チャージ励起レイヤー
        var flagshipChargedObj = new GameObject("CentralCharged");
        flagshipChargedObj.transform.SetParent(flagshipObj.transform, false);
        var chargedRect = flagshipChargedObj.AddComponent<RectTransform>();
        chargedRect.anchorMin = Vector2.zero;
        chargedRect.anchorMax = Vector2.one;
        chargedRect.offsetMin = Vector2.zero;
        chargedRect.offsetMax = Vector2.zero;
        var chargedImg = flagshipChargedObj.AddComponent<Image>();
        chargedImg.sprite = LoadStopWaveSprite("central_charged.png");
        chargedImg.preserveAspect = true;
        chargedImg.color = new Color(1, 1, 1, 0);
        chargedImg.raycastTarget = false;

        // 3. サイトレーザー (中央艦から右端へ向かう照準レーザー)
        var sightLaserObj = new GameObject("SightLaser");
        sightLaserObj.transform.SetParent(presentationRootObj.transform, false);
        var sightLaserRect = sightLaserObj.AddComponent<RectTransform>();
        sightLaserRect.anchorMin = new Vector2(0.28f, 0.5f);
        sightLaserRect.anchorMax = new Vector2(1.05f, 0.5f);
        sightLaserRect.pivot = new Vector2(0f, 0.5f);
        sightLaserRect.anchoredPosition = Vector2.zero;
        sightLaserRect.sizeDelta = new Vector2(0, 3f);
        var sightLaserImg = sightLaserObj.AddComponent<Image>();
        sightLaserImg.color = new Color(0.0f, 0.94f, 1.0f, 0.85f);
        sightLaserImg.raycastTarget = false;
        sightLaserObj.SetActive(false);

        // 4. マゼンタビーム (中央艦マズルから右画面外へ向かう停止波ビーム)
        var beamObj = new GameObject("BeamEffect");
        beamObj.transform.SetParent(presentationRootObj.transform, false);
        var beamRect = beamObj.AddComponent<RectTransform>();
        beamRect.anchorMin = new Vector2(0.28f, 0.5f);
        beamRect.anchorMax = new Vector2(1.15f, 0.5f);
        beamRect.pivot = new Vector2(0f, 0.5f);
        beamRect.anchoredPosition = Vector2.zero;
        beamRect.sizeDelta = new Vector2(0, 56f);
        var beamImg = beamObj.AddComponent<Image>();
        beamImg.color = new Color(1.0f, 0.0f, 0.6f, 0.95f);
        beamImg.raycastTarget = false;
        beamObj.SetActive(false);

        // 4-1. ビームコア (高輝度白色コア)
        var beamCoreObj = new GameObject("BeamCore");
        beamCoreObj.transform.SetParent(beamObj.transform, false);
        var coreRect = beamCoreObj.AddComponent<RectTransform>();
        coreRect.anchorMin = Vector2.zero;
        coreRect.anchorMax = Vector2.one;
        coreRect.offsetMin = Vector2.zero;
        coreRect.offsetMax = Vector2.zero;
        var coreImg = beamCoreObj.AddComponent<Image>();
        coreImg.color = new Color(1.0f, 0.95f, 1.0f, 1.0f);
        coreImg.raycastTarget = false;
        beamCoreObj.SetActive(false);

        // 5. 方位角コンソール (AzimuthReadout)
        var azObj = new GameObject("AzimuthReadout");
        azObj.transform.SetParent(presentationRootObj.transform, false);
        var azRect = azObj.AddComponent<RectTransform>();
        azRect.anchorMin = new Vector2(0.5f, 0.5f);
        azRect.anchorMax = new Vector2(0.95f, 0.5f);
        azRect.anchoredPosition = new Vector2(0, -65f);
        azRect.sizeDelta = new Vector2(0, 40f);
        var azText = azObj.AddComponent<TextMeshProUGUI>();
        azText.font = font;
        azText.fontSize = 18;
        azText.alignment = TextAlignmentOptions.Right;
        azText.color = new Color(0.0f, 0.94f, 1.0f, 1.0f);
        azText.text = "AZ 168.40° (SLEWING...)";

        // 6. 全画面白フラッシュ (WhiteFlashOverlay)
        var flashObj = new GameObject("WhiteFlashOverlay");
        flashObj.transform.SetParent(presentationRootObj.transform, false);
        var flashRect = flashObj.AddComponent<RectTransform>();
        flashRect.anchorMin = Vector2.zero;
        flashRect.anchorMax = Vector2.one;
        flashRect.offsetMin = Vector2.zero;
        flashRect.offsetMax = Vector2.zero;
        var flashImg = flashObj.AddComponent<Image>();
        flashImg.color = new Color(1, 1, 1, 0);
        flashImg.raycastTarget = false;
        flashObj.SetActive(false);

        // 7. スリット枠 (HUD展開フレーム: SlitTop, SlitBottom, SlitGlowLine)
        var topObj = new GameObject("SlitTop");
        topObj.transform.SetParent(slitObj.transform, false);
        var topRect = topObj.AddComponent<RectTransform>();
        topRect.anchorMin = new Vector2(0, 0.5f);
        topRect.anchorMax = new Vector2(1, 1.0f);
        topRect.offsetMin = Vector2.zero;
        topRect.offsetMax = Vector2.zero;
        var topImg = topObj.AddComponent<Image>();
        topImg.color = new Color(0.02f, 0.05f, 0.08f, 0.98f);
        topImg.raycastTarget = false;

        var bottomObj = new GameObject("SlitBottom");
        bottomObj.transform.SetParent(slitObj.transform, false);
        var bottomRect = bottomObj.AddComponent<RectTransform>();
        bottomRect.anchorMin = new Vector2(0, 0.0f);
        bottomRect.anchorMax = new Vector2(1, 0.5f);
        bottomRect.offsetMin = Vector2.zero;
        bottomRect.offsetMax = Vector2.zero;
        var bottomImg = bottomObj.AddComponent<Image>();
        bottomImg.color = new Color(0.02f, 0.05f, 0.08f, 0.98f);
        bottomImg.raycastTarget = false;

        var glowLineObj = new GameObject("SlitGlowLine");
        glowLineObj.transform.SetParent(slitObj.transform, false);
        var glowRect = glowLineObj.AddComponent<RectTransform>();
        glowRect.anchorMin = new Vector2(0, 0.495f);
        glowRect.anchorMax = new Vector2(1, 0.505f);
        glowRect.offsetMin = Vector2.zero;
        glowRect.offsetMax = Vector2.zero;
        var glowImg = glowLineObj.AddComponent<Image>();
        glowImg.color = new Color(0.0f, 0.94f, 1.0f, 0.9f);
        glowImg.raycastTarget = false;

        // StopWavePresenter のアタッチとフィールド設定
        var stopWavePresenter = slitObj.AddComponent<StopWavePresenter>();
        var flags = System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance;

        void SetField(string fieldName, object val)
        {
            var f = typeof(StopWavePresenter).GetField(fieldName, flags);
            if (f != null) f.SetValue(stopWavePresenter, val);
        }

        SetField("slitTop", topRect);
        SetField("slitBottom", bottomRect);
        SetField("slitGlowLine", glowImg);
        SetField("presentationRoot", presRootRect);
        SetField("whiteFlashOverlay", flashImg);
        SetField("beamEffect", beamImg);
        SetField("beamCore", coreImg);
        SetField("sightLaser", sightLaserImg);
        SetField("satelliteContainer", satContainerObj);
        SetField("centralFlagship", flagshipImg);
        SetField("centralCharged", chargedImg);
        SetField("subPods", subPodImages);
        SetField("ringStageContainer", ringStageContainerObj);
        SetField("chargeRings", chargeRingImages);
        SetField("telemetryText", statusText);
        SetField("azimuthReadout", azText);

        slitObj.SetActive(false); // 通常待機時は非アクティブ

        // --- 3.6 PR #34 / #36 参加者用 QR コード表示モーダル (DeviceJoinQRModal) ---
        // コントローラー本体 (常時アクティブ) と表示対象パネル (初期非表示) を分離 (PR #64 コメント[8]対応)
        var qrModalObj = new GameObject("DeviceJoinQRModal");
        qrModalObj.transform.SetParent(hudRoot.transform, false);
        var qrModalRect = qrModalObj.AddComponent<RectTransform>();
        qrModalRect.anchorMin = Vector2.zero;
        qrModalRect.anchorMax = Vector2.one;
        qrModalRect.offsetMin = Vector2.zero;
        qrModalRect.offsetMax = Vector2.zero;

        // モーダル表示対象パネル (ModalRoot: 暗背景 + カードコンテナ)
        var modalContentObj = new GameObject("ModalRoot");
        modalContentObj.transform.SetParent(qrModalObj.transform, false);
        var modalContentRect = modalContentObj.AddComponent<RectTransform>();
        modalContentRect.anchorMin = Vector2.zero;
        modalContentRect.anchorMax = Vector2.one;
        modalContentRect.offsetMin = Vector2.zero;
        modalContentRect.offsetMax = Vector2.zero;

        var qrBgImg = modalContentObj.AddComponent<Image>();
        qrBgImg.color = new Color(0.02f, 0.05f, 0.08f, 0.92f); // 暗背景

        // QR コンテナ (中央配置)
        var qrCardObj = new GameObject("QRCard");
        qrCardObj.transform.SetParent(modalContentObj.transform, false);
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
        SetFieldValue(typeof(Network.DeviceJoinQRModal), qrModal, "modalRoot", modalContentObj);
        SetFieldValue(typeof(Network.DeviceJoinQRModal), qrModal, "teamText", teamText);
        SetFieldValue(typeof(Network.DeviceJoinQRModal), qrModal, "qrCodeImage", qrRawImg);
        SetFieldValue(typeof(Network.DeviceJoinQRModal), qrModal, "guideText", guideText);
        SetFieldValue(typeof(Network.DeviceJoinQRModal), qrModal, "enterExperienceButton", enterBtn);

        qrModalObj.SetActive(true); // コントローラー本体は常時アクティブ (コルーチン・参照探索の保証)
        modalContentObj.SetActive(false); // 表示対象パネルのみ初期非表示

        // --- 3.65 接続・端末設定モーダル (ConnectionSettingsModal) ---
        var connModalObj = GameObject.Find("ConnectionSettingsModal");
        if (connModalObj != null)
        {
            Object.DestroyImmediate(connModalObj);
        }

        connModalObj = new GameObject("ConnectionSettingsModal");
        connModalObj.transform.SetParent(hudRoot.transform, false);
        var cmRect = connModalObj.AddComponent<RectTransform>();
        cmRect.anchorMin = Vector2.zero;
        cmRect.anchorMax = Vector2.one;
        cmRect.offsetMin = Vector2.zero;
        cmRect.offsetMax = Vector2.zero;
        var cmBg = connModalObj.AddComponent<Image>();
        cmBg.color = new Color(0f, 0f, 0f, 0.75f); // 暗背景
        cmBg.raycastTarget = true;

        // モーダル本体カード (SettingsCard)
        var cardObj = new GameObject("SettingsCard");
        cardObj.transform.SetParent(connModalObj.transform, false);
        var cardRect = cardObj.AddComponent<RectTransform>();
        cardRect.anchorMin = new Vector2(0.5f, 0.5f);
        cardRect.anchorMax = new Vector2(0.5f, 0.5f);
        cardRect.sizeDelta = new Vector2(440, 660);
        var settingsCardBg = cardObj.AddComponent<Image>();
        settingsCardBg.color = new Color(0.04f, 0.08f, 0.12f, 0.98f); // SF風暗青背景

        // 1. タイトルバー + 右上 [×] 閉じるボタン
        CreateLabel(cardObj.transform, "Title", "<b>【 端末・接続詳細設定 】</b>", new Vector2(-20, 295), new Vector2(340, 30), 16, new Color(0f, 0.94f, 1f, 1f), TextAlignmentOptions.MidlineLeft, font);
        var topCloseBtn = CreateSimpleButton(cardObj.transform, "TopCloseButton", "[×]", new Vector2(185, 295), new Vector2(36, 30), new Color(0.35f, 0.12f, 0.15f, 0.95f), Color.white, 15, font);

        // 2. ステータスメッセージ
        var statusMsg = CreateLabel(cardObj.transform, "StatusMessage", "", new Vector2(0, 265), new Vector2(390, 24), 11, new Color(1f, 0.85f, 0.2f, 1f), TextAlignmentOptions.Center, font);

        // 3. Session ID
        CreateLabel(cardObj.transform, "SessionLabel", "SESSION ID (MANUAL / OPTIONAL)", new Vector2(0, 240), new Vector2(390, 18), 10, new Color(0.55f, 0.85f, 0.95f, 1f), TextAlignmentOptions.MidlineLeft, font);
        var sessionInput = CreateInputField(cardObj.transform, "SessionIdInput", "AUTO ASSIGN", new Vector2(-45, 214), new Vector2(295, 30), font);
        var newSessionBtn = CreateSimpleButton(cardObj.transform, "NewSessionButton", "AUTO", new Vector2(150, 214), new Vector2(85, 30), new Color(0.12f, 0.26f, 0.38f, 0.95f), new Color(0.85f, 0.95f, 1f, 1f), 11, font);

        // 4. Client ID
        CreateLabel(cardObj.transform, "ClientLabel", "CLIENT ID (端末識別子)", new Vector2(0, 185), new Vector2(390, 18), 10, new Color(0.55f, 0.85f, 0.95f, 1f), TextAlignmentOptions.MidlineLeft, font);
        var clientInput = CreateInputField(cardObj.transform, "ClientIdInput", "クライアントIDを入力", new Vector2(0, 159), new Vector2(390, 30), font);

        // 5. Team 選択
        CreateLabel(cardObj.transform, "TeamLabel", "FIXED TEAM (担当チーム)", new Vector2(-100, 130), new Vector2(180, 18), 10, new Color(0.55f, 0.85f, 0.95f, 1f), TextAlignmentOptions.MidlineLeft, font);
        var selectedTeamTxt = CreateLabel(cardObj.transform, "SelectedTeamText", "TEAM: A", new Vector2(95, 130), new Vector2(180, 18), 11, new Color(0f, 0.94f, 1f, 1f), TextAlignmentOptions.MidlineRight, font);
        var teamABtn = CreateSimpleButton(cardObj.transform, "TeamAButton", "Team A", new Vector2(-147, 104), new Vector2(92, 28), new Color(0.2f, 0.2f, 0.25f, 0.9f), Color.white, 11, font);
        var teamBBtn = CreateSimpleButton(cardObj.transform, "TeamBButton", "Team B", new Vector2(-49, 104), new Vector2(92, 28), new Color(0.2f, 0.2f, 0.25f, 0.9f), Color.white, 11, font);
        var teamCBtn = CreateSimpleButton(cardObj.transform, "TeamCButton", "Team C", new Vector2(49, 104), new Vector2(92, 28), new Color(0.2f, 0.2f, 0.25f, 0.9f), Color.white, 11, font);
        var teamDBtn = CreateSimpleButton(cardObj.transform, "TeamDButton", "Team D", new Vector2(147, 104), new Vector2(92, 28), new Color(0.2f, 0.2f, 0.25f, 0.9f), Color.white, 11, font);

        // 6. Server WS URL
        CreateLabel(cardObj.transform, "UrlLabel", "SERVER WS URL (サーバー接続先)", new Vector2(0, 75), new Vector2(390, 18), 10, new Color(0.55f, 0.85f, 0.95f, 1f), TextAlignmentOptions.MidlineLeft, font);
        var urlInput = CreateInputField(cardObj.transform, "ServerUrlInput", "wss://.../ws", new Vector2(0, 49), new Vector2(390, 30), font);

        // 7. Device Token
        CreateLabel(cardObj.transform, "TokenLabel", "DEVICE TOKEN (認証クレデンシャル)", new Vector2(0, 20), new Vector2(390, 18), 10, new Color(0.55f, 0.85f, 0.95f, 1f), TextAlignmentOptions.MidlineLeft, font);
        var tokenInput = CreateInputField(cardObj.transform, "DeviceTokenInput", "deviceToken（必須）", new Vector2(0, -6), new Vector2(390, 30), font);
        tokenInput.contentType = TMP_InputField.ContentType.Password;

        // 8. ガイド注記
        CreateLabel(cardObj.transform, "NoteLabel", "※設定は端末内に保存されます。通常は管理接続からの自動割当に従いますが、現場での緊急切り替えにも対応可能です。", new Vector2(0, -50), new Vector2(390, 40), 9, new Color(0.6f, 0.7f, 0.75f, 0.85f), TextAlignmentOptions.MidlineLeft, font);

        // 9. アクションボタン
        var saveBtn = CreateSimpleButton(cardObj.transform, "SaveAndConnectButton", "<b>設定を保存して再接続 (SAVE & RECONNECT)</b>", new Vector2(0, -100), new Vector2(390, 42), new Color(0.08f, 0.42f, 0.35f, 0.95f), new Color(0.85f, 1f, 0.95f, 1f), 12, font);
        var bottomCloseBtn = CreateSimpleButton(cardObj.transform, "BottomCloseButton", "閉じる (CLOSE)", new Vector2(0, -152), new Vector2(390, 34), new Color(0.18f, 0.20f, 0.24f, 0.95f), new Color(0.85f, 0.85f, 0.85f, 0.9f), 11, font);

        var connModal = connModalObj.AddComponent<Network.ConnectionSettingsModal>();
        SetFieldValue(typeof(Network.ConnectionSettingsModal), connModal, "modalRoot", connModalObj);
        SetFieldValue(typeof(Network.ConnectionSettingsModal), connModal, "sessionIdInput", sessionInput);
        SetFieldValue(typeof(Network.ConnectionSettingsModal), connModal, "clientIdInput", clientInput);
        SetFieldValue(typeof(Network.ConnectionSettingsModal), connModal, "serverUrlInput", urlInput);
        SetFieldValue(typeof(Network.ConnectionSettingsModal), connModal, "deviceTokenInput", tokenInput);
        SetFieldValue(typeof(Network.ConnectionSettingsModal), connModal, "teamAButton", teamABtn);
        SetFieldValue(typeof(Network.ConnectionSettingsModal), connModal, "teamBButton", teamBBtn);
        SetFieldValue(typeof(Network.ConnectionSettingsModal), connModal, "teamCButton", teamCBtn);
        SetFieldValue(typeof(Network.ConnectionSettingsModal), connModal, "teamDButton", teamDBtn);
        SetFieldValue(typeof(Network.ConnectionSettingsModal), connModal, "selectedTeamText", selectedTeamTxt);
        SetFieldValue(typeof(Network.ConnectionSettingsModal), connModal, "newSessionButton", newSessionBtn);
        SetFieldValue(typeof(Network.ConnectionSettingsModal), connModal, "saveAndConnectButton", saveBtn);
        SetFieldValue(typeof(Network.ConnectionSettingsModal), connModal, "closeButton", topCloseBtn);
        SetFieldValue(typeof(Network.ConnectionSettingsModal), connModal, "bottomCloseButton", bottomCloseBtn);
        SetFieldValue(typeof(Network.ConnectionSettingsModal), connModal, "statusMessageText", statusMsg);
        SetFieldValue(typeof(Network.ConnectionSettingsModal), connModal, "showOnStartupIfUnconfigured", false);

        connModalObj.SetActive(false); // 初期非表示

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
        SetFieldValue(typeof(Network.DeviceControlClient), devClient, "autoConnect", true);
        SetFieldValue(typeof(Network.DeviceControlClient), devClient, "autoReconnect", true);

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
            SetFieldValue(typeof(ButtonGamePhaseManager), bgm, "connectionSettingsButton", settingsBtn);
            SetFieldValue(typeof(ButtonGamePhaseManager), bgm, "connectionSettingsModal", connModal);
            SetFieldValue(typeof(ButtonGamePhaseManager), bgm, "toggleFilterButton", null);
            SetFieldValue(typeof(ButtonGamePhaseManager), bgm, "scanButton", scanBtn);

            EditorUtility.SetDirty(bgm);
        }

        // スタッフ緊急操作パネル・通知トースト・隠しタップエリアを最前面（最背面Sibling）に移動
        if (secretTapObj != null) secretTapObj.transform.SetAsLastSibling();
        if (staffPanelObj != null) staffPanelObj.transform.SetAsLastSibling();
        if (noticeObj != null) noticeObj.transform.SetAsLastSibling();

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
        txt.raycastTarget = false; // 四隅の演出記号がUI操作を遮断しないよう無効化
    }

    private static TMP_InputField CreateInputField(Transform parent, string name, string placeholderText, Vector2 anchoredPos, Vector2 size, TMP_FontAsset font)
    {
        var inputObj = new GameObject(name);
        inputObj.transform.SetParent(parent, false);
        var inputRect = inputObj.AddComponent<RectTransform>();
        inputRect.anchorMin = new Vector2(0.5f, 0.5f);
        inputRect.anchorMax = new Vector2(0.5f, 0.5f);
        inputRect.anchoredPosition = anchoredPos;
        inputRect.sizeDelta = size;

        var bgImg = inputObj.AddComponent<Image>();
        bgImg.color = new Color(0.06f, 0.12f, 0.18f, 0.95f);

        var textAreaObj = new GameObject("Text Area");
        textAreaObj.transform.SetParent(inputObj.transform, false);
        var textAreaRect = textAreaObj.AddComponent<RectTransform>();
        textAreaRect.anchorMin = Vector2.zero;
        textAreaRect.anchorMax = Vector2.one;
        textAreaRect.offsetMin = new Vector2(8, 2);
        textAreaRect.offsetMax = new Vector2(-8, -2);
        textAreaObj.AddComponent<RectMask2D>();

        var textObj = new GameObject("Text");
        textObj.transform.SetParent(textAreaObj.transform, false);
        var textRect = textObj.AddComponent<RectTransform>();
        textRect.anchorMin = Vector2.zero;
        textRect.anchorMax = Vector2.one;
        textRect.offsetMin = Vector2.zero;
        textRect.offsetMax = Vector2.zero;
        var textTmp = textObj.AddComponent<TextMeshProUGUI>();
        if (font != null) textTmp.font = font;
        textTmp.fontSize = 12;
        textTmp.color = Color.white;
        textTmp.alignment = TextAlignmentOptions.MidlineLeft;

        var placeholderObj = new GameObject("Placeholder");
        placeholderObj.transform.SetParent(textAreaObj.transform, false);
        var phRect = placeholderObj.AddComponent<RectTransform>();
        phRect.anchorMin = Vector2.zero;
        phRect.anchorMax = Vector2.one;
        phRect.offsetMin = Vector2.zero;
        phRect.offsetMax = Vector2.zero;
        var phTmp = placeholderObj.AddComponent<TextMeshProUGUI>();
        if (font != null) phTmp.font = font;
        phTmp.fontSize = 12;
        phTmp.color = new Color(1f, 1f, 1f, 0.35f);
        phTmp.fontStyle = FontStyles.Italic;
        phTmp.text = placeholderText;
        phTmp.alignment = TextAlignmentOptions.MidlineLeft;

        var inputField = inputObj.AddComponent<TMP_InputField>();
        inputField.textViewport = textAreaRect;
        inputField.textComponent = textTmp;
        inputField.placeholder = phTmp;
        inputField.fontAsset = font;

        return inputField;
    }

    private static Button CreateSimpleButton(Transform parent, string name, string labelText, Vector2 anchoredPos, Vector2 size, Color bgColor, Color textColor, int fontSize, TMP_FontAsset font)
    {
        var btnObj = new GameObject(name);
        btnObj.transform.SetParent(parent, false);
        var btnRect = btnObj.AddComponent<RectTransform>();
        btnRect.anchorMin = new Vector2(0.5f, 0.5f);
        btnRect.anchorMax = new Vector2(0.5f, 0.5f);
        btnRect.anchoredPosition = anchoredPos;
        btnRect.sizeDelta = size;

        var btnImg = btnObj.AddComponent<Image>();
        btnImg.color = bgColor;
        var btn = btnObj.AddComponent<Button>();

        var textObj = new GameObject("Text");
        textObj.transform.SetParent(btnObj.transform, false);
        var textRect = textObj.AddComponent<RectTransform>();
        textRect.anchorMin = Vector2.zero;
        textRect.anchorMax = Vector2.one;
        textRect.offsetMin = Vector2.zero;
        textRect.offsetMax = Vector2.zero;
        var textTmp = textObj.AddComponent<TextMeshProUGUI>();
        if (font != null) textTmp.font = font;
        textTmp.fontSize = fontSize;
        textTmp.color = textColor;
        textTmp.alignment = TextAlignmentOptions.Center;
        textTmp.text = labelText;
        textTmp.raycastTarget = false;

        return btn;
    }

    private static TextMeshProUGUI CreateLabel(Transform parent, string name, string text, Vector2 anchoredPos, Vector2 size, int fontSize, Color color, TextAlignmentOptions alignment, TMP_FontAsset font)
    {
        var obj = new GameObject(name);
        obj.transform.SetParent(parent, false);
        var rect = obj.AddComponent<RectTransform>();
        rect.anchorMin = new Vector2(0.5f, 0.5f);
        rect.anchorMax = new Vector2(0.5f, 0.5f);
        rect.anchoredPosition = anchoredPos;
        rect.sizeDelta = size;

        var tmp = obj.AddComponent<TextMeshProUGUI>();
        if (font != null) tmp.font = font;
        tmp.fontSize = fontSize;
        tmp.color = color;
        tmp.alignment = alignment;
        tmp.text = text;
        tmp.raycastTarget = false;

        return tmp;
    }
}
