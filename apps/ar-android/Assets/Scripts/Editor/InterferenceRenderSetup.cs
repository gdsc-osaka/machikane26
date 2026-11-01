using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

public static class InterferenceRenderSetup
{
    [MenuItem("Assets/MachikaneAR/Configure Interference Render Pass")]
    public static void Configure()
    {
        const string materialPath = "Assets/Resources/InterferenceFullscreen.mat";
        var shader = Shader.Find("Machikane/InterferenceFullscreen");
        if (shader == null) { Debug.LogError("Interference fullscreen shader was not found."); return; }
        var material = AssetDatabase.LoadAssetAtPath<Material>(materialPath);
        if (material == null)
        {
            material = new Material(shader) { name = "InterferenceFullscreen" };
            AssetDatabase.CreateAsset(material, materialPath);
        }
        const string filmMaterialPath = "Assets/Resources/OpticalFilm.mat";
        var filmShader = Shader.Find("Machikane/OpticalFilm");
        if (filmShader != null && AssetDatabase.LoadAssetAtPath<Material>(filmMaterialPath) == null)
            AssetDatabase.CreateAsset(new Material(filmShader) { name = "OpticalFilm" }, filmMaterialPath);
        const string glowMaterialPath = "Assets/Resources/OpticalFilterGlow.mat";
        var glowShader = Shader.Find("Machikane/OpticalFilterGlow");
        if (glowShader != null && AssetDatabase.LoadAssetAtPath<Material>(glowMaterialPath) == null)
            AssetDatabase.CreateAsset(new Material(glowShader) { name = "OpticalFilterGlow" }, glowMaterialPath);

        foreach (var path in new[] { "Assets/Settings/Mobile_Renderer.asset", "Assets/Settings/PC_Renderer.asset" })
        {
            var data = AssetDatabase.LoadAssetAtPath<ScriptableRendererData>(path);
            if (data == null) { Debug.LogError("Renderer asset not found: " + path); continue; }
            InterferenceRenderFeature feature = null;
            foreach (var candidate in data.rendererFeatures)
                if (candidate is InterferenceRenderFeature found) { feature = found; break; }
            if (feature == null)
            {
                feature = ScriptableObject.CreateInstance<InterferenceRenderFeature>();
                feature.name = "InterferenceRenderFeature";
                feature.hideFlags = HideFlags.HideInHierarchy;
                AssetDatabase.AddObjectToAsset(feature, data);
                data.rendererFeatures.Add(feature);
            }
            feature.passMaterial = material;
            feature.fetchColorBuffer = true;
            feature.requirements = ScriptableRenderPassInput.None;
            feature.injectionPoint = FullScreenPassRendererFeature.InjectionPoint.BeforeRenderingPostProcessing;
            feature.SetActive(true);
            // URP uses this parallel list to recover renderer features after a reload.
            var serialized = new SerializedObject(data);
            var map = serialized.FindProperty("m_RendererFeatureMap");
            map.arraySize = data.rendererFeatures.Count;
            for (int i = 0; i < data.rendererFeatures.Count; i++)
            {
                if (AssetDatabase.TryGetGUIDAndLocalFileIdentifier(data.rendererFeatures[i], out string _, out long id))
                    map.GetArrayElementAtIndex(i).longValue = id;
            }
            serialized.ApplyModifiedPropertiesWithoutUndo();
            data.SetDirty();
            EditorUtility.SetDirty(feature);
            EditorUtility.SetDirty(data);
            AssetDatabase.SaveAssetIfDirty(data);
        }
        Debug.Log("Interference render pass configured for mobile and desktop.");
    }
}
