using GameState;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

/// <summary>Arranges the existing controls like the iOS production screen without rebuilding the scene.</summary>
public sealed class ProductionHudLayout : MonoBehaviour
{
    private GameManagerScript gameManager;
    private ResonanceInjectorPresenter injector;
    private RectTransform hud;
    private GameObject progress;
    private Button scan;
    private Button filter;
    private Button clearFilter;
    private TextMeshProUGUI filterLabel;
    private GameObject notice;
    private GameObject filterDismiss;
    private GameObject angleReadout;
    private CanvasGroup angleGroup;
    private TextMeshProUGUI angleLabel;
    private RectTransform noticeRect;
    private RectTransform progressRect;
    private RectTransform railRect;
    private Texture2D roundedTexture;
    private Sprite roundedSprite;
    private Texture2D ringTexture;
    private Sprite ringSprite;

    public void Initialize(GameManagerScript gm, TextMeshProUGUI status, TextMeshProUGUI progressLabel)
    {
        if (hud != null) return;
        if (status == null || status.transform.parent == null) return;
        gameManager = gm;
        hud = status.transform.parent as RectTransform;
        if (hud == null) return;
        injector = hud.GetComponentInChildren<ResonanceInjectorPresenter>(true);
        StyleSettings();

        foreach (var name in new[] { "HeaderPanel", "CenterReticle", "Bracket_TopLeft", "Bracket_TopRight", "Bracket_BottomLeft", "Bracket_BottomRight" })
        {
            var old = hud.Find(name);
            if (old != null) old.gameObject.SetActive(false);
        }

        var bar = CreatePanel("ProductionBottomBar", hud, new Color(.04f,.07f,.09f,.82f));
        var barRect = (RectTransform)bar.transform;
        barRect.anchorMin = new Vector2(0, 0); barRect.anchorMax = new Vector2(1, 0);
        barRect.offsetMin = Vector2.zero; barRect.offsetMax = new Vector2(0, 86);
        bar.transform.SetSiblingIndex(2);

        notice = CreatePanel("ProductionNotice", hud, new Color(0,0,0,.6f), true);
        noticeRect = (RectTransform)notice.transform;
        noticeRect.anchorMin = noticeRect.anchorMax = new Vector2(.5f, 0);
        noticeRect.pivot = new Vector2(.5f, 0); noticeRect.anchoredPosition = new Vector2(0, 98);
        noticeRect.sizeDelta = new Vector2(560, 30);
        status.transform.SetParent(notice.transform, false);
        var statusRect = (RectTransform)status.transform;
        statusRect.anchorMin = Vector2.zero; statusRect.anchorMax = Vector2.one;
        statusRect.offsetMin = new Vector2(12, 0); statusRect.offsetMax = new Vector2(-12, 0);
        status.fontSize = 13; status.enableAutoSizing = true; status.fontSizeMin = 9; status.fontSizeMax = 13;
        status.alignment = TextAlignmentOptions.Center; status.color = new Color(1,1,1,.85f); status.raycastTarget = false;

        angleReadout = CreatePanel("ObservationAngleReadout", hud, new Color(0,0,0,.38f), true);
        var angleRect = (RectTransform)angleReadout.transform;
        angleRect.anchorMin = angleRect.anchorMax = new Vector2(.5f,.33f);
        angleRect.sizeDelta = new Vector2(280, 50);
        angleGroup = angleReadout.AddComponent<CanvasGroup>();
        angleGroup.blocksRaycasts = false; angleGroup.interactable = false;
        angleLabel = CreateLabel("Angle", angleReadout.transform, status.font, "AZ  ---°      EL  --°", 20, TextAlignmentOptions.Center);
        var angleTextRect = (RectTransform)angleLabel.transform;
        angleTextRect.anchorMin = Vector2.zero; angleTextRect.anchorMax = Vector2.one;
        angleTextRect.offsetMin = angleTextRect.offsetMax = Vector2.zero;

        filter = CreateButton("FilterButton", hud, status.font, "FILTER · OFF", out filterLabel);
        PlaceCorner((RectTransform)filter.transform, new Vector2(0,0), new Vector2(18,18), new Vector2(190,44), new Vector2(0,0));
        ((RectTransform)filterLabel.transform).offsetMin = new Vector2(28, 0);
        for (int i = 0; i < 3; i++)
        {
            var circle = CreatePanel("FilterIcon", filter.transform, new Color(.8f,.96f,1,.9f));
            var image = circle.GetComponent<Image>(); image.sprite = GetRingSprite();
            PlaceCorner((RectTransform)circle.transform, new Vector2(0,.5f), new Vector2(21 + (i-1)*5, i == 1 ? 4 : -3), new Vector2(11,11), new Vector2(.5f,.5f));
        }
        filter.onClick.AddListener(() => { injector?.ToggleFilterPanel(); Refresh(); });

        clearFilter = CreateButton("ClearFilterButton", hud, status.font, "×", out _);
        PlaceCorner((RectTransform)clearFilter.transform, new Vector2(0,0), new Vector2(210,18), new Vector2(40,44), new Vector2(0,0));
        clearFilter.onClick.AddListener(() => { injector?.ClearFilter(); Refresh(); });

        var scanObj = hud.Find("ScanButton");
        if (scanObj != null)
        {
            scan = scanObj.GetComponent<Button>();
            PlaceCorner((RectTransform)scanObj, new Vector2(1,0), new Vector2(-18,18), new Vector2(145,44), new Vector2(1,0));
            var image = scanObj.GetComponent<Image>();
            if (image != null) image.color = new Color(0,.75f,.85f,.25f);
            var text = scanObj.GetComponentInChildren<TextMeshProUGUI>(true);
            if (text != null) { text.text = "SCAN / 解析"; text.fontSize = 16; text.alignment = TextAlignmentOptions.Center; }
        }

        var settings = CreateButton("ProductionSettingsButton", hud, status.font, "", out _);
        PlaceCorner((RectTransform)settings.transform, new Vector2(1,1), new Vector2(-18,-12), new Vector2(40,40), new Vector2(1,1));
        for (int i = -1; i <= 1; i++)
        {
            var line = CreatePanel("SettingsLine", settings.transform, new Color(.8f,.96f,1,1));
            PlaceCorner((RectTransform)line.transform, new Vector2(.5f,.5f), new Vector2(0, i * 5), new Vector2(16, 1.5f), new Vector2(.5f,.5f));
            var knob = CreatePanel("SettingsKnob", settings.transform, new Color(.8f,.96f,1,1), true);
            PlaceCorner((RectTransform)knob.transform, new Vector2(.5f,.5f), new Vector2(i == 0 ? 4 : -4, i * 5), new Vector2(3, 5), new Vector2(.5f,.5f));
        }
        settings.onClick.AddListener(() => FindAnyObjectByType<ButtonGamePhaseManager>()?.OnConnectionSettingsClicked());

        var progressTransform = hud.Find("ProgressHUD");
        if (progressTransform != null)
        {
            progress = progressTransform.gameObject;
            progressRect = (RectTransform)progressTransform;
            progressRect.anchorMin = new Vector2(0,0); progressRect.anchorMax = new Vector2(1,0);
            progressRect.offsetMin = new Vector2(270, 33); progressRect.offsetMax = new Vector2(-185, 39);
            var bg = progress.GetComponent<Image>(); if (bg != null) bg.color = new Color(0,.8f,.9f,.12f);
            if (progressLabel != null)
            {
                var labelRect = (RectTransform)progressLabel.transform;
                labelRect.anchorMin = new Vector2(0,1); labelRect.anchorMax = new Vector2(1,1);
                labelRect.offsetMin = new Vector2(0, 7); labelRect.offsetMax = new Vector2(0, 30);
                progressLabel.fontSize = 16; progressLabel.alignment = TextAlignmentOptions.Right;
            }
            var caption = CreateLabel("GaugeCaption", progressTransform, status.font, "角度を合わせてスキャン", 11, TextAlignmentOptions.Left);
            var captionRect = (RectTransform)caption.transform;
            captionRect.anchorMin = new Vector2(0,1); captionRect.anchorMax = new Vector2(1,1);
            captionRect.offsetMin = new Vector2(0,7); captionRect.offsetMax = new Vector2(0,28);
            for (int i=0;i<3;i++)
            {
                float x = i==0 ? .35f : i==1 ? .65f : 1f;
                var tick = CreatePanel("Milestone"+i, progressTransform, new Color(1,1,1,.5f));
                var tr = (RectTransform)tick.transform;
                tr.anchorMin = tr.anchorMax = new Vector2(x,.5f); tr.sizeDelta = new Vector2(1,12);
            }
        }
        railRect = hud.Find("ResonanceNodeRail") as RectTransform;
        if (railRect != null)
        {
            railRect.anchorMin = railRect.anchorMax = new Vector2(.5f,0);
            railRect.pivot = new Vector2(.5f,0); railRect.anchoredPosition = new Vector2(0,126);
            railRect.sizeDelta = new Vector2(352,80);
            filterDismiss = CreatePanel("FilterDismiss", hud, new Color(0,0,0,.001f));
            var dismissRect = (RectTransform)filterDismiss.transform;
            dismissRect.anchorMin = Vector2.zero; dismissRect.anchorMax = Vector2.one;
            dismissRect.offsetMin = new Vector2(0,104); dismissRect.offsetMax = Vector2.zero;
            var dismissImage = filterDismiss.GetComponent<Image>();
            dismissImage.raycastTarget = true; dismissImage.canvasRenderer.cullTransparentMesh = false;
            filterDismiss.AddComponent<Button>().onClick.AddListener(() => { injector?.SetFilterPanelOpen(false); Refresh(); });
            filterDismiss.transform.SetSiblingIndex(railRect.GetSiblingIndex());
            filterDismiss.SetActive(false);
        }
        injector?.SetFilterPanelOpen(false);
        Refresh();
    }

    public void Refresh()
    {
        if (gameManager == null) return;
        var state = gameManager.CurrentState;
        bool stopWave = state.StopWaveEffectStarted || state.Phase == GamePhase.Finished;
        bool showScan = state.Phase == GamePhase.Interference && state.FinalPuzzleUnlocked && !state.CoordinatesRevealed && !stopWave;
        bool filterOpen = injector != null && injector.IsFilterPanelOpen;
        if (filterDismiss != null) filterDismiss.SetActive(filterOpen && !stopWave);
        if (angleReadout != null)
        {
            angleReadout.SetActive(!state.CoordinatesRevealed && !stopWave);
            if (angleGroup != null) angleGroup.alpha = injector != null && (filterOpen || injector.IsBusy) ? .2f : .9f;
            if (angleLabel != null)
            {
                string azimuth = "---°", elevation = "--°";
                if (gameManager.TryGetAngleMeasurement(out var angle))
                {
                    azimuth = (Mathf.RoundToInt(Mathf.Repeat(angle.AzimuthDeg, 360f)) % 360).ToString("000") + "°";
                    elevation = angle.ElevationDeg >= 0f && angle.ElevationDeg <= 90f ? Mathf.RoundToInt(angle.ElevationDeg).ToString("00") + "°" : "範囲外";
                }
                angleLabel.text = "<color=#7CDCE3>AZ</color>  " + azimuth + "     <color=#7CDCE3>EL</color>  " + elevation;
            }
        }
        bool narrow = hud != null && hud.rect.width < 640f;
        if (noticeRect != null)
        {
            noticeRect.sizeDelta = new Vector2(Mathf.Min(560f, Mathf.Max(0f, hud.rect.width - 36f)), 30f);
            noticeRect.anchoredPosition = new Vector2(0, narrow && showScan ? 140f : 98f);
        }
        if (progressRect != null)
        {
            progressRect.offsetMin = narrow ? new Vector2(18, 100) : new Vector2(270, 33);
            progressRect.offsetMax = narrow ? new Vector2(-18, 106) : new Vector2(-185, 39);
        }
        if (railRect != null) railRect.anchoredPosition = new Vector2(0, narrow && showScan ? 175f : 126f);
        if (progress != null) progress.SetActive(showScan);
        if (scan != null) { scan.gameObject.SetActive(showScan); scan.interactable = injector == null || (!injector.IsBusy && !injector.IsFilterPanelOpen); }
        if (filter != null) filter.gameObject.SetActive(!stopWave);
        if (clearFilter != null) clearFilter.gameObject.SetActive(!stopWave && state.CurrentFilter != MarkerFilter.None);
        if (filterLabel != null) filterLabel.text = state.CurrentFilter == MarkerFilter.None ? "FILTER · OFF" : "FILTER · " + state.CurrentFilter.ToString().ToUpperInvariant();
        if (notice != null) notice.SetActive(injector == null || (!injector.IsFilterPanelOpen && !injector.IsBusy));
    }

    private GameObject CreatePanel(string name, Transform parent, Color color, bool rounded = false)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Image));
        go.transform.SetParent(parent, false);
        var image = go.GetComponent<Image>(); image.color = color; image.raycastTarget = false;
        if (rounded) { image.sprite = GetRoundedSprite(); image.type = Image.Type.Sliced; }
        return go;
    }

    private Button CreateButton(string name, Transform parent, TMP_FontAsset font, string text, out TextMeshProUGUI label)
    {
        var go = CreatePanel(name, parent, new Color(.08f,.12f,.14f,.55f), true);
        go.GetComponent<Image>().raycastTarget = true;
        var button = go.AddComponent<Button>();
        label = CreateLabel("Text", go.transform, font, text, 13, TextAlignmentOptions.Center);
        var rect = (RectTransform)label.transform;
        rect.anchorMin = Vector2.zero; rect.anchorMax = Vector2.one; rect.offsetMin = rect.offsetMax = Vector2.zero;
        return button;
    }

    private static TextMeshProUGUI CreateLabel(string name, Transform parent, TMP_FontAsset font, string text, float size, TextAlignmentOptions alignment)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(TextMeshProUGUI));
        go.transform.SetParent(parent, false);
        var label = go.GetComponent<TextMeshProUGUI>();
        if (font != null) label.font = font;
        label.text = text; label.fontSize = size; label.color = new Color(.8f,.96f,1,1);
        label.alignment = alignment; label.raycastTarget = false;
        return label;
    }

    private static void PlaceCorner(RectTransform rect, Vector2 anchor, Vector2 position, Vector2 size, Vector2 pivot)
    {
        rect.anchorMin = rect.anchorMax = anchor; rect.pivot = pivot;
        rect.anchoredPosition = position; rect.sizeDelta = size;
    }

    private Sprite GetRoundedSprite()
    {
        if (roundedSprite != null) return roundedSprite;
        const int size = 64, radius = 14;
        roundedTexture = new Texture2D(size, size, TextureFormat.RGBA32, false) { name = "Production UI rounded panel" };
        var pixels = new Color[size * size];
        for (int y = 0; y < size; y++) for (int x = 0; x < size; x++)
        {
            float dx = Mathf.Max(0f, Mathf.Abs(x + .5f - size * .5f) - (size * .5f - radius));
            float dy = Mathf.Max(0f, Mathf.Abs(y + .5f - size * .5f) - (size * .5f - radius));
            pixels[y * size + x] = new Color(1, 1, 1, Mathf.Clamp01(radius + .5f - Mathf.Sqrt(dx * dx + dy * dy)));
        }
        roundedTexture.SetPixels(pixels); roundedTexture.Apply();
        roundedSprite = Sprite.Create(roundedTexture, new Rect(0, 0, size, size), new Vector2(.5f,.5f), 100, 0, SpriteMeshType.FullRect, new Vector4(radius,radius,radius,radius));
        return roundedSprite;
    }

    private Sprite GetRingSprite()
    {
        if (ringSprite != null) return ringSprite;
        const int size = 32;
        ringTexture = new Texture2D(size, size, TextureFormat.RGBA32, false) { name = "Production UI filter icon" };
        var pixels = new Color[size * size];
        for (int y = 0; y < size; y++) for (int x = 0; x < size; x++)
        {
            float dx = x + .5f - size * .5f, dy = y + .5f - size * .5f;
            float d = Mathf.Sqrt(dx * dx + dy * dy);
            pixels[y * size + x] = new Color(1, 1, 1, Mathf.Clamp01(15.5f - d) * Mathf.Clamp01(d - 12f));
        }
        ringTexture.SetPixels(pixels); ringTexture.Apply();
        ringSprite = Sprite.Create(ringTexture, new Rect(0, 0, size, size), new Vector2(.5f,.5f));
        return ringSprite;
    }

    private void StyleSettings()
    {
        var modal = hud.Find("ConnectionSettingsModal");
        var card = modal != null ? modal.Find("SettingsCard") as RectTransform : null;
        if (card == null) return;
        var background = card.GetComponent<Image>();
        if (background != null)
        {
            background.color = new Color(.08f,.09f,.11f,.98f);
            background.sprite = GetRoundedSprite(); background.type = Image.Type.Sliced;
        }
        // Remove the unused lower portion of the legacy card while retaining its controls.
        card.sizeDelta = new Vector2(440, 550);
        foreach (Transform child in card)
            if (child is RectTransform rect) rect.anchoredPosition += new Vector2(0, -55);

        StyleSettingsLabel(card, "Title", "端末設定", 20, Color.white);
        StyleSettingsLabel(card, "SessionLabel", "セッション ID（任意）", 13, new Color(.8f,.84f,.88f));
        StyleSettingsLabel(card, "ClientLabel", "端末のクライアント ID", 13, new Color(.8f,.84f,.88f));
        StyleSettingsLabel(card, "TeamLabel", "担当チーム", 13, new Color(.8f,.84f,.88f));
        StyleSettingsLabel(card, "UrlLabel", "サーバー接続先", 13, new Color(.8f,.84f,.88f));
        StyleSettingsLabel(card, "TokenLabel", "端末トークン", 13, new Color(.8f,.84f,.88f));
        StyleSettingsLabel(card, "NoteLabel", "通常は端末の割り当てを自動取得します。", 11, new Color(.65f,.7f,.75f));
        StyleSettingsLabel(card, "SelectedTeamText", null, 13, new Color(.65f,.9f,.95f));
        foreach (var name in new[] { "SessionIdInput", "ClientIdInput", "ServerUrlInput", "DeviceTokenInput" })
        {
            var field = card.Find(name);
            if (field == null) continue;
            var image = field.GetComponent<Image>();
            if (image != null) { image.color = new Color(.16f,.17f,.19f,1); image.sprite = GetRoundedSprite(); image.type = Image.Type.Sliced; }
            foreach (var text in field.GetComponentsInChildren<TextMeshProUGUI>(true)) text.fontSize = 13;
        }
        StyleSettingsButton(card, "TopCloseButton", "×", new Color(.2f,.22f,.24f,1));
        StyleSettingsButton(card, "NewSessionButton", "自動", new Color(.2f,.24f,.27f,1));
        StyleSettingsButton(card, "SaveAndConnectButton", "保存して接続", new Color(.04f,.42f,.46f,1));
        StyleSettingsButton(card, "BottomCloseButton", "閉じる", new Color(.2f,.22f,.24f,1));
        foreach (var name in new[] { "TeamAButton", "TeamBButton", "TeamCButton", "TeamDButton" })
            StyleSettingsButton(card, name, null, new Color(.2f,.22f,.24f,1));
    }

    private static void StyleSettingsLabel(Transform parent, string name, string content, float size, Color color)
    {
        var child = parent.Find(name);
        var label = child != null ? child.GetComponent<TextMeshProUGUI>() : null;
        if (label == null) return;
        if (content != null) label.text = content;
        label.fontSize = size; label.color = color;
    }

    private void StyleSettingsButton(Transform parent, string name, string content, Color color)
    {
        var child = parent.Find(name);
        if (child == null) return;
        var image = child.GetComponent<Image>();
        if (image != null) { image.color = color; image.sprite = GetRoundedSprite(); image.type = Image.Type.Sliced; }
        var label = child.GetComponentInChildren<TextMeshProUGUI>(true);
        if (label != null) { if (content != null) label.text = content; label.fontSize = 13; label.color = Color.white; }
    }

    private void OnDestroy()
    {
        if (roundedSprite != null) Destroy(roundedSprite);
        if (roundedTexture != null) Destroy(roundedTexture);
        if (ringSprite != null) Destroy(ringSprite);
        if (ringTexture != null) Destroy(ringTexture);
    }
}
