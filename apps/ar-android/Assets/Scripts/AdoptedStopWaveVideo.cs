using System;
using System.IO;
using TMPro;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.Video;

/// <summary>
/// Editor preview rendered from the same deterministic scene as iOS.
/// Android normally displays the bundled HTML directly in its native WebView.
/// </summary>
public sealed class AdoptedStopWaveVideo : MonoBehaviour
{
    private VideoPlayer player;
    private RenderTexture texture;
    private RectTransform maskRect;
    private RectTransform panelRect;
    private Canvas canvas;
    private ButtonGamePhaseManager staff;
    private bool active;
    private bool failed;
    private bool prepared;
    private bool held;
    private double duration = 15;
    private DateTimeOffset startedAt;
    private float nextSync;

    public bool IsAvailable { get; private set; }
    public event Action Failed;

    public void Initialize(Transform parent, TMP_FontAsset font)
    {
#if UNITY_EDITOR
        transform.SetParent(parent, false);
        canvas = parent.GetComponentInParent<Canvas>();
        string path = Path.GetFullPath(Path.Combine(Application.dataPath, "..", "tools", "stopwave", "adopted-scene.mp4"));
        IsAvailable = canvas != null && File.Exists(path);
        if (!IsAvailable) return;

        staff = FindAnyObjectByType<ButtonGamePhaseManager>();
        var root = gameObject.GetComponent<RectTransform>();
        root.anchorMin = Vector2.zero;
        root.anchorMax = Vector2.one;
        root.offsetMin = root.offsetMax = Vector2.zero;

        var mask = new GameObject("WindowMask", typeof(RectTransform), typeof(RectMask2D));
        mask.transform.SetParent(root, false);
        maskRect = mask.GetComponent<RectTransform>();
        maskRect.anchorMin = maskRect.anchorMax = new Vector2(.5f, .895f);
        maskRect.pivot = new Vector2(.5f, 1f);

        var panel = new GameObject("OrbitalArrayPanel", typeof(RectTransform), typeof(Image));
        panel.transform.SetParent(maskRect, false);
        panelRect = panel.GetComponent<RectTransform>();
        panelRect.anchorMin = panelRect.anchorMax = new Vector2(.5f, .5f);
        panelRect.pivot = new Vector2(.5f, .5f);
        var background = panel.GetComponent<Image>();
        background.color = new Color(.027f, .082f, .137f, 1f);
        background.raycastTarget = false;

        var scene = new GameObject("OrbitalScene", typeof(RectTransform), typeof(RawImage));
        scene.transform.SetParent(panelRect, false);
        var sceneRect = scene.GetComponent<RectTransform>();
        sceneRect.anchorMin = Vector2.zero;
        sceneRect.anchorMax = Vector2.one;
        sceneRect.offsetMin = new Vector2(1f, 25f);
        sceneRect.offsetMax = new Vector2(-1f, -28f);
        var image = scene.GetComponent<RawImage>();
        image.raycastTarget = false;
        texture = new RenderTexture(960, 540, 0, RenderTextureFormat.ARGB32) { name = "Adopted Stop Wave" };
        image.texture = texture;

        AddText(panelRect, font, "Header", "ORBITAL ARRAY / LIVE LINK", new Vector2(0, 1), new Vector2(1, 1),
            new Vector2(12, -28), new Vector2(-12, 0), 9, TextAlignmentOptions.MidlineLeft);
        AddText(panelRect, font, "Link", "UPLINK SECURE", new Vector2(0, 1), new Vector2(1, 1),
            new Vector2(12, -28), new Vector2(-12, 0), 9, TextAlignmentOptions.MidlineRight);
        AddText(panelRect, font, "Footer", "STOP-WAVE TRANSMISSION", new Vector2(0, 0), new Vector2(1, 0),
            new Vector2(12, 0), new Vector2(-12, 25), 8, TextAlignmentOptions.MidlineLeft);
        AddLine(panelRect, "Top", new Vector2(0, 1), new Vector2(1, 1), new Vector2(0, -1), Vector2.zero);
        AddLine(panelRect, "Bottom", new Vector2(0, 0), new Vector2(1, 0), Vector2.zero, new Vector2(0, 1));
        AddLine(panelRect, "Left", Vector2.zero, new Vector2(0, 1), Vector2.zero, new Vector2(1, 0));
        AddLine(panelRect, "Right", new Vector2(1, 0), Vector2.one, new Vector2(-1, 0), Vector2.zero);

        player = gameObject.AddComponent<VideoPlayer>();
        player.playOnAwake = false;
        player.isLooping = false;
        player.source = VideoSource.Url;
        player.url = path;
        player.renderMode = VideoRenderMode.RenderTexture;
        player.targetTexture = texture;
        player.audioOutputMode = VideoAudioOutputMode.None;
        player.prepareCompleted += OnPrepared;
        player.errorReceived += OnError;
        mask.SetActive(false);
#endif
    }

    private static void AddText(Transform parent, TMP_FontAsset font, string name, string text,
        Vector2 min, Vector2 max, Vector2 offsetMin, Vector2 offsetMax, float size, TextAlignmentOptions alignment)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(TextMeshProUGUI));
        go.transform.SetParent(parent, false);
        var rect = go.GetComponent<RectTransform>();
        rect.anchorMin = min; rect.anchorMax = max; rect.offsetMin = offsetMin; rect.offsetMax = offsetMax;
        var label = go.GetComponent<TextMeshProUGUI>();
        if (font != null) label.font = font;
        label.text = text; label.fontSize = size; label.alignment = alignment;
        label.color = new Color(.65f, .9f, .97f, 1f); label.raycastTarget = false;
    }

    private static void AddLine(Transform parent, string name, Vector2 min, Vector2 max, Vector2 offsetMin, Vector2 offsetMax)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Image));
        go.transform.SetParent(parent, false);
        var rect = go.GetComponent<RectTransform>();
        rect.anchorMin = min; rect.anchorMax = max; rect.offsetMin = offsetMin; rect.offsetMax = offsetMax;
        var image = go.GetComponent<Image>();
        image.color = new Color(.54f, .92f, 1f, .8f); image.raycastTarget = false;
    }

    public bool Play(double seekSeconds, double length)
    {
        if (!IsAvailable || failed) return false;
        duration = Math.Max(.1, length);
        startedAt = DateTimeOffset.UtcNow.AddSeconds(-Math.Max(0, seekSeconds));
        active = true; held = false; prepared = false; nextSync = 0f;
        maskRect.gameObject.SetActive(true);
        player.Prepare();
        return true;
    }

    public void HoldEnd(double length)
    {
        if (!IsAvailable || failed || held) return;
        duration = Math.Max(.1, length);
        if (!active) Play(duration, duration);
        held = true;
    }

    public void Hide()
    {
        active = held = false;
        if (player != null) player.Stop();
        if (maskRect != null) maskRect.gameObject.SetActive(false);
    }

    private void OnPrepared(VideoPlayer source)
    {
        if (!active) return;
        prepared = true;
        SynchronizeVideo();
    }

    private void OnError(VideoPlayer source, string message)
    {
        if (failed) return;
        failed = true; IsAvailable = false;
        Hide();
        Debug.LogWarning("[AdoptedStopWaveVideo] The local fallback video could not be played.");
        Failed?.Invoke();
    }

    private void Update()
    {
        if (!active || maskRect == null || canvas == null) return;
        double elapsed = Math.Max(0, (DateTimeOffset.UtcNow - startedAt).TotalSeconds);
        var canvasRect = canvas.transform as RectTransform;
        float w = Mathf.Min(canvasRect.rect.width * .88f, canvasRect.rect.height * .69f * 16f / 9f);
        float h = w * 9f / 16f + 53f;
        float open = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01((float)(elapsed / .22)));
        maskRect.sizeDelta = new Vector2(w, h * open);
        maskRect.anchoredPosition = new Vector2(0f, -h * (1f - open) * .5f);
        panelRect.sizeDelta = new Vector2(w, h);
        maskRect.gameObject.SetActive(staff == null || !staff.IsStaffModeActive);
        if (prepared && Time.unscaledTime >= nextSync)
        {
            nextSync = Time.unscaledTime + .2f;
            SynchronizeVideo();
        }
    }

    private void SynchronizeVideo()
    {
        if (!active || !prepared || player == null) return;
        double elapsed = Math.Max(0, (DateTimeOffset.UtcNow - startedAt).TotalSeconds);
        double sceneTime = elapsed < duration
            ? Math.Max(0, elapsed - .3) * 15 / Math.Max(.1, duration - .3)
            : 15 + Math.Min(3, elapsed - duration);
        sceneTime = Math.Min(18, sceneTime);
        if (Math.Abs(player.time - sceneTime) > .18) player.time = sceneTime;
        player.playbackSpeed = elapsed < duration ? (float)(15 / Math.Max(.1, duration - .3)) : 1f;
        if (elapsed < .3 || sceneTime >= 18) { if (player.isPlaying) player.Pause(); }
        else if (!player.isPlaying) player.Play();
    }

    private void OnDestroy()
    {
        if (player != null) { player.prepareCompleted -= OnPrepared; player.errorReceived -= OnError; player.Stop(); }
        if (texture != null) { texture.Release(); Destroy(texture); }
    }
}
