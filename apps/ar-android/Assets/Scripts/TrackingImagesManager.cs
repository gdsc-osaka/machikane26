using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;

public class TrackingImagesManager : MonoBehaviour
{
    [SerializeField]
    ARTrackedImageManager trackedImageManager;

    [Header("Angle Tracking & Camera")]
    [SerializeField]
    private Camera arCamera;

    [Tooltip("角度と距離の移動平均サンプル数（大きいほど急激なブレを抑えて滑らかにします）")]
    [SerializeField, Range(1, 60)]
    private int movingAverageWindowSize = 10;

    ARContentsManager arContentsManager;

    // TrackableId と画像名・コンテンツGameObjectの管理
    private readonly Dictionary<TrackableId, (string imageName, GameObject contentObj)> trackedContents = new();

    // 検出された TrackedImage の保持
    private readonly Dictionary<TrackableId, ARTrackedImage> trackedImages = new();

    // マーカー名ごとの平滑化フィルタ
    private readonly Dictionary<string, MarkerAngleSmoother> smoothers = new();

    /// <summary>
    /// マーカーとの角度情報が計算・平滑化された際に発行されるイベント
    /// </summary>
    public event Action<MarkerAngleData> OnMarkerAngleUpdated;

    public void Init(ARContentsManager arContentsManager)
    {
        this.arContentsManager = arContentsManager;
    }

    private void Awake()
    {
        if (arCamera == null)
        {
            arCamera = Camera.main;
        }
    }

    private void OnEnable()
    {
        trackedImageManager.trackablesChanged.AddListener(OnTrackablesChanged);
    }

    private void OnDisable()
    {
        trackedImageManager.trackablesChanged.RemoveListener(OnTrackablesChanged);
    }

    private void Update()
    {
        UpdateMarkerAngles();
    }

    private void OnTrackablesChanged(ARTrackablesChangedEventArgs<ARTrackedImage> eventArgs)
    {
        // 1. 新しく検出されたマーカー
        foreach (var newImage in eventArgs.added)
        {
            trackedImages[newImage.trackableId] = newImage;

            if (!trackedContents.ContainsKey(newImage.trackableId))
            {
                string imageName = newImage.referenceImage.name;

                // マーカーのTransformを親としてARContentsManagerにコンテンツを生成してもらう
                GameObject content = arContentsManager.AddContent(newImage.transform, imageName);

                // 初期状態の表示判定
                bool isTracking = newImage.trackingState == TrackingState.Tracking;
                content.SetActive(isTracking);

                trackedContents[newImage.trackableId] = (imageName, content);
            }
        }

        // 2. 追従・更新されたマーカー
        foreach (var updatedImage in eventArgs.updated)
        {
            trackedImages[updatedImage.trackableId] = updatedImage;

            if (trackedContents.TryGetValue(updatedImage.trackableId, out var entry))
            {
                // カメラから外れた（TrackingStateがTrackingでない）時は非表示にする
                bool isTracking = updatedImage.trackingState == TrackingState.Tracking;
                entry.contentObj.SetActive(isTracking);
            }
        }

        // 3. 削除されたマーカー
        foreach (var kvp in eventArgs.removed)
        {
            TrackableId trackableId = kvp.Key;
            trackedImages.Remove(trackableId);

            if (trackedContents.TryGetValue(trackableId, out var entry))
            {
                arContentsManager.RemoveContent(entry.imageName);
                trackedContents.Remove(trackableId);
                smoothers.Remove(entry.imageName);
            }
        }
    }

    /// <summary>
    /// トラッキング中マーカーとカメラの相対角度を計算し、移動平均フィルタを適用して通知する
    /// </summary>
    private void UpdateMarkerAngles()
    {
        if (arCamera == null)
        {
            arCamera = Camera.main;
            if (arCamera == null) return;
        }

        ARTrackedImage bestImage = null;
        float minDistanceSqr = float.MaxValue;
        Vector3 camWorldPos = arCamera.transform.position;

        // トラッキング中の画像の中から、最もカメラに近い画像を選択
        foreach (var kvp in trackedImages)
        {
            ARTrackedImage img = kvp.Value;
            if (img != null && img.trackingState == TrackingState.Tracking)
            {
                float distSqr = (img.transform.position - camWorldPos).sqrMagnitude;
                if (distSqr < minDistanceSqr)
                {
                    minDistanceSqr = distSqr;
                    bestImage = img;
                }
            }
        }

        if (bestImage != null)
        {
            string imageName = bestImage.referenceImage.name;
            Transform markerTransform = bestImage.transform;

            // マーカーローカル座標系におけるカメラ位置
            Vector3 localCamPos = markerTransform.InverseTransformPoint(camWorldPos);
            float r = localCamPos.magnitude;

            if (r >= 0.001f)
            {
                // 1. 方位角 φ (Azimuth): -180° 〜 +180° (マーカー上方向+Zが0°、右+Xが+90°)
                float rawAzimuth = Mathf.Atan2(localCamPos.x, localCamPos.z) * Mathf.Rad2Deg;

                // 2. 仰角 θ (Elevation): -90° 〜 +90° (0°: 水平、90°: 真上から見下ろし)
                float rawElevation = Mathf.Asin(Mathf.Clamp(localCamPos.y / r, -1f, 1f)) * Mathf.Rad2Deg;

                // 3. 極角 (Polar Angle)
                float polarDeg = Vector3.Angle(Vector3.up, localCamPos);

                // マーカーごとのSmootherを取得または作成
                if (!smoothers.TryGetValue(imageName, out var smoother) || smoother == null)
                {
                    smoother = new MarkerAngleSmoother(movingAverageWindowSize);
                    smoothers[imageName] = smoother;
                }

                // サンプルを追加して移動平均を更新
                smoother.AddSample(rawAzimuth, rawElevation, r);

                var data = new MarkerAngleData
                {
                    MarkerName = imageName,
                    IsTracking = true,
                    RawAzimuthDeg = rawAzimuth,
                    SmoothedAzimuthDeg = smoother.SmoothedAzimuth,
                    RawElevationDeg = rawElevation,
                    SmoothedElevationDeg = smoother.SmoothedElevation,
                    RawDistance = r,
                    SmoothedDistance = smoother.SmoothedDistance,
                    PolarDeg = polarDeg
                };

                OnMarkerAngleUpdated?.Invoke(data);
                return;
            }
        }

        // トラッキング中のマーカーが存在しない場合
        OnMarkerAngleUpdated?.Invoke(new MarkerAngleData
        {
            MarkerName = string.Empty,
            IsTracking = false
        });
    }
}
