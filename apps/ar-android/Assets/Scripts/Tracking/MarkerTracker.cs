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

        // 状態追跡用タイマー・フラグ
        private float lastObservationTime = -1f;
        private float lostTimer = 0f;
        private float relocateStableTimer = 0f;
        private float relocateWaitTimer = 0f;
        private bool isCreatingAnchor = false;
        private bool isFastRelocating = false;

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

        public void Destroy()
        {
            if (Anchor != null)
            {
                // アンカー削除
                if (Anchor.gameObject != null)
                {
                    UnityEngine.Object.Destroy(Anchor.gameObject);
                }
                Anchor = null;
            }

            if (MarkerRoot != null && MarkerRoot.gameObject != null)
            {
                UnityEngine.Object.Destroy(MarkerRoot.gameObject);
                MarkerRoot = null;
            }

            Observations.Clear();
        }

        /// <summary>
        /// 生観測（ARTrackedImage）を受信したときの処理
        /// </summary>
        public void OnImageUpdated(ARTrackedImage img, PlaneSnapper snapper, Camera cam)
        {
            RawPose = new Pose(img.transform.position, img.transform.rotation);
            RawTrackingState = img.trackingState;

            if (img.trackingState != TrackingState.Tracking)
            {
                return;
            }

            lastObservationTime = Time.time;

            if (IsMovingImage)
            {
                // 動く画像（手持ちフィルターカード）: スナップやアンカーを行わず直接追従
                if (MarkerRoot != null)
                {
                    MarkerRoot.position = RawPose.position;
                    MarkerRoot.rotation = RawPose.rotation;
                }
                if (Mode != MarkerMode.Visible)
                {
                    ChangeMode(MarkerMode.Visible);
                }
                return;
            }

            Vector3 camPos = cam != null ? cam.transform.position : Vector3.zero;
            LastSnapResult = snapper != null ? snapper.Snap(RawPose, camPos, Parameters) : SnapResult.Unsnapped(RawPose);

            // 観測バッファへ追加（スパイク判定・外れ値処理を含む）
            Observations.Add(LastSnapResult.Pose, Time.time, Parameters);

            if (Mode == MarkerMode.Searching)
            {
                ChangeMode(MarkerMode.Acquiring);
                NotifyEvent(MarkerEventType.Discovered);
            }
        }

        /// <summary>
        /// 毎フレームの更新（Tick）
        /// </summary>
        public void Tick(float dt, CameraMotionTracker motionTracker, ARAnchorManager anchorManager, PlaneSnapper snapper)
        {
            if (IsMovingImage)
            {
                // 動く画像の場合、一定時間見えなくなったら Holding へ
                if (Time.time - lastObservationTime > 0.5f && Mode == MarkerMode.Visible)
                {
                    ChangeMode(MarkerMode.Holding);
                }
                return;
            }

            UpdateStateTransitions(dt, anchorManager, snapper);

            if (Mode == MarkerMode.Visible && Observations.HasTarget)
            {
                UpdateCorrection(dt, motionTracker, anchorManager);
            }
        }

        private void UpdateStateTransitions(float dt, ARAnchorManager anchorManager, PlaneSnapper snapper)
        {
            float currentTime = Time.time;
            bool isImageTracking = (currentTime - lastObservationTime <= 0.35f) && (RawTrackingState == TrackingState.Tracking);

            switch (Mode)
            {
                case MarkerMode.Searching:
                    // 生観測が来たら Acquiring に移行
                    break;

                case MarkerMode.Acquiring:
                    if (currentTime - lastObservationTime > 1.0f)
                    {
                        // 1秒間観測がなければ Searching に戻る
                        ChangeMode(MarkerMode.Searching);
                        Observations.Clear();
                        break;
                    }

                    if (!isCreatingAnchor && Observations.IsTargetStable)
                    {
                        // 観測が安定したらアンカーを作成
                        BeginCreateAnchor(Observations.TargetPose, anchorManager, snapper);
                    }
                    break;

                case MarkerMode.Visible:
                    if (!isImageTracking)
                    {
                        ChangeMode(MarkerMode.Holding);
                        NotifyEvent(MarkerEventType.BecameHidden);
                    }
                    else if (IsAnchorOrSessionLost())
                    {
                        lostTimer += dt;
                        if (lostTimer >= Parameters.lostGraceTime)
                        {
                            ChangeMode(MarkerMode.Lost);
                            NotifyEvent(MarkerEventType.TrackingLost);
                        }
                    }
                    else
                    {
                        lostTimer = 0f;
                    }
                    break;

                case MarkerMode.Holding:
                    if (isImageTracking)
                    {
                        ChangeMode(MarkerMode.Visible);
                        NotifyEvent(MarkerEventType.BecameVisible);
                    }
                    else if (IsAnchorOrSessionLost())
                    {
                        lostTimer += dt;
                        if (lostTimer >= Parameters.lostGraceTime)
                        {
                            ChangeMode(MarkerMode.Lost);
                            NotifyEvent(MarkerEventType.TrackingLost);
                        }
                    }
                    else
                    {
                        lostTimer = 0f;
                    }
                    break;

                case MarkerMode.Lost:
                    if (!IsAnchorOrSessionLost())
                    {
                        lostTimer = 0f;
                        if (isImageTracking)
                        {
                            ChangeMode(MarkerMode.Visible);
                            NotifyEvent(MarkerEventType.BecameVisible);
                        }
                        else
                        {
                            ChangeMode(MarkerMode.Holding);
                        }
                    }
                    break;
            }
        }

        private bool IsAnchorOrSessionLost()
        {
            if (Anchor == null) return false;
            if (Anchor.trackingState != TrackingState.Tracking) return true;
            if (ARSession.state != ARSessionState.SessionTracking) return true;
            return false;
        }

        private async void BeginCreateAnchor(Pose targetPose, ARAnchorManager anchorManager, PlaneSnapper snapper)
        {
            if (anchorManager == null) return;

            isCreatingAnchor = true;

            try
            {
                ARAnchor newAnchor = null;

                if (Parameters.usePlaneAnchor && snapper != null && snapper.LastSnappedPlane != null)
                {
                    newAnchor = anchorManager.AttachAnchor(snapper.LastSnappedPlane, targetPose);
                }
                else
                {
                    var result = await anchorManager.TryAddAnchorAsync(targetPose);
                    if (result.status.IsSuccess())
                    {
                        newAnchor = result.value;
                    }
                }

                if (newAnchor != null)
                {
                    AttachToAnchor(newAnchor);
                    ChangeMode(MarkerMode.Visible);
                    NotifyEvent(MarkerEventType.Anchored);
                }
            }
            catch (Exception ex)
            {
                Debug.LogError($"[MarkerTracker] Failed to create anchor for {ImageName}: {ex.Message}");
            }
            finally
            {
                isCreatingAnchor = false;
            }
        }

        private void AttachToAnchor(ARAnchor newAnchor)
        {
            if (Anchor != null && Anchor != newAnchor)
            {
                UnityEngine.Object.Destroy(Anchor.gameObject);
            }

            Anchor = newAnchor;
            if (MarkerRoot != null)
            {
                MarkerRoot.SetParent(Anchor.transform, false);
                MarkerRoot.localPosition = Vector3.zero;
                MarkerRoot.localRotation = Quaternion.identity;
                MarkerRoot.localScale = Vector3.one;
                MarkerRoot.gameObject.SetActive(true);
            }
        }

        private void UpdateCorrection(float dt, CameraMotionTracker motionTracker, ARAnchorManager anchorManager)
        {
            if (Anchor == null || MarkerRoot == null) return;

            Pose targetWorld = Observations.TargetPose;

            // アンカーのローカル座標系で目標姿勢を計算
            Vector3 targetLocalPos = Anchor.transform.InverseTransformPoint(targetWorld.position);
            Quaternion targetLocalRot = Quaternion.Inverse(Anchor.transform.rotation) * targetWorld.rotation;

            Vector3 ePos = targetLocalPos - MarkerRoot.localPosition;
            float eYaw = Mathf.DeltaAngle(MarkerRoot.localEulerAngles.y, targetLocalRot.eulerAngles.y);

            ErrorPos = ePos;
            ErrorYaw = eYaw;

            CurrentErrorClass = ClassifyError(ePos, eYaw);

            switch (CurrentErrorClass)
            {
                case ErrorClass.Ignore:
                    relocateStableTimer = 0f;
                    relocateWaitTimer = 0f;
                    isFastRelocating = false;
                    break;

                case ErrorClass.Small:
                    relocateStableTimer = 0f;
                    relocateWaitTimer = 0f;
                    if (isFastRelocating)
                    {
                        if (ePos.magnitude < Parameters.relocateDoneThreshold)
                        {
                            isFastRelocating = false;
                        }
                        else
                        {
                            ApplyFastCorrection(ePos, eYaw, dt);
                        }
                    }
                    else
                    {
                        ApplySmoothCorrection(ePos, eYaw, dt, motionTracker);
                    }
                    break;

                case ErrorClass.Large:
                    HandleLargeError(ePos, eYaw, dt, motionTracker, anchorManager);
                    break;
            }
        }

        private ErrorClass ClassifyError(Vector3 ePos, float eYaw)
        {
            float posMag = ePos.magnitude;
            float absYaw = Mathf.Abs(eYaw);

            if (posMag < Parameters.deadbandPos && absYaw < Parameters.deadbandYaw)
            {
                return ErrorClass.Ignore;
            }

            if (posMag < Parameters.relocateThreshold && absYaw < Parameters.relocateYawThreshold)
            {
                return ErrorClass.Small;
            }

            return ErrorClass.Large;
        }

        private void ApplySmoothCorrection(Vector3 ePos, float eYaw, float dt, CameraMotionTracker motionTracker)
        {
            float motion = motionTracker != null ? motionTracker.Motion : 0.5f;

            float alpha = motion * (1.0f - Mathf.Exp(-dt / Mathf.Max(Parameters.tauVisible, 0.01f)));

            Vector3 stepPos = ePos * alpha;
            float maxStepPos = Parameters.maxCorrectionSpeed * dt;
            if (stepPos.magnitude > maxStepPos)
            {
                stepPos = stepPos.normalized * maxStepPos;
            }

            float stepYaw = eYaw * alpha;
            float maxStepYaw = Parameters.maxCorrectionYawSpeed * dt;
            stepYaw = Mathf.Clamp(stepYaw, -maxStepYaw, maxStepYaw);

            // 静止時のゆっくり補正（既定は staticCreepSpeed == 0 で無効）
            if (motion <= 0.001f && ePos.magnitude > Parameters.staticCreepMinError && Observations.IsTargetStable && Parameters.staticCreepSpeed > 0f)
            {
                stepPos = ePos.normalized * Mathf.Min(ePos.magnitude, Parameters.staticCreepSpeed * dt);
            }

            MarkerRoot.localPosition += stepPos;
            MarkerRoot.localRotation = Quaternion.AngleAxis(stepYaw, Vector3.up) * MarkerRoot.localRotation;
        }

        private void ApplyFastCorrection(Vector3 ePos, float eYaw, float dt)
        {
            float alpha = 1.0f - Mathf.Exp(-dt / Mathf.Max(Parameters.tauRelocate, 0.01f));
            Vector3 stepPos = ePos * alpha;
            float stepYaw = eYaw * alpha;

            MarkerRoot.localPosition += stepPos;
            MarkerRoot.localRotation = Quaternion.AngleAxis(stepYaw, Vector3.up) * MarkerRoot.localRotation;
        }

        private void HandleLargeError(Vector3 ePos, float eYaw, float dt, CameraMotionTracker motionTracker, ARAnchorManager anchorManager)
        {
            if (Observations.IsTargetStable)
            {
                relocateStableTimer += dt;
            }
            else
            {
                relocateStableTimer = 0f;
            }

            relocateWaitTimer += dt;

            bool motionOk = (motionTracker != null && motionTracker.Motion > 0f) || (relocateWaitTimer >= Parameters.relocateMaxWait);
            bool stableOk = relocateStableTimer >= Parameters.relocateStableTime;

            if (stableOk && motionOk)
            {
                // 置き直し実行
                RelocationCount++;
                relocateStableTimer = 0f;
                relocateWaitTimer = 0f;

                if (ePos.magnitude >= Parameters.reanchorThreshold || Anchor == null || Anchor.trackingState != TrackingState.Tracking)
                {
                    // アンカーを作り直す
                    ReanchorCount++;
                    BeginCreateAnchor(Observations.TargetPose, anchorManager, null);
                }
                else
                {
                    // 速い補正を開始
                    isFastRelocating = true;
                    ApplyFastCorrection(ePos, eYaw, dt);
                }

                NotifyEvent(MarkerEventType.Relocated);
            }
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
