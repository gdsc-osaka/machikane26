using System;
using System.IO;
using System.Collections.Generic;
using UnityEngine;
using UnityEditor;

public static class MeshJsonImporter
{
    [Serializable]
    private class BlackBismuthJson
    {
        public string version;
        public List<float> positions;
        public List<float> normals;
        public List<float> uvs;
        public List<float> barycentric;
        public List<float> edgeMasks;
        public List<float> edgeAltitudes;
    }

    [Serializable]
    private class CavityJson
    {
        public List<float> positions;
        public List<float> normals;
        public List<float> uvs;
    }

    [MenuItem("Assets/MachikaneAR/Generate Meshes from JSON")]
    public static void GenerateMeshes()
    {
        string bbJsonPath = Path.Combine(Application.dataPath, "UnknownSubstance/mesh.json");
        string cavJsonPath = Path.Combine(Application.dataPath, "Cavity/cavity-mesh.json");

        if (File.Exists(bbJsonPath))
        {
            GenerateBlackBismuthMesh(bbJsonPath);
        }
        else
        {
            Debug.LogError($"[MeshJsonImporter] File not found: {bbJsonPath}");
        }

        if (File.Exists(cavJsonPath))
        {
            GenerateCavityMesh(cavJsonPath);
        }
        else
        {
            Debug.LogError($"[MeshJsonImporter] File not found: {cavJsonPath}");
        }

        AssetDatabase.SaveAssets();
        AssetDatabase.Refresh();
        Debug.Log("[MeshJsonImporter] All meshes successfully generated and saved!");
    }

    private static void GenerateBlackBismuthMesh(string jsonPath)
    {
        string json = File.ReadAllText(jsonPath);
        var data = JsonUtility.FromJson<BlackBismuthJson>(json);

        int vertexCount = data.positions.Count / 3;
        var vertices = new Vector3[vertexCount];
        var normals = new Vector3[vertexCount];
        var uvs = new Vector2[vertexCount];
        var colors = new Color[vertexCount];
        var uv2List = new List<Vector4>(vertexCount);
        var uv3List = new List<Vector4>(vertexCount);
        var triangles = new int[vertexCount];

        for (int i = 0; i < vertexCount; i++)
        {
            // Three.js (Z-up) -> Unity (Y-up):
            // marker.x = renderer.x
            // marker.y = renderer.z
            // marker.z = -renderer.y
            float rx = data.positions[i * 3];
            float ry = data.positions[i * 3 + 1];
            float rz = data.positions[i * 3 + 2];
            vertices[i] = new Vector3(rx, rz, -ry);

            float nx = data.normals[i * 3];
            float ny = data.normals[i * 3 + 1];
            float nz = data.normals[i * 3 + 2];
            normals[i] = new Vector3(nx, nz, -ny);

            float u = data.uvs[i * 2];
            float v = data.uvs[i * 2 + 1];
            uvs[i] = new Vector2(u, v);

            float bx = data.barycentric[i * 3];
            float by = data.barycentric[i * 3 + 1];
            float bz = data.barycentric[i * 3 + 2];
            colors[i] = new Color(bx, by, bz, 1.0f);

            float altX = data.edgeAltitudes[i * 3];
            float altY = data.edgeAltitudes[i * 3 + 1];
            float altZ = data.edgeAltitudes[i * 3 + 2];
            uv2List.Add(new Vector4(altX, altY, altZ, 0f));

            float mX = data.edgeMasks[i * 3];
            float mY = data.edgeMasks[i * 3 + 1];
            float mZ = data.edgeMasks[i * 3 + 2];
            uv3List.Add(new Vector4(mX, mY, mZ, 0f));
        }

        // 三角形インデックス（右手系から左手系への変換に伴い、裏返りを防ぐため 1 と 2 をスワップ）
        for (int i = 0; i < vertexCount; i += 3)
        {
            triangles[i] = i;
            triangles[i + 1] = i + 2;
            triangles[i + 2] = i + 1;
        }

        var mesh = new Mesh
        {
            name = "BlackBismuthMesh",
            vertices = vertices,
            normals = normals,
            uv = uvs,
            colors = colors,
            triangles = triangles
        };
        mesh.SetUVs(1, uv2List);
        mesh.SetUVs(2, uv3List);
        mesh.RecalculateBounds();

        string assetPath = "Assets/UnknownSubstance/BlackBismuthMesh.asset";
        AssetDatabase.CreateAsset(mesh, assetPath);
        Debug.Log($"[MeshJsonImporter] Generated BlackBismuthMesh with {vertexCount} vertices, {vertexCount / 3} triangles at {assetPath}");
    }

    private static void GenerateCavityMesh(string jsonPath)
    {
        string json = File.ReadAllText(jsonPath);
        var data = JsonUtility.FromJson<CavityJson>(json);

        int vertexCount = data.positions.Count / 3;
        var vertices = new Vector3[vertexCount];
        var normals = new Vector3[vertexCount];
        var uvs = new Vector2[vertexCount];
        var triangles = new int[vertexCount];

        for (int i = 0; i < vertexCount; i++)
        {
            float rx = data.positions[i * 3];
            float ry = data.positions[i * 3 + 1];
            float rz = data.positions[i * 3 + 2];
            vertices[i] = new Vector3(rx, rz, -ry);

            float nx = data.normals[i * 3];
            float ny = data.normals[i * 3 + 1];
            float nz = data.normals[i * 3 + 2];
            normals[i] = new Vector3(nx, nz, -ny);

            float u = data.uvs[i * 2];
            float v = data.uvs[i * 2 + 1];
            uvs[i] = new Vector2(u, v);
        }

        for (int i = 0; i < vertexCount; i += 3)
        {
            triangles[i] = i;
            triangles[i + 1] = i + 2;
            triangles[i + 2] = i + 1;
        }

        var mesh = new Mesh
        {
            name = "CavityMesh",
            vertices = vertices,
            normals = normals,
            uv = uvs,
            triangles = triangles
        };
        mesh.RecalculateBounds();

        string assetPath = "Assets/Cavity/CavityMesh.asset";
        AssetDatabase.CreateAsset(mesh, assetPath);
        Debug.Log($"[MeshJsonImporter] Generated CavityMesh with {vertexCount} vertices, {vertexCount / 3} triangles at {assetPath}");
    }
}
