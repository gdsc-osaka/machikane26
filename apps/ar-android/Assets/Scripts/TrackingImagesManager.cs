using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;
using TMPro;
using Tracking;

public class TrackingImagesManager : MonoBehaviour
{
    [Header("AR Foundation Managers")]
    [SerializeField]
    private ARTrackedImageManager trackedImageManager;

    [SerializeField]
    private ARPlaneManager planeManager;

    [SerializeField]
    private ARRaycastManager raycastManager;

    [SerializeField]
    private ARAnchorManager anchorManager;

    [SerializeField]
    private Camera arCamera;

    [Header("Tracking Parameters")]
    [SerializeField]
    private TrackingParameters parameters = new();

    [Header("Debug References (Preserved from Scene)")]
#pragma warning disable CS0414, CS0169
    [SerializeField]
    private GameObject prefab;
    [SerializeField]
    private TextMeshProUGUI text;
    [SerializeField]
    private Material normalMaterial;
    [SerializeField]
    private Material tilingMaterial;
#pragma warning restore CS0414, CS0169

    private ARContentsManager arContentsManager;
    private PlaneSnapper planeSnapper;
    private CameraMotionTracker cameraMotionTracker;

    // マーカーごとのトラッカー (画像名 -> MarkerTracker)
    private readonly Dictionary<string, MarkerTracker> trackers = new();

    // コンテンツ管理構造体
    private class ContentBinding
    {
        public GameObject Prefab;
        public GameObject Instance;
        public VisibilityPolicy Policy;
        public readonly List<Action<GameObject>> PendingActions = new();
    }

    private readonly Dictionary<string, ContentBinding> contentBindings = new();

    public TrackingParameters Parameters => parameters;
    public CameraMotionTracker CameraMotion => cameraMotionTracker;
    public IReadOnlyDictionary<string, MarkerTracker> AllTrackers => trackers;
    /// <summary>
    /// 本番観測孔マーカーの既定画像名 ("image")
    /// </summary>
    public const string PrimaryObservationHoleImageName = "image";

    /// <summary>
    /// 観測孔として認識するマーカー画像名の一覧（本番 "image", 互換 "augmented-images-earth"）
    /// </summary>
    public static readonly string[] ObservationHoleImageNames = new[] { PrimaryObservationHoleImageName, "augmented-images-earth" };

    /// <summary>
    /// 指定された画像名が観測孔マーカーであるかを判定
    /// </summary>
    public static bool IsObservationHole(string imageName)
    {
        if (string.IsNullOrEmpty(imageName)) return false;
        for (int i = 0; i < ObservationHoleImageNames.Length; i++)
        {
            if (string.Equals(ObservationHoleImageNames[i], imageName, StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
        }
        return false;
    }

    /// <summary>
    /// 現在トラッキング中（Visible または Holding）の観測孔マーカーが存在するか
    /// </summary>
    public bool IsObservationHoleTracked
    {
        get
        {
            for (int i = 0; i < ObservationHoleImageNames.Length; i++)
            {
                if (trackers.TryGetValue(ObservationHoleImageNames[i], out var t) &&
                    (t.Mode == MarkerMode.Visible || t.Mode == MarkerMode.Holding))
                {
                    return true;
                }
            }
            return false;
        }
    }

    /// <summary>
    /// 現在アクティブな観測孔のマーカールート Transform
    /// </summary>
    public Transform ObservationHoleTransform
    {
        get
        {
            // 1. Visible 状態の観測孔マーカーを最優先
            for (int i = 0; i < ObservationHoleImageNames.Length; i++)
            {
                if (trackers.TryGetValue(ObservationHoleImageNames[i], out var t) &&
                    t.Mode == MarkerMode.Visible && t.MarkerRoot != null)
                {
                    return t.MarkerRoot;
                }
            }
            // 2. Holding 状態の観測孔マーカー
            for (int i = 0; i < ObservationHoleImageNames.Length; i++)
            {
                if (trackers.TryGetValue(ObservationHoleImageNames[i], out var t) &&
                    t.Mode == MarkerMode.Holding && t.MarkerRoot != null)
                {
                    return t.MarkerRoot;
                }
            }
            // 3. ルートが生成済みの観測孔マーカー
            for (int i = 0; i < ObservationHoleImageNames.Length; i++)
            {
                if (trackers.TryGetValue(ObservationHoleImageNames[i], out var t) && t.MarkerRoot != null)
                {
                    return t.MarkerRoot;
                }
            }
            return null;
        }
    }

    public void Init(ARContentsManager arContentsManager)
    {
        this.arContentsManager = arContentsManager;

        // コンポーネントの自動補完
        if (trackedImageManager == null) trackedImageManager = FindAnyObjectByType<ARTrackedImageManager>();
        if (planeManager == null) planeManager = FindAnyObjectByType<ARPlaneManager>();
        if (raycastManager == null) raycastManager = FindAnyObjectByType<ARRaycastManager>();
        if (anchorManager == null) anchorManager = FindAnyObjectByType<ARAnchorManager>();
        if (arCamera == null) arCamera = Camera.main;

        // 平面検出モードを Horizontal のみに設定（設計書 §5.2）
        if (planeManager != null)
        {
            planeManager.requestedDetectionMode = PlaneDetectionMode.Horizontal;
        }

        planeSnapper = new PlaneSnapper(raycastManager, planeManager);
        cameraMotionTracker = new CameraMotionTracker();
    }

    private void Awake()
    {
        if (planeSnapper == null)
        {
            if (trackedImageManager == null) trackedImageManager = FindAnyObjectByType<ARTrackedImageManager>();
            if (planeManager == null) planeManager = FindAnyObjectByType<ARPlaneManager>();
            if (raycastManager == null) raycastManager = FindAnyObjectByType<ARRaycastManager>();
            if (anchorManager == null) anchorManager = FindAnyObjectByType<ARAnchorManager>();
            if (arCamera == null) arCamera = Camera.main;

            planeSnapper = new PlaneSnapper(raycastManager, planeManager);
            cameraMotionTracker = new CameraMotionTracker();
        }
    }

    private void OnEnable()
    {
        if (trackedImageManager != null)
        {
            trackedImageManager.trackablesChanged.AddListener(OnTrackablesChanged);
        }
    }

    private void OnDisable()
    {
        if (trackedImageManager != null)
        {
            trackedImageManager.trackablesChanged.RemoveListener(OnTrackablesChanged);
        }
    }

    private void LateUpdate()
    {
        float dt = Time.deltaTime;
        Transform camTrans = arCamera != null ? arCamera.transform : (Camera.main != null ? Camera.main.transform : null);

        if (camTrans != null && cameraMotionTracker != null)
        {
            cameraMotionTracker.Update(camTrans, dt, parameters);
        }

        foreach (var kvp in trackers)
        {
            string imageName = kvp.Key;
            MarkerTracker tracker = kvp.Value;

            tracker.Tick(dt, cameraMotionTracker, anchorManager, planeSnapper);

            // コンテンツの生成および表示ポリシーの適用
            UpdateContentForTracker(imageName, tracker);
        }
    }

    private void OnTrackablesChanged(ARTrackablesChangedEventArgs<ARTrackedImage> eventArgs)
    {
        foreach (var img in eventArgs.added)
        {
            var tracker = GetOrCreateTracker(img.referenceImage.name);
            tracker.OnImageUpdated(img, planeSnapper, arCamera);
        }

        foreach (var img in eventArgs.updated)
        {
            var tracker = GetOrCreateTracker(img.referenceImage.name);
            tracker.OnImageUpdated(img, planeSnapper, arCamera);
        }

        foreach (var kvp in eventArgs.removed)
        {
            // Removed
        }
    }

    private MarkerTracker GetOrCreateTracker(string imageName)
    {
        if (!trackers.TryGetValue(imageName, out var tracker))
        {
            tracker = new MarkerTracker(imageName, parameters, OnMarkerEventInternal);
            trackers[imageName] = tracker;
        }
        return tracker;
    }

    private void OnMarkerEventInternal(MarkerEvent markerEvent)
    {
        if (markerEvent.EventType == MarkerEventType.Anchored || markerEvent.EventType == MarkerEventType.Discovered)
        {
            if (trackers.TryGetValue(markerEvent.ImageName, out var tracker))
            {
                InstantiatePendingContent(markerEvent.ImageName, tracker);
            }
        }

        // ARContentsManager へ通知
        if (arContentsManager != null)
        {
            arContentsManager.OnMarkerEvent(markerEvent);
        }
    }

    #region Content Management API (docs/design/ar-content-management.md §2)

    /// <summary>
    /// 表示するコンテンツを指定する。マーカー未発見時でも保留され、発見・アンカー完了時に生成される。
    /// 同じ prefab がすでに出ていれば作り直さず、ポリシーのみ更新する。
    /// </summary>
    public GameObject SetContent(string imageName, GameObject contentPrefab, VisibilityPolicy policy = VisibilityPolicy.WhenAnchored)
    {
        if (string.IsNullOrEmpty(imageName)) return null;

        if (!contentBindings.TryGetValue(imageName, out var binding))
        {
            binding = new ContentBinding();
            contentBindings[imageName] = binding;
        }

        binding.Policy = policy;

        // Prefab が変更された場合
        if (binding.Prefab != contentPrefab)
        {
            if (binding.Instance != null)
            {
                Destroy(binding.Instance);
                binding.Instance = null;
            }

            binding.Prefab = contentPrefab;
            binding.PendingActions.Clear();
        }

        // すでにマーカールートが存在すれば直ちにインスタンス化
        if (trackers.TryGetValue(imageName, out var tracker) && tracker.MarkerRoot != null && tracker.Mode != MarkerMode.Searching)
        {
            InstantiatePendingContent(imageName, tracker);
        }

        return binding.Instance;
    }

    /// <summary>
    /// コンテンツを外す（マーカールートとアンカーは残す）
    /// </summary>
    public void ClearContent(string imageName)
    {
        if (contentBindings.TryGetValue(imageName, out var binding))
        {
            if (binding.Instance != null)
            {
                Destroy(binding.Instance);
                binding.Instance = null;
            }
            binding.Prefab = null;
            binding.PendingActions.Clear();
        }
    }

    /// <summary>
    /// 生成済みのインスタンスに対して操作する。未生成なら生成時に実行する。
    /// </summary>
    public void WithContent(string imageName, Action<GameObject> action)
    {
        if (action == null) return;

        if (contentBindings.TryGetValue(imageName, out var binding) && binding.Instance != null)
        {
            action.Invoke(binding.Instance);
        }
        else
        {
            if (!contentBindings.TryGetValue(imageName, out binding))
            {
                binding = new ContentBinding();
                contentBindings[imageName] = binding;
            }
            binding.PendingActions.Add(action);
        }
    }

    public Transform GetMarkerRoot(string imageName)
    {
        if (trackers.TryGetValue(imageName, out var tracker))
        {
            return tracker.MarkerRoot;
        }
        return null;
    }

    public MarkerMode GetMarkerMode(string imageName)
    {
        if (trackers.TryGetValue(imageName, out var tracker))
        {
            return tracker.Mode;
        }
        return MarkerMode.Searching;
    }

    public MarkerTracker GetTracker(string imageName)
    {
        trackers.TryGetValue(imageName, out var tracker);
        return tracker;
    }

    /// <summary>
    /// session 切り替え時等、アンカー・インスタンスをすべて破棄して初期化
    /// </summary>
    public void ResetAll()
    {
        foreach (var kvp in contentBindings)
        {
            if (kvp.Value.Instance != null)
            {
                Destroy(kvp.Value.Instance);
            }
        }
        contentBindings.Clear();

        foreach (var kvp in trackers)
        {
            kvp.Value.Destroy();
        }
        trackers.Clear();

        if (cameraMotionTracker != null)
        {
            cameraMotionTracker.Reset();
        }
    }

    #endregion

    private void InstantiatePendingContent(string imageName, MarkerTracker tracker)
    {
        if (!contentBindings.TryGetValue(imageName, out var binding)) return;
        if (binding.Prefab == null) return;
        if (tracker.MarkerRoot == null) return;

        if (binding.Instance == null)
        {
            binding.Instance = Instantiate(binding.Prefab, tracker.MarkerRoot);
            binding.Instance.transform.localPosition = binding.Prefab.transform.localPosition;
            binding.Instance.transform.localRotation = binding.Prefab.transform.localRotation;
            binding.Instance.transform.localScale = binding.Prefab.transform.localScale;

            // 保留されていたアクションを実行
            for (int i = 0; i < binding.PendingActions.Count; i++)
            {
                binding.PendingActions[i]?.Invoke(binding.Instance);
            }
            binding.PendingActions.Clear();
        }
    }

    private void UpdateContentForTracker(string imageName, MarkerTracker tracker)
    {
        if (!contentBindings.TryGetValue(imageName, out var binding) || binding.Instance == null)
        {
            return;
        }

        bool shouldBeVisible = false;

        switch (binding.Policy)
        {
            case VisibilityPolicy.WhenAnchored:
            case VisibilityPolicy.WhileImageTracked:
            case VisibilityPolicy.AnchoredExceptLost:
                // 当初の実装方針: AR Foundation が生成する ARTrackedImage の子要素として、画像認識中 (Visible) のみマーカー上に表示
                shouldBeVisible = tracker.Mode == MarkerMode.Visible;
                break;

            case VisibilityPolicy.Hidden:
                shouldBeVisible = false;
                break;
        }

        if (binding.Instance.activeSelf != shouldBeVisible)
        {
            binding.Instance.SetActive(shouldBeVisible);
        }
    }
}
