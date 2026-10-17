using System.Text;
using UnityEngine;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;
using TMPro;
using Tracking;

namespace Diagnostics
{
    public class DiagnosticsHUD : MonoBehaviour
    {
        [SerializeField]
        private TextMeshProUGUI hudText;

        [SerializeField]
        private TrackingImagesManager trackingImagesManager;

        [SerializeField]
        private ARSession arSession;

        [SerializeField]
        private Camera targetCamera;

        [Tooltip("HUD 更新周期 (秒)")]
        [SerializeField]
        private float updateInterval = 0.1f; // 10Hz

        private float timer = 0f;
        private readonly StringBuilder sb = new(1024);

        private void Awake()
        {
            if (targetCamera == null) targetCamera = Camera.main;
            if (arSession == null) arSession = FindAnyObjectByType<ARSession>();
            if (trackingImagesManager == null) trackingImagesManager = FindAnyObjectByType<TrackingImagesManager>();
        }

        public void SetTargetText(TextMeshProUGUI text)
        {
            hudText = text;
        }

        public void SetTrackingImagesManager(TrackingImagesManager manager)
        {
            trackingImagesManager = manager;
        }

        private void Update()
        {
            if (hudText == null) return;

            timer += Time.deltaTime;
            if (timer < updateInterval) return;
            timer = 0f;

            RenderHUD();
        }

        private void RenderHUD()
        {
            sb.Clear();

            // 1. Session & WebSocket Info
            string sessionState = ARSession.state.ToString();
            string notTrackingReason = ARSession.notTrackingReason.ToString();
            var gpm = FindAnyObjectByType<GamePhaseManager>();
            string wsState = gpm != null ? gpm.ConnectionState.ToString() : "N/A";
            sb.AppendLine($"[Session] {sessionState} | [WS] {wsState}");

            // 2. Camera Info
            if (targetCamera != null && trackingImagesManager != null && trackingImagesManager.CameraMotion != null)
            {
                var motion = trackingImagesManager.CameraMotion;
                Vector3 cPos = targetCamera.transform.position;
                float cYaw = targetCamera.transform.eulerAngles.y;
                sb.AppendLine($"[Camera] Pos:({cPos.x * 100:F1}, {cPos.y * 100:F1}, {cPos.z * 100:F1})cm Yaw:{cYaw:F1}°");
                sb.AppendLine($"  v:{motion.Velocity:F2}m/s w:{motion.AngularVelocity:F1}°/s motion:{motion.Motion:F2}");
            }

            // 3. Trackers Info
            if (trackingImagesManager != null)
            {
                var allTrackers = trackingImagesManager.AllTrackers;
                if (allTrackers.Count == 0)
                {
                    sb.AppendLine("[Trackers] No trackers active.");
                }
                else
                {
                    foreach (var kvp in allTrackers)
                    {
                        string name = kvp.Key;
                        MarkerTracker t = kvp.Value;

                        sb.AppendLine($"--- [{name}] Mode: {t.Mode} ---");
                        sb.AppendLine($"  Raw: Pos:({t.RawPose.position.x * 100:F1}, {t.RawPose.position.y * 100:F1}, {t.RawPose.position.z * 100:F1})cm State:{t.RawTrackingState}");

                        var snap = t.LastSnapResult;
                        sb.AppendLine($"  Snap: {(snap.Success ? "OK" : "NO")} Pln:{snap.PlaneId} dDiff:{snap.DepthDiff * 100:F1}cm hDiff:{snap.HeightDiff * 100:F1}cm");

                        var obs = t.Observations;
                        sb.AppendLine($"  Target: Samples:{obs.SampleCount} Stable:{obs.IsTargetStable} Cand:{obs.CandidateCount} Spikes:{obs.SpikeDiscardCount}");

                        var anchor = t.Anchor;
                        string anchorState = anchor != null ? anchor.trackingState.ToString() : "None";
                        sb.AppendLine($"  Anchor: State:{anchorState} Reanchors:{t.ReanchorCount} Relocates:{t.RelocationCount}");

                        Vector3 accPos = t.AccumulatedLocalPos;
                        sb.AppendLine($"  MarkerRoot Local: ({accPos.x * 100:F1}, {accPos.y * 100:F1}, {accPos.z * 100:F1})cm Yaw:{t.AccumulatedLocalYaw:F1}°");

                        Vector3 ePos = t.ErrorPos;
                        sb.AppendLine($"  Error: |ePos|:{ePos.magnitude * 100:F1}cm eYaw:{t.ErrorYaw:F1}° Class:{t.CurrentErrorClass}");

                        // 相対角度計測 (大謎用)
                        if (t.MarkerRoot != null && targetCamera != null)
                        {
                            var angle = RelativeAngleCalculator.Measure(t.MarkerRoot, targetCamera.transform.position);
                            sb.AppendLine($"  Relative Angle: Azimuth:{angle.AzimuthDeg:F1}° Elev:{angle.ElevationDeg:F1}° Dist:{angle.Distance:F2}m");
                        }
                    }
                }
            }

            hudText.text = sb.ToString();
        }
    }
}
