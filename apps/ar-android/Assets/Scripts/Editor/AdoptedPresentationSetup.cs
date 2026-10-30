using System.IO;
using UnityEngine;
using UnityEditor;
using Tracking;

public static class AdoptedPresentationSetup
{
    [MenuItem("Assets/MachikaneAR/Setup Unknown Substance Prefab & Materials")]
    public static void SetupPrefabAndMaterials()
    {
        // 1. BlackBismuth.mat の作成 / 取得
        string bbMatPath = "Assets/UnknownSubstance/BlackBismuth.mat";
        Material bbMat = AssetDatabase.LoadAssetAtPath<Material>(bbMatPath);
        Shader bbShader = Shader.Find("Machikane/BlackBismuth");
        if (bbShader == null)
        {
            Debug.LogError("[AdoptedPresentationSetup] Shader 'Machikane/BlackBismuth' not found!");
            return;
        }

        if (bbMat == null)
        {
            bbMat = new Material(bbShader);
            AssetDatabase.CreateAsset(bbMat, bbMatPath);
        }
        else
        {
            bbMat.shader = bbShader;
        }

        Texture2D baseTex = AssetDatabase.LoadAssetAtPath<Texture2D>("Assets/UnknownSubstance/base-color.png");
        if (baseTex != null)
        {
            bbMat.SetTexture("_BaseMap", baseTex);
        }

        // 2. Cavity.mat の作成 / 取得
        string cavMatPath = "Assets/Cavity/Cavity.mat";
        Material cavMat = AssetDatabase.LoadAssetAtPath<Material>(cavMatPath);
        Shader litShader = Shader.Find("Universal Render Pipeline/Lit");
        if (litShader == null) litShader = Shader.Find("Standard");

        if (cavMat == null)
        {
            cavMat = new Material(litShader);
            AssetDatabase.CreateAsset(cavMat, cavMatPath);
        }

        Texture2D cavTex = AssetDatabase.LoadAssetAtPath<Texture2D>("Assets/Cavity/cavity-base-color.png");
        if (cavTex != null)
        {
            cavMat.SetTexture("_BaseMap", cavTex);
        }

        // 3. 3Dメッシュのロード
        Mesh bbMesh = AssetDatabase.LoadAssetAtPath<Mesh>("Assets/UnknownSubstance/BlackBismuthMesh.asset");
        Mesh cavMesh = AssetDatabase.LoadAssetAtPath<Mesh>("Assets/Cavity/CavityMesh.asset");

        if (bbMesh == null || cavMesh == null)
        {
            Debug.LogError("[AdoptedPresentationSetup] Mesh assets not found. Run 'Assets/MachikaneAR/Generate Meshes from JSON' first!");
            return;
        }

        // 4. Prefab用 GameObject の構築
        var root = new GameObject("UnknownSubstanceAdopted");

        // BlackBismuth Child
        var bbObj = new GameObject("BlackBismuth");
        bbObj.transform.SetParent(root.transform, false);
        var bbFilter = bbObj.AddComponent<MeshFilter>();
        bbFilter.sharedMesh = bbMesh;
        var bbRend = bbObj.AddComponent<MeshRenderer>();
        bbRend.sharedMaterial = bbMat;

        // Cavity Child
        var cavObj = new GameObject("Cavity");
        cavObj.transform.SetParent(root.transform, false);
        var cavFilter = cavObj.AddComponent<MeshFilter>();
        cavFilter.sharedMesh = cavMesh;
        var cavRend = cavObj.AddComponent<MeshRenderer>();
        cavRend.sharedMaterial = cavMat;

        // ParticleSystem Child
        var psObj = new GameObject("PeelParticles");
        psObj.transform.SetParent(root.transform, false);
        psObj.transform.localPosition = new Vector3(0, -0.25f, 0);
        var ps = psObj.AddComponent<ParticleSystem>();
        var main = ps.main;
        main.playOnAwake = false;
        main.loop = false;
        main.duration = 1.5f;
        main.startLifetime = 0.8f;
        main.startSpeed = 0.35f;
        main.startSize = 0.015f;
        main.startColor = new ParticleSystem.MinMaxGradient(new Color(0.2f, 0.8f, 1.0f), new Color(1.0f, 0.3f, 0.8f));
        var emission = ps.emission;
        emission.rateOverTime = 120f;
        var shape = ps.shape;
        shape.shapeType = ParticleSystemShapeType.Sphere;
        shape.radius = 0.15f;

        // Presenter Component の追加
        var presenter = root.AddComponent<UnknownSubstancePresenter>();
        var bismuthField = typeof(UnknownSubstancePresenter).GetField("bismuthRenderer", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
        var cavityField = typeof(UnknownSubstancePresenter).GetField("cavityRenderer", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
        var particlesField = typeof(UnknownSubstancePresenter).GetField("peelParticles", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);

        if (bismuthField != null) bismuthField.SetValue(presenter, bbRend);
        if (cavityField != null) cavityField.SetValue(presenter, cavRend);
        if (particlesField != null) particlesField.SetValue(presenter, ps);

        // Prefab の保存
        string prefabPath = "Assets/Prefabs/UnknownSubstanceAdopted.prefab";
        GameObject prefab = PrefabUtility.SaveAsPrefabAsset(root, prefabPath);
        Object.DestroyImmediate(root);

        Debug.Log($"[AdoptedPresentationSetup] Prefab successfully created at {prefabPath}");

        // 5. ARContentsManager への既定登録
        var guids = AssetDatabase.FindAssets("t:ARContentsManager");
        if (guids != null && guids.Length > 0)
        {
            string managerPath = AssetDatabase.GUIDToAssetPath(guids[0]);
            var contentsManager = AssetDatabase.LoadAssetAtPath<ARContentsManager>(managerPath);
            if (contentsManager != null)
            {
                var contentPrefabField = typeof(ARContentsManager).GetField("contentPrefab", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
                if (contentPrefabField != null)
                {
                    contentPrefabField.SetValue(contentsManager, prefab);
                    Debug.Log($"[AdoptedPresentationSetup] Assigned {prefab.name} to {managerPath}.contentPrefab");
                }

                // contentEntries の自動構成 (本番 "image" と 互換 "augmented-images-earth")
                var entriesField = typeof(ARContentsManager).GetField("contentEntries", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
                if (entriesField != null)
                {
                    var list = entriesField.GetValue(contentsManager) as System.Collections.Generic.List<ARContentsManager.ContentEntry>;
                    if (list == null)
                    {
                        list = new System.Collections.Generic.List<ARContentsManager.ContentEntry>();
                        entriesField.SetValue(contentsManager, list);
                    }

                    void EnsureEntry(string name)
                    {
                        var entry = list.Find(e => e.imageName == name);
                        if (entry == null)
                        {
                            entry = new ARContentsManager.ContentEntry { imageName = name };
                            list.Add(entry);
                        }
                        entry.defaultPrefab = prefab;
                        entry.visibilityPolicy = VisibilityPolicy.WhenAnchored;
                    }

                    EnsureEntry("image");
                    EnsureEntry("augmented-images-earth");
                    Debug.Log($"[AdoptedPresentationSetup] Configured contentEntries for 'image' and 'augmented-images-earth'");
                }

                EditorUtility.SetDirty(contentsManager);
            }
        }

        AssetDatabase.SaveAssets();
        AssetDatabase.Refresh();
    }
}
