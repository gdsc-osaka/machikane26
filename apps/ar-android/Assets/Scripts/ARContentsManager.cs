using System.Collections.Generic;
using UnityEngine;

[CreateAssetMenu(fileName = "ARContentsManager", menuName = "Scriptable Objects/ARContentsManager")]
public class ARContentsManager : ScriptableObject
{
    GameManagerScript gameManager;
    TrackingImagesManager trackingImagesManager;

    [SerializeField]
    private GameObject contentPrefab;

    // 画像名 (ARTrackedImage.referenceImage.name) と Transform の紐付け
    private readonly Dictionary<string, Transform> imageTransforms = new();

    // 画像名と生成されたコンテンツ GameObject の紐付け
    private readonly Dictionary<string, GameObject> spawnedContents = new();

    /// <summary>
    /// マーカーとの角度情報更新イベント
    /// </summary>
    public event System.Action<MarkerAngleData> OnMarkerAngleUpdated;

    public void Init(GameManagerScript gameManagerScript, TrackingImagesManager trackingImagesManager)
    {
        gameManager = gameManagerScript;

        if (this.trackingImagesManager != null)
        {
            this.trackingImagesManager.OnMarkerAngleUpdated -= HandleMarkerAngleUpdated;
        }

        this.trackingImagesManager = trackingImagesManager;
        trackingImagesManager.Init(this);
        this.trackingImagesManager.OnMarkerAngleUpdated += HandleMarkerAngleUpdated;

        // ScriptableObject の再利用に備えて辞書をクリア
        imageTransforms.Clear();
        spawnedContents.Clear();
    }

    private void HandleMarkerAngleUpdated(MarkerAngleData data)
    {
        OnMarkerAngleUpdated?.Invoke(data);
    }

    /// <summary>
    /// 渡されたTransformの子オブジェクトとしてARコンテンツを追加し、画像名と紐づけて管理する
    /// </summary>
    /// <param name="targetTransform">オブジェクトを追加する親Transform</param>
    /// <param name="imageName">認識された画像の参照名 (ARTrackedImage.referenceImage.name)</param>
    /// <returns>生成されたGameObject</returns>
    public GameObject AddContent(Transform targetTransform, string imageName)
    {
        if (targetTransform == null)
        {
            Debug.LogWarning("[ARContentsManager] targetTransform is null.");
            return null;
        }

        // 画像名とTransformの紐付け
        imageTransforms[imageName] = targetTransform;

        // 既存のコンテンツがあれば破棄
        if (spawnedContents.TryGetValue(imageName, out GameObject existing) && existing != null)
        {
            Destroy(existing);
            spawnedContents.Remove(imageName);
        }

        // 現在の実装: 全ての画像に対してcontentPrefabをインスタンス化
        if (contentPrefab != null)
        {
            GameObject spawned = Instantiate(contentPrefab, targetTransform);
            spawned.SetActive(true);
            spawnedContents[imageName] = spawned;
            return spawned;
        }

        Debug.LogWarning("[ARContentsManager] contentPrefab is not assigned.");
        return null;
    }

    /// <summary>
    /// 指定した画像名に紐づくコンテンツを削除する
    /// </summary>
    public void RemoveContent(string imageName)
    {
        if (string.IsNullOrEmpty(imageName)) return;

        if (spawnedContents.TryGetValue(imageName, out GameObject content))
        {
            if (content != null)
            {
                Destroy(content);
            }
            spawnedContents.Remove(imageName);
        }

        imageTransforms.Remove(imageName);
    }

    /// <summary>
    /// 画像名から紐づくTransformを取得する
    /// </summary>
    public Transform GetTransform(string imageName)
    {
        if (imageTransforms.TryGetValue(imageName, out Transform t))
        {
            return t;
        }
        return null;
    }

    /// <summary>
    /// 画像名から生成されたGameObjectを取得する
    /// </summary>
    public GameObject GetContent(string imageName)
    {
        if (spawnedContents.TryGetValue(imageName, out GameObject obj))
        {
            return obj;
        }
        return null;
    }
}
