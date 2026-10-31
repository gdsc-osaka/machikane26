using System.IO;
using UnityEngine;
using UnityEditor;
using Tracking;

public static class AdoptedPresentationSetup
{
    private static void AddAperture(GameObject root)
    {
        const string meshPath = "Assets/Cavity/ScanBoundaryMesh.asset";
        const string materialPath = "Assets/Cavity/ScanBoundary.mat";
        var maskMesh = AssetDatabase.LoadAssetAtPath<UnityEngine.Mesh>("Assets/Resources/DepthMask_Annulus.asset");
        var maskMaterial = AssetDatabase.LoadAssetAtPath<Material>("Assets/Materials/DepthMask.mat");
        var boundaryShader = Shader.Find("Machikane/PortalBoundary");
        if (maskMesh == null || maskMaterial == null || boundaryShader == null)
            throw new System.InvalidOperationException("観測孔の遮蔽メッシュ・マテリアルまたは境界シェーダーがありません。");

        var boundaryMesh = AssetDatabase.LoadAssetAtPath<UnityEngine.Mesh>(meshPath);
        if (boundaryMesh == null)
        {
            const int segments = 96;
            var vertices = new Vector3[(segments + 1) * 2];
            var triangles = new int[segments * 6];
            for (int i = 0; i <= segments; i++)
            {
                float angle = i * Mathf.PI * 2f / segments;
                var direction = new Vector3(Mathf.Sin(angle), 0f, Mathf.Cos(angle));
                vertices[i * 2] = direction * 0.40f;
                vertices[i * 2 + 1] = direction * 0.415f;
                if (i == segments) continue;
                int v = i * 2, t = i * 6;
                triangles[t] = v; triangles[t + 1] = v + 1; triangles[t + 2] = v + 2;
                triangles[t + 3] = v + 1; triangles[t + 4] = v + 3; triangles[t + 5] = v + 2;
            }
            boundaryMesh = new UnityEngine.Mesh { name = "ScanBoundaryMesh", vertices = vertices, triangles = triangles };
            boundaryMesh.RecalculateBounds();
            AssetDatabase.CreateAsset(boundaryMesh, meshPath);
        }

        var boundaryMaterial = AssetDatabase.LoadAssetAtPath<Material>(materialPath);
        if (boundaryMaterial == null)
        {
            boundaryMaterial = new Material(boundaryShader) { name = "ScanBoundary" };
            boundaryMaterial.SetColor("_Color", new Color(0f, 1f, 1f, 0.4f));
            AssetDatabase.CreateAsset(boundaryMaterial, materialPath);
        }

        void AddChild(string name, UnityEngine.Mesh mesh, Material material, float height)
        {
            if (root.transform.Find(name) != null) return;
            var child = new GameObject(name);
            child.transform.SetParent(root.transform, false);
            child.transform.localPosition = new Vector3(0f, height, 0f);
            child.AddComponent<MeshFilter>().sharedMesh = mesh;
            child.AddComponent<MeshRenderer>().sharedMaterial = material;
        }
        AddChild("FloorOcclusion", maskMesh, maskMaterial, 0.001f);
        AddChild("ScanBoundary", boundaryMesh, boundaryMaterial, 0.002f);
    }

    [MenuItem("Assets/MachikaneAR/Repair Adopted Aperture")]
    public static void RepairAdoptedAperture()
    {
        const string prefabPath = "Assets/Prefabs/UnknownSubstanceAdopted.prefab";
        var root = PrefabUtility.LoadPrefabContents(prefabPath);
        try
        {
            AddAperture(root);
            PrefabUtility.SaveAsPrefabAsset(root, prefabPath);
            AssetDatabase.SaveAssets();
        }
        finally { PrefabUtility.UnloadPrefabContents(root); }
    }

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
        Shader cavityShader = Shader.Find("Machikane/AdoptedCavity");
        if (cavityShader == null)
        {
            Debug.LogError("[AdoptedPresentationSetup] Adopted cavity shader not found!");
            return;
        }

        if (cavMat == null)
        {
            cavMat = new Material(cavityShader);
            AssetDatabase.CreateAsset(cavMat, cavMatPath);
        }
        else
        {
            cavMat.shader = cavityShader;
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
        AddAperture(root);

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
