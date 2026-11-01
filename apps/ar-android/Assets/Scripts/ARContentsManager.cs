using System;
using System.Collections.Generic;
using UnityEngine;
using GameState;
using Tracking;

[CreateAssetMenu(fileName = "ARContentsManager", menuName = "Scriptable Objects/ARContentsManager")]
public class ARContentsManager : ScriptableObject
{
    [Serializable]
    public class ContentEntry
    {
        [Tooltip("認識対象の画像名 (ReferenceImage name)")]
        public string imageName;

        [Tooltip("通常時・デフォルトの Prefab")]
        public GameObject defaultPrefab;

        [Tooltip("ノイズ妨害中の Prefab")]
        public GameObject noisePrefab;

        [Tooltip("大謎 Step 1 の Prefab")]
        public GameObject step1Prefab;

        [Tooltip("大謎 Step 2 の Prefab")]
        public GameObject step2Prefab;

        [Tooltip("大謎完了・星座演出の Prefab")]
        public GameObject clearedPrefab;

        [Tooltip("表示ポリシー")]
        public VisibilityPolicy visibilityPolicy = VisibilityPolicy.WhenAnchored;
    }

    [Header("Default Fallback (Compatibility)")]
    [SerializeField]
    private GameObject contentPrefab;

    [Header("Marker Content Mappings (Per Team)")]
    [Tooltip("画像名ごとのコンテンツ設定リスト（チーム別アセットで差し替え可能）")]
    [SerializeField]
    private List<ContentEntry> contentEntries = new();

    private GameManagerScript gameManager;
    private TrackingImagesManager trackingImagesManager;

    // 実行時キャッシュ
    private readonly Dictionary<string, ContentEntry> entryMap = new();

    public void Init(GameManagerScript gameManagerScript, TrackingImagesManager trackingImagesManager)
    {
        gameManager = gameManagerScript;
        this.trackingImagesManager = trackingImagesManager;

        // ScriptableObject はエディタで前回の実行時メモリが残る場合があるため必ずクリア
        entryMap.Clear();
        for (int i = 0; i < contentEntries.Count; i++)
        {
            var entry = contentEntries[i];
            if (!string.IsNullOrEmpty(entry.imageName))
            {
                entryMap[entry.imageName] = entry;
            }
        }

        if (trackingImagesManager != null)
        {
            trackingImagesManager.Init(this);

            // デフォルトコンテンツの初期登録
            RegisterDefaultContents();
        }
    }

    private void RegisterDefaultContents()
    {
        if (trackingImagesManager == null) return;

        // エントリ一覧に登録されている画像について初期コンテンツを割り当て
        foreach (var kvp in entryMap)
        {
            GameObject targetPrefab = kvp.Value.defaultPrefab != null ? kvp.Value.defaultPrefab : contentPrefab;
            if (targetPrefab != null)
            {
                trackingImagesManager.SetContent(kvp.Key, targetPrefab, kvp.Value.visibilityPolicy);
            }
        }

        // 観測孔マーカー（本番 "image", 互換 "augmented-images-earth"）へのフォールバック割り当て
        if (contentPrefab != null)
        {
            foreach (var markerName in TrackingImagesManager.ObservationHoleImageNames)
            {
                if (!entryMap.ContainsKey(markerName))
                {
                    trackingImagesManager.SetContent(markerName, contentPrefab, VisibilityPolicy.WhenAnchored);
                }
            }
        }
    }

    /// <summary>
    /// ゲーム状態 (ArGameState) に応じて表示コンテンツを切り替える
    /// </summary>
    public void ApplyPresentation(ArGameState state)
    {
        if (trackingImagesManager == null || state == null) return;

        // 採用演出: 観測孔マーカー上の未知物質 Presenter への状態同期
        foreach (var markerName in TrackingImagesManager.ObservationHoleImageNames)
        {
            trackingImagesManager.WithContent(markerName, contentObj =>
            {
                if (contentObj != null)
                {
                    var presenter = contentObj.GetComponentInChildren<UnknownSubstancePresenter>();
                    if (presenter != null)
                    {
                        presenter.ApplyState(state);
                    }
                }
            });
        }

        foreach (var kvp in entryMap)
        {
            string imageName = kvp.Key;
            ContentEntry entry = kvp.Value;

            GameObject selectedPrefab = entry.defaultPrefab != null ? entry.defaultPrefab : contentPrefab;

            if (state.Phase == GamePhase.Interference && !state.InterferenceCleared)
            {
                if (entry.noisePrefab != null) selectedPrefab = entry.noisePrefab;
            }
            else if (state.CoordinatesRevealed)
            {
                if (entry.clearedPrefab != null) selectedPrefab = entry.clearedPrefab;
            }
            else if (state.FinalPuzzleUnlocked)
            {
                if (state.FinalPuzzleStep == 1 && entry.step1Prefab != null) selectedPrefab = entry.step1Prefab;
                else if (state.FinalPuzzleStep == 2 && entry.step2Prefab != null) selectedPrefab = entry.step2Prefab;
                else if (state.FinalPuzzleStep >= 3 && entry.clearedPrefab != null) selectedPrefab = entry.clearedPrefab;
            }

            if (selectedPrefab != null)
            {
                trackingImagesManager.SetContent(imageName, selectedPrefab, entry.visibilityPolicy);
            }

            // エントリ内のコンテンツに対しても Presenter があれば同期
            trackingImagesManager.WithContent(imageName, contentObj =>
            {
                if (contentObj != null)
                {
                    var presenter = contentObj.GetComponentInChildren<UnknownSubstancePresenter>();
                    if (presenter != null)
                    {
                        presenter.ApplyState(state);
                    }
                }
            });
        }
    }

    /// <summary>
    /// TrackingImagesManager からのトラッキングイベントを受信
    /// </summary>
    public void OnMarkerEvent(MarkerEvent e)
    {
        if (gameManager != null)
        {
            gameManager.OnMarkerStateChanged(e.ImageName, e.Mode, e.EventType);
        }
    }

    #region Backward Compatibility Methods

    public GameObject AddContent(Transform targetTransform, string imageName)
    {
        if (trackingImagesManager == null) return null;
        GameObject targetPrefab = contentPrefab;
        if (entryMap.TryGetValue(imageName, out var entry) && entry.defaultPrefab != null)
        {
            targetPrefab = entry.defaultPrefab;
        }
        return trackingImagesManager.SetContent(imageName, targetPrefab);
    }

    public void RemoveContent(string imageName)
    {
        trackingImagesManager?.ClearContent(imageName);
    }

    public Transform GetTransform(string imageName)
    {
        return trackingImagesManager?.GetMarkerRoot(imageName);
    }

    public GameObject GetContent(string imageName)
    {
        return null;
    }

    #endregion
}
