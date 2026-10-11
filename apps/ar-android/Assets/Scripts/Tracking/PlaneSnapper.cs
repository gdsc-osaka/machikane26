using System.Collections.Generic;
using UnityEngine;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;

namespace Tracking
{
    public class PlaneSnapper
    {
        private readonly ARRaycastManager raycastManager;
        private readonly ARPlaneManager planeManager;
        private readonly List<ARRaycastHit> hits = new();

        public SnapResult LastResult { get; private set; }
        public ARPlane LastSnappedPlane { get; private set; }

        public PlaneSnapper(ARRaycastManager raycastManager, ARPlaneManager planeManager)
        {
            this.raycastManager = raycastManager;
            this.planeManager = planeManager;
        }

        public SnapResult Snap(Pose rawPose, Vector3 camPos, TrackingParameters parameters)
        {
            Vector3 rawPos = rawPose.position;
            Quaternion rawRot = rawPose.rotation;
            Vector3 rawForward = rawRot * Vector3.forward;
            Vector3 toRaw = rawPos - camPos;
            float rawDist = toRaw.magnitude;

            // 平面が見つからない場合のフォールバック（傾きだけ鉛直に投影）
            Vector3 fallbackUp = Vector3.up;
            Vector3 fallbackForward = Vector3.ProjectOnPlane(rawForward, fallbackUp).normalized;
            if (fallbackForward.sqrMagnitude < 0.001f)
            {
                fallbackForward = Vector3.ProjectOnPlane(rawRot * Vector3.up, fallbackUp).normalized;
                if (fallbackForward.sqrMagnitude < 0.001f) fallbackForward = Vector3.forward;
            }
            Pose fallbackPose = new Pose(rawPos, Quaternion.LookRotation(fallbackForward, fallbackUp));

            if (raycastManager == null || rawDist < 0.05f)
            {
                LastResult = SnapResult.Unsnapped(fallbackPose);
                LastSnappedPlane = null;
                return LastResult;
            }

            Vector3 dir = toRaw / rawDist;
            Ray ray = new Ray(camPos, dir);

            hits.Clear();
            bool hasHits = raycastManager.Raycast(ray, hits, TrackableType.PlaneWithinPolygon);
            if (!hasHits || hits.Count == 0)
            {
                hasHits = raycastManager.Raycast(ray, hits, TrackableType.PlaneWithinInfinity);
            }

            if (!hasHits || hits.Count == 0)
            {
                LastResult = SnapResult.Unsnapped(fallbackPose);
                LastSnappedPlane = null;
                return LastResult;
            }

            // HorizontalUp のヒットの中で、rawDist に最も近いものを選択
            ARRaycastHit bestHit = default;
            bool foundValidHit = false;
            float minDistanceDiff = float.MaxValue;
            ARPlane bestPlane = null;

            for (int i = 0; i < hits.Count; i++)
            {
                var hit = hits[i];
                ARPlane plane = planeManager != null ? planeManager.GetPlane(hit.trackableId) : null;

                // 水平上向き平面のみ対象（plane が null の場合は hit.pose.up が上向きか判定）
                bool isHorizontalUp = false;
                if (plane != null)
                {
                    isHorizontalUp = plane.alignment == PlaneAlignment.HorizontalUp;
                }
                else
                {
                    isHorizontalUp = Vector3.Dot(hit.pose.up, Vector3.up) > 0.7f;
                }

                if (!isHorizontalUp) continue;

                float distDiff = Mathf.Abs(hit.distance - rawDist);
                if (distDiff < minDistanceDiff)
                {
                    minDistanceDiff = distDiff;
                    bestHit = hit;
                    bestPlane = plane;
                    foundValidHit = true;
                }
            }

            if (!foundValidHit)
            {
                LastResult = SnapResult.Unsnapped(fallbackPose);
                LastSnappedPlane = null;
                return LastResult;
            }

            float depthDiff = Mathf.Abs(bestHit.distance - rawDist);
            float heightDiff = Mathf.Abs(bestHit.pose.position.y - rawPos.y);

            float maxAllowedDepthDiff = Mathf.Max(parameters.snapMaxDepthDiff, parameters.snapMaxDepthRatio * rawDist);
            bool depthOk = depthDiff <= maxAllowedDepthDiff;
            bool heightOk = heightDiff <= parameters.snapMaxHeightDiff;

            if (depthOk && heightOk)
            {
                Vector3 planeUp = bestHit.pose.up;
                if (Vector3.Dot(planeUp, Vector3.up) < 0.7f) planeUp = Vector3.up;

                Vector3 forwardOnPlane = Vector3.ProjectOnPlane(rawForward, planeUp).normalized;
                if (forwardOnPlane.sqrMagnitude < 0.001f)
                {
                    forwardOnPlane = Vector3.ProjectOnPlane(rawRot * Vector3.up, planeUp).normalized;
                    if (forwardOnPlane.sqrMagnitude < 0.001f) forwardOnPlane = Vector3.forward;
                }

                Pose snappedPose = new Pose(bestHit.pose.position, Quaternion.LookRotation(forwardOnPlane, planeUp));

                LastResult = new SnapResult
                {
                    Success = true,
                    PlaneId = bestPlane != null ? bestPlane.trackableId.ToString() : bestHit.trackableId.ToString(),
                    Pose = snappedPose,
                    DepthDiff = depthDiff,
                    HeightDiff = heightDiff
                };
                LastSnappedPlane = bestPlane;
                return LastResult;
            }

            LastResult = new SnapResult
            {
                Success = false,
                PlaneId = bestPlane != null ? bestPlane.trackableId.ToString() : bestHit.trackableId.ToString(),
                Pose = fallbackPose,
                DepthDiff = depthDiff,
                HeightDiff = heightDiff
            };
            LastSnappedPlane = null;
            return LastResult;
        }
    }
}
