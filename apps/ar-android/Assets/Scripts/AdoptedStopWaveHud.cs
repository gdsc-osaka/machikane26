using System;
using UnityEngine;

/// Bundled adopted renderer, shared byte-for-byte with iOS. No game-server access.
public sealed class AdoptedStopWaveHud : MonoBehaviour
{
    public static event Action<string> PreviewStateChanged;
    public event Action Failed;
    private bool playing;
    private bool held;
    private double duration = 15;
    private DateTimeOffset startedAt;
    private float nextUpdate;
    private bool failed;
    private ButtonGamePhaseManager staffControls;
    private bool staffVisible;
#if UNITY_ANDROID && !UNITY_EDITOR
    private AndroidJavaObject player;
#endif
    public bool IsNativeAvailable
    {
        get
        {
#if UNITY_ANDROID && !UNITY_EDITOR
            return player != null && !failed;
#else
            return false;
#endif
        }
    }

    public void Initialize()
    {
        staffControls = FindAnyObjectByType<ButtonGamePhaseManager>();
#if UNITY_ANDROID && !UNITY_EDITOR
        try
        {
            using (var unity = new AndroidJavaClass("com.unity3d.player.UnityPlayer"))
            using (var activity = unity.GetStatic<AndroidJavaObject>("currentActivity"))
                player = new AndroidJavaObject("jp.machikane.ar.AdoptedStopWaveHud", activity, gameObject.name);
        }
        catch (Exception) { OnHudError("initialization"); }
#endif
    }

    public void Play(double elapsed, double duration = 15)
    {
        this.duration = Math.Max(0.1, duration);
        startedAt = DateTimeOffset.UtcNow.AddSeconds(-Math.Max(0, elapsed));
        playing = true;
        held = false;
        Publish(Math.Max(0, elapsed));
    }

    public void HoldEnd(double duration = 15)
    {
        // Send the end once: JS continues the remaining particles for three seconds.
        if (held && this.duration == duration) return;
        this.duration = Math.Max(0.1, duration);
        playing = false;
        held = true;
        Publish(this.duration);
    }

    public void Hide()
    {
        playing = held = false;
        Publish(0, false);
    }

    private void Update()
    {
        bool visible = staffControls != null && staffControls.IsStaffModeActive;
        if (visible != staffVisible)
        {
            staffVisible = visible;
#if UNITY_ANDROID && !UNITY_EDITOR
            if (player != null) player.Call("setOccluded", visible);
#endif
        }
        if (!playing || Time.unscaledTime < nextUpdate) return;
        nextUpdate = Time.unscaledTime + 0.1f;
        double elapsed = (DateTimeOffset.UtcNow - startedAt).TotalSeconds;
        if (elapsed >= duration) HoldEnd(duration); else Publish(elapsed);
    }

    private void Publish(double elapsed, bool active = true)
    {
        string json = Newtonsoft.Json.JsonConvert.SerializeObject(new { active, elapsed, duration });
        PreviewStateChanged?.Invoke(json);
#if UNITY_ANDROID && !UNITY_EDITOR
        if (IsNativeAvailable) player.Call("updateState", json);
#endif
    }

    [UnityEngine.Scripting.Preserve]
    public void OnHudReady(string unused) { }
    [UnityEngine.Scripting.Preserve]
    public void OnHudError(string unused)
    {
        if (failed) return;
        failed = true;
        Debug.LogWarning("[AdoptedStopWaveHud] Local HUD could not load; using Unity fallback.");
#if UNITY_ANDROID && !UNITY_EDITOR
        player?.Call("hide");
#endif
        Failed?.Invoke();
    }

    private void OnApplicationPause(bool paused)
    {
#if UNITY_ANDROID && !UNITY_EDITOR
        if (player != null) player.Call("setPaused", paused);
#endif
    }

    private void OnDestroy()
    {
        Hide();
#if UNITY_ANDROID && !UNITY_EDITOR
        if (player != null) { player.Call("destroy"); player.Dispose(); player = null; }
#endif
    }
}
