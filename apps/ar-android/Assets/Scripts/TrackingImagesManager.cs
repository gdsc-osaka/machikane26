using System.Collections.Generic;
using UnityEngine;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;

public class TrackingImagesManager : MonoBehaviour
{
    [SerializeField]
    ARTrackedImageManager trackedImageManager;

    ARContentsManager arContentsManager;

    // TrackableId と画像名・コンテンツGameObjectの管理
    private readonly Dictionary<TrackableId, (string imageName, GameObject contentObj)> trackedContents = new();

    public void Init(ARContentsManager arContentsManager)
    {
        this.arContentsManager = arContentsManager;
    }

    private void OnEnable()
    {
        trackedImageManager.trackablesChanged.AddListener(OnTrackablesChanged);
    }

    private void OnDisable()
    {
        trackedImageManager.trackablesChanged.RemoveListener(OnTrackablesChanged);
    }

    private void OnTrackablesChanged(ARTrackablesChangedEventArgs<ARTrackedImage> eventArgs)
    {
        // 1. 新しく検出されたマーカー
        foreach (var newImage in eventArgs.added)
        {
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

            if (trackedContents.TryGetValue(trackableId, out var entry))
            {
                arContentsManager.RemoveContent(entry.imageName);
                trackedContents.Remove(trackableId);
            }
        }
    }
}
