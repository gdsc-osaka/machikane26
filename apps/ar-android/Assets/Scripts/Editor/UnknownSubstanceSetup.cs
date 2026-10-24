using System.IO;
using UnityEditor;
using UnityEngine;

namespace MachikaneAR.Editor
{
    public static class UnknownSubstanceSetup
    {
        private const string ResourcesPath = "Assets/Resources";

        [MenuItem("Assets/Unknown Substance/Setup Materials and Prefab")]
        public static void Setup()
        {
            Debug.Log("[UnknownSubstanceSetup] Starting setup...");

            ConfigureTextures();
            GeneratePackedMetallicSmoothness();
            SetupMaterials();
            FixDepthMaskShader();
            SetupPrefabs();

            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();

            Debug.Log("[UnknownSubstanceSetup] Setup completed successfully!");
        }

        private static void ConfigureTextures()
        {
            SetTextureSettings($"{ResourcesPath}/UnknownSubstance_Normal.png", isNormal: true);
            SetTextureSettings($"{ResourcesPath}/SubsurfaceCavity_Normal.png", isNormal: true);

            SetTextureSettings($"{ResourcesPath}/UnknownSubstance_Metallic.png", isNormal: false, sRGB: false, readable: true);
            SetTextureSettings($"{ResourcesPath}/UnknownSubstance_Roughness.png", isNormal: false, sRGB: false, readable: true);
            SetTextureSettings($"{ResourcesPath}/SubsurfaceCavity_Metallic.png", isNormal: false, sRGB: false, readable: true);
            SetTextureSettings($"{ResourcesPath}/SubsurfaceCavity_Roughness.png", isNormal: false, sRGB: false, readable: true);

            string emissiveMaskPath = $"{ResourcesPath}/Centaurus_Perspective_Emissive_Mask.png";
            if (File.Exists(emissiveMaskPath))
            {
                SetTextureSettings(emissiveMaskPath, isNormal: false, sRGB: false, readable: true);
            }

            SetTextureSettings($"{ResourcesPath}/UnknownSubstance_BaseColor.png", isNormal: false, sRGB: true);
            SetTextureSettings($"{ResourcesPath}/SubsurfaceCavity_BaseColor.png", isNormal: false, sRGB: true);
        }

        private static void SetTextureSettings(string path, bool isNormal, bool sRGB = true, bool readable = false)
        {
            var importer = AssetImporter.GetAtPath(path) as TextureImporter;
            if (importer == null) return;

            bool modified = false;
            if (isNormal)
            {
                if (importer.textureType != TextureImporterType.NormalMap)
                {
                    importer.textureType = TextureImporterType.NormalMap;
                    modified = true;
                }
            }
            else
            {
                if (importer.textureType != TextureImporterType.Default)
                {
                    importer.textureType = TextureImporterType.Default;
                    modified = true;
                }
                if (importer.sRGBTexture != sRGB)
                {
                    importer.sRGBTexture = sRGB;
                    modified = true;
                }
            }

            if (importer.isReadable != readable)
            {
                importer.isReadable = readable;
                modified = true;
            }

            if (modified)
            {
                importer.SaveAndReimport();
            }
        }

        private static void GeneratePackedMetallicSmoothness()
        {
            PackTexture($"{ResourcesPath}/UnknownSubstance_Metallic.png",
                $"{ResourcesPath}/UnknownSubstance_Roughness.png",
                $"{ResourcesPath}/UnknownSubstance_MetallicSmoothness.png");

            PackTexture($"{ResourcesPath}/SubsurfaceCavity_Metallic.png",
                $"{ResourcesPath}/SubsurfaceCavity_Roughness.png",
                $"{ResourcesPath}/SubsurfaceCavity_MetallicSmoothness.png");
        }

        private static void PackTexture(string metPath, string roughPath, string outPath)
        {
            var metTex = AssetDatabase.LoadAssetAtPath<Texture2D>(metPath);
            var roughTex = AssetDatabase.LoadAssetAtPath<Texture2D>(roughPath);
            if (metTex == null || roughTex == null) return;

            int width = metTex.width;
            int height = metTex.height;
            var packed = new Texture2D(width, height, TextureFormat.RGBA32, true, true);

            Color[] metPixels = metTex.GetPixels();
            Color[] roughPixels = roughTex.GetPixels();
            Color[] outPixels = new Color[metPixels.Length];

            for (int i = 0; i < metPixels.Length; i++)
            {
                float metallic = metPixels[i].r;
                float roughness = roughPixels[i].r;
                float smoothness = Mathf.Clamp01(1.0f - roughness);
                outPixels[i] = new Color(metallic, 1.0f, 0.0f, smoothness);
            }

            packed.SetPixels(outPixels);
            packed.Apply();

            File.WriteAllBytes(outPath, packed.EncodeToPNG());
            Object.DestroyImmediate(packed);

            AssetDatabase.ImportAsset(outPath, ImportAssetOptions.ForceUpdate);
            var importer = AssetImporter.GetAtPath(outPath) as TextureImporter;
            if (importer != null)
            {
                importer.sRGBTexture = false;
                importer.SaveAndReimport();
            }
        }

        private static void SetupMaterials()
        {
            var urpShader = Shader.Find("Universal Render Pipeline/Lit");
            if (urpShader == null) return;

            // M_UnknownSubstance
            string subMatPath = $"{ResourcesPath}/M_UnknownSubstance.mat";
            Material subMat = AssetDatabase.LoadAssetAtPath<Material>(subMatPath) ?? new Material(urpShader);
            if (AssetDatabase.GetAssetPath(subMat) == "") AssetDatabase.CreateAsset(subMat, subMatPath);

            var baseTex = AssetDatabase.LoadAssetAtPath<Texture2D>($"{ResourcesPath}/UnknownSubstance_BaseColor.png");
            var normTex = AssetDatabase.LoadAssetAtPath<Texture2D>($"{ResourcesPath}/UnknownSubstance_Normal.png");
            var metSmoothTex = AssetDatabase.LoadAssetAtPath<Texture2D>($"{ResourcesPath}/UnknownSubstance_MetallicSmoothness.png");
            var emissiveTex = AssetDatabase.LoadAssetAtPath<Texture2D>($"{ResourcesPath}/Centaurus_Perspective_Emissive_Mask.png");

            subMat.SetTexture("_BaseMap", baseTex);
            subMat.SetColor("_BaseColor", Color.white);
            if (normTex != null)
            {
                subMat.SetTexture("_BumpMap", normTex);
                subMat.EnableKeyword("_NORMALMAP");
            }
            if (metSmoothTex != null)
            {
                subMat.SetTexture("_MetallicGlossMap", metSmoothTex);
                subMat.EnableKeyword("_METALLICSPECGLOSSMAP");
            }
            subMat.SetFloat("_Metallic", 1.0f);
            subMat.SetFloat("_Smoothness", 1.0f);

            if (emissiveTex != null)
            {
                subMat.SetTexture("_EmissionMap", emissiveTex);
                subMat.SetColor("_EmissionColor", new Color(0.2f, 0.75f, 1.0f) * 2.5f);
                subMat.EnableKeyword("_EMISSION");
                subMat.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeEmissive;
            }
            EditorUtility.SetDirty(subMat);

            // M_SubsurfaceCavity
            string cavMatPath = $"{ResourcesPath}/M_SubsurfaceCavity.mat";
            Material cavMat = AssetDatabase.LoadAssetAtPath<Material>(cavMatPath) ?? new Material(urpShader);
            if (AssetDatabase.GetAssetPath(cavMat) == "") AssetDatabase.CreateAsset(cavMat, cavMatPath);

            var cavBaseTex = AssetDatabase.LoadAssetAtPath<Texture2D>($"{ResourcesPath}/SubsurfaceCavity_BaseColor.png");
            var cavNormTex = AssetDatabase.LoadAssetAtPath<Texture2D>($"{ResourcesPath}/SubsurfaceCavity_Normal.png");
            var cavMetSmoothTex = AssetDatabase.LoadAssetAtPath<Texture2D>($"{ResourcesPath}/SubsurfaceCavity_MetallicSmoothness.png");

            cavMat.SetTexture("_BaseMap", cavBaseTex);
            cavMat.SetColor("_BaseColor", Color.white);
            if (cavNormTex != null)
            {
                cavMat.SetTexture("_BumpMap", cavNormTex);
                cavMat.EnableKeyword("_NORMALMAP");
            }
            if (cavMetSmoothTex != null)
            {
                cavMat.SetTexture("_MetallicGlossMap", cavMetSmoothTex);
                cavMat.EnableKeyword("_METALLICSPECGLOSSMAP");
            }
            cavMat.SetFloat("_Metallic", 1.0f);
            cavMat.SetFloat("_Smoothness", 1.0f);
            EditorUtility.SetDirty(cavMat);
        }

        private static void FixDepthMaskShader()
        {
            var depthShader = Shader.Find("Custom/DepthMask");
            if (depthShader == null) return;

            Material depthMat = AssetDatabase.LoadAssetAtPath<Material>("Assets/Materials/DepthMask.mat");
            if (depthMat != null)
            {
                depthMat.shader = depthShader;
                depthMat.renderQueue = 1999;
                EditorUtility.SetDirty(depthMat);
            }
        }

        private static void SetupPrefabs()
        {
            string fbxPath = $"{ResourcesPath}/Centaurus_Comparison_Draft07.fbx";
            var fbxObj = AssetDatabase.LoadAssetAtPath<GameObject>(fbxPath);
            if (fbxObj == null) return;

            var substanceMat = AssetDatabase.LoadAssetAtPath<Material>($"{ResourcesPath}/M_UnknownSubstance.mat");
            var cavityMat = AssetDatabase.LoadAssetAtPath<Material>($"{ResourcesPath}/M_SubsurfaceCavity.mat");
            var depthMat = AssetDatabase.LoadAssetAtPath<Material>("Assets/Materials/DepthMask.mat");
            var annulusMesh = AssetDatabase.LoadAssetAtPath<UnityEngine.Mesh>($"{ResourcesPath}/DepthMask_Annulus.asset");

            // 1. Full AR Prefab with DepthMask
            string fullPrefabPath = $"{ResourcesPath}/Centaurus_Comparison_Draft07.prefab";
            GameObject root = new GameObject("UnknownSubstance_Container");
            root.transform.position = Vector3.zero;

            if (depthMat != null && annulusMesh != null)
            {
                GameObject maskObj = new GameObject("DepthMask");
                maskObj.transform.SetParent(root.transform, false);
                maskObj.transform.localPosition = new Vector3(0, 0.001f, 0);
                var mf = maskObj.AddComponent<MeshFilter>();
                mf.sharedMesh = annulusMesh;
                var mr = maskObj.AddComponent<MeshRenderer>();
                mr.sharedMaterial = depthMat;
            }

            GameObject fbxInstance = (GameObject)PrefabUtility.InstantiatePrefab(fbxObj);
            fbxInstance.name = "Model";
            fbxInstance.transform.SetParent(root.transform, false);
            fbxInstance.transform.localPosition = Vector3.zero;

            foreach (var r in fbxInstance.GetComponentsInChildren<MeshRenderer>(true))
            {
                string name = r.gameObject.name;
                if (name.Contains("SubsurfaceCavity"))
                {
                    r.sharedMaterial = cavityMat;
                    r.gameObject.SetActive(true);
                }
                else if (name.Contains("UnknownSubstance"))
                {
                    r.sharedMaterial = substanceMat;
                    r.gameObject.SetActive(true);
                }
                else if (name.Contains("Reference") || name.Contains("Scan") || name.Contains("watermark"))
                {
                    r.gameObject.SetActive(false);
                }
            }

            PrefabUtility.SaveAsPrefabAsset(root, fullPrefabPath);
            Object.DestroyImmediate(root);

            // 2. Standalone Prefab (Single object for pure preview)
            UnityEngine.Mesh substanceMesh = null;
            foreach (var sub in AssetDatabase.LoadAllAssetsAtPath(fbxPath))
            {
                if (sub is UnityEngine.Mesh m && m.name.Contains("UnknownSubstance"))
                {
                    substanceMesh = m;
                    break;
                }
            }

            if (substanceMesh != null)
            {
                string singlePrefabPath = $"{ResourcesPath}/UnknownSubstance_Only.prefab";
                GameObject singleObj = new GameObject("UnknownSubstance_Only");
                singleObj.transform.position = Vector3.zero;
                var mf = singleObj.AddComponent<MeshFilter>();
                mf.sharedMesh = substanceMesh;
                var mr = singleObj.AddComponent<MeshRenderer>();
                mr.sharedMaterial = substanceMat;

                PrefabUtility.SaveAsPrefabAsset(singleObj, singlePrefabPath);
                Object.DestroyImmediate(singleObj);
            }
        }
    }
}
