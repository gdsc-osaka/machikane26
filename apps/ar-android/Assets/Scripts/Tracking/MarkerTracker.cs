using System;
using UnityEngine;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;

namespace Tracking
{
    public class MarkerTracker
    {
        public string ImageName { get; }
        public bool IsMovingImage { get; set; } = false;
        public bool IsTrackingNormal => Mode == MarkerMode.Visible && RawTrackingState == TrackingState.Tracking;

        public MarkerMode Mode { get; private set; } = MarkerMode.Searching;
        public Transform MarkerRoot { get; private set; }
        public ARAnchor Anchor { get; private set; }

        public ObservationBuffer Observations { get; } = new();
        public TrackingParameters Parameters { get; set; }

        // 診断情報用プロパティ
        public Pose RawPose { get; private set; }
        public TrackingState RawTrackingState { get; private set; } = TrackingState.None;
        public SnapResult LastSnapResult { get; private set; }
        public Vector3 ErrorPos { get; private set; }
        public float ErrorYaw { get; private set; }
        public ErrorClass CurrentErrorClass { get; private set; } = ErrorClass.Ignore;
        public int RelocationCount { get; private set; } = 0;
        public int ReanchorCount { get; private set; } = 0;
        public Vector3 AccumulatedLocalPos => MarkerRoot != null ? MarkerRoot.localPosition : Vector3.zero;
        public float AccumulatedLocalYaw => MarkerRoot != null ? MarkerRoot.localEulerAngles.y : 0f;

        // 状態追跡用タイマー
        private float lastObservationTime = -1f;
        private ARTrackedImage trackedImage;
        private TrackableId trackedImageId;

        // イベント
        private readonly Action<MarkerEvent> eventCallback;

        public MarkerTracker(string imageName, TrackingParameters parameters, Action<MarkerEvent> onMarkerEvent)
        {
            ImageName = imageName;
            Parameters = parameters;
            eventCallback = onMarkerEvent;

            // MarkerRoot ゲームオブジェクトの生成
            GameObject rootObj = new GameObject($"MarkerRoot_{imageName}");
            MarkerRoot = rootObj.transform;
            MarkerRoot.gameObject.SetActive(false);
        }

        public void SetDebugState(MarkerMode mode, Transform root = null)
        {
            Mode = mode;
            if (root != null)
            {
                if (MarkerRoot != null && MarkerRoot != root)
                {
                    SafeDestroy(MarkerRoot.gameObject);
                }
                MarkerRoot = root;
            }
        }

        public void Destroy()
        {
            if (Anchor != null)
            {
                if (Anchor.gameObject != null)
                {
                    SafeDestroy(Anchor.gameObject);
                }
                Anchor = null;
            }

            if (MarkerRoot != null && MarkerRoot.gameObject != null)
            {
                SafeDestroy(MarkerRoot.gameObject);
                MarkerRoot = null;
            }

            Observations.Clear();
            trackedImage = null;
            trackedImageId = default;
        }

        private static void SafeDestroy(UnityEngine.Object obj)
        {
            if (obj == null) return;
            if (Application.isPlaying)
            {
                UnityEngine.Object.Destroy(obj);
            }
            else
            {
                UnityEngine.Object.DestroyImmediate(obj);
            }
        }

        /// <summary>
        /// 生観測（ARTrackedImage）を受信したときの処理
        /// 当初の実装方針を採用: AR Foundation が生成する ARTrackedImage の Transform 直下の子要素として追従させる
        /// </summary>
        public void OnImageUpdated(ARTrackedImage img, PlaneSnapper snapper, Camera cam)
        {
            if (img == null) return;

            trackedImage = img;
            trackedImageId = img.trackableId;
            RawPose = new Pose(img.transform.position, img.transform.rotation);
            RawTrackingState = img.trackingState;
            lastObservationTime = Time.time;

            // MarkerRoot の親を ARTrackedImage に設定
            if (MarkerRoot != null && MarkerRoot.parent != img.transform)
            {
                MarkerRoot.SetParent(img.transform, false);
                MarkerRoot.localPosition = Vector3.zero;
                MarkerRoot.localRotation = Quaternion.identity;
                MarkerRoot.localScale = Vector3.one;
            }

            bool isTracking = img.trackingState == TrackingState.Tracking;

            // 診断用の観測・スナップ記録（互換性保持）
            Vector3 camPos = cam != null ? cam.transform.position : Vector3.zero;
            LastSnapResult = snapper != null ? snapper.Snap(RawPose, camPos, Parameters) : SnapResult.Unsnapped(RawPose);
            Observations.Add(RawPose, Time.time, Parameters);

            if (Mode == MarkerMode.Searching)
            {
                if (isTracking)
                {
                    ChangeMode(MarkerMode.Visible);
                    if (MarkerRoot != null) MarkerRoot.gameObject.SetActive(true);
                    NotifyEvent(MarkerEventType.Discovered);
                    NotifyEvent(MarkerEventType.Anchored);
                    NotifyEvent(MarkerEventType.BecameVisible);
                }
            }
            else
            {
                if (isTracking)
                {
                    if (Mode != MarkerMode.Visible)
                    {
                        ChangeMode(MarkerMode.Visible);
                        if (MarkerRoot != null) MarkerRoot.gameObject.SetActive(true);
                        NotifyEvent(MarkerEventType.BecameVisible);
                    }
                }
                else
                {
                    if (Mode == MarkerMode.Visible)
                    {
                        ChangeMode(MarkerMode.Holding);
                        if (MarkerRoot != null) MarkerRoot.gameObject.SetActive(false);
                        NotifyEvent(MarkerEventType.BecameHidden);
                    }
                }
            }
        }

        /// <summary>
        /// 毎フレームの更新（Tick）
        /// ARTrackedImage の Transform に直接ぶら下がっているため、複雑な補正計算は行わず親の追従に委ねる
        /// </summary>
        public void Tick(float dt, CameraMotionTracker motionTracker, ARAnchorManager anchorManager, PlaneSnapper snapper)
        {
            // trackablesChanged is a change notification, not a per-frame heartbeat.
            // A stationary image remains visible while AR Foundation still reports Tracking.
            if (Mode == MarkerMode.Visible &&
                ((trackedImage == null && Time.time - lastObservationTime > 0.35f) ||
                 (trackedImage != null && trackedImage.trackingState != TrackingState.Tracking)))
            {
                if (trackedImage != null) RawTrackingState = trackedImage.trackingState;
                else RawTrackingState = TrackingState.None;
                HideTrackedImage();
            }
        }

        public void OnImageRemoved(TrackableId id)
        {
            if (trackedImageId != id) return;
            trackedImage = null;
            trackedImageId = default;
            RawTrackingState = TrackingState.None;
            HideTrackedImage();
        }

        private void HideTrackedImage()
        {
            if (Mode != MarkerMode.Visible) return;
            ChangeMode(MarkerMode.Holding);
            if (MarkerRoot != null) MarkerRoot.gameObject.SetActive(false);
            NotifyEvent(MarkerEventType.BecameHidden);
        }

        private void ChangeMode(MarkerMode newMode)
        {
            if (Mode == newMode) return;
            Mode = newMode;
        }

        private void NotifyEvent(MarkerEventType eventType)
        {
            Vector3 pos = MarkerRoot != null ? MarkerRoot.position : Vector3.zero;
            Quaternion rot = MarkerRoot != null ? MarkerRoot.rotation : Quaternion.identity;
            eventCallback?.Invoke(new MarkerEvent(ImageName, eventType, Mode, pos, rot));
        }
    }
}
