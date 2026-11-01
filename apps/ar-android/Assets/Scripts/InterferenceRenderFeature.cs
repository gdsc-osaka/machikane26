using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

/// <summary>Runs the interference on the camera frame before the screen-space UI.</summary>
public sealed class InterferenceRenderFeature : FullScreenPassRendererFeature
{
    public static float Mode;
    public static float Elapsed;
    public static float Intensity = 1f;
    public static Vector4 Center = new Vector4(.5f, .5f, 0f, 0f);
    private Material instance;
    private Material template;

    public override void AddRenderPasses(ScriptableRenderer renderer, ref RenderingData renderingData)
    {
        if (Mode < .5f || passMaterial == null || renderingData.cameraData.cameraType != CameraType.Game) return;
        if (instance == null || template != passMaterial)
        {
            if (instance != null) CoreUtils.Destroy(instance);
            template = passMaterial;
            instance = new Material(template) { hideFlags = HideFlags.HideAndDontSave };
        }
        instance.SetFloat("_Mode", Mode);
        instance.SetFloat("_Elapsed", Elapsed);
        instance.SetFloat("_Intensity", Intensity);
        instance.SetVector("_Center", Center);
        // The feature asset keeps its original material; only the pass uses the runtime copy.
        passMaterial = instance;
        try { base.AddRenderPasses(renderer, ref renderingData); }
        finally { passMaterial = template; }
    }

    protected override void Dispose(bool disposing)
    {
        if (instance != null) CoreUtils.Destroy(instance);
        instance = null;
        base.Dispose(disposing);
    }
}
