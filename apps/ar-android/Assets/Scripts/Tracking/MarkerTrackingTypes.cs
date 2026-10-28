using System;
using UnityEngine;

namespace Tracking
{
    public enum MarkerMode
    {
        Searching,
        Acquiring,
        Visible,
        Holding,
        Lost
    }

    public enum ErrorClass
    {
        Ignore,
        Small,
        Large
    }

    public enum VisibilityPolicy
    {
        WhenAnchored,         // アンカー作成後は画面外でも表示（既定）
        WhileImageTracked,    // 画像認識中のみ表示
        AnchoredExceptLost,   // アンカー保持中は表示、セッション喪失時は非表示
        Hidden                // 常に非表示
    }

    public enum MarkerEventType
    {
        Discovered,
        Anchored,
        BecameVisible,
        BecameHidden,
        TrackingLost,
        Relocated,
        Removed
    }

    public struct MarkerEvent
    {
        public string ImageName;
        public MarkerEventType EventType;
        public MarkerMode Mode;
        public Vector3 Position;
        public Quaternion Rotation;

        public MarkerEvent(string imageName, MarkerEventType eventType, MarkerMode mode, Vector3 pos, Quaternion rot)
        {
            ImageName = imageName;
            EventType = eventType;
            Mode = mode;
            Position = pos;
            Rotation = rot;
        }
    }

    public struct SnapResult
    {
        public bool Success;
        public string PlaneId;
        public Pose Pose;
        public float DepthDiff;
        public float HeightDiff;

        public static SnapResult Unsnapped(Pose rawPose)
        {
            return new SnapResult
            {
                Success = false,
                PlaneId = "none",
                Pose = rawPose,
                DepthDiff = 0f,
                HeightDiff = 0f
            };
        }
    }

    [Serializable]
    public class TrackingParameters
    {
        [Header("Observation Buffer")]
        [Tooltip("観測バッファの時間幅 (秒)")]
        public float bufferWindow = 0.5f;

        [Tooltip("観測バッファの最大件数")]
        public int bufferSize = 30;

        [Tooltip("目標姿勢を出す最小件数")]
        public int minSamples = 5;

        [Header("Spike & Stability")]
        [Tooltip("バッファ中央値からこれ以上離れたらスパイク候補 (m)")]
        public float spikeThreshold = 0.20f;

        [Tooltip("候補バッファを破棄するまでの時間 (秒)")]
        public float candidateTimeout = 1.2f;

        [Tooltip("安定判定の最小件数")]
        public int stableMinSamples = 6;

        [Tooltip("安定判定の最小時間 (秒)")]
        public float stableMinDuration = 0.25f;

        [Tooltip("安定とみなす位置のばらつき (m)")]
        public float stableRadius = 0.06f;

        [Tooltip("安定とみなす Yaw のばらつき (度)")]
        public float stableYawRange = 8.0f;

        [Header("Plane Snap")]
        [Tooltip("スナップ採用の深度差 (m)")]
        public float snapMaxDepthDiff = 0.20f;

        [Tooltip("スナップ採用の深度差 (距離に対する比率)")]
        public float snapMaxDepthRatio = 0.25f;

        [Tooltip("スナップ採用の高さ差 (m)")]
        public float snapMaxHeightDiff = 0.15f;

        [Header("Error Classification")]
        [Tooltip("これ未満の位置誤差は無視 (m)")]
        public float deadbandPos = 0.005f;

        [Tooltip("これ未満の Yaw 誤差は無視 (度)")]
        public float deadbandYaw = 0.5f;

        [Tooltip("これ以上は置き直しの対象 (m)")]
        public float relocateThreshold = 0.15f;

        [Tooltip("これ以上は置き直しの対象 (度)")]
        public float relocateYawThreshold = 15.0f;

        [Tooltip("これ以上はアンカーを作り直す (m)")]
        public float reanchorThreshold = 0.25f;

        [Header("Relocation")]
        [Tooltip("置き直す前に安定が続く時間 (秒)")]
        public float relocateStableTime = 0.3f;

        [Tooltip("端末が静止していても置き直すまでの時間 (秒)")]
        public float relocateMaxWait = 1.0f;

        [Tooltip("速い補正を終える誤差 (m)")]
        public float relocateDoneThreshold = 0.01f;

        [Header("Time Constants")]
        [Tooltip("通常補正の時定数 (秒)")]
        public float tauVisible = 0.3f;

        [Tooltip("速い補正の時定数 (秒)")]
        public float tauRelocate = 0.12f;

        [Header("Motion Masking")]
        [Tooltip("カメラ速度の最小閾値 (m/s)")]
        public float vMin = 0.04f;

        [Tooltip("カメラ速度の最大閾値 (m/s)")]
        public float vFull = 0.30f;

        [Tooltip("カメラ回転速度の最小閾値 (deg/s)")]
        public float wMin = 10.0f;

        [Tooltip("カメラ回転速度の最大閾値 (deg/s)")]
        public float wFull = 60.0f;

        [Tooltip("カメラ速度の平滑化時定数 (秒)")]
        public float emaTime = 0.15f;

        [Header("Speed Limits")]
        [Tooltip("通常補正の速度上限 (m/s)")]
        public float maxCorrectionSpeed = 0.20f;

        [Tooltip("通常補正の回転速度上限 (deg/s)")]
        public float maxCorrectionYawSpeed = 30.0f;

        [Header("Static Creep")]
        [Tooltip("静止中のゆっくり補正速度 (m/s, 0で無効)")]
        public float staticCreepSpeed = 0.0f;

        [Tooltip("静止中補正を始める最小誤差 (m)")]
        public float staticCreepMinError = 0.02f;

        [Header("Anchor & Loss")]
        [Tooltip("トラッキング喪失とみなす猶予時間 (秒)")]
        public float lostGraceTime = 0.5f;

        [Tooltip("平面アンカーを使用するか (falseならWorld Anchor)")]
        public bool usePlaneAnchor = false;
    }
}
