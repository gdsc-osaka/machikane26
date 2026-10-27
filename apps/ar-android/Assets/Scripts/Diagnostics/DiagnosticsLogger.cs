using System;
using System.IO;
using System.Text;
using UnityEngine;
using UnityEngine.XR.ARFoundation;
using Tracking;

namespace Diagnostics
{
    public class DiagnosticsLogger : MonoBehaviour
    {
        [SerializeField]
        private TrackingImagesManager trackingImagesManager;

        [SerializeField]
        private Camera targetCamera;

        [Tooltip("ログ記録周期 (秒)")]
        [SerializeField]
        private float logInterval = 0.1f; // 10Hz

        public bool IsRecording { get; private set; } = false;
        public string CurrentLogFilePath { get; private set; } = "";

        private StreamWriter writer;
        private float timer = 0f;
        private readonly StringBuilder sb = new(512);

        private void Awake()
        {
            if (targetCamera == null) targetCamera = Camera.main;
            if (trackingImagesManager == null) trackingImagesManager = FindAnyObjectByType<TrackingImagesManager>();
        }

        public void StartRecording()
        {
            if (IsRecording) return;

            try
            {
                string dirPath = Path.Combine(Application.persistentDataPath, "diagnostics");
                if (!Directory.Exists(dirPath))
                {
                    Directory.CreateDirectory(dirPath);
                }

                string fileName = $"{DateTime.Now:yyyyMMdd-HHmmss}.csv";
                CurrentLogFilePath = Path.Combine(dirPath, fileName);

                writer = new StreamWriter(CurrentLogFilePath, false, Encoding.UTF8);
                // CSV Header
                writer.WriteLine("Time,SessionState,CamX,CamY,CamZ,CamYaw,CamV,CamW,Motion,Marker,Mode,RawX,RawY,RawZ,RawState,SnapOk,SnapPlane,SnapDepthDiff,SnapHeightDiff,TargetX,TargetY,TargetZ,TargetYaw,TargetStable,TargetCount,AnchorState,Reanchors,Relocates,LocalX,LocalY,LocalZ,LocalYaw,ErrorPos,ErrorYaw,ErrorClass,Azimuth,Elevation");
                writer.Flush();

                IsRecording = true;
                timer = 0f;
                Debug.Log($"[DiagnosticsLogger] Started recording to: {CurrentLogFilePath}");
            }
            catch (Exception ex)
            {
                Debug.LogError($"[DiagnosticsLogger] Failed to start recording: {ex.Message}");
                IsRecording = false;
            }
        }

        public void StopRecording()
        {
            if (!IsRecording) return;

            IsRecording = false;
            if (writer != null)
            {
                writer.Flush();
                writer.Close();
                writer.Dispose();
                writer = null;
            }
            Debug.Log($"[DiagnosticsLogger] Stopped recording. File saved at: {CurrentLogFilePath}");
        }

        public void ToggleRecording()
        {
            if (IsRecording) StopRecording();
            else StartRecording();
        }

        private void Update()
        {
            if (!IsRecording || writer == null) return;

            timer += Time.deltaTime;
            if (timer < logInterval) return;
            timer = 0f;

            WriteLogLine();
        }

        private void WriteLogLine()
        {
            if (trackingImagesManager == null) return;

            float time = Time.time;
            string sessionState = ARSession.state.ToString();

            Vector3 cPos = targetCamera != null ? targetCamera.transform.position : Vector3.zero;
            float cYaw = targetCamera != null ? targetCamera.transform.eulerAngles.y : 0f;
            var motion = trackingImagesManager.CameraMotion;
            float camV = motion != null ? motion.Velocity : 0f;
            float camW = motion != null ? motion.AngularVelocity : 0f;
            float camMotion = motion != null ? motion.Motion : 0f;

            var allTrackers = trackingImagesManager.AllTrackers;
            if (allTrackers.Count == 0)
            {
                sb.Clear();
                sb.Append($"{time:F3},{sessionState},{cPos.x:F3},{cPos.y:F3},{cPos.z:F3},{cYaw:F1},{camV:F2},{camW:F1},{camMotion:F2}");
                sb.Append(",None,None,0,0,0,None,False,None,0,0,0,0,0,0,False,0,None,0,0,0,0,0,0,0,0,Ignore,0,0");
                writer.WriteLine(sb.ToString());
            }
            else
            {
                foreach (var kvp in allTrackers)
                {
                    string name = kvp.Key;
                    MarkerTracker t = kvp.Value;

                    sb.Clear();
                    sb.Append($"{time:F3},{sessionState},{cPos.x:F3},{cPos.y:F3},{cPos.z:F3},{cYaw:F1},{camV:F2},{camW:F1},{camMotion:F2}");
                    sb.Append($",{name},{t.Mode}");
                    sb.Append($",{t.RawPose.position.x:F3},{t.RawPose.position.y:F3},{t.RawPose.position.z:F3},{t.RawTrackingState}");

                    var snap = t.LastSnapResult;
                    sb.Append($",{snap.Success},{snap.PlaneId},{snap.DepthDiff:F3},{snap.HeightDiff:F3}");

                    var obs = t.Observations;
                    Pose target = obs.TargetPose;
                    sb.Append($",{target.position.x:F3},{target.position.y:F3},{target.position.z:F3},{target.rotation.eulerAngles.y:F1},{obs.IsTargetStable},{obs.SampleCount}");

                    string anchorState = t.Anchor != null ? t.Anchor.trackingState.ToString() : "None";
                    sb.Append($",{anchorState},{t.ReanchorCount},{t.RelocationCount}");

                    Vector3 localPos = t.AccumulatedLocalPos;
                    sb.Append($",{localPos.x:F3},{localPos.y:F3},{localPos.z:F3},{t.AccumulatedLocalYaw:F1}");

                    sb.Append($",{t.ErrorPos.magnitude:F3},{t.ErrorYaw:F1},{t.CurrentErrorClass}");

                    var angle = (t.MarkerRoot != null && targetCamera != null)
                        ? RelativeAngleCalculator.Measure(t.MarkerRoot, targetCamera.transform.position)
                        : default;
                    sb.Append($",{angle.AzimuthDeg:F1},{angle.ElevationDeg:F1}");

                    writer.WriteLine(sb.ToString());
                }
            }
            writer.Flush();
        }

        private void OnDestroy()
        {
            StopRecording();
        }
    }
}
